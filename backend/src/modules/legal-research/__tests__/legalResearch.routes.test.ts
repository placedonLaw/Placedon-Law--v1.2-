import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticated: true,
  userId: "signed-in-user",
  userEmail: "signed-in@example.test",
  getAccessibleChat: vi.fn(),
  can: vi.fn(),
  buildResearchPlan: vi.fn(),
  createLegalResearchGenerator: vi.fn(() => vi.fn()),
  resolveLegalResearchModelRoute: vi.fn(() => ({ approved: false, region: null, modelId: null })),
  listLegalSources: vi.fn(),
  retrieveIndianCorporateLaw: vi.fn(async (): Promise<unknown[]> => []),
  buildLegalOrchestrationPlan: vi.fn((task: string) => ({
    version: 1,
    task,
    steps: [],
    requiresHumanReview: true,
    modelMayRun: false,
  })),
  executeLegalWorkflow: vi.fn(async ({ plan, researchPlan, documentContextAvailable }: {
    plan: { task: string };
    researchPlan: { status: string; reason?: string } | null;
    documentContextAvailable: boolean;
  }) => {
    const reason = plan.task === "document_review" && !documentContextAvailable
      ? "DOCUMENT_CONTEXT_REQUIRED"
      : researchPlan?.status === "BLOCKED" ? researchPlan.reason ?? "NO_ELIGIBLE_SOURCE" : "MODEL_ADAPTER_NOT_CONFIGURED";
    return {
      status: "BLOCKED",
      blockedReason: reason,
      claims: [] as unknown[],
      passages: [] as unknown[],
      trace: [{ step: "workflow_preflight", status: "BLOCKED", reason }],
      modelCallMade: false,
    };
  }),
  classifyLegalTask: vi.fn(({ question, selectedTask }: { question: string; selectedTask?: string }) =>
    selectedTask
      ? { status: "CLASSIFIED", task: selectedTask, method: "USER_SELECTED" }
      : question.toLowerCase().includes("companies act")
        ? { status: "CLASSIFIED", task: "held_law", method: "RULE_BASED" }
        : { status: "NEEDS_CLARIFICATION", candidates: [] },
  ),
  requiresHistoricalLawSnapshot: vi.fn((question: string) => /\b(?:as of|as at|stood on|on)\s+(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]+\s+\d{4})\b/i.test(question)),
  createLegalResearchRun: vi.fn(),
  expireStaleLegalResearchRun: vi.fn(async () => ({ ok: true, data: null })),
  finalizeLegalResearchRun: vi.fn(async (_db: unknown, input: Record<string, unknown>) => ({
    ok: true,
    data: {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      chat_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      user_id: "signed-in-user",
      status: input.status,
      blocked_reason: input.blockedReason,
      result: input.result,
      trace: input.trace,
    },
  })),
  renewLegalResearchRunLease: vi.fn(async () => ({ ok: true, data: true })),
  getLegalResearchRun: vi.fn(async () => ({
    ok: true,
    data: {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      chat_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      user_id: "signed-in-user",
      status: "RUNNING",
      result: null,
      trace: [],
    },
  })),
  listLegalResearchRuns: vi.fn(),
}));

