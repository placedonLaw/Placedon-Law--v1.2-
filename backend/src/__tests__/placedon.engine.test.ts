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

  describe("researchMulti", () => {
    it("posts to v2/research/multi", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        run_id: "rm-1", status: "ANSWERED", answer: "Multi-body answer",
        created_at: "2026-12-02T00:00:00Z",
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.researchMulti(SESSION, { question: "stamp duty?", bodies: ["companies_act"] });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data.runId).toBe("rm-1");
      expect(fetcher.mock.calls[0][0].toString()).toBe("http://localhost:8011/v2/research/multi");
    });
  });

  describe("reviewDocument", () => {
    it("posts to v2/review-document", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        run_id: "rd-1", status: "ANSWERED", created_at: "2026-12-02T00:00:00Z",
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.reviewDocument(SESSION, { documentId: "doc-text", task: "document_review" });
      expect(result.ok).toBe(true);
      expect(fetcher.mock.calls[0][0].toString()).toBe("http://localhost:8011/v2/review-document");
    });
  });

  describe("reviewContract", () => {
    it("posts to v2/review-contract with optional playbook", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        run_id: "rc-1", status: "ANSWERED", created_at: "2026-12-02T00:00:00Z",
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.reviewContract(SESSION, { documentId: "contract-text", playbookId: "nda_v1" });
      expect(result.ok).toBe(true);
      const body = JSON.parse(fetcher.mock.calls[0][1].body);
      expect(body.playbook).toBe("nda_v1");
    });
  });

  describe("getRunTrace", () => {
    it("fetches trace steps", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        run_id: "rt-1",
        steps: [{ step_id: "s1", kind: "search", input: "q", output: "a", duration_ms: 42 }],
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.getRunTrace(SESSION, "rt-1");
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.steps).toHaveLength(1);
        expect(result.data.steps[0].durationMs).toBe(42);
      }
    });
  });

  describe("vault", () => {
    it("findInVault posts to v2/vault/find", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        rows: [{ chunk_id: "c1", text: "section 173", score: 0.9 }],
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.findInVault(SESSION, { query: "board meeting", limit: 5 });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data[0].chunkId).toBe("c1");
        expect(result.data[0].score).toBe(0.9);
      }
    });

    it("getVaultDocStatus posts to v2/vault/status", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        document_id: "d1", status: "READY", chunk_count: 12,
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.getVaultDocStatus(SESSION, "d1");
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data.chunkCount).toBe(12);
    });
  });

  describe("company profile", () => {
    it("getCompanyProfile posts to v2/company-profile/get", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        facts: [{ field: "company_class", value: "private", source_label: "MCA", confirmed: true }],
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.getCompanyProfile(SESSION);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data[0].key).toBe("company_class");
        expect(result.data[0].confidence).toBe(1);
      }
    });

    it("setCompanyProfile posts to v2/company-profile/set", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({ updated: 2 }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.setCompanyProfile(SESSION, [
        { key: "listed", value: "no", source: "user", confidence: 1 },
        { key: "cin", value: "U12345", source: "MCA", confidence: 0.9 },
      ]);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data.updated).toBe(2);
    });
  });

  describe("events", () => {
    it("assessEvent posts to v2/events/assess", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        bodies: [{ body_of_law: "Companies Act 2013", relevance: 0.95 }],
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.assessEvent(SESSION, { eventDescription: "share_allotment" });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data[0].bodyOfLaw).toBe("Companies Act 2013");
      }
    });
  });

  describe("classifyIntent", () => {
    it("posts to v2/intake/classify", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        task: "document_review", confidence: 0.88,
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.classifyIntent(SESSION, { text: "review this board resolution" });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.task).toBe("document_review");
        expect(result.data.confidence).toBe(0.88);
      }
    });
  });

  describe("createDraft", () => {
    it("posts to v2/draft/create", async () => {
      const fetcher = vi.fn().mockResolvedValue(jsonResponse({
        draft_id: "dr-1", run_id: "run-dr-1",
      }));
      const engine = createLegalEngine({ PLACEDON_API_URL: "http://localhost:8011" }, fetcher);
      const result = await engine.createDraft(SESSION, { templateId: "t1", slots: [{ key: "name", label: "Name", value: "Acme" }] });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data.draftId).toBe("dr-1");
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
