import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticated: true,
  userId: "user-1",
  syncIbbiPublicAnnouncements: vi.fn(),
  listInsolvencyAnnouncements: vi.fn(),
  listCompanyInsolvencyStatus: vi.fn(),
  matchCompanyToInsolvencyAnnouncements: vi.fn(),
  confirmCompanyInsolvencyLink: vi.fn(),
  buildIbbiObservation: vi.fn(),
  fetchIbbiListingPage: vi.fn(),
}));

vi.mock("../../../lib/supabase", () => ({
  createServerSupabase: vi.fn(() => ({ database: "mock" })),
}));

vi.mock("../insolvency.service", () => ({
  MAX_IBBI_HTML_BYTES: 2 * 1024 * 1024,
  MAX_IBBI_PAGE: 25,
  syncIbbiPublicAnnouncements: mocks.syncIbbiPublicAnnouncements,
  listInsolvencyAnnouncements: mocks.listInsolvencyAnnouncements,
  listCompanyInsolvencyStatus: mocks.listCompanyInsolvencyStatus,
  matchCompanyToInsolvencyAnnouncements: mocks.matchCompanyToInsolvencyAnnouncements,
  confirmCompanyInsolvencyLink: mocks.confirmCompanyInsolvencyLink,
  buildIbbiObservation: mocks.buildIbbiObservation,
  fetchIbbiListingPage: mocks.fetchIbbiListingPage,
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

import { insolvencyRouter } from "../insolvency.routes";

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/insolvency", insolvencyRouter);
  return app;
}

const VALID_COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const VALID_LINK_ID = "22222222-2222-4222-8222-222222222222";

describe("insolvency routes", () => {
  beforeEach(() => {
    mocks.authenticated = true;
    mocks.userId = "user-1";
    vi.clearAllMocks();
  });

  it("enforces authentication and input bounds on /insolvency/ibbi/preview and /sync", async () => {
    const app = makeApp();
    mocks.authenticated = false;
    await request(app).post("/insolvency/ibbi/preview").send({}).expect(401);

    mocks.authenticated = true;
    await request(app).post("/insolvency/ibbi/preview").send({ page: 999 }).expect(400);

    mocks.buildIbbiObservation.mockReturnValue({
      sourceId: "in.ibbi.public_announcement",
      blindness: "FLOOR",
      parsedCount: 1,
    });
    const prev = await request(app)
      .post("/insolvency/ibbi/preview")
      .send({ html: "<table></table>", page: 1 })
      .expect(200);
    expect(prev.body.data.blindness).toBe("FLOOR");

    mocks.syncIbbiPublicAnnouncements.mockResolvedValue({
      ok: true,
      data: { insertedCount: 2, existingCount: 0 },
    });
    await request(app).post("/insolvency/ibbi/sync").send({ page: 1 }).expect(201);
  });

  it("lists announcements, checks company insolvency status, matches, and confirms links", async () => {
    const app = makeApp();
    mocks.listInsolvencyAnnouncements.mockResolvedValue({
      ok: true,
      data: { blindness: "FLOOR", announcements: [] },
    });
    await request(app).get("/insolvency/announcements?category=CIRP").expect(200);

    await request(app).get("/insolvency/companies/invalid").expect(400);
    mocks.listCompanyInsolvencyStatus.mockResolvedValue({
      ok: false,
      kind: "not_found",
      detail: "Company workspace not found.",
    });
    await request(app).get(`/insolvency/companies/${VALID_COMPANY_ID}`).expect(404);

    mocks.matchCompanyToInsolvencyAnnouncements.mockResolvedValue({
      ok: true,
      data: { companyId: VALID_COMPANY_ID, matchedCount: 1 },
    });
    await request(app).post(`/insolvency/companies/${VALID_COMPANY_ID}/match`).expect(200);

    mocks.confirmCompanyInsolvencyLink.mockResolvedValue({
      ok: true,
      data: { id: VALID_LINK_ID, link_status: "CONFIRMED_BY_USER" },
    });
    const conf = await request(app)
      .post(`/insolvency/companies/${VALID_COMPANY_ID}/links/${VALID_LINK_ID}/confirm`)
      .send({ decision: "CONFIRMED_BY_USER", notes: "Verified order PDF." })
      .expect(200);
    expect(conf.body.data.link_status).toBe("CONFIRMED_BY_USER");
  });
});