vi.mock("../../../lib/supabase", () => ({
  createServerSupabase: vi.fn(() => ({ database: "server" })),
}));
vi.mock("../../chat/chat.service", () => ({
  getAccessibleChat: mocks.getAccessibleChat,
}));
vi.mock("../../../lib/permissions", () => ({ can: mocks.can }));
vi.mock("../legalResearch.service", () => ({
  buildResearchPlan: mocks.buildResearchPlan,
  createLegalResearchGenerator: mocks.createLegalResearchGenerator,
  resolveLegalResearchModelRoute: mocks.resolveLegalResearchModelRoute,
  listLegalSources: mocks.listLegalSources,
  retrieveIndianCorporateLaw: mocks.retrieveIndianCorporateLaw,
  renewLegalResearchRunLease: mocks.renewLegalResearchRunLease,
  buildLegalOrchestrationPlan: mocks.buildLegalOrchestrationPlan,
  executeLegalWorkflow: mocks.executeLegalWorkflow,
  classifyLegalTask: mocks.classifyLegalTask,
  requiresHistoricalLawSnapshot: mocks.requiresHistoricalLawSnapshot,
  createLegalResearchRun: mocks.createLegalResearchRun,
  expireStaleLegalResearchRun: mocks.expireStaleLegalResearchRun,
  finalizeLegalResearchRun: mocks.finalizeLegalResearchRun,
  getLegalResearchRun: mocks.getLegalResearchRun,
  listLegalResearchRuns: mocks.listLegalResearchRuns,
}));
vi.mock("../legalResearch.publicWeb", () => ({
  resolvePublicWebAccount: vi.fn(async () => null),
}));
vi.mock("../../../middleware/auth", () => ({
  requireAuth: (
    _req: unknown,
    res: { locals: Record<string, unknown>; status: (status: number) => { json: (body: unknown) => void } },
    next: () => void,
  ) => {
    if (!mocks.authenticated) {
      res.status(401).json({ code: "unauthorized" });
      return;
    }
    res.locals.userId = mocks.userId;
    res.locals.userEmail = mocks.userEmail;
    next();
  },
}));

import { legalResearchRouter } from "../legalResearch.routes";

const app = express();
app.use(express.json());
app.use("/legal-research", legalResearchRouter);

const chat = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  org_id: "org-1",
  project_id: "project-1",
};

describe("GET /legal-research/sources", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.listLegalSources.mockReturnValue([{
      id: "in.central_corporate_law",
      availability: "AVAILABLE",
      rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED" },
    }]);
  });

  it("reports source availability without implying research can run", async () => {
    const response = await request(app).get("/legal-research/sources").expect(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toMatchObject({
      research_ready: false,
      sources: [{ id: "in.central_corporate_law", availability: "AVAILABLE" }],
    });
  });

  it("lists the attributed central-legislation corpus as usable evidence while keeping answer generation gated", async () => {
    mocks.listLegalSources.mockReturnValue([{
      id: "in.central_corporate_law",
      name: "Indian corporate & commercial legislation",
      summary: "5 Acts · 2,240 sections · Open India Law",
      officialPortalUrl: "https://indiacode.gov.in/",
      tier: "HELD",
      availability: "AVAILABLE",
      rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
      tasks: ["held_law", "public_research"],
      defaultFor: ["held_law", "public_research"],
    }]);
    const response = await request(app).get("/legal-research/sources").expect(200);
    expect(response.body.research_ready).toBe(false);
    expect(response.body.harness).toMatchObject({
      default_route: "placedon_harness",
      answer_generation: false,
      blockers: ["APPROVED_MODEL_ROUTE_NOT_CONFIGURED"],
    });
    expect(response.body.sources[0]).toMatchObject({
      id: "in.central_corporate_law",
      name: "Indian corporate & commercial legislation",
      summary: "5 Acts · 2,240 sections · Open India Law",
      officialPortalUrl: "https://indiacode.gov.in/",
      availability: "AVAILABLE",
    });
  });

  it("keeps Public Web disconnected regardless of the user's research consent", async () => {
    mocks.listLegalSources.mockReturnValue([{
      id: "in.public_web",
      name: "Public web",
      summary: "Not connected · no search provider is approved for legal use, evidence retention, and India-only query handling",
      tier: "PUBLIC",
      availability: "NOT_CONNECTED",
      rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" },
      tasks: ["public_research"],
      defaultFor: [],
      requiresPublicConsent: true,
    }]);
    const response = await request(app).get("/legal-research/sources").expect(200);
    expect(response.body.sources[0]).toMatchObject({ id: "in.public_web", availability: "NOT_CONNECTED" });
    expect(response.body.research_ready).toBe(false);
  });
});

