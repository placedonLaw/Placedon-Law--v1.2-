import { createHash } from "node:crypto";
import type { Db } from "../../lib/supabase";
import { failure, internalFailure, ok, type ServiceResult } from "../../lib/serviceResult";
import type { LegalOrchestrationPlan, LegalTaskClassification } from "./legalResearch.orchestration";
import type { LegalTask } from "./legalResearch.policy";

export type LegalResearchRunStatus =
  | "NEEDS_CLARIFICATION"
  | "BLOCKED"
  | "QUEUED"
  | "RUNNING"
  | "VERIFIED"
  | "PARTIAL"
  | "NEEDS_LAWYER"
  | "ABSTAINED"
  | "UNANSWERED"
  | "FAILED"
  | "CANCELLED";

export type LegalResearchRun = {
  id: string;
  chat_id: string;
  user_id: string;
  organization_id: string | null;
  project_id: string | null;
  request_id: string;
  question: string;
  task: LegalTask | null;
  classification: LegalTaskClassification;
  requested_source_ids: string[];
  public_web_consent: boolean;
  status: LegalResearchRunStatus;
  blocked_reason: string | null;
  orchestration: LegalOrchestrationPlan | null;
  result: Record<string, unknown> | null;
  trace: Record<string, unknown>[];
  created_at: string;
  updated_at: string;
};

const RUN_COLUMNS = "id, chat_id, user_id, organization_id, project_id, request_id, question, task, classification, requested_source_ids, public_web_consent, status, blocked_reason, orchestration, result, trace, created_at, updated_at";
const RUN_LEASE_MS = 5 * 60 * 1000;

function requestHash(input: {
  question: string;
  task: LegalTask | null;
  sourceIds: readonly string[];
  publicWebConsent: boolean;
  orchestration: LegalOrchestrationPlan | null;
}): string {
  return createHash("sha256").update(JSON.stringify({
    question: input.question,
    task: input.task,
    sourceIds: [...new Set(input.sourceIds)].sort(),
    publicWebConsent: input.publicWebConsent,
    mode: input.orchestration?.mode ?? "ASK",
  })).digest("hex");
}

export async function createLegalResearchRun(db: Db, input: {
  chatId: string;
  userId: string;
  organizationId: string | null;
  projectId: string | null;
  requestId: string;
  question: string;
  task: LegalTask | null;
  classification: LegalTaskClassification;
  sourceIds: string[];
  publicWebConsent: boolean;
  status: LegalResearchRunStatus;
  blockedReason: string | null;
  orchestration: LegalOrchestrationPlan | null;
  result?: Record<string, unknown> | null;
  executionToken?: string | null;
  trace: Record<string, unknown>[];
}): Promise<ServiceResult<{ run: LegalResearchRun; replay: boolean; executionToken: string | null }>> {
  const hash = requestHash(input);
  const row = {
    chat_id: input.chatId,
    user_id: input.userId,
    organization_id: input.organizationId,
    project_id: input.projectId,
    request_id: input.requestId,
    request_hash: hash,
    question: input.question,
    task: input.task,
    classification: input.classification,
    requested_source_ids: [...new Set(input.sourceIds)],
    public_web_consent: input.publicWebConsent,
    status: input.status,
    blocked_reason: input.blockedReason,
    orchestration: input.orchestration,
    result: input.result ?? null,
    trace: input.trace,
    execution_token: input.executionToken ?? null,
    lease_expires_at: input.status === "RUNNING" ? new Date(Date.now() + RUN_LEASE_MS).toISOString() : null,
  };

  const inserted = await db.from("legal_research_runs").insert(row).select(RUN_COLUMNS).single();
  if (!inserted.error && inserted.data) {
    return ok({ run: inserted.data as LegalResearchRun, replay: false, executionToken: input.executionToken ?? null });
  }
  if (inserted.error?.code !== "23505") return internalFailure(inserted.error ?? new Error("Legal research run insert returned no row"));

  const existing = await db.from("legal_research_runs").select(`${RUN_COLUMNS}, request_hash, execution_token`)
    .eq("user_id", input.userId).eq("chat_id", input.chatId).eq("request_id", input.requestId)
    .maybeSingle();
  if (existing.error) return internalFailure(existing.error);
  const stored = existing.data as (LegalResearchRun & { request_hash?: string; execution_token?: string | null }) | null;
  if (!stored) return internalFailure(new Error("Idempotent legal research run could not be loaded"));
  const { request_hash: storedHash, execution_token: executionToken, ...runFields } = stored;
  if (storedHash !== hash) {
    return failure("conflict", "This request identifier has already been used for a different question.", "legal_research_request_conflict");
  }
  return ok({
    run: runFields,
    replay: true,
    executionToken: executionToken ?? null,
  });
}

