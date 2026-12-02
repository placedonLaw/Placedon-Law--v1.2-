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

import { legalDraftsRouter } from "../legalDrafts.routes";

const app = express();
app.use(express.json());
app.use("/drafts", legalDraftsRouter);

describe("POST /drafts/revise", () => {
  const mockEngine = { reviseDraft: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("revises a draft", async () => {
    mockEngine.reviseDraft.mockResolvedValue({ ok: true, data: { draftId: "d1", runId: "r1" } });
    const res = await request(app).post("/drafts/revise").send({ draft_id: "d1", instructions: "make it shorter" }).expect(200);
    expect(res.body.draftId).toBe("d1");
  });

  it("validates input", async () => {
    await request(app).post("/drafts/revise").send({}).expect(400);
  });

  it("returns 422 without session", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    await request(app).post("/drafts/revise").send({ draft_id: "d1", instructions: "x" }).expect(422);
  });
});

describe("POST /drafts/status", () => {
  const mockEngine = { getDraftStatus: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns draft status", async () => {
    mockEngine.getDraftStatus.mockResolvedValue({ ok: true, data: { draftId: "d1", status: "COMPLETE" } });
    const res = await request(app).post("/drafts/status").send({ draft_id: "d1" }).expect(200);
    expect(res.body.status).toBe("COMPLETE");
  });
});

describe("POST /drafts/list", () => {
  const mockEngine = { listDrafts: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("lists matter drafts", async () => {
    mockEngine.listDrafts.mockResolvedValue({ ok: true, data: [{ draftId: "d1", title: "NDA", status: "COMPLETE", createdAt: "2026-01-01" }] });
    const res = await request(app).post("/drafts/list").send({ matter_id: "m1" }).expect(200);
    expect(res.body.drafts).toHaveLength(1);
  });
});

describe("GET /drafts/export/:draftId/:format", () => {
  const mockEngine = { exportDraft: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns export url", async () => {
    mockEngine.exportDraft.mockResolvedValue({ ok: true, data: { url: "https://blob.example/d1.docx", expiresAt: "2026-01-02" } });
    const res = await request(app).get("/drafts/export/d1/docx").expect(200);
    expect(res.body.url).toContain("d1.docx");
  });
});
