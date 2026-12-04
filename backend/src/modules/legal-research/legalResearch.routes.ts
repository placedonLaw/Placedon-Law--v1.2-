import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { createServerSupabase } from "../../lib/supabase";
import { can } from "../../lib/permissions";
import { getAccessibleChat } from "../chat/chat.service";
import { asyncRoute } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { sendServiceFailure } from "../../lib/serviceResult";
import {
  buildLegalOrchestrationPlan,
  buildResearchPlan,
  classifyLegalTask,
  createLegalResearchGenerator,
  createLegalResearchRun,
  expireStaleLegalResearchRun,
  executeLegalWorkflow,
  finalizeLegalResearchRun,
  getLegalResearchRun,
  listLegalResearchRuns,
  listLegalSources,
  retrieveIndianCorporateLaw,
  requiresHistoricalLawSnapshot,
  renewLegalResearchRunLease,
  resolveLegalResearchModelRoute,
} from "./legalResearch.service";
import { REQUIRED_MODEL_REGION } from "./legalResearch.policy";
import { publicWebApprovalIsConfigured, publicWebCacheApprovalIsConfigured, resolvePublicWebAccount, retrievePublicWebLeads } from "./legalResearch.publicWeb";

export const legalResearchRouter = Router();
const generateLegalClaims = createLegalResearchGenerator();

const planRequestSchema = z.object({
  chat_id: z.string().uuid(),
  task: z.enum([
    "held_law",
    "case_discovery",
    "live_docket",
    "document_review",
    "drafting",
    "public_research",
  ]).optional(),
  question: z.string().trim().min(1).max(4_000).optional(),
  source_ids: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  public_web_consent: z.boolean().optional(),
}).strict().refine((body) => !!body.task || !!body.question, {
  message: "Provide a selected task or a question to classify.",
});

const runRequestSchema = z.object({
  chat_id: z.string().uuid(),
  request_id: z.string().uuid(),
  question: z.string().trim().min(1).max(4_000),
  task: z.enum([
    "held_law", "case_discovery", "live_docket", "document_review", "drafting", "public_research",
  ]).optional(),
  source_ids: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  public_web_consent: z.boolean().optional(),
}).strict();

const legalResearchRunCursorSchema = z.object({
  created_at: z.string().datetime({ offset: true }),
  id: z.string().uuid(),
}).strict();

function decodeLegalResearchRunCursor(value: unknown): { createdAt: string; id: string } | null | false {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > 512) return false;
  try {
    const parsed = legalResearchRunCursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? { createdAt: parsed.data.created_at, id: parsed.data.id } : false;
  } catch {
    return false;
  }
}

function encodeLegalResearchRunCursor(run: { created_at: string; id: string }): string {
  return Buffer.from(JSON.stringify({ created_at: run.created_at, id: run.id })).toString("base64url");
}

const LEGAL_RESEARCH_LEASE_HEARTBEAT_MS = 60 * 1000;
const HISTORICAL_LAW_UNAVAILABLE_DETAIL = "The connected legislation corpus is a single snapshot and has no amendment or commencement timeline. Placedon cannot confirm what law was in force on that date. No retrieval or model call was made.";

function authorizedLegalSourceIds(sources: ReturnType<typeof listLegalSources>): string[] {
  return sources.filter((source) => source.availability === "AVAILABLE" &&
    source.rights.commercialUse === "ALLOWED" && source.rights.display === "ALLOWED").map((source) => source.id);
}

function sourcesForPublicWeb(
  sources: ReturnType<typeof listLegalSources>,
  connected: boolean,
  cacheApproved: boolean,
): ReturnType<typeof listLegalSources> {
  const usable = connected && cacheApproved;
  return sources.map((source) => source.id !== "in.public_web" ? source : {
    ...source,
    availability: usable ? "AVAILABLE" as const : "NOT_CONNECTED" as const,
    summary: usable
      ? "Tavily Search API · sends only this question · public research leads, not legal authority"
      : publicWebApprovalIsConfigured()
        ? cacheApproved
          ? "Add or enable a Tavily API key in the workspace to connect public web"
          : "Search-result retention approval is required before leads can be saved to history"
        : "Provider and query-processing approval is required before public web can connect",
    rights: connected
      ? { commercialUse: "ALLOWED" as const, aiProcessing: "PERMISSION_REQUIRED" as const, display: "ALLOWED" as const, cacheEvidenceText: cacheApproved ? "ALLOWED" as const : "PERMISSION_REQUIRED" as const }
      : source.rights,
  });
}

