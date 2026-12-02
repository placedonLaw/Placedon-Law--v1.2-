import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { createServerSupabase } from "../../lib/supabase";
import { can } from "../../lib/permissions";
import { getAccessibleChat } from "../chat/chat.service";
import { asyncRoute } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { buildResearchPlan, gateRetrievedEvidence, listLegalSources } from "./legalResearch.service";
import type { LegalSourceListing, UpstreamSourceGrant } from "./legalResearch.service";
import { listPlacedonSources, placedonIntegrationStatus, sendPlacedonConversation, reservePlacedonTurn, updatePlacedonTurn, loadPlacedonSession, createLegalEngine, createServiceSession, isServiceAuthConfigured } from "../placedon/placedon.service";
import { extractPassagesFromUpstream, upstreamSourcesToGrants } from "./legalResearch.adapter";
import { getDocument } from "../documents/documents.service";
import type { EngineSession } from "../../lib/legalEnginePort";

export const legalResearchRouter = Router();

async function resolveSourcesForUser(userId: string): Promise<LegalSourceListing[]> {
  let grants: UpstreamSourceGrant[] | undefined;
  if (placedonIntegrationStatus().configured) {
    try {
      const upstream = await listPlacedonSources(userId);
      if (upstream.configured) {
        grants = upstreamSourcesToGrants(upstream.sources);
      }
    } catch {
      // Upstream unavailable — unresolved catalog.
    }
  }
  return listLegalSources(grants);
}

const planRequestSchema = z.object({
  chat_id: z.string().uuid(),
  task: z.enum([
    "held_law",
    "case_discovery",
    "live_docket",
    "document_review",
    "drafting",
    "public_research",
  ]),
  source_ids: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  public_web_consent: z.boolean().optional(),
}).strict();

// Native source-picker contract. When the Placedon upstream is configured and
// the user has an active session, source availability is resolved from the
// upstream connector. Otherwise entries remain NOT_CONNECTED.
legalResearchRouter.get("/sources", requireAuth, asyncRoute(async (_req, res) => {
  const userId = res.locals.userId;
  const sources = typeof userId === "string" && userId.trim()
    ? await resolveSourcesForUser(userId)
    : listLegalSources();
  const researchReady = sources.some((s) => s.availability === "AVAILABLE");
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ research_ready: researchReady, sources });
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

  const resolvedSources = await resolveSourcesForUser(userId);

  const organizationId = typeof access.chat.org_id === "string"
    ? access.chat.org_id
    : null;
  const plan = buildResearchPlan({
    userId,
    organizationId,
    hasOrganizationAccess: organizationId ? true : undefined,
    matterId: null,
    hasMatterAccess: false,
    task: parsed.data.task,
    requestedSourceIds: parsed.data.source_ids,
    publicWebConsent: parsed.data.public_web_consent,
    // Resolve upstream grants for this user's session so the plan sees real
    // availability. Source IDs from the request are matched against the
    // server-resolved catalog — never trusted directly.
    authorizedSourceIds: resolvedSources
      .filter((s) => s.availability === "AVAILABLE")
      .map((s) => s.id),
    sources: resolvedSources,
    persistEvidenceText: false,
  });

  res.setHeader("Cache-Control", "private, no-store");
  res.json({ chat_id: access.chat.id, plan });
}));

const askRequestSchema = z.object({
  chat_id: z.string().uuid(),
  text: z.string().trim().min(1).max(8_000),
  request_id: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
  task: z.enum([
    "held_law",
    "case_discovery",
    "live_docket",
    "document_review",
    "drafting",
    "public_research",
  ]).default("held_law"),
  source_ids: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  conversation_id: z.string().min(1).max(128).optional(),
  as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  public_web_consent: z.boolean().optional(),
}).strict();

const askLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (_req, res) => `user:${String(res.locals.userId ?? "unknown")}`,
  message: {
    code: "rate_limited",
    detail: "Too many research requests. Wait a while, then try again.",
  },
});

