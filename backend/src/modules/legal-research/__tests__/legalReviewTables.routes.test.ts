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

import { legalReviewTablesRouter } from "../legalReviewTables.routes";

const app = express();
app.use(express.json());
app.use("/review-tables", legalReviewTablesRouter);

describe("POST /review-tables/create", () => {
  const mockEngine = { createReviewTable: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("creates a review table", async () => {
    mockEngine.createReviewTable.mockResolvedValue({ ok: true, data: { tableId: "tbl-1" } });
    const res = await request(app).post("/review-tables/create").send({
      document_ids: ["doc-1", "doc-2"],
      questions: ["Is section 149 complied with?"],
    }).expect(201);
    expect(res.body.tableId).toBe("tbl-1");
  });

  it("validates input", async () => {
    await request(app).post("/review-tables/create").send({}).expect(400);
  });

  it("returns 422 without session", async () => {
    mocks.loadPlacedonSession.mockResolvedValue(null);
    await request(app).post("/review-tables/create").send({
      document_ids: ["doc-1"], questions: ["q?"],
    }).expect(422);
  });
});

describe("POST /review-tables/status", () => {
  const mockEngine = { getReviewTableStatus: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns table status", async () => {
    mockEngine.getReviewTableStatus.mockResolvedValue({ ok: true, data: { tableId: "tbl-1", totalCells: 4, completedCells: 2, status: "RUNNING" } });
    const res = await request(app).post("/review-tables/status").send({ table_id: "tbl-1" }).expect(200);
    expect(res.body.completedCells).toBe(2);
  });
});

describe("GET /review-tables/list", () => {
  const mockEngine = { listReviewTables: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("lists review tables", async () => {
    mockEngine.listReviewTables.mockResolvedValue({ ok: true, data: [{ tableId: "tbl-1", status: "COMPLETE", createdAt: "2026-01-01" }] });
    const res = await request(app).get("/review-tables/list").expect(200);
    expect(res.body.tables).toHaveLength(1);
  });
});

describe("GET /review-tables/export/:tableId", () => {
  const mockEngine = { exportReviewTable: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("returns CSV", async () => {
    mockEngine.exportReviewTable.mockResolvedValue({ ok: true, data: { csv: "col1,col2\nval1,val2" } });
    const res = await request(app).get("/review-tables/export/tbl-1").expect(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.text).toContain("col1");
  });
});

describe("POST /review-tables/cancel", () => {
  const mockEngine = { cancelReviewTable: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticated = true;
    mocks.loadPlacedonSession.mockResolvedValue({ token: "t", actorId: "a", tenantId: "t", email: "e@e.com", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    mocks.createLegalEngine.mockReturnValue(mockEngine);
  });

  it("cancels a table", async () => {
    mockEngine.cancelReviewTable.mockResolvedValue({ ok: true, data: { tableId: "tbl-1" } });
    const res = await request(app).post("/review-tables/cancel").send({ table_id: "tbl-1" }).expect(200);
    expect(res.body.tableId).toBe("tbl-1");
  });
});