// Native source-picker contract. Availability and data rights come from the
// backend catalog; the model gate remains independent from retrieval readiness.
legalResearchRouter.get("/sources", requireAuth, asyncRoute(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });
  const db = createServerSupabase();
  let organizationId: string | null = null;
  const chatId = typeof req.query.chat_id === "string" ? z.string().uuid().safeParse(req.query.chat_id) : null;
  if (req.query.chat_id !== undefined && (!chatId || !chatId.success)) {
    return void res.status(400).json({ code: "invalid_chat_id" });
  }
  if (chatId?.success) {
    const userEmail = typeof res.locals.userEmail === "string" ? res.locals.userEmail : undefined;
    const access = await getAccessibleChat(db, { chatId: chatId.data, userId, userEmail });
    if (!access.ok) return void res.status(404).json({ code: "chat_not_found" });
    organizationId = typeof access.chat.org_id === "string" ? access.chat.org_id : null;
  }
  const publicWebAccount = await resolvePublicWebAccount({ userId, organizationId, db });
  const sources = sourcesForPublicWeb(listLegalSources(), !!publicWebAccount, publicWebCacheApprovalIsConfigured());
  const modelRoute = resolveLegalResearchModelRoute();
  const sourcesReady = sources.some((source) => source.availability === "AVAILABLE" &&
    source.rights.commercialUse === "ALLOWED" && source.rights.aiProcessing === "ALLOWED" &&
    source.rights.display === "ALLOWED");
  const modelReady = modelRoute.approved && modelRoute.region === REQUIRED_MODEL_REGION && !!modelRoute.modelId;
  const blockers = [
    ...(!sourcesReady ? ["APPROVED_SOURCE_NOT_CONNECTED"] : []),
    ...(!modelReady ? ["APPROVED_MODEL_ROUTE_NOT_CONFIGURED"] : []),
  ];
  const researchReady = blockers.length === 0;
  res.json({
    research_ready: researchReady,
    sources,
    harness: {
      default_route: "placedon_harness",
      request_recording: true,
      answer_generation: researchReady,
      required_region: REQUIRED_MODEL_REGION,
      configured_region: modelRoute.region,
      reason: blockers[0] ?? null,
      blockers,
    },
  });
}));