// Native Ask endpoint. Builds a research plan through the policy layer, then
// delegates retrieval to the Placedon upstream connector when the plan permits.
// The upstream proxy is an implementation detail — the client never calls it
// directly for research.
legalResearchRouter.post("/ask", requireAuth, askLimiter, asyncRoute(async (req, res) => {
  const parsed = askRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return void res.status(400).json({ code: "invalid_research_request" });
  }

  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const userEmail = typeof res.locals.userEmail === "string"
    ? res.locals.userEmail
    : undefined;
  const chatId = parsed.data.chat_id;
  const access = await getAccessibleChat(createServerSupabase(), {
    chatId,
    userId,
    userEmail,
  });
  if (!access.ok) {
    return void res.status(404).json({ code: "chat_not_found" });
  }
  if (!access.isCreator && !can(access.projectRole, "content.edit")) {
    return void res.status(403).json({ code: "chat_read_only" });
  }

  const resolvedSources = await resolveSourcesForUser(userId);
  const organizationId = typeof access.chat.org_id === "string"
    ? access.chat.org_id
    : null;

  const plan = buildResearchPlan({
    userId,
    organizationId,
    hasOrganizationAccess: organizationId ? true : undefined,
    matterId: null,
    hasMatterAccess: false,
    task: parsed.data.task,
    requestedSourceIds: parsed.data.source_ids,
    publicWebConsent: parsed.data.public_web_consent,
    authorizedSourceIds: resolvedSources
      .filter((s) => s.availability === "AVAILABLE")
      .map((s) => s.id),
    sources: resolvedSources,
    persistEvidenceText: false,
  });

  if (plan.status !== "READY_TO_RETRIEVE") {
    res.setHeader("Cache-Control", "private, no-store");
    return void res.status(422).json({
      code: "research_blocked",
      plan,
      detail: plan.status === "BLOCKED"
        ? `Research cannot proceed: ${plan.reason.toLowerCase().replace(/_/g, " ")}.`
        : "Research plan could not be built.",
    });
  }

  // Plan approved — reserve a turn and delegate to the upstream connector.
  const reservation = await reservePlacedonTurn(userId, chatId, parsed.data.request_id);
  if (!reservation.created) {
    res.setHeader("Cache-Control", "private, no-store");
    return void res.status(
      ["SENDING", "OUTCOME_UNKNOWN"].includes(reservation.turn.status) ? 202 : 200,
    ).json({ turn: reservation.turn, replay: true });
  }

  try {
    const requestId = typeof res.locals.requestId === "string"
      ? res.locals.requestId
      : undefined;
    const upstreamResult = await sendPlacedonConversation(
      userId,
      {
        text: parsed.data.text,
        requestId: parsed.data.request_id,
        ...(parsed.data.conversation_id ? { conversationId: parsed.data.conversation_id } : {}),
        ...(parsed.data.as_of ? { asOf: parsed.data.as_of } : {}),
        ...(plan.sourceIds.length > 0 ? { sources: plan.sourceIds } : {}),
      },
      process.env,
      fetch,
      requestId,
    );
    const isQueued = typeof upstreamResult.run_id === "string" && upstreamResult.run_id.length > 0;
    const passages = isQueued ? [] : extractPassagesFromUpstream(upstreamResult);
    const evidence = passages.length > 0 ? gateRetrievedEvidence(plan, passages) : null;
    const turnStatus = isQueued ? "QUEUED" as const
      : evidence?.status === "EVIDENCE_READY" ? "ANSWERED" as const
      : "UNANSWERED" as const;
    await updatePlacedonTurn(userId, chatId, parsed.data.request_id, {
      status: turnStatus,
      placedon_conversation_id: boundedId(upstreamResult.conversation_id),
      placedon_message_id: boundedId(upstreamResult.message_id),
      placedon_run_id: boundedId(upstreamResult.run_id),
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      turn: { ...reservation.turn, status: turnStatus },
      plan: { status: plan.status, sourceIds: plan.sourceIds },
      ...(evidence ? { evidence: { status: evidence.status, passageCount: evidence.passages.length, modelMayRun: evidence.modelMayRun } } : {}),
      result: upstreamResult,
    });
  } catch {
    try {
      await updatePlacedonTurn(userId, chatId, parsed.data.request_id, { status: "OUTCOME_UNKNOWN" });
    } catch {
      // Best-effort status update.
    }
    res.status(503).json({
      code: "research_unavailable",
      detail: "The research request could not be completed. No legal answer was returned. Try again later.",
    });
  }
}));

const reviewRequestSchema = z.object({
  document_id: z.string().uuid(),
  chat_id: z.string().uuid(),
  request_id: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
}).strict();

const reviewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (_req, res) => `user:${String(res.locals.userId ?? "unknown")}`,
  message: {
    code: "rate_limited",
    detail: "Too many review requests. Wait a while, then try again.",
  },
});