/** Renew only the lease owner; a displaced process cannot extend its lease. */
export async function renewLegalResearchRunLease(db: Db, input: {
  userId: string;
  runId: string;
  executionToken: string;
}): Promise<ServiceResult<boolean>> {
  const { data, error } = await db.from("legal_research_runs").update({
    lease_expires_at: new Date(Date.now() + RUN_LEASE_MS).toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", input.runId).eq("user_id", input.userId).eq("status", "RUNNING")
    .eq("execution_token", input.executionToken).select("id").maybeSingle();
  if (error) return internalFailure(error);
  return ok(Boolean(data));
}

/** Complete a claimed run once; RUNNING is a compare-and-set guard. */
export async function finalizeLegalResearchRun(db: Db, input: {
  userId: string;
  runId: string;
  executionToken: string;
  status: Exclude<LegalResearchRunStatus, "RUNNING" | "QUEUED">;
  blockedReason: string | null;
  result: Record<string, unknown> | null;
  trace: Record<string, unknown>[];
}): Promise<ServiceResult<LegalResearchRun>> {
  const { data, error } = await db.from("legal_research_runs").update({
    status: input.status,
    blocked_reason: input.blockedReason,
    result: input.result,
    trace: input.trace,
    updated_at: new Date().toISOString(),
    execution_token: null,
    lease_expires_at: null,
  }).eq("id", input.runId).eq("user_id", input.userId).eq("status", "RUNNING")
    .eq("execution_token", input.executionToken)
    .select(RUN_COLUMNS).maybeSingle();
  if (error) return internalFailure(error);
  if (!data) return internalFailure(new Error("Legal research run was not in a finalizable state"));
  return ok(data as LegalResearchRun);
}

/** Mark abandoned reservations failed; never re-execute uncertain side effects. */
export async function expireStaleLegalResearchRun(db: Db, input: {
  userId: string;
  runId: string;
  staleBefore: string;
}): Promise<ServiceResult<LegalResearchRun | null>> {
  const { data, error } = await db.from("legal_research_runs").update({
    status: "FAILED",
    blocked_reason: "WORKFLOW_RESERVATION_EXPIRED",
    trace: [{ step: "workflow_execution", status: "FAILED", reason: "WORKFLOW_RESERVATION_EXPIRED" }],
    updated_at: new Date().toISOString(),
    execution_token: null,
    lease_expires_at: null,
  }).eq("id", input.runId).eq("user_id", input.userId).eq("status", "RUNNING")
    .lt("lease_expires_at", input.staleBefore).select(RUN_COLUMNS).maybeSingle();
  if (error) return internalFailure(error);
  return ok(data ? data as LegalResearchRun : null);
}

export async function getLegalResearchRun(db: Db, input: {
  userId: string;
  runId: string;
}): Promise<ServiceResult<LegalResearchRun>> {
  const { data, error } = await db.from("legal_research_runs").select(RUN_COLUMNS)
    .eq("id", input.runId).eq("user_id", input.userId).maybeSingle();
  if (error) return internalFailure(error);
  if (!data) return failure("not_found", "Legal research run not found.", "legal_research_run_not_found");
  return ok(data as LegalResearchRun);
}

export async function listLegalResearchRuns(db: Db, input: {
  chatId: string;
  userId: string;
  limit: number;
  before?: { createdAt: string; id: string };
}): Promise<ServiceResult<LegalResearchRun[]>> {
  if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 101) {
    return failure("validation", "The run limit must be between 1 and 101.");
  }
  let query = db.from("legal_research_runs").select(RUN_COLUMNS)
    .eq("chat_id", input.chatId).eq("user_id", input.userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    ;
  if (input.before) {
    // Timestamp and UUID have already been validated by the route. The OR
    // preserves rows with equal timestamps using the id tie-breaker.
    query = query.or(`created_at.lt.${input.before.createdAt},and(created_at.eq.${input.before.createdAt},id.lt.${input.before.id})`);
  }
  const { data, error } = await query.limit(input.limit);
  if (error) return internalFailure(error);
  return ok((data ?? []) as LegalResearchRun[]);
}