// Native first-stage Ask route. It saves a deterministic orchestration run in
// the existing chat scope. This route may retrieve the locally bundled,
// attributed statute corpus, but it will not generate an answer until the
// approved Hyderabad model route is configured.
legalResearchRouter.post("/runs", requireAuth, asyncRoute(async (req, res) => {
  const parsed = runRequestSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_legal_research_run" });

  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });
  const userEmail = typeof res.locals.userEmail === "string" ? res.locals.userEmail : undefined;
  const db = createServerSupabase();
  const access = await getAccessibleChat(db, { chatId: parsed.data.chat_id, userId, userEmail });
  if (!access.ok) return void res.status(404).json({ code: "chat_not_found" });
  if (!access.isCreator && !can(access.projectRole, "content.edit")) {
    return void res.status(403).json({ code: "chat_read_only" });
  }

  const classification = classifyLegalTask({
    question: parsed.data.question,
    ...(parsed.data.task ? { selectedTask: parsed.data.task } : {}),
  });
  // An explicit task selection must not bypass the temporal-evidence guard.
  const historicalLawSnapshotUnavailable = requiresHistoricalLawSnapshot(parsed.data.question);
  const organizationId = typeof access.chat.org_id === "string" ? access.chat.org_id : null;
  const publicWebAccount = await resolvePublicWebAccount({ userId, organizationId, db });
  const publicWebCacheApproved = publicWebCacheApprovalIsConfigured();
  const sources = sourcesForPublicWeb(listLegalSources(), !!publicWebAccount, publicWebCacheApproved);
  const projectId = typeof access.chat.project_id === "string" ? access.chat.project_id : null;
  const orchestration = classification.status === "CLASSIFIED" && !historicalLawSnapshotUnavailable
    ? buildLegalOrchestrationPlan(classification.task)
    : null;
  const documentContextMissing = classification.status === "CLASSIFIED" && classification.task === "document_review";
  const plan = classification.status === "CLASSIFIED" && !documentContextMissing && !historicalLawSnapshotUnavailable
    ? buildResearchPlan({
      userId,
      organizationId,
      hasOrganizationAccess: organizationId ? true : undefined,
      matterId: null,
      hasMatterAccess: false,
      task: classification.task,
      requestedSourceIds: parsed.data.source_ids,
      publicWebConsent: parsed.data.public_web_consent,
      // Source rights and availability come from the server-owned catalog.
      authorizedSourceIds: authorizedLegalSourceIds(sources),
      sources,
      persistEvidenceText: true,
    })
    : null;
  const isClassified = classification.status === "CLASSIFIED";
  const initialStatus = historicalLawSnapshotUnavailable
    ? "BLOCKED" as const
    : isClassified ? "RUNNING" as const : "NEEDS_CLARIFICATION" as const;
  const executionToken = isClassified && !historicalLawSnapshotUnavailable ? randomUUID() : null;
  const initialReason = historicalLawSnapshotUnavailable
    ? "HISTORICAL_LAW_VERSION_NOT_AVAILABLE"
    : isClassified ? null : "TASK_CLARIFICATION_REQUIRED";
  const initialTrace = historicalLawSnapshotUnavailable
    ? [
      { step: "task_classification", status: "COMPLETED", method: classification.status === "CLASSIFIED" ? classification.method : "RULE_BASED" },
      { step: "historical_version_check", status: "BLOCKED", reason: "HISTORICAL_LAW_VERSION_NOT_AVAILABLE" },
    ]
    : isClassified
      ? [{ step: "task_classification", status: "COMPLETED", method: classification.method }]
    : [{ step: "task_classification", status: "NEEDS_CLARIFICATION" }];
  const reserved = await createLegalResearchRun(db, {
    chatId: access.chat.id,
    userId,
    organizationId,
    projectId,
    requestId: parsed.data.request_id,
    question: parsed.data.question,
    task: classification.status === "CLASSIFIED" ? classification.task : null,
    classification,
    sourceIds: parsed.data.source_ids ?? [],
    publicWebConsent: parsed.data.public_web_consent === true,
    status: initialStatus,
    blockedReason: initialReason,
    orchestration,
    trace: initialTrace,
    result: null,
    executionToken,
  });
  if (!reserved.ok) return void sendServiceFailure(res, reserved);
  res.setHeader("Cache-Control", "private, no-store");
  if (reserved.data.replay) {
    let replayRun = reserved.data.run;
    if (replayRun.status === "RUNNING") {
      const expired = await expireStaleLegalResearchRun(db, {
        userId,
        runId: replayRun.id,
        staleBefore: new Date().toISOString(),
      });
      if (!expired.ok) return void sendServiceFailure(res, expired);
      if (expired.data) {
        replayRun = expired.data;
      } else {
        // A concurrent worker may have finalized while stale recovery ran.
        const refreshed = await getLegalResearchRun(db, { userId, runId: replayRun.id });
        if (!refreshed.ok) return void sendServiceFailure(res, refreshed);
        replayRun = refreshed.data;
      }
    }
    const isStillRunning = replayRun.status === "RUNNING";
    return void res.status(isStillRunning ? 202 : 200).json({
      run: replayRun,
      replay: true,
      detail: isStillRunning
        ? "This request is already processing. Check its saved run status before retrying."
        : replayRun.blocked_reason === "HISTORICAL_LAW_VERSION_NOT_AVAILABLE"
          ? HISTORICAL_LAW_UNAVAILABLE_DETAIL
        : replayRun.blocked_reason === "WORKFLOW_RESERVATION_EXPIRED"
          ? "The earlier attempt stopped before saving a result. Start a new attempt; it will not be replayed automatically."
          : "This is the saved result for this request.",
    });
  }

  if (historicalLawSnapshotUnavailable) {
    return void res.status(201).json({
      run: reserved.data.run,
      replay: false,
      detail: HISTORICAL_LAW_UNAVAILABLE_DETAIL,
    });
  }

  if (!isClassified || !orchestration) {
    return void res.status(201).json({
      run: reserved.data.run,
      replay: false,
      detail: "Choose the kind of legal work you want, such as research, document review, or drafting.",
    });
  }

  if (!reserved.data.executionToken) {
    return void res.status(500).json({ code: "legal_research_run_reservation_failed" });
  }

  let execution;
  const abortController = new AbortController();
  let heartbeatInFlight = false;
  let leaseLost = false;
  let heartbeatPromise: Promise<void> | null = null;
  const heartbeat = setInterval(() => {
    if (heartbeatInFlight || leaseLost) return;
    heartbeatInFlight = true;
    heartbeatPromise = (async () => {
      try {
        const renewed = await renewLegalResearchRunLease(db, {
          userId,
          runId: reserved.data.run.id,
          executionToken: reserved.data.executionToken!,
        });
        if (!renewed.ok || !renewed.data) {
          leaseLost = true;
          abortController.abort();
        }
      } catch {
        leaseLost = true;
        abortController.abort();
      } finally {
        heartbeatInFlight = false;
      }
    })();
  }, LEGAL_RESEARCH_LEASE_HEARTBEAT_MS);
  heartbeat.unref?.();
  try {
    execution = await executeLegalWorkflow({
      plan: orchestration,
      question: parsed.data.question,
      // Chat and write permissions have already been resolved server-side above.
      authorization: { allowed: true },
      researchPlan: plan,
      documentContextAvailable: false,
      documentAiProcessingApproved: false,
      // Model configuration is server-owned. This adapter cannot run until
      // evidence retrieval has completed and the workflow's source/rights
      // gates pass; client input never approves a model route.
      modelRoute: resolveLegalResearchModelRoute(),
      adapters: {
        runEvidenceStep: async ({ question, task, sourceIds, signal }) => {
          if (signal?.aborted) return { status: "FAILED", reason: "WORKFLOW_LEASE_LOST" };
          const passages = [
            ...(sourceIds.includes("in.central_corporate_law") ? await retrieveIndianCorporateLaw({
              question,
              task,
              sourceIds,
              limit: task === "public_research" ? 12 : 6,
            }) : []),
            ...(sourceIds.includes("in.public_web") && publicWebAccount && publicWebCacheApproved
              ? await retrievePublicWebLeads({ question, account: publicWebAccount, signal })
              : []),
          ];
          if (signal?.aborted) return { status: "FAILED", reason: "WORKFLOW_LEASE_LOST" };
          return passages.length
            ? { status: "COMPLETED", passages }
            : { status: "BLOCKED", reason: "NO_MATCHING_EVIDENCE" };
        },
        generate: ({ question, passages, signal }) =>
          generateLegalClaims({ question, passages, signal }),
      },
      idempotencyKey: parsed.data.request_id,
      signal: abortController.signal,
    });
  } catch {
    execution = {
      status: "FAILED" as const,
      blockedReason: "WORKFLOW_EXECUTION_FAILED",
      claims: [],
      passages: [],
      trace: [{ step: "workflow_execution", status: "FAILED", reason: "WORKFLOW_EXECUTION_FAILED" }],
      modelCallMade: false,
      reviewId: null,
    };
  } finally {
    clearInterval(heartbeat);
    await heartbeatPromise;
  }

  if (leaseLost) {
    execution = {
      status: "FAILED" as const,
      blockedReason: "WORKFLOW_LEASE_LOST",
      claims: [],
      passages: execution.passages,
      trace: [...execution.trace, { step: "workflow_execution", status: "FAILED", reason: "WORKFLOW_LEASE_LOST" }],
      modelCallMade: execution.modelCallMade,
      reviewId: null,
    };
  }

  const trace = [
    ...initialTrace,
    ...execution.trace,
    ...(execution.modelCallMade ? [] : [{ step: "model_generation", status: "NOT_RUN", reason: execution.blockedReason }]),
  ];
  const finalized = await finalizeLegalResearchRun(db, {
    userId,
    runId: reserved.data.run.id,
    executionToken: reserved.data.executionToken,
    status: execution.status,
    blockedReason: execution.blockedReason,
    result: execution.passages.length || execution.status === "NEEDS_LAWYER"
      ? {
        claims: execution.claims,
        evidence: execution.passages,
        ...(execution.status === "NEEDS_LAWYER" ? { reviewer_task_id: execution.reviewId } : {}),
      }
      : null,
    trace,
  });
  if (!finalized.ok) return void sendServiceFailure(res, finalized);

  const publicLeadCount = execution.passages.filter((passage) => passage.sourceId === "in.public_web").length;
  const legislationPassageCount = execution.passages.filter((passage) => passage.sourceId === "in.central_corporate_law").length;
  const detail = documentContextMissing
    ? "Document review is not connected to authorized file contents yet. No files were read and no model call was made."
    : execution.blockedReason === "NO_ELIGIBLE_SOURCE"
      ? "No approved Indian legal source is connected for this request. No model call was made; this is not a finding about the law."
      : execution.blockedReason === "NO_MATCHING_EVIDENCE"
        ? parsed.data.source_ids?.includes("in.public_web") && parsed.data.source_ids.includes("in.central_corporate_law")
          ? "Neither public web nor the connected legislation corpus returned matching evidence. Try a more specific query. No model call was made."
          : parsed.data.source_ids?.includes("in.public_web")
            ? "Public web returned no matching research leads. Try a more specific query. No model call was made."
            : parsed.data.source_ids?.includes("in.central_corporate_law")
              ? "The connected legislation corpus returned no matching passages. Try an Act title, section number, or more specific legal terms. No model call was made."
              : "No matching evidence was returned by the selected sources. No model call was made."
      : execution.blockedReason === "MODEL_ROUTE_NOT_APPROVED" && execution.passages.length > 0
          ? publicLeadCount
            ? `Found ${[
                `${publicLeadCount} public web research lead${publicLeadCount === 1 ? "" : "s"}`,
                ...(legislationPassageCount ? [`${legislationPassageCount} relevant legislative passage${legislationPassageCount === 1 ? "" : "s"}`] : []),
              ].join(" and ")}. No legal answer was generated because an approved Hyderabad model route is not configured. Verify public web leads against official sources before relying on them.`
            : `Found ${legislationPassageCount} relevant legislative passage${legislationPassageCount === 1 ? "" : "s"}. Answer generation is unavailable until an approved Hyderabad model route is configured; review the source text and official links below.`
      : execution.status === "NEEDS_LAWYER"
        ? "A draft answer is saved for lawyer review. It is not a verified legal answer."
        : "This workflow stopped safely before producing an answer. No legal conclusion was generated.";
  return void res.status(201).json({ run: finalized.data, replay: false, detail });
}));