legalResearchRouter.post("/review", requireAuth, reviewLimiter, asyncRoute(async (req, res) => {
  const parsed = reviewRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return void res.status(400).json({ code: "invalid_review_request" });
  }

  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const userEmail = typeof res.locals.userEmail === "string"
    ? res.locals.userEmail
    : undefined;

  const db = createServerSupabase();

  const docAccess = await getDocument(parsed.data.document_id, userId, userEmail, db);
  if (!docAccess.ok) {
    const status = docAccess.kind === "forbidden" ? 403 : 404;
    return void res.status(status).json({ code: `document_${docAccess.kind}` });
  }

  const chatAccess = await getAccessibleChat(db, {
    chatId: parsed.data.chat_id,
    userId,
    userEmail,
  });
  if (!chatAccess.ok) {
    return void res.status(404).json({ code: "chat_not_found" });
  }
  if (!chatAccess.isCreator && !can(chatAccess.projectRole, "content.edit")) {
    return void res.status(403).json({ code: "chat_read_only" });
  }

  const eng = await requireEngine(userId, chatAccess.chat.org_id);
  if (!eng.ok) {
    return void res.status(422).json({
      code: eng.code,
      detail: "Connect to Placedon before requesting a document review.",
    });
  }
  const { session, engine } = eng;

  const reservation = await reservePlacedonTurn(userId, parsed.data.chat_id, parsed.data.request_id);
  if (!reservation.created) {
    res.setHeader("Cache-Control", "private, no-store");
    return void res.status(
      ["SENDING", "OUTCOME_UNKNOWN"].includes(reservation.turn.status) ? 202 : 200,
    ).json({ turn: reservation.turn, replay: true });
  }

  try {
    const result = await engine.reviewDocument(session, {
      documentId: parsed.data.document_id,
      task: "document_review",
    });

    const turnStatus = result.ok ? "ANSWERED" as const : "UNANSWERED" as const;
    await updatePlacedonTurn(userId, parsed.data.chat_id, parsed.data.request_id, {
      status: turnStatus,
      placedon_run_id: result.ok ? boundedId(result.data.runId) : null,
    });

    res.setHeader("Cache-Control", "private, no-store");
    if (!result.ok) {
      return void res.status(503).json({
        code: result.code,
        detail: result.message || "The document review could not be completed.",
      });
    }
    res.json({
      turn: { ...reservation.turn, status: turnStatus },
      result: result.data,
    });
  } catch (err: unknown) {
    try {
      await updatePlacedonTurn(userId, parsed.data.chat_id, parsed.data.request_id, { status: "OUTCOME_UNKNOWN" });
    } catch {
      // Best-effort status update.
    }

    if (err && typeof err === "object" && "engineResult" in err) {
      const engineErr = (err as { engineResult: { code: string; message: string } }).engineResult;
      return void res.status(501).json({
        code: engineErr.code,
        detail: engineErr.message,
      });
    }

    res.status(503).json({
      code: "review_unavailable",
      detail: "The document review could not be completed. Try again later.",
    });
  }
}));

const draftSlotSchema = z.object({
  key: z.string().min(1).max(200),
  label: z.string().min(1).max(400),
  value: z.string().max(50_000),
}).strict();

const draftRequestSchema = z.object({
  chat_id: z.string().uuid(),
  request_id: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
  template_id: z.string().min(1).max(200),
  slots: z.array(draftSlotSchema).max(50),
  matter_id: z.string().max(200).optional(),
}).strict();

const draftLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (_req, res) => `user:${String(res.locals.userId ?? "unknown")}`,
  message: {
    code: "rate_limited",
    detail: "Too many draft requests. Wait a while, then try again.",
  },
});

