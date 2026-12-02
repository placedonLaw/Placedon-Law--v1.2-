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
  gateRetrievedEvidence: vi.fn(),
  listLegalSources: vi.fn(),
  placedonIntegrationStatus: vi.fn(),
  listPlacedonSources: vi.fn(),
  sendPlacedonConversation: vi.fn(),
  reservePlacedonTurn: vi.fn(),
  updatePlacedonTurn: vi.fn(),
  loadPlacedonSession: vi.fn(),
  createLegalEngine: vi.fn(),
  upstreamSourcesToGrants: vi.fn(),
  extractPassagesFromUpstream: vi.fn(),
  getDocument: vi.fn(),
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
  gateRetrievedEvidence: mocks.gateRetrievedEvidence,
  listLegalSources: mocks.listLegalSources,
}));
vi.mock("../../placedon/placedon.service", () => ({
  placedonIntegrationStatus: mocks.placedonIntegrationStatus,
  listPlacedonSources: mocks.listPlacedonSources,
  sendPlacedonConversation: mocks.sendPlacedonConversation,
  reservePlacedonTurn: mocks.reservePlacedonTurn,
  updatePlacedonTurn: mocks.updatePlacedonTurn,
  loadPlacedonSession: mocks.loadPlacedonSession,
  createLegalEngine: mocks.createLegalEngine,
  isServiceAuthConfigured: () => false,
  createServiceSession: vi.fn(),
  configureServiceAuth: vi.fn(),
}));
vi.mock("../../documents/documents.service", () => ({
  getDocument: mocks.getDocument,
}));
vi.mock("../legalResearch.adapter", () => ({
  upstreamSourcesToGrants: mocks.upstreamSourcesToGrants,
  extractPassagesFromUpstream: mocks.extractPassagesFromUpstream,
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
    mocks.placedonIntegrationStatus.mockReturnValue({ configured: false, mode: "not_configured" });
    mocks.listLegalSources.mockReturnValue([{ id: "in.companies_act_2013", availability: "NOT_CONNECTED" }]);
  });

  it("reports source availability without implying research can run", async () => {
    const response = await request(app).get("/legal-research/sources").expect(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.body).toMatchObject({
      research_ready: false,
      sources: [{ id: "in.companies_act_2013", availability: "NOT_CONNECTED" }],
    });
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
    mocks.placedonIntegrationStatus.mockReturnValue({ configured: false, mode: "not_configured" });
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
  });
});

