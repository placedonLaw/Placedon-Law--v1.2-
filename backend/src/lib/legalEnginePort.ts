/**
 * LegalEnginePort — stable contract between Mike and the Placedon legal engine.
 *
 * Every method maps to a Placedon gateway verb marked PORT in the migration
 * matrix. The runtime adapter (placedon.service) implements this interface by
 * forwarding to PLACEDON_API_URL. Mike modules depend on this port, never on
 * the HTTP transport directly.
 *
 * Auth: every call takes a PlacedonSession obtained via connectPlacedonUser.
 * The adapter attaches the session token as a Bearer header. Mike code never
 * touches the raw token.
 */

/** Task categories the engine recognizes. Duplicated from policy to keep lib/ dependency-free. */
export type LegalTask =
  | "held_law"
  | "case_discovery"
  | "live_docket"
  | "document_review"
  | "drafting";

/** Opaque session the engine adapter uses to authenticate with the upstream. */
export type EngineSession = {
  readonly token: string;
  readonly actorId: string;
  readonly tenantId: string;
};

// ---------------------------------------------------------------------------
// Shared result envelope
// ---------------------------------------------------------------------------

export type EngineResult<T> = {
  ok: true;
  data: T;
} | {
  ok: false;
  code: string;
  message: string;
};

// ---------------------------------------------------------------------------
// Run lifecycle (runs.*)
// ---------------------------------------------------------------------------

export type RunStatus =
  | "QUEUED"
  | "RUNNING"
  | "ANSWERED"
  | "PARTIAL"
  | "NEEDS_LAWYER"
  | "ABSTAINED"
  | "FAILED"
  | "CANCELLED";

export type RunResult = {
  runId: string;
  status: RunStatus;
  answer?: string;
  citations?: readonly Citation[];
  confidence?: number;
  createdAt: string;
  completedAt?: string;
};

export type RunTrace = {
  runId: string;
  steps: readonly TraceStep[];
};

export type TraceStep = {
  stepId: string;
  kind: string;
  input: string;
  output?: string;
  durationMs: number;
};

// ---------------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------------

export type Citation = {
  citationId: string;
  sourceId: string;
  provision?: string;
  text: string;
  pageRef?: string;
  uri?: string;
};

// ---------------------------------------------------------------------------
// Document review & drafting
// ---------------------------------------------------------------------------

export type ReviewFinding = {
  ruleId: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  provision: string;
  description: string;
  citation?: Citation;
};

export type DraftSlot = {
  key: string;
  label: string;
  value: string;
};

export type DraftVersion = {
  versionId: string;
  content: string;
  slots: readonly DraftSlot[];
  createdAt: string;
};

// ---------------------------------------------------------------------------
// Review tables (H4 grid)
// ---------------------------------------------------------------------------

export type ReviewTableStatus = {
  tableId: string;
  totalCells: number;
  completedCells: number;
  status: "RUNNING" | "COMPLETED" | "CANCELLED" | "FAILED";
};

// ---------------------------------------------------------------------------
// Corporate data
// ---------------------------------------------------------------------------

export type CompanyFact = {
  key: string;
  value: string;
  source: string;
  confidence: number;
};

export type CalendarEvent = {
  eventId: string;
  title: string;
  dueDate: string;
  bodyOfLaw: string;
  provision: string;
};

// ---------------------------------------------------------------------------
// Vault analysis
// ---------------------------------------------------------------------------

export type VaultDocStatus = {
  documentId: string;
  status: "PENDING" | "INGESTING" | "READY" | "FAILED";
  chunkCount?: number;
};

// ---------------------------------------------------------------------------
// The port interface
// ---------------------------------------------------------------------------

export interface LegalEnginePort {
  // --- Research & Ask ---
  ask(session: EngineSession, params: {
    question: string;
    task: LegalTask;
    sourceIds?: readonly string[];
    matterId?: string;
  }): Promise<EngineResult<RunResult>>;

  researchMulti(session: EngineSession, params: {
    question: string;
    bodies: readonly string[];
  }): Promise<EngineResult<RunResult>>;

  searchSources(session: EngineSession, params: {
    query: string;
    limit?: number;
  }): Promise<EngineResult<readonly { sourceId: string; title: string; snippet: string }[]>>;

  classifyIntent(session: EngineSession, params: {
    text: string;
  }): Promise<EngineResult<{ task: LegalTask; confidence: number }>>;

  getCitation(session: EngineSession, citationId: string): Promise<EngineResult<Citation>>;

