import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticated: true,
  fetch: vi.fn<typeof fetch>(),
  session: null as null | { token: string; actorId: string; tenantId: string; email: string; expiresAt: string },
  save: vi.fn(),
  remove: vi.fn(),
  reserve: vi.fn(),
  update: vi.fn(),
  listTurns: vi.fn(),
  findRunTurn: vi.fn(),
  findConversationTurn: vi.fn(),
  chatAccess: vi.fn(),
  canEdit: vi.fn(),
}));

vi.mock("../placedon.store", () => ({
  loadPlacedonSession: vi.fn(async () => mocks.session),
  savePlacedonSession: mocks.save,
  deletePlacedonSession: mocks.remove,
  reservePlacedonTurn: mocks.reserve,
  updatePlacedonTurn: mocks.update,
  listPlacedonTurns: mocks.listTurns,
  getPlacedonTurnByRunId: mocks.findRunTurn,
  getPlacedonTurnByConversationId: mocks.findConversationTurn,
}));

vi.mock("../../../lib/supabase", () => ({ createServerSupabase: vi.fn(() => ({})) }));
vi.mock("../../chat/chat.service", () => ({ getAccessibleChat: mocks.chatAccess }));
vi.mock("../../../lib/permissions", () => ({ can: mocks.canEdit }));

vi.mock("../../../middleware/auth", () => ({
  requireAuth: (
    _req: unknown,
    res: {
      locals: Record<string, unknown>;
      status: (statusCode: number) => { json: (body: unknown) => void };
    },
    next: () => void,
  ) => {
    if (!mocks.authenticated) {
      res.status(401).json({ code: "unauthorized" });
      return;
    }
    res.locals.userId = "authenticated-user";
    next();
  },
}));

vi.mock("../../../middleware/asyncRoute", async () => {
  const actual = await vi.importActual<typeof import("../../../middleware/asyncRoute")>(
    "../../../middleware/asyncRoute",
  );
  return actual;
});

import { placedonRouter } from "../placedon.routes";

const app = express();
app.use(express.json());
app.use((_req, res, next) => {
  res.locals.requestId = "11111111-1111-4111-8111-111111111111";
  next();
});
app.use("/placedon", placedonRouter);

const sourcePicker = [
  {
    id: "held",
    label: "Companies Act 2013 (held corpus)",
    tier: "HELD",
    status: "available",
    reason: "held and hash-stamped",
    switchable: true,
  },
  {
    id: "lexisnexis_india",
    label: "LexisNexis India",
    tier: "LICENSED",
    status: "NOT_ACQUIRED",
    reason: "No confirmed Placedon content licence",
    switchable: false,
  },
];

const chatId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const initialTurn = {
  id: "turn-1", chat_id: chatId, user_id: "authenticated-user", request_id: "request-12345",
  placedon_conversation_id: null, placedon_message_id: null, placedon_run_id: null,
  status: "SENDING", created_at: "2026-11-29T00:00:00.000Z", updated_at: "2026-11-29T00:00:00.000Z",
};

const savedEnv = {
  nodeEnv: process.env.NODE_ENV,
  url: process.env.PLACEDON_API_URL,
};

