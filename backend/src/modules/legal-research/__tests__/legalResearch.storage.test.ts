import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Db } from "../../../lib/supabase";
import { createLegalResearchRun, expireStaleLegalResearchRun, finalizeLegalResearchRun, getLegalResearchRun, listLegalResearchRuns, renewLegalResearchRunLease } from "../legalResearch.storage";

const baseInput = {
  chatId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  organizationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  projectId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  requestId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  question: "What does section 173 say?",
  task: "held_law" as const,
  classification: { status: "CLASSIFIED", task: "held_law", method: "RULE_BASED" } as const,
  sourceIds: ["in.companies_act_2013"],
  publicWebConsent: false,
  status: "BLOCKED" as const,
  blockedReason: "NO_ELIGIBLE_SOURCE",
  orchestration: null,
  result: null,
  trace: [{ step: "model_generation", status: "NOT_RUN" }],
};

function makeDb(options: {
  insert?: { data?: unknown; error?: unknown };
  existing?: { data?: unknown; error?: unknown };
  listed?: { data?: unknown; error?: unknown };
  selected?: { data?: unknown; error?: unknown };
}) {
  const insert = vi.fn(() => builder);
  const update = vi.fn(() => builder);
  const select = vi.fn(() => builder);
  const eq = vi.fn(() => builder);
  const single = vi.fn(async () => options.insert ?? { data: null, error: null });
  const maybeSingle = vi.fn(async () => options.existing ?? options.selected ?? { data: null, error: null });
  const order = vi.fn(() => builder);
  const or = vi.fn(() => builder);
  const lt = vi.fn(() => builder);
  const limit = vi.fn(() => Promise.resolve(options.listed ?? { data: [], error: null }));
  const builder: Record<string, unknown> = {
    insert, update, select, eq, lt, single, maybeSingle, order, or, limit,
  };
  return {
    db: { from: vi.fn(() => builder) } as unknown as Db,
    calls: { insert, update, select, eq, lt, single, maybeSingle, order, or, limit },
  };
}

const hash = createHash("sha256").update(JSON.stringify({
  question: baseInput.question,
  task: baseInput.task,
  sourceIds: baseInput.sourceIds,
  publicWebConsent: baseInput.publicWebConsent,
  mode: "ASK",
})).digest("hex");

const savedRun = {
  id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  chat_id: baseInput.chatId,
  user_id: baseInput.userId,
  organization_id: baseInput.organizationId,
  project_id: baseInput.projectId,
  request_id: baseInput.requestId,
  question: baseInput.question,
  task: baseInput.task,
  classification: baseInput.classification,
  requested_source_ids: baseInput.sourceIds,
  public_web_consent: false,
  status: "BLOCKED",
  blocked_reason: "NO_ELIGIBLE_SOURCE",
  orchestration: null,
  result: null,
  trace: baseInput.trace,
  created_at: "2026-11-30T00:00:00.000Z",
  updated_at: "2026-11-30T00:00:00.000Z",
};