  // --- Runs lifecycle ---
  getRun(session: EngineSession, runId: string): Promise<EngineResult<RunResult>>;
  getRunTrace(session: EngineSession, runId: string): Promise<EngineResult<RunTrace>>;
  approveRun(session: EngineSession, runId: string): Promise<EngineResult<{ runId: string }>>;
  rejectRun(session: EngineSession, runId: string, reason: string): Promise<EngineResult<{ runId: string }>>;
  submitRun(session: EngineSession, runId: string): Promise<EngineResult<{ runId: string }>>;
  cancelRun(session: EngineSession, runId: string): Promise<EngineResult<{ runId: string }>>;
  previewRun(session: EngineSession, runId: string): Promise<EngineResult<RunResult>>;

  // --- Document review ---
  reviewDocument(session: EngineSession, params: {
    documentId: string;
    task: "document_review";
  }): Promise<EngineResult<RunResult>>;

  reviewContract(session: EngineSession, params: {
    documentId: string;
    playbookId?: string;
  }): Promise<EngineResult<RunResult>>;

  redline(session: EngineSession, params: {
    documentId: string;
    playbookId?: string;
  }): Promise<EngineResult<RunResult>>;

  verifyDocument(session: EngineSession, documentId: string): Promise<EngineResult<{ verified: boolean; details: string }>>;
  checkDocument(session: EngineSession, documentId: string): Promise<EngineResult<{ findings: readonly ReviewFinding[] }>>;
  auditDocument(session: EngineSession, documentId: string): Promise<EngineResult<RunResult>>;

  // --- Drafting ---
  createDraft(session: EngineSession, params: {
    templateId: string;
    slots: readonly DraftSlot[];
    matterId?: string;
  }): Promise<EngineResult<{ draftId: string; runId: string }>>;

  reviseDraft(session: EngineSession, params: {
    draftId: string;
    instructions: string;
  }): Promise<EngineResult<{ draftId: string; runId: string }>>;

  getDraftStatus(session: EngineSession, draftId: string): Promise<EngineResult<{ draftId: string; status: RunStatus }>>;
  listDrafts(session: EngineSession, matterId: string): Promise<EngineResult<readonly { draftId: string; title: string; status: RunStatus; createdAt: string }[]>>;
  getDraftVersions(session: EngineSession, draftId: string): Promise<EngineResult<readonly DraftVersion[]>>;
  diffDraftVersions(session: EngineSession, draftId: string, fromVersion: string, toVersion: string): Promise<EngineResult<{ diff: string }>>;
  exportDraft(session: EngineSession, draftId: string, format: "docx" | "text"): Promise<EngineResult<{ url: string; expiresAt: string }>>;

  // --- Review tables ---
  createReviewTable(session: EngineSession, params: {
    documentIds: readonly string[];
    questions: readonly string[];
  }): Promise<EngineResult<{ tableId: string }>>;

  getReviewTableStatus(session: EngineSession, tableId: string): Promise<EngineResult<ReviewTableStatus>>;
  exportReviewTable(session: EngineSession, tableId: string): Promise<EngineResult<{ csv: string }>>;
  listReviewTables(session: EngineSession): Promise<EngineResult<readonly { tableId: string; status: string; createdAt: string }[]>>;
  cancelReviewTable(session: EngineSession, tableId: string): Promise<EngineResult<{ tableId: string }>>;

  // --- Vault analysis ---
  getVaultDocStatus(session: EngineSession, documentId: string): Promise<EngineResult<VaultDocStatus>>;
  findInVault(session: EngineSession, params: { query: string; limit?: number }): Promise<EngineResult<readonly { chunkId: string; text: string; score: number }[]>>;
  verifyVaultDoc(session: EngineSession, documentId: string): Promise<EngineResult<{ verified: boolean; details: string }>>;
  summarizeVaultDoc(session: EngineSession, documentId: string): Promise<EngineResult<{ summary: string }>>;
  researchFromVault(session: EngineSession, params: { documentId: string; question: string }): Promise<EngineResult<RunResult>>;
  compileFromVault(session: EngineSession, params: { documentIds: readonly string[]; question: string }): Promise<EngineResult<RunResult>>;
  retryVaultIngest(session: EngineSession, documentId: string): Promise<EngineResult<VaultDocStatus>>;

  // --- Corporate data & events ---
  assessEvent(session: EngineSession, params: { eventDescription: string }): Promise<EngineResult<readonly { bodyOfLaw: string; relevance: number }[]>>;
  extractCompanyFacts(session: EngineSession, documentId: string): Promise<EngineResult<readonly CompanyFact[]>>;
  getCompanyProfile(session: EngineSession): Promise<EngineResult<readonly CompanyFact[]>>;
  setCompanyProfile(session: EngineSession, facts: readonly CompanyFact[]): Promise<EngineResult<{ updated: number }>>;
  getUpcomingDeadlines(session: EngineSession, params: { days?: number }): Promise<EngineResult<readonly CalendarEvent[]>>;
}
