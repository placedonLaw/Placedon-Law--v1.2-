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
  listLegalSources: vi.fn(),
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
  listLegalSources: mocks.listLegalSources,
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
    mocks.listLegalSources.mockReturnValue([{ id: "in.companies_act_2013", availability: "NOT_CONNECTED" }]);
  });

  it("reports source availability without implying research can run", async () => {
    const response = await request(app).get("/legal-research/sources").expect(200);
    expect(response.headers["cache-control"]).toBe("no-store");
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