describe("native legal research run storage", () => {
  it("stores the run with a deterministic request hash", async () => {
    const { db, calls } = makeDb({ insert: { data: savedRun, error: null } });
    const result = await createLegalResearchRun(db, baseInput);
    expect(result).toMatchObject({ ok: true, data: { replay: false, run: savedRun } });
    expect(calls.insert).toHaveBeenCalledWith(expect.objectContaining({
      request_hash: hash,
      chat_id: baseInput.chatId,
      user_id: baseInput.userId,
      organization_id: baseInput.organizationId,
      project_id: baseInput.projectId,
      status: "BLOCKED",
    }));
  });

  it("persists generated claims and the reviewer task reference in the actor-scoped run", async () => {
    const resultPayload = {
      claims: [{ text: "A reviewed claim", citations: [{ passageId: "p1", quote: "exact passage" }] }],
      reviewer_task_id: "review-1",
    };
    const { db, calls } = makeDb({ insert: { data: { ...savedRun, status: "NEEDS_LAWYER", result: resultPayload }, error: null } });
    const stored = await createLegalResearchRun(db, {
      ...baseInput,
      status: "NEEDS_LAWYER",
      blockedReason: null,
      result: resultPayload,
    });
    expect(stored).toMatchObject({ ok: true, data: { run: { result: resultPayload } } });
    expect(calls.insert).toHaveBeenCalledWith(expect.objectContaining({ result: resultPayload }));
  });

  it("finalizes a claimed run only while it is still RUNNING and owned by the actor", async () => {
    const resultPayload = { claims: [{ text: "A claim" }], reviewer_task_id: "review-1" };
    const finalized = { ...savedRun, status: "NEEDS_LAWYER", blocked_reason: null, result: resultPayload };
    const { db, calls } = makeDb({ selected: { data: finalized, error: null } });
    const result = await finalizeLegalResearchRun(db, {
      userId: baseInput.userId,
      runId: savedRun.id,
      executionToken: "execution-token-1",
      status: "NEEDS_LAWYER",
      blockedReason: null,
      result: resultPayload,
      trace: [{ step: "lawyer_review", status: "COMPLETED" }],
    });
    expect(result).toMatchObject({ ok: true, data: { result: resultPayload, status: "NEEDS_LAWYER" } });
    expect(calls.update).toHaveBeenCalledWith(expect.objectContaining({
      status: "NEEDS_LAWYER", result: resultPayload,
    }));
    expect(calls.eq).toHaveBeenCalledWith("id", savedRun.id);
    expect(calls.eq).toHaveBeenCalledWith("user_id", baseInput.userId);
    expect(calls.eq).toHaveBeenCalledWith("status", "RUNNING");
    expect(calls.eq).toHaveBeenCalledWith("execution_token", "execution-token-1");
  });

  it("renews only the active execution token's RUNNING lease", async () => {
    const { db, calls } = makeDb({ selected: { data: { id: savedRun.id }, error: null } });
    const result = await renewLegalResearchRunLease(db, {
      userId: baseInput.userId,
      runId: savedRun.id,
      executionToken: "execution-token-1",
    });
    expect(result).toMatchObject({ ok: true, data: true });
    expect(calls.eq).toHaveBeenCalledWith("user_id", baseInput.userId);
    expect(calls.eq).toHaveBeenCalledWith("status", "RUNNING");
    expect(calls.eq).toHaveBeenCalledWith("execution_token", "execution-token-1");
  });

  it("expires only an old RUNNING reservation, never executing it again", async () => {
    const expired = { ...savedRun, status: "FAILED", blocked_reason: "WORKFLOW_RESERVATION_EXPIRED" };
    const { db, calls } = makeDb({ selected: { data: expired, error: null } });
    const staleBefore = "2026-11-30T00:00:00.000Z";
    const result = await expireStaleLegalResearchRun(db, {
      userId: baseInput.userId,
      runId: savedRun.id,
      staleBefore,
    });
    expect(result).toMatchObject({ ok: true, data: { status: "FAILED", blocked_reason: "WORKFLOW_RESERVATION_EXPIRED" } });
    expect(calls.update).toHaveBeenCalledWith(expect.objectContaining({ status: "FAILED" }));
    expect(calls.eq).toHaveBeenCalledWith("status", "RUNNING");
    expect(calls.lt).toHaveBeenCalledWith("lease_expires_at", staleBefore);
  });

  it("returns the original run for an identical idempotent retry", async () => {
    const privateToken = "private-execution-token";
    const { db } = makeDb({
      insert: { data: null, error: { code: "23505" } },
      existing: { data: { ...savedRun, request_hash: hash, execution_token: privateToken }, error: null },
    });
    const result = await createLegalResearchRun(db, baseInput);
    expect(result).toMatchObject({
      ok: true,
      data: { replay: true, run: savedRun, executionToken: privateToken },
    });
    expect(result.ok && "execution_token" in result.data.run).toBe(false);
    expect(result.ok && "request_hash" in result.data.run).toBe(false);
  });

  it("rejects reuse of an idempotency key for a different question", async () => {
    const { db } = makeDb({
      insert: { data: null, error: { code: "23505" } },
      existing: { data: { ...savedRun, request_hash: "0".repeat(64) }, error: null },
    });
    const result = await createLegalResearchRun(db, baseInput);
    expect(result).toMatchObject({
      ok: false,
      kind: "conflict",
      code: "legal_research_request_conflict",
    });
  });

  it("scopes run lookup to the authenticated actor", async () => {
    const { db, calls } = makeDb({ selected: { data: savedRun, error: null } });
    const result = await getLegalResearchRun(db, { userId: baseInput.userId, runId: savedRun.id });
    expect(result).toMatchObject({ ok: true, data: savedRun });
    expect(calls.eq).toHaveBeenCalledWith("id", savedRun.id);
    expect(calls.eq).toHaveBeenCalledWith("user_id", baseInput.userId);
  });

  it("scopes cursor-paginated chat history to the actor and preserves the timestamp tie-breaker", async () => {
    const { db, calls } = makeDb({ listed: { data: [savedRun], error: null } });
    const before = { createdAt: "2026-11-30T00:00:00.000Z", id: savedRun.id };
    const result = await listLegalResearchRuns(db, { chatId: baseInput.chatId, userId: baseInput.userId, limit: 101, before });
    expect(result).toMatchObject({ ok: true, data: [savedRun] });
    expect(calls.eq).toHaveBeenCalledWith("chat_id", baseInput.chatId);
    expect(calls.eq).toHaveBeenCalledWith("user_id", baseInput.userId);
    expect(calls.order).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(calls.order).toHaveBeenCalledWith("id", { ascending: false });
    expect(calls.or).toHaveBeenCalledWith(`created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`);
    expect(calls.limit).toHaveBeenCalledWith(101);
    expect(await listLegalResearchRuns(db, { chatId: baseInput.chatId, userId: baseInput.userId, limit: 102 })).toMatchObject({
      ok: false, kind: "validation",
    });
  });
});
