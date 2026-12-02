/**
 * HTTP adapter implementing LegalEnginePort.
 *
 * Every method forwards to the Placedon gateway at PLACEDON_API_URL.
 * Auth: each call uses the PlacedonSession token as a Bearer header.
 * Mike code calls this adapter through the placedon.service facade.
 *
 * Only implemented verbs are wired; unimplemented ones throw PORT_NOT_IMPLEMENTED.
 */

import type {
  LegalEnginePort,
  EngineSession,
  EngineResult,
  RunResult,
  RunTrace,
  Citation,
  ReviewTableStatus,
  DraftVersion,
  DraftSlot,
  VaultDocStatus,
  CompanyFact,
  CalendarEvent,
  ReviewFinding,
  RunStatus,
  LegalTask,
} from "../../lib/legalEnginePort";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 60_000;

function notImplemented(): never {
  const err: EngineResult<never> = { ok: false, code: "PORT_NOT_IMPLEMENTED", message: "This verb is not yet wired to the Placedon engine." };
  throw Object.assign(new Error(err.message), { engineResult: err });
}

function engineConfig(env: NodeJS.ProcessEnv = process.env): URL | null {
  const raw = env.PLACEDON_API_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    return url;
  } catch {
    return null;
  }
}

async function readBounded(response: Response): Promise<string> {
  if (!response.body) throw new Error("Empty response body");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("Response too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

async function post(
  baseUrl: URL,
  path: string,
  session: EngineSession,
  body: Record<string, unknown>,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<Record<string, unknown>> {
  const response = await fetcher(new URL(path, baseUrl), {
    method: "POST",
    headers: {
      authorization: `Bearer ${session.token}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store" as RequestCache,
    redirect: "error" as RequestRedirect,
  });
  if (!response.ok) {
    const text = await readBounded(response).catch(() => "");
    return { ok: false, code: `HTTP_${response.status}`, message: text || response.statusText };
  }
  const raw = await readBounded(response);
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, code: "INVALID_RESPONSE", message: "Non-object response from engine" };
  }
  return parsed as Record<string, unknown>;
}

async function get(
  baseUrl: URL,
  path: string,
  session: EngineSession,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<Record<string, unknown>> {
  const response = await fetcher(new URL(path, baseUrl), {
    method: "GET",
    headers: {
      authorization: `Bearer ${session.token}`,
      accept: "application/json",
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store" as RequestCache,
    redirect: "error" as RequestRedirect,
  });
  if (!response.ok) {
    const text = await readBounded(response).catch(() => "");
    return { ok: false, code: `HTTP_${response.status}`, message: text || response.statusText };
  }
  const raw = await readBounded(response);
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, code: "INVALID_RESPONSE", message: "Non-object response from engine" };
  }
  return parsed as Record<string, unknown>;
}

function toRunResult(raw: Record<string, unknown>): RunResult {
  return {
    runId: String(raw.run_id ?? raw.runId ?? ""),
    status: (String(raw.status ?? "FAILED")).toUpperCase() as RunStatus,
    answer: typeof raw.answer === "string" ? raw.answer : undefined,
    citations: Array.isArray(raw.citations) ? raw.citations.map(toCitation) : undefined,
    confidence: typeof raw.confidence === "number" ? raw.confidence : undefined,
    createdAt: String(raw.created_at ?? raw.createdAt ?? new Date().toISOString()),
    completedAt: typeof raw.completed_at === "string" ? raw.completed_at : typeof raw.completedAt === "string" ? raw.completedAt : undefined,
  };
}

function toCitation(raw: unknown): Citation {
  const c = raw as Record<string, unknown>;
  return {
    citationId: String(c.citation_id ?? c.citationId ?? ""),
    sourceId: String(c.source_id ?? c.sourceId ?? ""),
    provision: typeof c.provision === "string" ? c.provision : undefined,
    text: String(c.text ?? ""),
    pageRef: typeof c.page_ref === "string" ? c.page_ref : undefined,
    uri: typeof c.uri === "string" ? c.uri : undefined,
  };
}

function wrapResult<T>(raw: Record<string, unknown>, transform: (r: Record<string, unknown>) => T): EngineResult<T> {
  if (raw.ok === false || raw.code) {
    return { ok: false, code: String(raw.code ?? "UNKNOWN"), message: String(raw.message ?? "") };
  }
  try {
    return { ok: true, data: transform(raw) };
  } catch {
    return { ok: false, code: "TRANSFORM_ERROR", message: "Failed to parse engine response" };
  }
}

export function createLegalEngine(
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = globalThis.fetch,
): LegalEnginePort {
  const baseUrl = engineConfig(env);

  function requireBase(): URL {
    if (!baseUrl) throw Object.assign(new Error("PLACEDON_API_URL not configured"), {
      engineResult: { ok: false as const, code: "NOT_CONFIGURED", message: "Legal engine not configured" },
    });
    return baseUrl;
  }

  return {
    async ask(session, params) {
      const raw = await post(requireBase(), "v2/conversation/send", session, {
        text: params.question,
        task: params.task,
        ...(params.sourceIds?.length ? { sources: params.sourceIds } : {}),
        ...(params.matterId ? { matter_id: params.matterId } : {}),
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async getRun(session, runId) {
      const raw = await get(requireBase(), `v2/runs/${encodeURIComponent(runId)}`, session, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async cancelRun(session, runId) {
      const raw = await post(requireBase(), `v2/runs/${encodeURIComponent(runId)}/cancel`, session, {}, fetcher);
      return wrapResult(raw, () => ({ runId }));
    },

    // --- Stubs for unimplemented verbs ---
    researchMulti() { return notImplemented(); },
    searchSources() { return notImplemented(); },
    classifyIntent() { return notImplemented(); },
    getCitation() { return notImplemented(); },
    getRunTrace() { return notImplemented(); },
    approveRun() { return notImplemented(); },
    rejectRun() { return notImplemented(); },
    submitRun() { return notImplemented(); },
    previewRun() { return notImplemented(); },
    reviewDocument() { return notImplemented(); },
    reviewContract() { return notImplemented(); },
    redline() { return notImplemented(); },
    verifyDocument() { return notImplemented(); },
    checkDocument() { return notImplemented(); },
    auditDocument() { return notImplemented(); },
    createDraft() { return notImplemented(); },
    reviseDraft() { return notImplemented(); },
    getDraftStatus() { return notImplemented(); },
    listDrafts() { return notImplemented(); },
    getDraftVersions() { return notImplemented(); },
    diffDraftVersions() { return notImplemented(); },
    exportDraft() { return notImplemented(); },
    createReviewTable() { return notImplemented(); },
    getReviewTableStatus() { return notImplemented(); },
    exportReviewTable() { return notImplemented(); },
    listReviewTables() { return notImplemented(); },
    cancelReviewTable() { return notImplemented(); },
    getVaultDocStatus() { return notImplemented(); },
    findInVault() { return notImplemented(); },
    verifyVaultDoc() { return notImplemented(); },
    summarizeVaultDoc() { return notImplemented(); },
    researchFromVault() { return notImplemented(); },
    compileFromVault() { return notImplemented(); },
    retryVaultIngest() { return notImplemented(); },
    assessEvent() { return notImplemented(); },
    extractCompanyFacts() { return notImplemented(); },
    getCompanyProfile() { return notImplemented(); },
    setCompanyProfile() { return notImplemented(); },
    getUpcomingDeadlines() { return notImplemented(); },
  };
}