legalResearchRouter.post("/draft", requireAuth, draftLimiter, asyncRoute(async (req, res) => {
  const parsed = draftRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return void res.status(400).json({ code: "invalid_draft_request" });
  }

  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const userEmail = typeof res.locals.userEmail === "string"
    ? res.locals.userEmail
    : undefined;
  const chatAccess = await getAccessibleChat(createServerSupabase(), {
    chatId: parsed.data.chat_id,
    userId,
    userEmail,
  });
  if (!chatAccess.ok) {
    return void res.status(404).json({ code: "chat_not_found" });
  }
  if (!chatAccess.isCreator && !can(chatAccess.projectRole, "content.edit")) {
    return void res.status(403).json({ code: "chat_read_only" });
  }

  const eng = await requireEngine(userId, chatAccess.chat.org_id);
  if (!eng.ok) {
    return void res.status(422).json({
      code: eng.code,
      detail: "Connect to Placedon before creating a draft.",
    });
  }
  const { session, engine } = eng;

  const reservation = await reservePlacedonTurn(userId, parsed.data.chat_id, parsed.data.request_id);
  if (!reservation.created) {
    res.setHeader("Cache-Control", "private, no-store");
    return void res.status(
      ["SENDING", "OUTCOME_UNKNOWN"].includes(reservation.turn.status) ? 202 : 200,
    ).json({ turn: reservation.turn, replay: true });
  }

  try {
    const result = await engine.createDraft(session, {
      templateId: parsed.data.template_id,
      slots: parsed.data.slots,
      ...(parsed.data.matter_id ? { matterId: parsed.data.matter_id } : {}),
    });

    const turnStatus = result.ok ? "ANSWERED" as const : "UNANSWERED" as const;
    await updatePlacedonTurn(userId, parsed.data.chat_id, parsed.data.request_id, {
      status: turnStatus,
      placedon_run_id: result.ok ? boundedId(result.data.runId) : null,
    });

    res.setHeader("Cache-Control", "private, no-store");
    if (!result.ok) {
      return void res.status(503).json({
        code: result.code,
        detail: result.message || "The draft could not be created.",
      });
    }
    res.json({
      turn: { ...reservation.turn, status: turnStatus },
      result: result.data,
    });
  } catch (err: unknown) {
    try {
      await updatePlacedonTurn(userId, parsed.data.chat_id, parsed.data.request_id, { status: "OUTCOME_UNKNOWN" });
    } catch {
      // Best-effort status update.
    }

    if (err && typeof err === "object" && "engineResult" in err) {
      const engineErr = (err as { engineResult: { code: string; message: string } }).engineResult;
      return void res.status(501).json({
        code: engineErr.code,
        detail: engineErr.message,
      });
    }

    res.status(503).json({
      code: "draft_unavailable",
      detail: "The draft could not be created. Try again later.",
    });
  }
}));

async function requireEngine(userId: string, orgId?: string | null) {
  let session: EngineSession | null = null;
  if (isServiceAuthConfigured()) {
    session = createServiceSession(userId, orgId ?? undefined);
  } else {
    const legacy = await loadPlacedonSession(userId);
    if (legacy) session = legacy;
  }
  if (!session) return { ok: false as const, code: "placedon_not_connected" as const };
  return { ok: true as const, session, engine: createLegalEngine(process.env) };
}

function handleEngineError(err: unknown, res: { status: (s: number) => { json: (b: unknown) => void } }, fallbackCode: string) {
  if (err && typeof err === "object" && "engineResult" in err) {
    const engineErr = (err as { engineResult: { code: string; message: string } }).engineResult;
    res.status(501).json({ code: engineErr.code, detail: engineErr.message });
    return;
  }
  res.status(503).json({ code: fallbackCode, detail: "Request could not be completed. Try again later." });
}

legalResearchRouter.get("/company-profile", requireAuth, asyncRoute(async (_req, res) => {
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const eng = await requireEngine(userId);
  if (!eng.ok) {
    return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  }

  try {
    const result = await eng.engine.getCompanyProfile(eng.session);
    res.setHeader("Cache-Control", "private, no-store");
    if (!result.ok) {
      return void res.status(503).json({ code: result.code, detail: result.message });
    }
    res.json({ facts: result.data });
  } catch (err: unknown) {
    handleEngineError(err, res, "company_profile_unavailable");
  }
}));

const companyFactSchema = z.object({
  key: z.string().min(1).max(200),
  value: z.string().min(1).max(2000),
  source: z.string().min(1).max(400),
  confidence: z.number().min(0).max(1),
}).strict();

const setProfileSchema = z.object({
  facts: z.array(companyFactSchema).min(1).max(100),
}).strict();

legalResearchRouter.put("/company-profile", requireAuth, asyncRoute(async (req, res) => {
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const parsed = setProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    return void res.status(400).json({ code: "invalid_company_profile" });
  }

  const eng = await requireEngine(userId);
  if (!eng.ok) {
    return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  }

  try {
    const result = await eng.engine.setCompanyProfile(eng.session, parsed.data.facts);
    res.setHeader("Cache-Control", "private, no-store");
    if (!result.ok) {
      return void res.status(503).json({ code: result.code, detail: result.message });
    }
    res.json(result.data);
  } catch (err: unknown) {
    handleEngineError(err, res, "company_profile_update_unavailable");
  }
}));

const deadlinesQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
}).strict();

legalResearchRouter.get("/deadlines", requireAuth, asyncRoute(async (req, res) => {
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const parsed = deadlinesQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return void res.status(400).json({ code: "invalid_deadlines_query" });
  }

  const eng = await requireEngine(userId);
  if (!eng.ok) {
    return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  }

  try {
    const result = await eng.engine.getUpcomingDeadlines(eng.session, { days: parsed.data.days });
    res.setHeader("Cache-Control", "private, no-store");
    if (!result.ok) {
      return void res.status(503).json({ code: result.code, detail: result.message });
    }
    res.json({ deadlines: result.data });
  } catch (err: unknown) {
    handleEngineError(err, res, "deadlines_unavailable");
  }
}));

function boundedId(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : null;
}

// --- Document review verbs (Slice 4) ---

const contractReviewSchema = z.object({
  document_id: z.string().min(1).max(128),
  playbook_id: z.string().min(1).max(128).optional(),
}).strict();

legalResearchRouter.post("/review-contract", requireAuth, reviewLimiter, asyncRoute(async (req, res) => {
  const parsed = contractReviewSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_contract_review" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.reviewContract(eng.session, {
      documentId: parsed.data.document_id,
      playbookId: parsed.data.playbook_id,
    });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "contract_review_unavailable"); }
}));

legalResearchRouter.post("/redline", requireAuth, reviewLimiter, asyncRoute(async (req, res) => {
  const parsed = contractReviewSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_redline_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.redline(eng.session, {
      documentId: parsed.data.document_id,
      playbookId: parsed.data.playbook_id,
    });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "redline_unavailable"); }
}));

const documentIdSchema = z.object({
  document_id: z.string().min(1).max(128),
}).strict();

legalResearchRouter.post("/document/check", requireAuth, asyncRoute(async (req, res) => {
  const parsed = documentIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_document_check" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.checkDocument(eng.session, parsed.data.document_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "document_check_unavailable"); }
}));

legalResearchRouter.post("/document/verify", requireAuth, asyncRoute(async (req, res) => {
  const parsed = documentIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_document_verify" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.verifyDocument(eng.session, parsed.data.document_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "document_verify_unavailable"); }
}));

// --- Vault operations (Slice 4) ---

legalResearchRouter.post("/vault/status", requireAuth, asyncRoute(async (req, res) => {
  const parsed = documentIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_vault_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.getVaultDocStatus(eng.session, parsed.data.document_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "vault_status_unavailable"); }
}));

const vaultSearchSchema = z.object({
  query: z.string().min(1).max(2000),
  limit: z.number().int().min(1).max(100).optional(),
}).strict();

legalResearchRouter.post("/vault/search", requireAuth, asyncRoute(async (req, res) => {
  const parsed = vaultSearchSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_vault_search" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.findInVault(eng.session, parsed.data);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json({ results: result.data });
  } catch (err: unknown) { handleEngineError(err, res, "vault_search_unavailable"); }
}));

legalResearchRouter.post("/vault/summarize", requireAuth, asyncRoute(async (req, res) => {
  const parsed = documentIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_vault_summarize" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.summarizeVaultDoc(eng.session, parsed.data.document_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "vault_summarize_unavailable"); }
}));

const vaultResearchSchema = z.object({
  document_id: z.string().min(1).max(128),
  question: z.string().min(1).max(4000),
}).strict();

legalResearchRouter.post("/vault/research", requireAuth, asyncRoute(async (req, res) => {
  const parsed = vaultResearchSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_vault_research" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.researchFromVault(eng.session, {
      documentId: parsed.data.document_id,
      question: parsed.data.question,
    });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "vault_research_unavailable"); }
}));

// --- Citation lookup (Slice 5) ---

legalResearchRouter.get("/citation/:citationId", requireAuth, asyncRoute(async (req, res) => {
  const citationId = boundedId(req.params.citationId);
  if (!citationId) return void res.status(400).json({ code: "invalid_citation_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.getCitation(eng.session, citationId);
    res.setHeader("Cache-Control", "private, max-age=300");
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "citation_unavailable"); }
}));