describe("POST /legal-research/plan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.userId = "signed-in-user";
    mocks.userEmail = "signed-in@example.test";
    mocks.getAccessibleChat.mockResolvedValue({
      ok: true,
      chat,
      isCreator: true,
      projectRole: "owner",
    });
    mocks.can.mockReturnValue(true);
    mocks.listLegalSources.mockReturnValue([]);
    mocks.buildResearchPlan.mockReturnValue({
      status: "BLOCKED",
      reason: "NO_ELIGIBLE_SOURCE",
      sourceIds: [],
      modelMayRun: false,
    });
  });

  it("requires the single signed-in Placedon identity", async () => {
    mocks.authenticated = false;
    await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      task: "held_law",
    }).expect(401);
    expect(mocks.getAccessibleChat).not.toHaveBeenCalled();
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
  });

  it("does not plan against a chat the authenticated user cannot access", async () => {
    mocks.getAccessibleChat.mockResolvedValueOnce({ ok: false });
    await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      task: "held_law",
    }).expect(404);
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
  });

  it("requires write access to the chat before preparing legal work", async () => {
    mocks.getAccessibleChat.mockResolvedValueOnce({
      ok: true,
      chat,
      isCreator: false,
      projectRole: "viewer",
    });
    mocks.can.mockReturnValueOnce(false);
    await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      task: "held_law",
    }).expect(403);
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
  });

  it("derives actor and organization from server auth and chat access, never request fields", async () => {
    const response = await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      task: "held_law",
      source_ids: ["in.companies_act_2013"],
      user_id: "attacker-user",
      organization_id: "attacker-org",
    }).expect(400);
    expect(response.body.code).toBe("invalid_legal_research_plan");
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
  });

  it("binds valid plans to the authenticated actor and fails closed on ungranted sources", async () => {
    const response = await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      task: "held_law",
      source_ids: ["in.companies_act_2013"],
    }).expect(200);

    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(mocks.getAccessibleChat).toHaveBeenCalledWith(
      expect.any(Object),
      {
        chatId: chat.id,
        userId: "signed-in-user",
        userEmail: "signed-in@example.test",
      },
    );
    expect(mocks.buildResearchPlan).toHaveBeenCalledWith(expect.objectContaining({
      userId: "signed-in-user",
      organizationId: "org-1",
      hasOrganizationAccess: true,
      authorizedSourceIds: [],
      requestedSourceIds: ["in.companies_act_2013"],
      persistEvidenceText: false,
    }));
    expect(response.body.plan).toMatchObject({
      status: "BLOCKED",
      reason: "NO_ELIGIBLE_SOURCE",
      modelMayRun: false,
    });
    expect(response.body.orchestration).toMatchObject({
      version: 1,
      task: "held_law",
      requiresHumanReview: true,
      modelMayRun: false,
    });
  });

  it("classifies a clear question and returns a non-executable workflow plan", async () => {
    const response = await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      question: "What does the Companies Act say about board quorum?",
    }).expect(200);

    expect(mocks.classifyLegalTask).toHaveBeenCalledWith({
      question: "What does the Companies Act say about board quorum?",
    });
    expect(response.body.classification).toEqual({
      status: "CLASSIFIED", task: "held_law", method: "RULE_BASED",
    });
    expect(response.body.orchestration.modelMayRun).toBe(false);
  });

  it("returns the Deep Research mode and original question in its bounded plan", async () => {
    await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      task: "held_law",
      mode: "deep_research",
      question: "What does section 135 cover?",
    }).expect(200);
    expect(mocks.buildLegalOrchestrationPlan).toHaveBeenCalledWith(
      "held_law", "DEEP_RESEARCH", "What does section 135 cover?",
    );
  });

  it("asks for clarification rather than planning an ambiguous question", async () => {
    const response = await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
      question: "Can you help with this?",
    }).expect(200);

    expect(response.body).toMatchObject({
      classification: { status: "NEEDS_CLARIFICATION" },
      orchestration: null,
      plan: null,
    });
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
  });

  it("requires either a selected task or question", async () => {
    const response = await request(app).post("/legal-research/plan").send({
      chat_id: chat.id,
    }).expect(400);
    expect(response.body.code).toBe("invalid_legal_research_plan");
  });
});