beforeEach(() => {
  process.env.NODE_ENV = "test";
  process.env.PLACEDON_API_URL = "http://localhost:8000/";
  mocks.session = {
    token: "s".repeat(43), actorId: "actor-1", tenantId: "tenant-1",
    email: "lawyer@example.test", expiresAt: "2099-01-01T00:00:00.000Z",
  };
  mocks.save.mockReset();
  mocks.remove.mockReset();
  mocks.reserve.mockReset();
  mocks.update.mockReset();
  mocks.listTurns.mockReset();
  mocks.findRunTurn.mockReset();
  mocks.findConversationTurn.mockReset();
  mocks.chatAccess.mockReset();
  mocks.canEdit.mockReset();
  mocks.chatAccess.mockResolvedValue({
    ok: true,
    chat: { id: chatId, project_id: null },
    isCreator: true,
    projectRole: "admin",
  });
  mocks.canEdit.mockReturnValue(true);
  mocks.reserve.mockResolvedValue({ created: true, turn: initialTurn });
  mocks.update.mockResolvedValue(undefined);
  mocks.listTurns.mockResolvedValue([]);
  mocks.findRunTurn.mockResolvedValue({ ...initialTurn, placedon_run_id: "run_123456", status: "QUEUED" });
  mocks.findConversationTurn.mockResolvedValue({ ...initialTurn, placedon_conversation_id: "conversation-123", status: "ANSWERED" });
  mocks.authenticated = true;
  mocks.fetch.mockReset();
  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => {
  if (savedEnv.nodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedEnv.nodeEnv;
  if (savedEnv.url === undefined) delete process.env.PLACEDON_API_URL;
  else process.env.PLACEDON_API_URL = savedEnv.url;
  mocks.session = null;
  vi.unstubAllGlobals();
});

describe("Placedon source discovery boundary", () => {
  it("requires Mike authentication", async () => {
    mocks.authenticated = false;
    await request(app).get("/placedon/sources").expect(401);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("reports unconfigured without making a gateway request", async () => {
    delete process.env.PLACEDON_API_URL;
    const status = await request(app).get("/placedon/status").expect(200);
    expect(status.body).toMatchObject({ configured: false, mode: "not_configured" });
    const sources = await request(app).get("/placedon/sources").expect(200);
    expect(sources.body).toEqual({ configured: false, sources: [] });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("allows a configured production endpoint only over HTTPS", async () => {
    process.env.NODE_ENV = "production";
    const status = await request(app).get("/placedon/status").expect(200);
    expect(status.body).toMatchObject({ configured: false, mode: "not_configured" });
    process.env.PLACEDON_API_URL = "https://placedon.example.test/";
    const secure = await request(app).get("/placedon/status").expect(200);
    expect(secure.body).toMatchObject({ configured: true, mode: "user_session" });
    process.env.PLACEDON_API_URL = "http://gateway.example.test/";
    const insecure = await request(app).get("/placedon/status").expect(200);
    expect(insecure.body.configured).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("allows the Docker host alias only outside production", async () => {
    process.env.NODE_ENV = "development";
    process.env.PLACEDON_API_URL = "http://host.docker.internal:8010/";
    const development = await request(app).get("/placedon/status").expect(200);
    expect(development.body).toMatchObject({ configured: true, mode: "user_session" });

    process.env.NODE_ENV = "production";
    const production = await request(app).get("/placedon/status").expect(200);
    expect(production.body).toMatchObject({ configured: false, mode: "not_configured" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("loads only the Placedon picker from a server-side request", async () => {
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ picker: sourcePicker }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const response = await request(app).get("/placedon/sources").expect(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.body).toEqual({ configured: true, sources: sourcePicker });
    expect(mocks.fetch).toHaveBeenCalledWith(
      new URL("http://localhost:8000/v2/sources/list"),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ authorization: `Bearer ${"s".repeat(43)}` }),
        body: "{}",
        redirect: "error",
      }),
    );
  });

  it("fails closed when fetch rejects a redirect", async () => {
    mocks.fetch.mockImplementation(async (_input, init) => {
      expect(init?.redirect).toBe("error");
      throw new TypeError("redirect target must not be followed");
    });
    const response = await request(app).get("/placedon/sources").expect(503);
    expect(response.body).toMatchObject({ code: "placedon_unavailable" });
    expect(response.text).not.toContain("redirect target");
  });

  it("maps an upstream timeout to a generic unavailable response", async () => {
    mocks.fetch.mockRejectedValue(new DOMException("timeout private-detail", "TimeoutError"));
    const response = await request(app).get("/placedon/sources").expect(503);
    expect(response.body).toMatchObject({ code: "placedon_unavailable" });
    expect(response.text).not.toContain("timeout private-detail");
    const [, init] = mocks.fetch.mock.calls[0]!;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("forwards the request correlation id established by middleware", async () => {
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ picker: sourcePicker }), { status: 200 }),
    );
    const requestId = "11111111-1111-4111-8111-111111111111";
    await request(app).get("/placedon/sources").expect(200);
    expect(mocks.fetch).toHaveBeenCalledWith(
      new URL("http://localhost:8000/v2/sources/list"),
      expect.objectContaining({
        headers: expect.objectContaining({ "x-request-id": requestId }),
      }),
    );
  });

  it("does not expose upstream error bodies or accept malformed results", async () => {
    mocks.fetch.mockResolvedValue(new Response("secret gateway response", { status: 503 }));
    const failed = await request(app).get("/placedon/sources").expect(503);
    expect(failed.body.detail).not.toContain("secret");

    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ picker: [{ id: "held", switchable: true }] }), { status: 200 }),
    );
    const malformed = await request(app).get("/placedon/sources").expect(503);
    expect(malformed.body.code).toBe("placedon_unavailable");
  });

  it("rejects malformed or non-HTTPS source terms URLs", async () => {
    for (const termsUrl of ["not a URL", "http://terms.example.test/license"]) {
      mocks.fetch.mockResolvedValue(
        new Response(
          JSON.stringify({
            picker: [{ ...sourcePicker[0], terms: { url: termsUrl } }],
          }),
          { status: 200 },
        ),
      );
      const response = await request(app).get("/placedon/sources").expect(503);
      expect(response.body.code).toBe("placedon_unavailable");
    }
  });

  it("rejects an oversized streamed source list without returning upstream details", async () => {
    let cancelled = false;
    const oversizedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(256 * 1024 + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    mocks.fetch.mockResolvedValue(new Response(oversizedStream, { status: 200 }));

    const response = await request(app).get("/placedon/sources").expect(503);
    expect(response.body).toMatchObject({ code: "placedon_unavailable" });
    expect(response.text).not.toContain("Bearer");
    expect(cancelled).toBe(true);
  });

  it("never returns the configured gateway key in upstream failure responses", async () => {
    const sessionToken = mocks.session?.token;
    mocks.fetch.mockRejectedValue(new Error(`upstream rejected Bearer ${sessionToken}`));
    const response = await request(app).get("/placedon/sources").expect(503);
    expect(response.text).not.toContain(sessionToken);
    expect(response.text).not.toContain("upstream rejected");
  });

  it("rejects non-loopback HTTP endpoints before making a request", async () => {
    process.env.PLACEDON_API_URL = "http://gateway.example.test/";
    const result = await request(app).get("/placedon/status").expect(200);
    expect(result.body.configured).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("accepts remote HTTPS endpoints without a shared service credential", async () => {
    process.env.PLACEDON_API_URL = "https://gateway.example.test/";
    const result = await request(app).get("/placedon/status").expect(200);
    expect(result.body.configured).toBe(true);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("logs the user into Placedon and persists only the verified session", async () => {
    mocks.fetch
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: "ok", token: "p".repeat(43), actor_id: "actor-from-login",
        tenant_id: "tenant-from-login", expires_at: "2099-01-01T00:00:00Z",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        actor_id: "actor-from-login", tenant_id: "tenant-from-login", email: "lawyer@example.test",
      }), { status: 200 }));
    const response = await request(app).post("/placedon/connect")
      .send({ email: "lawyer@example.test", password: "user-password" }).expect(200);
    expect(response.body).toMatchObject({ connected: true, email: "lawyer@example.test" });
    expect(mocks.save).toHaveBeenCalledWith("authenticated-user", expect.objectContaining({
      token: "p".repeat(43), actorId: "actor-from-login", tenantId: "tenant-from-login",
    }));
    expect(mocks.fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ email: "lawyer@example.test", password: "user-password" }));
    expect(response.text).not.toContain("user-password");
  });

  it("rejects malformed or already expired Placedon sessions and revokes returned tokens", async () => {
    for (const expiresAt of ["not-a-date", "2000-01-01T00:00:00.000Z"]) {
      mocks.fetch
        .mockResolvedValueOnce(new Response(JSON.stringify({
          status: "ok", token: "p".repeat(43), actor_id: "actor-from-login",
          tenant_id: "tenant-from-login", expires_at: expiresAt,
        }), { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: "ok", revoked: true }), { status: 200 }));

      const response = await request(app).post("/placedon/connect")
        .send({ email: "lawyer@example.test", password: "user-password" }).expect(503);
      expect(response.body.code).toBe("placedon_connection_failed");
      expect(response.text).not.toContain("user-password");
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.fetch).toHaveBeenLastCalledWith(
        new URL("http://localhost:8000/v2/auth/logout"),
        expect.objectContaining({ headers: expect.objectContaining({ authorization: `Bearer ${"p".repeat(43)}` }) }),
      );
      mocks.fetch.mockClear();
    }
  });

  it("sends legal questions through the authenticated Placedon session", async () => {
    const answer = { conversation_id: "conversation-1", message_id: "message-1", task: "RESEARCH_QUESTION", run_id: null, envelope: { status: "ANSWERED" }, classification: {}, metadata: {}, files: [] };
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify(answer), { status: 200 }));
    const response = await request(app).post("/placedon/conversation/send").send({
      text: "What is the quorum under section 174?", request_id: "request-12345",
      chat_id: chatId, as_of: "2026-11-29", sources: ["companies_act_2013"],
    }).expect(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.body.result).toEqual(answer);
    expect(response.body.turn).toMatchObject({
      chat_id: chatId,
      request_id: "request-12345",
      placedon_conversation_id: "conversation-1",
      placedon_message_id: "message-1",
      status: "ANSWERED",
    });
    expect(mocks.reserve).toHaveBeenCalledWith("authenticated-user", chatId, "request-12345");
    expect(mocks.update).toHaveBeenCalledWith("authenticated-user", chatId, "request-12345", expect.objectContaining({
      status: "ANSWERED", placedon_conversation_id: "conversation-1", placedon_message_id: "message-1",
    }));
    expect(mocks.fetch).toHaveBeenCalledWith(
      new URL("http://localhost:8000/v2/conversation/send"),
      expect.objectContaining({ headers: expect.objectContaining({ authorization: `Bearer ${"s".repeat(43)}` }) }),
    );
  });

  it("keeps upstream failures separate from legal refusals", async () => {
    mocks.fetch.mockResolvedValue(new Response("gateway details", { status: 503 }));
    const response = await request(app).post("/placedon/conversation/send").send({ text: "Question?", request_id: "request-12345", chat_id: chatId }).expect(503);
    expect(response.body.code).toBe("placedon_unavailable");
    expect(response.body.detail).toContain("No legal answer was returned");
    expect(response.text).not.toContain("gateway details");
    expect(mocks.update).toHaveBeenCalledWith("authenticated-user", chatId, "request-12345", { status: "OUTCOME_UNKNOWN" });
  });

  it("lets the same authenticated user poll a queued Placedon run", async () => {
    const queued = { conversation_id: "conversation-123", message_id: "message-123", task: "RESEARCH_QUESTION", run_id: "run_123456", envelope: null, classification: {}, metadata: {}, files: [] };
    const running = { run_id: "run_123456", status: "RUNNING", result: null };
    mocks.fetch
      .mockResolvedValueOnce(new Response(JSON.stringify(queued), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(running), { status: 200 }));
    const sent = await request(app).post("/placedon/conversation/send").send({ text: "Question?", request_id: "request-12345", chat_id: chatId }).expect(200);
    expect(sent.body.result.run_id).toBe("run_123456");
    expect(sent.body.result.envelope).toBeNull();
    mocks.update.mockClear();
    const poll = await request(app).get("/placedon/runs/run_123456").expect(200);
    expect(poll.body).toEqual(running);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.fetch.mock.calls[1]?.[0]).toEqual(new URL("http://localhost:8000/v2/runs/run_123456"));
  });

  it("advances a linked run to the explicit legal result status", async () => {
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({
      run_id: "run_123456", status: "COMPLETED", result: { envelope: { status: "ABSTAINED" } },
    }), { status: 200 }));
    const response = await request(app).get("/placedon/runs/run_123456").expect(200);
    expect(response.body.status).toBe("COMPLETED");
    expect(mocks.update).toHaveBeenCalledWith("authenticated-user", chatId, "request-12345", { status: "ABSTAINED" });
  });

  it("records an explicit failed run and does not infer unanswered from a missing result", async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
      run_id: "run_123456", status: "FAILED", result: null,
    }), { status: 200 }));
    await request(app).get("/placedon/runs/run_123456").expect(200);
    expect(mocks.update).toHaveBeenCalledWith("authenticated-user", chatId, "request-12345", { status: "FAILED" });

    mocks.update.mockClear();
    mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
      run_id: "run_123456", status: "COMPLETED", result: null,
    }), { status: 200 }));
    await request(app).get("/placedon/runs/run_123456").expect(200);
    expect(mocks.update).toHaveBeenCalledWith("authenticated-user", chatId, "request-12345", { status: "COMPLETED" });
  });

  it("does not look up or poll another Placedon user's run", async () => {
    mocks.findRunTurn.mockResolvedValueOnce(null);
    const response = await request(app).get("/placedon/runs/run_123456").expect(404);
    expect(response.body.code).toBe("placedon_run_not_found");
    expect(mocks.findRunTurn).toHaveBeenCalledWith("authenticated-user", "run_123456");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("allows a valid run result larger than the source-picker response budget", async () => {
    const result = "x".repeat(2 * 1024 * 1024 - 1024);
    const running = { run_id: "run_123456", status: "COMPLETED", result };
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify(running), { status: 200 }));

    const response = await request(app).get("/placedon/runs/run_123456").expect(200);
    expect(response.body).toEqual(running);
  });

  it("rejects run results larger than the bounded research response budget", async () => {
    mocks.fetch.mockResolvedValue(new Response("{}", {
      status: 200,
      headers: { "content-length": String(2 * 1024 * 1024 + 1) },
    }));

    const response = await request(app).get("/placedon/runs/run_123456").expect(503);
    expect(response.body.code).toBe("placedon_unavailable");
  });

  it("loads persisted Placedon conversation messages for reload recovery", async () => {
    const saved = { conversation: { id: "conversation-123" }, messages: [{ role: "assistant", envelope: { status: "ANSWERED" } }] };
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify(saved), { status: 200 }));
    const response = await request(app).get("/placedon/conversation/conversation-123").expect(200);
    expect(response.body).toEqual(saved);
    expect(mocks.fetch).toHaveBeenCalledWith(
      new URL("http://localhost:8000/v2/conversation/conversation-123"),
      expect.objectContaining({ headers: expect.objectContaining({ authorization: `Bearer ${"s".repeat(43)}` }) }),
    );
    expect(mocks.findConversationTurn).toHaveBeenCalledWith("authenticated-user", "conversation-123");
  });

  it("does not fetch a Placedon conversation without a user-owned turn link", async () => {
    // A conversation linked only to another authenticated Mike user is not
    // returned by the user-scoped lookup.
    mocks.findConversationTurn.mockResolvedValueOnce(null);
    const response = await request(app).get("/placedon/conversation/conversation-123").expect(404);
    expect(response.body.code).toBe("placedon_conversation_not_found");
    expect(mocks.findConversationTurn).toHaveBeenCalledWith("authenticated-user", "conversation-123");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("requires a stable retry id before sending a question", async () => {
    await request(app).post("/placedon/conversation/send").send({ text: "Question?", chat_id: chatId }).expect(400);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("requires a real writable Mike chat before sending a Placedon question", async () => {
    mocks.chatAccess.mockResolvedValueOnce({ ok: false });
    await request(app).post("/placedon/conversation/send").send({
      text: "Question?", request_id: "request-12345", chat_id: chatId,
    }).expect(404);
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();

    mocks.canEdit.mockReturnValueOnce(false);
    await request(app).post("/placedon/conversation/send").send({
      text: "Question?", request_id: "request-12345", chat_id: chatId,
    }).expect(403);
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("does not send a duplicate request when the chat turn already exists", async () => {
    mocks.reserve.mockResolvedValueOnce({
      created: false,
      turn: { ...initialTurn, status: "OUTCOME_UNKNOWN" },
    });
    const response = await request(app).post("/placedon/conversation/send").send({
      text: "Question?", request_id: "request-12345", chat_id: chatId,
    }).expect(202);
    expect(response.body).toMatchObject({ replay: true, turn: { status: "OUTCOME_UNKNOWN" } });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("lists only the authenticated user's linked turns after checking chat visibility", async () => {
    const turns = [{ ...initialTurn, status: "ANSWERED" }];
    mocks.listTurns.mockResolvedValueOnce(turns);
    const response = await request(app).get(`/placedon/chats/${chatId}/turns`).expect(200);
    expect(response.body).toEqual({ turns });
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(mocks.chatAccess).toHaveBeenCalledWith(expect.any(Object), {
      chatId, userId: "authenticated-user", userEmail: undefined,
    });
    expect(mocks.listTurns).toHaveBeenCalledWith("authenticated-user", chatId);
  });

  it("returns no Placedon turns to a shared-chat viewer without their own link", async () => {
    // Mike's chat can be visible to this user, but Placedon links are queried
    // by authenticated user ID and therefore remain private to the owner.
    mocks.chatAccess.mockResolvedValueOnce({ ok: true, chat: { id: chatId }, isCreator: false, projectRole: "viewer" });
    mocks.listTurns.mockResolvedValueOnce([]);
    const response = await request(app).get(`/placedon/chats/${chatId}/turns`).expect(200);
    expect(response.body).toEqual({ turns: [] });
    expect(mocks.listTurns).toHaveBeenCalledWith("authenticated-user", chatId);
  });

  it("never calls Placedon for unauthenticated connect attempts", async () => {
    mocks.authenticated = false;
    await request(app).post("/placedon/connect").send({ email: "a@b.test", password: "x" }).expect(401);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each([
    [true, true],
    [false, false],
  ])("reports remote logout confirmation only when Placedon confirms it", async (revoked, expected) => {
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", revoked }), { status: 200 }),
    );
    const response = await request(app).delete("/placedon/connection").expect(200);
    expect(response.body.upstreamRevoked).toBe(expected);
    expect(mocks.remove).toHaveBeenCalledWith("authenticated-user");
  });
});
