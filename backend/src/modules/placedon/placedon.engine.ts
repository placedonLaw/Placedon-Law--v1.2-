/**
 * HTTP adapter implementing LegalEnginePort.
 *
 * Every method forwards to the Placedon gateway at PLACEDON_API_URL.
 * Auth: service auth (preferred) sends a service token with actor-forwarding
 * headers; legacy mode sends a user-obtained Bearer token. Mike code calls
 * this adapter through the placedon.service facade.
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

function sessionHeaders(session: EngineSession): Record<string, string> {
  const h: Record<string, string> = {
    authorization: `Bearer ${session.token}`,
    accept: "application/json",
  };
  if (session.actorId) h["x-placedon-actor-id"] = session.actorId;
  if (session.tenantId) h["x-placedon-tenant-id"] = session.tenantId;
  return h;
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
      ...sessionHeaders(session),
      "content-type": "application/json",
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
    headers: sessionHeaders(session),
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

function toTraceStep(raw: unknown): { stepId: string; kind: string; input: string; output?: string; durationMs: number } {
  const s = raw as Record<string, unknown>;
  return {
    stepId: String(s.step_id ?? s.stepId ?? ""),
    kind: String(s.kind ?? ""),
    input: String(s.input ?? ""),
    output: typeof s.output === "string" ? s.output : undefined,
    durationMs: typeof s.duration_ms === "number" ? s.duration_ms : 0,
  };
}

function toReviewFinding(raw: unknown): ReviewFinding {
  const f = raw as Record<string, unknown>;
  return {
    ruleId: String(f.rule_id ?? f.ruleId ?? ""),
    severity: String(f.severity ?? "MEDIUM").toUpperCase() as ReviewFinding["severity"],
    provision: String(f.provision ?? ""),
    description: String(f.description ?? ""),
    citation: f.citation ? toCitation(f.citation) : undefined,
  };
}

function toCompanyFact(raw: unknown): CompanyFact {
  const f = raw as Record<string, unknown>;
  return {
    key: String(f.field ?? f.key ?? ""),
    value: String(f.value ?? ""),
    source: String(f.source_label ?? f.source ?? ""),
    confidence: typeof f.confidence === "number" ? f.confidence : (f.confirmed === true ? 1 : 0),
  };
}

function toCalendarEvent(raw: unknown): CalendarEvent {
  const e = raw as Record<string, unknown>;
  return {
    eventId: String(e.event_id ?? e.eventId ?? ""),
    title: String(e.title ?? ""),
    dueDate: String(e.due_date ?? e.dueDate ?? ""),
    bodyOfLaw: String(e.body_of_law ?? e.bodyOfLaw ?? ""),
    provision: String(e.provision ?? ""),
  };
}

function toDraftVersion(raw: unknown): DraftVersion {
  const v = raw as Record<string, unknown>;
  return {
    versionId: String(v.version_id ?? v.versionId ?? ""),
    content: String(v.content ?? ""),
    slots: Array.isArray(v.slots) ? v.slots.map((s: Record<string, unknown>) => ({
      key: String(s.key ?? ""), label: String(s.label ?? ""), value: String(s.value ?? ""),
    })) : [],
    createdAt: String(v.created_at ?? v.createdAt ?? ""),
  };
}

function toVaultDocStatus(raw: Record<string, unknown>): VaultDocStatus {
  return {
    documentId: String(raw.document_id ?? raw.documentId ?? ""),
    status: String(raw.status ?? "PENDING").toUpperCase() as VaultDocStatus["status"],
    chunkCount: typeof raw.chunk_count === "number" ? raw.chunk_count : undefined,
  };
}

function toReviewTableStatus(raw: Record<string, unknown>): ReviewTableStatus {
  return {
    tableId: String(raw.grid_id ?? raw.tableId ?? ""),
    totalCells: typeof raw.total_cells === "number" ? raw.total_cells : 0,
    completedCells: typeof raw.completed_cells === "number" ? raw.completed_cells : 0,
    status: String(raw.status ?? "RUNNING").toUpperCase() as ReviewTableStatus["status"],
  };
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

    // --- Research ---
    async researchMulti(session, params) {
      const raw = await post(requireBase(), "v2/research/multi", session, {
        question: params.question,
        ...(params.bodies?.length ? { sources: params.bodies } : {}),
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async searchSources(session, params) {
      const raw = await post(requireBase(), "v2/sources/search", session, {
        query: params.query,
        ...(params.limit ? { limit: String(params.limit) } : {}),
      }, fetcher);
      return wrapResult(raw, (r) => {
        const rows = Array.isArray(r.rows) ? r.rows : [];
        return rows.map((row: Record<string, unknown>) => ({
          sourceId: String(row.source_id ?? row.sourceId ?? ""),
          title: String(row.title ?? ""),
          snippet: String(row.snippet ?? row.text ?? ""),
        }));
      });
    },

    async classifyIntent(session, params) {
      const raw = await post(requireBase(), "v2/intake/classify", session, {
        message: params.text,
      }, fetcher);
      return wrapResult(raw, (r) => ({
        task: String(r.task ?? "held_law") as LegalTask,
        confidence: typeof r.confidence === "number" ? r.confidence : 0,
      }));
    },

    async getCitation(session, citationId) {
      const raw = await post(requireBase(), "v2/citation/get", session, {
        citation_id: citationId,
      }, fetcher);
      return wrapResult(raw, (r) => toCitation(r));
    },

    // --- Runs lifecycle ---
    async getRunTrace(session, runId) {
      const raw = await get(requireBase(), `v2/runs/${encodeURIComponent(runId)}/trace`, session, fetcher);
      return wrapResult(raw, (r) => ({
        runId: String(r.run_id ?? runId),
        steps: Array.isArray(r.steps) ? r.steps.map(toTraceStep) : [],
      }));
    },

    async approveRun(session, runId) {
      const raw = await post(requireBase(), `v2/runs/approve/${encodeURIComponent(runId)}`, session, {
        item_ref: "*",
        reason: "Approved via Mike",
        quoted_span: "",
        quote_viewed: true,
      }, fetcher);
      return wrapResult(raw, () => ({ runId }));
    },

    async rejectRun(session, runId, reason) {
      const raw = await post(requireBase(), `v2/runs/reject/${encodeURIComponent(runId)}`, session, {
        item_ref: "*",
        reason,
        quoted_span: "",
      }, fetcher);
      return wrapResult(raw, () => ({ runId }));
    },

    async submitRun(session, runId) {
      const raw = await post(requireBase(), "v2/runs/submit", session, {
        intent: "research_question",
        args: { run_id: runId },
      }, fetcher);
      return wrapResult(raw, (r) => ({ runId: String(r.run_id ?? runId) }));
    },

    async previewRun(session, runId) {
      const raw = await get(requireBase(), `v2/runs/${encodeURIComponent(runId)}/preview`, session, fetcher);
      return wrapResult(raw, toRunResult);
    },

    // --- Document review ---
    async reviewDocument(session, params) {
      const raw = await post(requireBase(), "v2/review-document", session, {
        text: params.documentId,
        meeting_kind: "board",
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async reviewContract(session, params) {
      const raw = await post(requireBase(), "v2/review-contract", session, {
        text: params.documentId,
        ...(params.playbookId ? { playbook: params.playbookId } : {}),
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async redline(session, params) {
      const raw = await post(requireBase(), "v2/redline", session, {
        text: params.documentId,
        ...(params.playbookId ? { playbook: params.playbookId } : {}),
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async verifyDocument(session, documentId) {
      const raw = await post(requireBase(), "v2/document/verify", session, {
        text: documentId,
      }, fetcher);
      return wrapResult(raw, (r) => ({
        verified: r.verified === true || r.status === "verified",
        details: String(r.details ?? r.message ?? ""),
      }));
    },

    async checkDocument(session, documentId) {
      const raw = await post(requireBase(), "v2/document/check", session, {
        text: documentId,
      }, fetcher);
      return wrapResult(raw, (r) => ({
        findings: Array.isArray(r.findings) ? r.findings.map(toReviewFinding) : [],
      }));
    },

    async auditDocument(session, documentId) {
      const raw = await post(requireBase(), "v2/document/audit", session, {
        text: documentId,
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    // --- Drafting ---
    async createDraft(session, params) {
      const raw = await post(requireBase(), "v2/draft/create", session, {
        template_id: params.templateId,
        slots: params.slots,
        ...(params.matterId ? { matter_id: params.matterId } : {}),
      }, fetcher);
      return wrapResult(raw, (r) => ({
        draftId: String(r.draft_id ?? r.draftId ?? ""),
        runId: String(r.run_id ?? r.runId ?? ""),
      }));
    },

    async reviseDraft(session, params) {
      const raw = await post(requireBase(), "v2/draft/revise", session, {
        draft_id: params.draftId,
        instructions: params.instructions,
      }, fetcher);
      return wrapResult(raw, (r) => ({
        draftId: String(r.draft_id ?? params.draftId),
        runId: String(r.run_id ?? r.runId ?? ""),
      }));
    },

    async getDraftStatus(session, draftId) {
      const raw = await post(requireBase(), "v2/draft/status", session, {
        draft_id: draftId,
      }, fetcher);
      return wrapResult(raw, (r) => ({
        draftId: String(r.draft_id ?? draftId),
        status: String(r.status ?? "RUNNING").toUpperCase() as RunStatus,
      }));
    },

    async listDrafts(session, matterId) {
      const raw = await post(requireBase(), "v2/draft/list", session, {
        matter_id: matterId,
      }, fetcher);
      return wrapResult(raw, (r) => {
        const items = Array.isArray(r.drafts) ? r.drafts : [];
        return items.map((d: Record<string, unknown>) => ({
          draftId: String(d.draft_id ?? d.draftId ?? ""),
          title: String(d.title ?? ""),
          status: String(d.status ?? "RUNNING").toUpperCase() as RunStatus,
          createdAt: String(d.created_at ?? d.createdAt ?? ""),
        }));
      });
    },

    async getDraftVersions(session, draftId) {
      const raw = await post(requireBase(), "v2/draft/versions", session, {
        draft_id: draftId,
      }, fetcher);
      return wrapResult(raw, (r) => {
        const versions = Array.isArray(r.versions) ? r.versions : [];
        return versions.map(toDraftVersion);
      });
    },

    async diffDraftVersions(session, draftId, fromVersion, toVersion) {
      const raw = await post(requireBase(), "v2/draft/diff", session, {
        draft_id: draftId,
        from_version: fromVersion,
        to_version: toVersion,
      }, fetcher);
      return wrapResult(raw, (r) => ({ diff: String(r.diff ?? "") }));
    },

    async exportDraft(session, draftId, format) {
      const path = format === "docx"
        ? `v2/drafts/${encodeURIComponent(draftId)}/export.docx`
        : `v2/drafts/${encodeURIComponent(draftId)}/export.txt`;
      const raw = await get(requireBase(), path, session, fetcher);
      return wrapResult(raw, (r) => ({
        url: String(r.url ?? ""),
        expiresAt: String(r.expires_at ?? r.expiresAt ?? ""),
      }));
    },

    // --- Review tables ---
    async createReviewTable(session, params) {
      const raw = await post(requireBase(), "v2/review-table/create", session, {
        document_ids: params.documentIds,
        questions: params.questions,
      }, fetcher);
      return wrapResult(raw, (r) => ({ tableId: String(r.grid_id ?? r.tableId ?? "") }));
    },

    async getReviewTableStatus(session, tableId) {
      const raw = await post(requireBase(), "v2/review-table/status", session, {
        grid_id: tableId,
      }, fetcher);
      return wrapResult(raw, toReviewTableStatus);
    },

    async exportReviewTable(session, tableId) {
      const raw = await get(requireBase(), `v2/review_tables/${encodeURIComponent(tableId)}/export.csv`, session, fetcher);
      return wrapResult(raw, (r) => ({ csv: String(r.csv ?? r.content ?? "") }));
    },

    async listReviewTables(session) {
      const raw = await post(requireBase(), "v2/review-table/list", session, {}, fetcher);
      return wrapResult(raw, (r) => {
        const items = Array.isArray(r.tables) ? r.tables : [];
        return items.map((t: Record<string, unknown>) => ({
          tableId: String(t.grid_id ?? t.tableId ?? ""),
          status: String(t.status ?? ""),
          createdAt: String(t.created_at ?? t.createdAt ?? ""),
        }));
      });
    },

    async cancelReviewTable(session, tableId) {
      const raw = await post(requireBase(), "v2/review-table/cancel", session, {
        grid_id: tableId,
      }, fetcher);
      return wrapResult(raw, () => ({ tableId }));
    },

    // --- Vault ---
    async getVaultDocStatus(session, documentId) {
      const raw = await post(requireBase(), "v2/vault/status", session, {
        document_id: documentId,
      }, fetcher);
      return wrapResult(raw, toVaultDocStatus);
    },

    async findInVault(session, params) {
      const raw = await post(requireBase(), "v2/vault/find", session, {
        query: params.query,
        ...(params.limit ? { limit: String(params.limit) } : {}),
      }, fetcher);
      return wrapResult(raw, (r) => {
        const rows = Array.isArray(r.rows) ? r.rows : (Array.isArray(r.results) ? r.results : []);
        return rows.map((row: Record<string, unknown>) => ({
          chunkId: String(row.chunk_id ?? row.chunkId ?? ""),
          text: String(row.text ?? ""),
          score: typeof row.score === "number" ? row.score : 0,
        }));
      });
    },

    async verifyVaultDoc(session, documentId) {
      const raw = await post(requireBase(), "v2/vault/verify", session, {
        document_id: documentId,
      }, fetcher);
      return wrapResult(raw, (r) => ({
        verified: r.verified === true || r.status === "verified",
        details: String(r.details ?? r.message ?? ""),
      }));
    },

    async summarizeVaultDoc(session, documentId) {
      const raw = await post(requireBase(), "v2/vault/summarize", session, {
        document_id: documentId,
      }, fetcher);
      return wrapResult(raw, (r) => ({ summary: String(r.summary ?? "") }));
    },

    async researchFromVault(session, params) {
      const raw = await post(requireBase(), "v2/vault/research", session, {
        document_id: params.documentId,
        question: params.question,
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async compileFromVault(session, params) {
      const raw = await post(requireBase(), "v2/vault/compile", session, {
        document_ids: params.documentIds,
        question: params.question,
      }, fetcher);
      return wrapResult(raw, toRunResult);
    },

    async retryVaultIngest(session, documentId) {
      const raw = await post(requireBase(), "v2/vault/retry", session, {
        document_id: documentId,
      }, fetcher);
      return wrapResult(raw, toVaultDocStatus);
    },

    // --- Corporate data & events ---
    async assessEvent(session, params) {
      const raw = await post(requireBase(), "v2/events/assess", session, {
        event: params.eventDescription,
      }, fetcher);
      return wrapResult(raw, (r) => {
        const bodies = Array.isArray(r.bodies) ? r.bodies : [];
        return bodies.map((b: Record<string, unknown>) => ({
          bodyOfLaw: String(b.body_of_law ?? b.bodyOfLaw ?? b.body ?? ""),
          relevance: typeof b.relevance === "number" ? b.relevance : (typeof b.score === "number" ? b.score : 0),
        }));
      });
    },

    async extractCompanyFacts(session, documentId) {
      const raw = await post(requireBase(), "v2/company-facts/extract", session, {
        text: documentId,
        uploaded_on: new Date().toISOString().slice(0, 10),
      }, fetcher);
      return wrapResult(raw, (r) => {
        const facts = Array.isArray(r.facts) ? r.facts : [];
        return facts.map(toCompanyFact);
      });
    },

    async getCompanyProfile(session) {
      const raw = await post(requireBase(), "v2/company-profile/get", session, {}, fetcher);
      return wrapResult(raw, (r) => {
        const facts = Array.isArray(r.facts) ? r.facts : [];
        return facts.map(toCompanyFact);
      });
    },

    async setCompanyProfile(session, facts) {
      const raw = await post(requireBase(), "v2/company-profile/set", session, {
        facts: facts.map(f => ({
          field: f.key,
          value: f.value,
          source_label: f.source,
          confirmed: f.confidence >= 0.5,
        })),
        reason: "Updated via Mike",
      }, fetcher);
      return wrapResult(raw, (r) => ({
        updated: typeof r.updated === "number" ? r.updated : (typeof r.count === "number" ? r.count : facts.length),
      }));
    },

    async getUpcomingDeadlines(session, params) {
      const raw = await post(requireBase(), "v2/calendar/upcoming", session, {
        ...(params.days ? { days: params.days } : {}),
      }, fetcher);
      return wrapResult(raw, (r) => {
        const events = Array.isArray(r.events) ? r.events : [];
        return events.map(toCalendarEvent);
      });
    },
  };
}