describe("POST /legal-research/ask", () => {
  const validBody = {
    chat_id: chat.id,
    text: "What is Section 149 of the Companies Act 2013?",
    request_id: "req-test-00000001",
    task: "held_law",
  };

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
    mocks.placedonIntegrationStatus.mockReturnValue({ configured: false, mode: "not_configured" });
    mocks.listLegalSources.mockReturnValue([]);
    mocks.buildResearchPlan.mockReturnValue({
      status: "BLOCKED",
      reason: "NO_ELIGIBLE_SOURCE",
      sourceIds: [],
      modelMayRun: false,
    });
    mocks.extractPassagesFromUpstream.mockReturnValue([]);
  });

  it("rejects invalid request bodies", async () => {
    await request(app).post("/legal-research/ask").send({}).expect(400);
    expect(mocks.buildResearchPlan).not.toHaveBeenCalled();
  });

  it("returns 422 when plan is BLOCKED", async () => {
    const response = await request(app).post("/legal-research/ask").send(validBody).expect(422);
    expect(response.body.code).toBe("research_blocked");
    expect(response.body.plan.status).toBe("BLOCKED");
    expect(mocks.reservePlacedonTurn).not.toHaveBeenCalled();
  });

  it("delegates to upstream when plan is READY_TO_RETRIEVE", async () => {
    mocks.buildResearchPlan.mockReturnValue({
      status: "READY_TO_RETRIEVE",
      sourceIds: ["in.companies_act_2013"],
      modelMayRun: true,
    });
    mocks.reservePlacedonTurn.mockResolvedValue({
      created: true,
      turn: { id: "turn-1", chat_id: chat.id, user_id: "signed-in-user", request_id: validBody.request_id, status: "SENDING" },
    });
    mocks.sendPlacedonConversation.mockResolvedValue({
      conversation_id: "conv-1",
      message_id: "msg-1",
      run_id: "run-1",
    });
    mocks.updatePlacedonTurn.mockResolvedValue(undefined);

    const response = await request(app).post("/legal-research/ask").send(validBody).expect(200);
    expect(response.body.plan.status).toBe("READY_TO_RETRIEVE");
    expect(response.body.result.run_id).toBe("run-1");
    expect(mocks.reservePlacedonTurn).toHaveBeenCalledWith("signed-in-user", chat.id, validBody.request_id);
    expect(mocks.sendPlacedonConversation).toHaveBeenCalled();
    expect(mocks.updatePlacedonTurn).toHaveBeenCalledWith(
      "signed-in-user", chat.id, validBody.request_id,
      expect.objectContaining({ status: "QUEUED", placedon_run_id: "run-1" }),
    );
  });

  it("runs evidence gate on immediate answers and returns ANSWERED status", async () => {
    const passages = [{ id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2013-v1", text: "Section 149...", authorizedForRequest: true }];
    mocks.buildResearchPlan.mockReturnValue({
      status: "READY_TO_RETRIEVE",
      sourceIds: ["in.companies_act_2013"],
      modelMayRun: false,
    });
    mocks.reservePlacedonTurn.mockResolvedValue({
      created: true,
      turn: { id: "turn-1", chat_id: chat.id, user_id: "signed-in-user", request_id: validBody.request_id, status: "SENDING" },
    });
    mocks.sendPlacedonConversation.mockResolvedValue({
      conversation_id: "conv-1",
      message_id: "msg-1",
      envelope: { status: "ANSWERED", passages: [] },
    });
    mocks.extractPassagesFromUpstream.mockReturnValue(passages);
    mocks.gateRetrievedEvidence.mockReturnValue({
      status: "EVIDENCE_READY",
      passages,
      modelMayRun: true,
    });
    mocks.updatePlacedonTurn.mockResolvedValue(undefined);

    const response = await request(app).post("/legal-research/ask").send(validBody).expect(200);
    expect(response.body.turn.status).toBe("ANSWERED");
    expect(response.body.evidence).toMatchObject({ status: "EVIDENCE_READY", passageCount: 1, modelMayRun: true });
    expect(mocks.gateRetrievedEvidence).toHaveBeenCalled();
    expect(mocks.updatePlacedonTurn).toHaveBeenCalledWith(
      "signed-in-user", chat.id, validBody.request_id,
      expect.objectContaining({ status: "ANSWERED" }),
    );
  });

  it("replays a duplicate request without re-sending upstream", async () => {
    mocks.buildResearchPlan.mockReturnValue({
      status: "READY_TO_RETRIEVE",
      sourceIds: ["in.companies_act_2013"],
      modelMayRun: true,
    });
    mocks.reservePlacedonTurn.mockResolvedValue({
      created: false,
      turn: { id: "turn-1", status: "QUEUED", request_id: validBody.request_id },
    });

    const response = await request(app).post("/legal-research/ask").send(validBody).expect(200);
    expect(response.body.replay).toBe(true);
    expect(mocks.sendPlacedonConversation).not.toHaveBeenCalled();
  });

  it("returns 503 when upstream fails and marks turn OUTCOME_UNKNOWN", async () => {
    mocks.buildResearchPlan.mockReturnValue({
      status: "READY_TO_RETRIEVE",
      sourceIds: ["in.companies_act_2013"],
      modelMayRun: true,
    });
    mocks.reservePlacedonTurn.mockResolvedValue({
      created: true,
      turn: { id: "turn-1", status: "SENDING", request_id: validBody.request_id },
    });
    mocks.sendPlacedonConversation.mockRejectedValue(new Error("upstream timeout"));
    mocks.updatePlacedonTurn.mockResolvedValue(undefined);

    const response = await request(app).post("/legal-research/ask").send(validBody).expect(503);
    expect(response.body.code).toBe("research_unavailable");
    expect(mocks.updatePlacedonTurn).toHaveBeenCalledWith(
      "signed-in-user", chat.id, validBody.request_id,
      expect.objectContaining({ status: "OUTCOME_UNKNOWN" }),
    );
  });

  it("requires auth", async () => {
    mocks.authenticated = false;
    await request(app).post("/legal-research/ask").send(validBody).expect(401);
  });
});