legalResearchRouter.get("/chats/:chatId/runs", requireAuth, asyncRoute(async (req, res) => {
  const chatId = z.string().uuid().safeParse(req.params.chatId);
  if (!chatId.success) return void res.status(400).json({ code: "invalid_chat_id" });
  const before = decodeLegalResearchRunCursor(req.query.before);
  if (before === false) return void res.status(400).json({ code: "invalid_legal_research_cursor" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });
  const userEmail = typeof res.locals.userEmail === "string" ? res.locals.userEmail : undefined;
  const db = createServerSupabase();
  const access = await getAccessibleChat(db, { chatId: chatId.data, userId, userEmail });
  if (!access.ok) return void res.status(404).json({ code: "chat_not_found" });
  const listed = await listLegalResearchRuns(db, { chatId: access.chat.id, userId, limit: 101, ...(before ? { before } : {}) });
  if (!listed.ok) return void sendServiceFailure(res, listed);
  const hasMore = listed.data.length > 100;
  const runs = hasMore ? listed.data.slice(0, 100) : listed.data;
  res.setHeader("Cache-Control", "private, no-store");
  return void res.json({
    runs,
    next_cursor: hasMore ? encodeLegalResearchRunCursor(runs[runs.length - 1]!) : null,
  });
}));

legalResearchRouter.get("/runs/:runId", requireAuth, asyncRoute(async (req, res) => {
  const runId = z.string().uuid().safeParse(req.params.runId);
  if (!runId.success) return void res.status(400).json({ code: "invalid_legal_research_run_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });
  const db = createServerSupabase();
  const loaded = await getLegalResearchRun(db, { userId, runId: runId.data });
  if (!loaded.ok) return void sendServiceFailure(res, loaded);
  const userEmail = typeof res.locals.userEmail === "string" ? res.locals.userEmail : undefined;
  const access = await getAccessibleChat(db, { chatId: loaded.data.chat_id, userId, userEmail });
  if (!access.ok) return void res.status(404).json({ code: "legal_research_run_not_found" });
  res.setHeader("Cache-Control", "private, no-store");
  return void res.json({ run: loaded.data });
}));

// Native preflight boundary for the future Ask path. It binds the plan to the
// authenticated user and a writable chat. No client-supplied actor,
// org, matter, or source grant is accepted. Until source grants and retrieval
// are installed, this safely returns a blocked plan rather than calling a
// model or the temporary remote connector.
legalResearchRouter.post("/plan", requireAuth, asyncRoute(async (req, res) => {
  const parsed = planRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return void res.status(400).json({ code: "invalid_legal_research_plan" });
  }

  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const userEmail = typeof res.locals.userEmail === "string"
    ? res.locals.userEmail
    : undefined;
  const access = await getAccessibleChat(createServerSupabase(), {
    chatId: parsed.data.chat_id,
    userId,
    userEmail,
  });
  if (!access.ok) {
    return void res.status(404).json({ code: "chat_not_found" });
  }
  if (!access.isCreator && !can(access.projectRole, "content.edit")) {
    return void res.status(403).json({ code: "chat_read_only" });
  }

  const classification = classifyLegalTask({
    question: parsed.data.question ?? "",
    ...(parsed.data.task ? { selectedTask: parsed.data.task } : {}),
  });
  if (classification.status === "NEEDS_CLARIFICATION") {
    res.setHeader("Cache-Control", "private, no-store");
    return void res.json({
      chat_id: access.chat.id,
      classification,
      orchestration: null,
      plan: null,
    });
  }

  const organizationId = typeof access.chat.org_id === "string"
    ? access.chat.org_id
    : null;
  const publicWebAccount = await resolvePublicWebAccount({ userId, organizationId, db: createServerSupabase() });
  const sources = sourcesForPublicWeb(listLegalSources(), !!publicWebAccount, publicWebCacheApprovalIsConfigured());
  const plan = buildResearchPlan({
    userId,
    organizationId,
    hasOrganizationAccess: organizationId ? true : undefined,
    matterId: null,
    hasMatterAccess: false,
    task: classification.task,
    requestedSourceIds: parsed.data.source_ids,
    publicWebConsent: parsed.data.public_web_consent,
    // Source rights and availability come from the server-owned catalog.
    authorizedSourceIds: authorizedLegalSourceIds(sources),
    sources,
    persistEvidenceText: false,
  });

  res.setHeader("Cache-Control", "private, no-store");
  res.json({
    chat_id: access.chat.id,
    classification,
    orchestration: buildLegalOrchestrationPlan(classification.task),
    plan,
  });
}));
