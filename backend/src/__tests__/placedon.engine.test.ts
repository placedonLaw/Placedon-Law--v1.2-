import { describe, it, expect, vi } from "vitest";
import { createLegalEngine } from "../modules/placedon/placedon.service";
import type { PlacedonSession } from "../modules/placedon/placedon.service";
import type { EngineSession } from "../lib/legalEnginePort";

const SESSION: PlacedonSession = {
  token: "test-token-abcdef1234567890abcdef1234567890abcdef12",
  actorId: "actor-1",
  tenantId: "tenant-1",
  email: "test@example.com",
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  const text = JSON.stringify(body);
  return new Response(text, {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("placedon.engine", () => {
  describe("createLegalEngine", () => {
    it("throws when PLACEDON_API_URL is not set", async () => {
      const engine = createLegalEngine({});
      await expect(engine.ask(SESSION, { question: "test", task: "held_law" })).rejects.toThrow("not configured");
    });
  });

  describe("ask", () => {
    it("sends question to v2/conversation/send and returns RunResult", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        run_id: "run-123",
        status: "ANSWERED",
        answer: "Section 173 applies.",
        citations: [{ citation_id: "c1", source_id: "companies_act_2013", text: "Section 173(1)" }],
        confidence: 0.92,
        created_at: "2026-12-02T00:00:00Z",
        completed_at: "2026-12-02T00:00:01Z",
      }));

      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.ask(SESSION, {
        question: "When must a board meeting be held?",
        task: "held_law",
        sourceIds: ["companies_act_2013"],
      });

      expect(result).toEqual({
        ok: true,
        data: {
          runId: "run-123",
          status: "ANSWERED",
          answer: "Section 173 applies.",
          citations: [{ citationId: "c1", sourceId: "companies_act_2013", provision: undefined, text: "Section 173(1)", pageRef: undefined, uri: undefined }],
          confidence: 0.92,
          createdAt: "2026-12-02T00:00:00Z",
          completedAt: "2026-12-02T00:00:01Z",
        },
      });

      expect(fetcher).toHaveBeenCalledOnce();
      const [url, opts] = fetcher.mock.calls[0];
      expect(url.toString()).toBe("http://localhost:8011/v2/conversation/send");
      expect(opts.method).toBe("POST");
      expect(opts.headers.authorization).toBe(`Bearer ${SESSION.token}`);
      const body = JSON.parse(opts.body);
      expect(body.text).toBe("When must a board meeting be held?");
      expect(body.sources).toEqual(["companies_act_2013"]);
    });

    it("returns error envelope on HTTP 503", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({ detail: "overloaded" }, 503));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.ask(SESSION, { question: "test", task: "held_law" });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("HTTP_503");
      }
    });

    it("returns error on malformed JSON response", async () => {
      const fetcher = vi.fn().mockResolvedValue(new Response("not json", { status: 200 }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);

      await expect(engine.ask(SESSION, { question: "test", task: "held_law" })).rejects.toThrow();
    });
  });

  describe("getRun", () => {
    it("fetches run status by ID", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        run_id: "run-456",
        status: "RUNNING",
        created_at: "2026-12-02T00:00:00Z",
      }));

      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.getRun(SESSION, "run-456");

      expect(result).toEqual({
        ok: true,
        data: {
          runId: "run-456",
          status: "RUNNING",
          answer: undefined,
          citations: undefined,
          confidence: undefined,
          createdAt: "2026-12-02T00:00:00Z",
          completedAt: undefined,
        },
      });

      const [url] = fetcher.mock.calls[0];
      expect(url.toString()).toBe("http://localhost:8011/v2/runs/run-456");
    });
  });

  describe("cancelRun", () => {
    it("posts cancel and returns runId", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({ status: "CANCELLED" }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.cancelRun(SESSION, "run-789");

      expect(result).toEqual({ ok: true, data: { runId: "run-789" } });
      const [url, opts] = fetcher.mock.calls[0];
      expect(url.toString()).toBe("http://localhost:8011/v2/runs/run-789/cancel");
      expect(opts.method).toBe("POST");
    });
  });

  describe("unimplemented verbs", () => {
    it("throws PORT_NOT_IMPLEMENTED for stub verbs", () => {
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" });
      expect(() => engine.researchMulti(SESSION, { question: "q", bodies: [] })).toThrow("not yet wired");
      expect(() => engine.reviewDocument(SESSION, { documentId: "d", task: "document_review" })).toThrow("not yet wired");
      expect(() => engine.createDraft(SESSION, { templateId: "t", slots: [] })).toThrow("not yet wired");
    });
  });

  describe("identity bridge", () => {
    it("PlacedonSession structurally satisfies EngineSession", () => {
      const engineSession: EngineSession = SESSION;
      expect(engineSession.token).toBe(SESSION.token);
      expect(engineSession.actorId).toBe(SESSION.actorId);
      expect(engineSession.tenantId).toBe(SESSION.tenantId);
    });
  });
});