describe("POST /legal-research/review", () => {
  const docId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const validBody = {
    document_id: docId,
    chat_id: chat.id,
    request_id: "review-req-001",
  };

  const mockEngine = {
    reviewDocument: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.userId = "signed-in-user";
    mocks.userEmail = "signed-in@example.test";
    mocks.getDocument.mockResolvedValue({ ok: true, doc: { id: docId } });
    mocks.getAccessibleChat.mockResolvedValue({
      ok: true,
      chat,
      isCreator: true,
      projectRole: "owner",
    });
    mocks.can.mockReturnValue(true);
    mocks.loadPlacedonSession.mockResolvedValue({
      token: "tok",
      actorId: "a",
      tenantId: "t",
      email: "e@e.com",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
    mocks.reservePlacedonTurn.mockResolvedValue({
      created: true,
      turn: { status: "SENDING", request_id: validBody.request_id },
    });
    mocks.updatePlacedonTurn.mockResolvedValue(undefined);
    mockEngine.reviewDocument.mockResolvedValue({
      ok: true,
      data: { runId: "run-review-1", status: "ANSWERED", answer: "Review complete." },
    });
  });

  it("validates request schema", async () => {
    await request(app)
      .post("/legal-research/review")
      .send({ document_id: "not-a-uuid" })
      .expect(400);
  });

  it("returns 404 when document is not found", async () => {
    mocks.getDocument.mockResolvedValue({ ok: false, kind: "not_found" });
    await request(app)
      .post("/legal-research/review")
      .send(validBody)
      .expect(404);
  });

  it("returns 403 when document access is forbidden", async () => {
    mocks.getDocument.mockResolvedValue({ ok: false, kind: "forbidden" });
    await request(app)
      .post("/legal-research/review")
      .send(validBody)
      .expect(403);
  });

  it("returns 422 when Placedon session is missing", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    const res = await request(app)
      .post("/legal-research/review")
      .send(validBody)
      .expect(422);
    expect(res.body.code).toBe("placedon_not_connected");
  });

  it("returns engine result on success", async () => {
    const res = await request(app)
      .post("/legal-research/review")
      .send(validBody)
      .expect(200);
    expect(res.body.result).toMatchObject({ runId: "run-review-1", status: "ANSWERED" });
    expect(mockEngine.reviewDocument).toHaveBeenCalledWith(
      expect.objectContaining({ token: "tok" }),
      { documentId: docId, task: "document_review" },
    );
  });

  it("returns 501 when engine verb is not implemented", async () => {
    const portError = Object.assign(new Error("not yet wired"), {
      engineResult: { ok: false, code: "PORT_NOT_IMPLEMENTED", message: "not yet wired" },
    });
    mockEngine.reviewDocument.mockRejectedValue(portError);
    const res = await request(app)
      .post("/legal-research/review")
      .send(validBody)
      .expect(501);
    expect(res.body.code).toBe("PORT_NOT_IMPLEMENTED");
  });

  it("replays existing turn instead of re-sending", async () => {
    mocks.reservePlacedonTurn.mockResolvedValue({
      created: false,
      turn: { status: "ANSWERED", request_id: validBody.request_id },
    });
    const res = await request(app)
      .post("/legal-research/review")
      .send(validBody)
      .expect(200);
    expect(res.body.replay).toBe(true);
    expect(mockEngine.reviewDocument).not.toHaveBeenCalled();
  });

  it("requires auth", async () => {
    mocks.authenticated = false;
    await request(app).post("/legal-research/review").send(validBody).expect(401);
  });
});

