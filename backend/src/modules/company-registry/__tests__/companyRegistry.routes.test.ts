import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticated: true,
  userId: "user-1",
  resolveCompanyIdentity: vi.fn(),
  createOrUpsertCompanyWorkspace: vi.fn(),
  listCompanyWorkspaces: vi.fn(),
  getCompanyWorkspace: vi.fn(),
  confirmCompanyIdentity: vi.fn(),
  recordMcaUploadSnapshot: vi.fn(),
  assessCompanyCompliance: vi.fn(),
}));

vi.mock("../../../lib/supabase", () => ({
  createServerSupabase: vi.fn(() => ({ database: "mock" })),
}));

vi.mock("../companyRegistry.service", () => ({
  resolveCompanyIdentity: mocks.resolveCompanyIdentity,
  createOrUpsertCompanyWorkspace: mocks.createOrUpsertCompanyWorkspace,
  listCompanyWorkspaces: mocks.listCompanyWorkspaces,
  getCompanyWorkspace: mocks.getCompanyWorkspace,
  confirmCompanyIdentity: mocks.confirmCompanyIdentity,
  recordMcaUploadSnapshot: mocks.recordMcaUploadSnapshot,
  assessCompanyCompliance: mocks.assessCompanyCompliance,
}));

vi.mock("../../../middleware/auth", () => ({
  requireAuth: (
    _req: unknown,
    res: { locals: Record<string, unknown>; status: (code: number) => { json: (body: unknown) => void } },
    next: () => void,
  ) => {
    if (!mocks.authenticated) {
      res.status(401).json({ code: "unauthorized" });
      return;
    }
    res.locals.userId = mocks.userId;
    next();
  },
}));

import { companyRegistryRouter } from "../companyRegistry.routes";

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/companies", companyRegistryRouter);
  return app;
}

const VALID_COMPANY_ID = "11111111-1111-4111-8111-111111111111";

describe("companyRegistry routes", () => {
  beforeEach(() => {
    mocks.authenticated = true;
    mocks.userId = "user-1";
    vi.clearAllMocks();
  });

  it("enforces authentication and input validation on /companies/resolve", async () => {
    const app = makeApp();
    mocks.authenticated = false;
    await request(app).post("/companies/resolve").send({ cin: "U72900MH2015PTC261234" }).expect(401);

    mocks.authenticated = true;
    await request(app).post("/companies/resolve").send({}).expect(400);

    mocks.resolveCompanyIdentity.mockResolvedValue({
      status: "DETERMINISTIC_CIN_ONLY",
      normalizedCin: "U72900MH2015PTC261234",
      candidates: [],
      requiresHumanReview: true,
    });
    const res = await request(app)
      .post("/companies/resolve")
      .send({ cin: "U72900MH2015PTC261234" })
      .expect(200);
    expect(res.body.data.status).toBe("DETERMINISTIC_CIN_ONLY");
  });

  it("creates, lists, inspects, confirms, uploads MCA data, and runs compliance", async () => {
    const app = makeApp();
    mocks.createOrUpsertCompanyWorkspace.mockResolvedValue({
      ok: true,
      data: { company: { id: VALID_COMPANY_ID }, snapshot: { id: "s1" }, created: true },
    });
    await request(app)
      .post("/companies")
      .send({ cin: "U72900MH2015PTC261234", canonicalName: "Acme Co" })
      .expect(201);

    mocks.listCompanyWorkspaces.mockResolvedValue({ ok: true, data: [{ id: VALID_COMPANY_ID }] });
    await request(app).get("/companies").expect(200);

    await request(app).get("/companies/not-a-uuid").expect(400);
    mocks.getCompanyWorkspace.mockResolvedValue({
      ok: false,
      kind: "not_found",
      detail: "Company workspace not found.",
    });
    await request(app).get(`/companies/${VALID_COMPANY_ID}`).expect(404);

    mocks.confirmCompanyIdentity.mockResolvedValue({
      ok: true,
      data: { company: { id: VALID_COMPANY_ID, identity_status: "CONFIRMED_BY_USER" } },
    });
    await request(app)
      .post(`/companies/${VALID_COMPANY_ID}/confirm`)
      .send({ decision: "CONFIRMED", confirmedName: "Acme Co", incorporationDate: "2015-08-14" })
      .expect(200);

    mocks.recordMcaUploadSnapshot.mockResolvedValue({
      ok: false,
      kind: "conflict",
      code: "cin_mismatch",
      detail: "CIN mismatch",
    });
    await request(app)
      .post(`/companies/${VALID_COMPANY_ID}/mca-upload`)
      .send({ text: "CIN: L65190MH1994PLC080618", uploadedOn: "2026-12-13" })
      .expect(409);

    mocks.assessCompanyCompliance.mockResolvedValue({
      ok: true,
      data: { companyId: VALID_COMPANY_ID, counts: { totalObligations: 10 } },
    });
    const compRes = await request(app)
      .post(`/companies/${VALID_COMPANY_ID}/compliance`)
      .send({ asOf: "2026-12-13" })
      .expect(200);
    expect(compRes.body.data.counts.totalObligations).toBe(10);
  });
});
