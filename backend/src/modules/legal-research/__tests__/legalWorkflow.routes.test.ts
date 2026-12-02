import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticated: true,
  userId: "signed-in-user",
  loadPlacedonSession: vi.fn(),
  createLegalEngine: vi.fn(),
}));

vi.mock("../../placedon/placedon.service", () => ({
  loadPlacedonSession: mocks.loadPlacedonSession,
  createLegalEngine: mocks.createLegalEngine,
  isServiceAuthConfigured: () => false,
  createServiceSession: vi.fn(),
}));
vi.mock("../../../middleware/auth", () => ({
  requireAuth: (
    _req: unknown,
    res: { locals: Record<string, unknown>; status: (s: number) => { json: (b: unknown) => void } },
    next: () => void,
  ) => {
    if (!mocks.authenticated) return res.status(401).json({ code: "unauthorized" });
    res.locals.userId = mocks.userId;
    next();
  },
}));
vi.mock("../../../middleware/asyncRoute", () => ({
  asyncRoute: (fn: Function) => (req: unknown, res: unknown, next: unknown) =>
    Promise.resolve(fn(req, res, next)).catch(next),
}));

import { legalWorkflowRouter } from "../legalWorkflow.routes";

const app = express();
app.use(express.json());
app.use("/workflow", legalWorkflowRouter);

const session = { token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() };

describe("GET /workflow/runs/:runId", () => {
  const mockEngine = { getRun: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns run status", async () => {
    mockEngine.getRun.mockResolvedValue({ ok: true, data: { runId: "r-1", status: "COMPLETE", answer: "yes", createdAt: "2026-01-01" } });
    const res = await request(app).get("/workflow/runs/r-1").expect(200);
    expect(res.body.runId).toBe("r-1");
    expect(res.body.status).toBe("COMPLETE");
  });

  it("returns 422 without session", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    await request(app).get("/workflow/runs/r-1").expect(422);
  });
});

describe("GET /workflow/runs/:runId/trace", () => {
  const mockEngine = { getRunTrace: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns trace steps", async () => {
    mockEngine.getRunTrace.mockResolvedValue({ ok: true, data: { runId: "r-1", steps: [{ stepId: "s1", kind: "search", input: "q", durationMs: 100 }] } });
    const res = await request(app).get("/workflow/runs/r-1/trace").expect(200);
    expect(res.body.steps).toHaveLength(1);
  });
});

describe("POST /workflow/runs/:runId/approve", () => {
  const mockEngine = { approveRun: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("approves a run", async () => {
    mockEngine.approveRun.mockResolvedValue({ ok: true, data: { runId: "r-1" } });
    await request(app).post("/workflow/runs/r-1/approve").expect(200);
  });
});

describe("POST /workflow/runs/:runId/reject", () => {
  const mockEngine = { rejectRun: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("rejects a run with reason", async () => {
    mockEngine.rejectRun.mockResolvedValue({ ok: true, data: { runId: "r-1" } });
    await request(app).post("/workflow/runs/r-1/reject").send({ reason: "inaccurate citation" }).expect(200);
  });

  it("validates reason required", async () => {
    await request(app).post("/workflow/runs/r-1/reject").send({}).expect(400);
  });
});

describe("POST /workflow/classify", () => {
  const mockEngine = { classifyIntent: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("classifies intent", async () => {
    mockEngine.classifyIntent.mockResolvedValue({ ok: true, data: { task: "held_law", confidence: 0.95 } });
    const res = await request(app).post("/workflow/classify").send({ text: "What are director duties?" }).expect(200);
    expect(res.body.task).toBe("held_law");
  });
});

describe("POST /workflow/research-multi", () => {
  const mockEngine = { researchMulti: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("starts multi-body research", async () => {
    mockEngine.researchMulti.mockResolvedValue({ ok: true, data: { runId: "r-m1", status: "RUNNING", createdAt: "2026-01-01" } });
    const res = await request(app).post("/workflow/research-multi").send({ question: "board resolution requirements" }).expect(200);
    expect(res.body.runId).toBe("r-m1");
  });
});

describe("POST /workflow/assess-event", () => {
  const mockEngine = { assessEvent: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns relevant bodies of law", async () => {
    mockEngine.assessEvent.mockResolvedValue({ ok: true, data: [{ bodyOfLaw: "CA2013", relevance: 0.9 }] });
    const res = await request(app).post("/workflow/assess-event").send({ event: "company wants to issue bonus shares" }).expect(200);
    expect(res.body.bodies).toHaveLength(1);
    expect(res.body.bodies[0].bodyOfLaw).toBe("CA2013");
  });
});

describe("POST /workflow/extract-facts", () => {
  const mockEngine = { extractCompanyFacts: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue(session);
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("extracts company facts", async () => {
    mockEngine.extractCompanyFacts.mockResolvedValue({ ok: true, data: [{ key: "CIN", value: "U12345MH2020PLC123456", source: "MCA", confidence: 1 }] });
    const res = await request(app).post("/workflow/extract-facts").send({ document_id: "doc-1" }).expect(200);
    expect(res.body.facts).toHaveLength(1);
    expect(res.body.facts[0].key).toBe("CIN");
  });
});