describe("POST /legal-research/draft", () => {
  const validBody = {
    chat_id: chat.id,
    request_id: "draft-req-001",
    template_id: "board-resolution",
    slots: [{ key: "company_name", label: "Company Name", value: "Acme Ltd" }],
  };

  const mockEngine = {
    createDraft: vi.fn(),
  };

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
    mocks.loadPlacedonSession.mockResolvedValue({
      token: "tok",
      actorId: "a",
      tenantId: "t",
      email: "e@e.com",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
    mocks.reservePlacedonTurn.mockResolvedValue({
      created: true,
      turn: { status: "SENDING", request_id: validBody.request_id },
    });
    mocks.updatePlacedonTurn.mockResolvedValue(undefined);
    mockEngine.createDraft.mockResolvedValue({
      ok: true,
      data: { draftId: "draft-1", runId: "run-draft-1" },
    });
  });

  it("validates request schema", async () => {
    await request(app)
      .post("/legal-research/draft")
      .send({ template_id: "x" })
      .expect(400);
  });

  it("returns 422 when Placedon session is missing", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    const res = await request(app)
      .post("/legal-research/draft")
      .send(validBody)
      .expect(422);
    expect(res.body.code).toBe("placedon_not_connected");
  });

  it("returns draft result on success", async () => {
    const res = await request(app)
      .post("/legal-research/draft")
      .send(validBody)
      .expect(200);
    expect(res.body.result).toMatchObject({ draftId: "draft-1", runId: "run-draft-1" });
    expect(mockEngine.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({ token: "tok" }),
      { templateId: "board-resolution", slots: validBody.slots },
    );
  });

  it("returns 501 when engine verb is not implemented", async () => {
    const portError = Object.assign(new Error("not yet wired"), {
      engineResult: { ok: false, code: "PORT_NOT_IMPLEMENTED", message: "not yet wired" },
    });
    mockEngine.createDraft.mockRejectedValue(portError);
    const res = await request(app)
      .post("/legal-research/draft")
      .send(validBody)
      .expect(501);
    expect(res.body.code).toBe("PORT_NOT_IMPLEMENTED");
  });

  it("requires auth", async () => {
    mocks.authenticated = false;
    await request(app).post("/legal-research/draft").send(validBody).expect(401);
  });
});

describe("GET /legal-research/company-profile", () => {
  const mockEngine = { getCompanyProfile: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.userId = "signed-in-user";
    mocks.loadPlacedonSession.mockResolvedValue({
      token: "tok", actorId: "a", tenantId: "t", email: "e@e.com",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
    mockEngine.getCompanyProfile.mockResolvedValue({
      ok: true,
      data: [{ key: "CIN", value: "U12345MH2020PLC123456", source: "MCA", confidence: 0.99 }],
    });
  });

  it("returns company facts", async () => {
    const res = await request(app).get("/legal-research/company-profile").expect(200);
    expect(res.body.facts).toHaveLength(1);
    expect(res.body.facts[0].key).toBe("CIN");
  });

  it("returns 422 without session", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    await request(app).get("/legal-research/company-profile").expect(422);
  });

  it("returns 501 when not implemented", async () => {
    mockEngine.getCompanyProfile.mockRejectedValue(
      Object.assign(new Error("not yet wired"), {
        engineResult: { ok: false, code: "PORT_NOT_IMPLEMENTED", message: "not yet wired" },
      }),
    );
    const res = await request(app).get("/legal-research/company-profile").expect(501);
    expect(res.body.code).toBe("PORT_NOT_IMPLEMENTED");
  });
});