describe("native legal research runs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.userId = "signed-in-user";
    mocks.userEmail = "signed-in@example.test";
    mocks.getAccessibleChat.mockResolvedValue({ ok: true, chat, isCreator: true, projectRole: "owner" });
    mocks.can.mockReturnValue(true);
    mocks.listLegalSources.mockReturnValue([]);
    mocks.classifyLegalTask.mockImplementation(({ question, selectedTask }: { question: string; selectedTask?: string }) =>
      selectedTask
        ? { status: "CLASSIFIED", task: selectedTask, method: "USER_SELECTED" }
        : question.toLowerCase().includes("companies act")
          ? { status: "CLASSIFIED", task: "held_law", method: "RULE_BASED" }
          : { status: "NEEDS_CLARIFICATION", candidates: [] },
    );
    mocks.requiresHistoricalLawSnapshot.mockImplementation((question: string) => /\b(?:as of|as at|stood on|on)\s+(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]+\s+\d{4})\b/i.test(question));
    mocks.buildLegalOrchestrationPlan.mockImplementation((task: string) => ({
      version: 1, task, steps: [], requiresHumanReview: true, modelMayRun: false,
    }));
    mocks.buildResearchPlan.mockReturnValue({
      status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [], modelMayRun: false,
    });
    mocks.createLegalResearchRun.mockImplementation(async (_db, input) => ({
      ok: true,
      data: {
        replay: false,
        run: {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          chat_id: chat.id,
          user_id: "signed-in-user",
          organization_id: "org-1",
          project_id: "project-1",
          request_id: input.requestId,
          question: input.question,
          task: input.task,
          classification: input.classification,
          requested_source_ids: input.sourceIds,
          public_web_consent: input.publicWebConsent,
          status: input.status,
          blocked_reason: input.blockedReason,
          orchestration: input.orchestration,
          result: null,
          trace: input.trace,
          created_at: "2026-11-30T00:00:00.000Z",
          updated_at: "2026-11-30T00:00:00.000Z",
        },
        executionToken: input.executionToken,
      },
    }));
  });

  it("saves a native blocked run without authorizing generation when sources are unavailable", async () => {
    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      question: "What does the Companies Act say about board quorum?",
      source_ids: ["in.companies_act_2013"],
      public_web_consent: false,
      user_id: "attacker-user",
      organization_id: "attacker-org",
    }).expect(400);
    expect(response.body.code).toBe("invalid_legal_research_run");
    expect(mocks.createLegalResearchRun).not.toHaveBeenCalled();

    const created = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      question: "What does the Companies Act say about board quorum?",
      source_ids: ["in.companies_act_2013"],
    }).expect(201);
    expect(created.headers["cache-control"]).toBe("private, no-store");
    expect(mocks.createLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      chatId: chat.id,
      userId: "signed-in-user",
      organizationId: "org-1",
      projectId: "project-1",
      status: "RUNNING",
      blockedReason: null,
      task: "held_law",
      trace: [{ step: "task_classification", status: "COMPLETED", method: "RULE_BASED" }],
    }));
    expect(mocks.finalizeLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      userId: "signed-in-user",
      status: "BLOCKED",
      blockedReason: "NO_ELIGIBLE_SOURCE",
      trace: expect.arrayContaining([
        expect.objectContaining({ step: "model_generation", status: "NOT_RUN" }),
      ]),
    }));
    expect(created.body.run).toMatchObject({
      status: "BLOCKED",
      blocked_reason: "NO_ELIGIBLE_SOURCE",
    });
  });

  it("persists a Deep Research orchestration mode instead of collapsing the request into Ask", async () => {
    await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      question: "What does section 135 cover?",
      task: "held_law",
      mode: "deep_research",
      source_ids: ["in.companies_act_2013"],
    }).expect(201);
    expect(mocks.buildLegalOrchestrationPlan).toHaveBeenCalledWith(
      "held_law", "DEEP_RESEARCH", "What does section 135 cover?",
    );
    expect(mocks.createLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      orchestration: expect.objectContaining({ task: "held_law" }),
    }));
  });

  it("keeps public web unconnected even when a user consents to a query", async () => {
    mocks.listLegalSources.mockReturnValue([{
      id: "in.public_web",
      name: "Public web",
      tier: "PUBLIC",
      availability: "NOT_CONNECTED",
      rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" },
      tasks: ["public_research"],
      defaultFor: [],
      summary: "Provider terms and India-region handling are not approved",
    }]);
    mocks.buildResearchPlan.mockReturnValue({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [], modelMayRun: false });

    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      question: "public question",
      task: "public_research",
      source_ids: ["in.public_web"],
      public_web_consent: true,
    }).expect(201);

    expect(response.body.run).toMatchObject({ status: "BLOCKED", blocked_reason: "NO_ELIGIBLE_SOURCE" });
  });

  it("retrieves and saves attributed statutory passages while refusing model generation outside Hyderabad", async () => {
    const source = {
      id: "in.central_corporate_law",
      name: "Indian central corporate legislation · Open India Law",
      tier: "HELD",
      availability: "AVAILABLE",
      rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
      tasks: ["held_law", "public_research"],
      defaultFor: ["held_law", "public_research"],
    };
    const evidence = [{
      id: "IND_central_2114_s135",
      sourceId: source.id,
      sourceVersion: "open-india-law-central-corporate-2026.08.1",
      text: "Every company having net worth or turnover or net profit meeting the thresholds shall constitute a Corporate Social Responsibility Committee.",
      authorizedForRequest: true,
      title: "The Companies Act, 2013",
      chapter: "XI",
      sectionNumber: "135",
      sectionTitle: "Corporate Social Responsibility",
      sourceUrl: "https://www.indiacode.nic.in/handle/123456789/2114?view_type=browse",
      publisher: "Legislative Department, Ministry of Law and Justice (India Code)",
      actStatus: "in_force",
      year: 2013,
    }];
    mocks.listLegalSources.mockReturnValue([source]);
    mocks.buildResearchPlan.mockReturnValue({
      status: "READY_TO_RETRIEVE", sourceIds: [source.id], persistEvidenceText: true, modelMayRun: false,
    });
    mocks.retrieveIndianCorporateLaw.mockResolvedValueOnce(evidence);
    mocks.executeLegalWorkflow.mockImplementationOnce(async (input) => {
      const runEvidenceStep = (input as unknown as {
        adapters: { runEvidenceStep: (args: { question: string; task: "held_law"; sourceIds: string[] }) => Promise<{ status: string; passages?: unknown[]; reason?: string }> };
      }).adapters.runEvidenceStep;
      const retrieval = await runEvidenceStep({
        question: "Companies Act section 135 corporate social responsibility",
        task: "held_law",
        sourceIds: [source.id],
      });
      return {
        status: "BLOCKED",
        blockedReason: "MODEL_ROUTE_NOT_APPROVED",
        claims: [],
        passages: retrieval.passages ?? [],
        trace: [{ step: "retrieve_held_law", status: "COMPLETED", reason: "" }],
        modelCallMade: false,
      };
    });

    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "45454545-4545-4545-8545-454545454545",
      question: "Companies Act section 135 corporate social responsibility",
    }).expect(201);

    expect(mocks.retrieveIndianCorporateLaw).toHaveBeenCalledWith(expect.objectContaining({
      task: "held_law",
      sourceIds: [source.id],
      limit: 6,
    }));
    expect(mocks.finalizeLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      status: "BLOCKED",
      blockedReason: "MODEL_ROUTE_NOT_APPROVED",
      result: expect.objectContaining({ claims: [], evidence }),
    }));
    expect(response.body.detail).toMatch(/Retrieved 1 legislative passage from Indian legislation/);
    expect(JSON.stringify(response.body)).not.toMatch(/legal conclusion/i);
  });

  it("saves a historical-law request as blocked even when the user selected a different task", async () => {
    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "56565656-5656-4565-8565-565656565656",
      question: "What did the Companies Act require as of 1 April 2020?",
      task: "drafting",
    }).expect(201);

    expect(mocks.createLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      status: "BLOCKED",
      blockedReason: "HISTORICAL_LAW_VERSION_NOT_AVAILABLE",
      task: "drafting",
      executionToken: null,
      trace: expect.arrayContaining([
        expect.objectContaining({ step: "historical_version_check", status: "BLOCKED" }),
      ]),
    }));
    expect(response.body.detail).toMatch(/historical.*version|amendment.*timeline/i);
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
    expect(mocks.retrieveIndianCorporateLaw).not.toHaveBeenCalled();
    expect(mocks.executeLegalWorkflow).not.toHaveBeenCalled();
  });

  it("preserves the historical-law limitation when an identical request is replayed", async () => {
    mocks.createLegalResearchRun.mockResolvedValueOnce({
      ok: true,
      data: {
        replay: true,
        executionToken: null,
        run: {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          chat_id: chat.id,
          user_id: "signed-in-user",
          status: "BLOCKED",
          blocked_reason: "HISTORICAL_LAW_VERSION_NOT_AVAILABLE",
          result: null,
          trace: [],
        },
      },
    });

    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "57575757-5757-4575-8575-575757575757",
      question: "What did the Companies Act require as of 1 April 2020?",
    }).expect(200);

    expect(response.body.detail).toMatch(/no amendment or commencement timeline/i);
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
    expect(mocks.retrieveIndianCorporateLaw).not.toHaveBeenCalled();
    expect(mocks.executeLegalWorkflow).not.toHaveBeenCalled();
  });

  it("returns a reserved in-progress retry without running the workflow twice", async () => {
    mocks.createLegalResearchRun.mockResolvedValueOnce({
      ok: true,
      data: {
        replay: true,
        executionToken: "private-execution-token",
        run: {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          chat_id: chat.id,
          user_id: "signed-in-user",
          status: "RUNNING",
          result: null,
          trace: [{ step: "task_classification", status: "COMPLETED" }],
        },
      },
    });
    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "12121212-1212-4121-8121-121212121212",
      question: "What does section 173 of the Companies Act say?",
    }).expect(202);

    expect(response.body).toMatchObject({ replay: true, run: { status: "RUNNING" } });
    expect(response.text).not.toContain("private-execution-token");
    expect(response.body.run).not.toHaveProperty("execution_token");
    expect(response.body.run).not.toHaveProperty("request_hash");
    expect(mocks.executeLegalWorkflow).not.toHaveBeenCalled();
    expect(mocks.finalizeLegalResearchRun).not.toHaveBeenCalled();
    expect(mocks.expireStaleLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      userId: "signed-in-user",
      runId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    }));
  });

  it("saves ambiguous tasks as clarification requests without a workflow or model plan", async () => {
    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      question: "Can you help with this?",
    }).expect(201);
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
    expect(mocks.createLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      task: null,
      status: "NEEDS_CLARIFICATION",
      blockedReason: "TASK_CLARIFICATION_REQUIRED",
      orchestration: null,
    }));
    expect(mocks.finalizeLegalResearchRun).not.toHaveBeenCalled();
    expect(response.body.run.status).toBe("NEEDS_CLARIFICATION");
  });

  it("blocks document review until authorized file context is wired", async () => {
    const response = await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "99999999-9999-4999-8999-999999999999",
      question: "Review this agreement",
      task: "document_review",
    }).expect(201);

    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
    expect(mocks.createLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      task: "document_review",
      status: "RUNNING",
      blockedReason: null,
    }));
    expect(mocks.finalizeLegalResearchRun).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      status: "BLOCKED",
      blockedReason: "DOCUMENT_CONTEXT_REQUIRED",
      trace: expect.arrayContaining([
        expect.objectContaining({ step: "workflow_preflight", status: "BLOCKED", reason: "DOCUMENT_CONTEXT_REQUIRED" }),
        expect.objectContaining({ step: "model_generation", status: "NOT_RUN" }),
      ]),
    }));
    expect(response.body.detail).toContain("No files were read");
  });

  it("requires chat edit access to create a run", async () => {
    mocks.getAccessibleChat.mockResolvedValueOnce({ ok: true, chat, isCreator: false, projectRole: "viewer" });
    mocks.can.mockReturnValueOnce(false);
    await request(app).post("/legal-research/runs").send({
      chat_id: chat.id,
      request_id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      question: "What does section 173 of the Companies Act say?",
    }).expect(403);
    expect(mocks.createLegalResearchRun).not.toHaveBeenCalled();
  });

  it("lists only the authenticated user's runs in a shared chat", async () => {
    mocks.getAccessibleChat.mockResolvedValueOnce({ ok: true, chat, isCreator: false, projectRole: "viewer" });
    mocks.listLegalResearchRuns.mockResolvedValueOnce({ ok: true, data: [] });

    await request(app).get(`/legal-research/chats/${chat.id}/runs`).expect(200);

    expect(mocks.listLegalResearchRuns).toHaveBeenCalledWith(expect.any(Object), {
      chatId: chat.id,
      userId: "signed-in-user",
      limit: 101,
    });
  });

  it("returns an opaque cursor for the next actor-scoped history page", async () => {
    const oldest = {
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      created_at: "2026-11-30T00:00:00.000Z",
    };
    mocks.listLegalResearchRuns.mockResolvedValueOnce({
      ok: true,
      data: Array.from({ length: 101 }, (_, index) => ({
        ...oldest,
        id: index === 99 ? oldest.id : "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      })),
    }).mockResolvedValueOnce({ ok: true, data: [] });

    const firstPage = await request(app).get(`/legal-research/chats/${chat.id}/runs`).expect(200);
    expect(firstPage.body.runs).toHaveLength(100);
    expect(firstPage.body.next_cursor).toBe(Buffer.from(JSON.stringify({
      created_at: oldest.created_at,
      id: oldest.id,
    })).toString("base64url"));

    await request(app).get(`/legal-research/chats/${chat.id}/runs`)
      .query({ before: firstPage.body.next_cursor }).expect(200);
    expect(mocks.listLegalResearchRuns).toHaveBeenLastCalledWith(expect.any(Object), {
      chatId: chat.id,
      userId: "signed-in-user",
      limit: 101,
      before: { createdAt: oldest.created_at, id: oldest.id },
    });
  });

  it("rejects malformed legal history cursors", async () => {
    await request(app).get(`/legal-research/chats/${chat.id}/runs`).query({ before: "not-a-cursor" }).expect(400);
    expect(mocks.listLegalResearchRuns).not.toHaveBeenCalled();
  });

  it("accepts valid offset-aware timestamps in history cursors", async () => {
    mocks.listLegalResearchRuns.mockResolvedValueOnce({ ok: true, data: [] });
    const before = { created_at: "2026-11-30T05:30:00+05:30", id: "ffffffff-ffff-4fff-8fff-ffffffffffff" };
    const cursor = Buffer.from(JSON.stringify(before)).toString("base64url");

    await request(app).get(`/legal-research/chats/${chat.id}/runs`).query({ before: cursor }).expect(200);

    expect(mocks.listLegalResearchRuns).toHaveBeenCalledWith(expect.any(Object), {
      chatId: chat.id,
      userId: "signed-in-user",
      limit: 101,
      before: { createdAt: before.created_at, id: before.id },
    });
  });
});