describe("PUT /legal-research/company-profile", () => {
  const mockEngine = { setCompanyProfile: vi.fn() };
  const validBody = {
    facts: [{ key: "CIN", value: "U12345MH2020PLC123456", source: "user", confidence: 1.0 }],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.userId = "signed-in-user";
    mocks.loadPlacedonSession.mockResolvedValue({
      token: "tok", actorId: "a", tenantId: "t", email: "e@e.com",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
    mockEngine.setCompanyProfile.mockResolvedValue({ ok: true, data: { updated: 1 } });
  });

  it("updates profile facts", async () => {
    const res = await request(app).put("/legal-research/company-profile").send(validBody).expect(200);
    expect(res.body.updated).toBe(1);
  });

  it("validates schema", async () => {
    await request(app).put("/legal-research/company-profile").send({ facts: [] }).expect(400);
  });
});

describe("GET /legal-research/deadlines", () => {
  const mockEngine = { getUpcomingDeadlines: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.userId = "signed-in-user";
    mocks.loadPlacedonSession.mockResolvedValue({
      token: "tok", actorId: "a", tenantId: "t", email: "e@e.com",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
    mockEngine.getUpcomingDeadlines.mockResolvedValue({
      ok: true,
      data: [{ eventId: "e1", title: "AGM filing", dueDate: "2027-01-15", bodyOfLaw: "Companies Act", provision: "Section 96" }],
    });
  });

  it("returns upcoming deadlines", async () => {
    const res = await request(app).get("/legal-research/deadlines").expect(200);
    expect(res.body.deadlines).toHaveLength(1);
    expect(res.body.deadlines[0].title).toBe("AGM filing");
  });

  it("accepts days query param", async () => {
    await request(app).get("/legal-research/deadlines?days=30").expect(200);
    expect(mockEngine.getUpcomingDeadlines).toHaveBeenCalledWith(
      expect.anything(),
      { days: 30 },
    );
  });

  it("returns 422 without session", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    await request(app).get("/legal-research/deadlines").expect(422);
  });
});

// --- Slice 4: Document review & vault routes ---

describe("POST /legal-research/review-contract", () => {
  const mockEngine = { reviewContract: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "tok", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns run result for contract review", async () => {
    mockEngine.reviewContract.mockResolvedValue({ ok: true, data: { runId: "r-1", status: "RUNNING", createdAt: "2026-01-01" } });
    const res = await request(app).post("/legal-research/review-contract").send({ document_id: "doc-1" }).expect(200);
    expect(res.body.runId).toBe("r-1");
  });

  it("returns 422 without session", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    await request(app).post("/legal-research/review-contract").send({ document_id: "doc-1" }).expect(422);
  });

  it("validates input", async () => {
    await request(app).post("/legal-research/review-contract").send({}).expect(400);
  });
});

describe("POST /legal-research/redline", () => {
  const mockEngine = { redline: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "tok", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns run result", async () => {
    mockEngine.redline.mockResolvedValue({ ok: true, data: { runId: "r-2", status: "RUNNING", createdAt: "2026-01-01" } });
    const res = await request(app).post("/legal-research/redline").send({ document_id: "doc-1" }).expect(200);
    expect(res.body.runId).toBe("r-2");
  });
});

describe("POST /legal-research/vault/search", () => {
  const mockEngine = { findInVault: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "tok", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns search results", async () => {
    mockEngine.findInVault.mockResolvedValue({ ok: true, data: [{ chunkId: "c1", text: "section 149", score: 0.9 }] });
    const res = await request(app).post("/legal-research/vault/search").send({ query: "director duties" }).expect(200);
    expect(res.body.results).toHaveLength(1);
    expect(res.body.results[0].chunkId).toBe("c1");
  });

  it("validates query required", async () => {
    await request(app).post("/legal-research/vault/search").send({}).expect(400);
  });
});

describe("POST /legal-research/vault/research", () => {
  const mockEngine = { researchFromVault: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "tok", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns run result", async () => {
    mockEngine.researchFromVault.mockResolvedValue({ ok: true, data: { runId: "r-3", status: "COMPLETE", answer: "yes", createdAt: "2026-01-01" } });
    const res = await request(app).post("/legal-research/vault/research").send({ document_id: "d1", question: "is this compliant?" }).expect(200);
    expect(res.body.runId).toBe("r-3");
  });
});

describe("GET /legal-research/citation/:citationId", () => {
  const mockEngine = { getCitation: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "tok", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns citation with caching header", async () => {
    mockEngine.getCitation.mockResolvedValue({ ok: true, data: { citationId: "cit-1", sourceId: "s1", text: "Section 149(1)" } });
    const res = await request(app).get("/legal-research/citation/cit-1").expect(200);
    expect(res.body.citationId).toBe("cit-1");
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
  });

  it("returns 422 without session", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    await request(app).get("/legal-research/citation/cit-1").expect(422);
  });
});
