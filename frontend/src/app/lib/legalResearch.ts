import { authenticatedFetch } from "@/app/lib/authEvents";

export type PlacedonSource = {
  id: string;
  label: string;
  summary?: string;
  tier: "HELD" | "LICENSED" | "OFFICIAL_LIVE" | "PUBLIC";
  status: string;
  reason: string;
  switchable: boolean;
  /** Server-declared tasks for which this source is the visible default scope. */
  defaultFor?: PlacedonLegalTask[];
  icon: "case" | "legislation" | "web";
  /** User-directed official lookup only; results are not searched or imported by Placedon. */
  officialPortalUrl?: string;
};

/** Stable display names for source IDs retained in legal research history. */
export function legalResearchSourceLabel(sourceId: string): string {
  const labels: Record<string, string> = {
    "in.central_corporate_law": "Indian corporate & commercial legislation",
    "in.supreme_court": "Supreme Court judgments",
    "in.high_courts": "High Court judgments",
    "in.public_web": "Public web",
    "in.ecourtsindia": "Indian court cases · eCourtsIndia",
    "in.sebi_rss": "SEBI circulars and releases",
    "in.rbi_rss": "RBI notifications and releases",
    "in.nse_rss": "NSE announcements and circulars",
    "in.mca_company_master": "MCA Company Master Data",
  };
  return labels[sourceId] ?? sourceId;
}

const SOURCE_SUMMARIES: Record<string, string> = {
  "in.central_corporate_law": "5 Acts · 2,240 sections · Open India Law",
  "in.supreme_court": "Supreme Court decisions · live connector not configured",
  "in.high_courts": "High Court decisions · court coverage not configured",
  "in.public_web": "Search is not connected: legal-use, evidence-retention and India-region terms are not approved",
};

const OFFICIAL_SOURCE_PORTALS: Record<string, string> = {
  "in.central_corporate_law": "https://indiacode.gov.in/",
  "in.supreme_court": "https://scr.sci.gov.in/scrsearch/",
  "in.high_courts": "https://judgments.ecourts.gov.in/",
};

export type LegalResearchSources = {
  /** True when the native API can accept and record a legal attempt. */
  canSubmit: boolean;
  /** False until a real source and approved model route can produce an answer. */
  researchReady: boolean;
  harness: {
    defaultRoute: "placedon_harness";
    requestRecording: boolean;
    answerGeneration: boolean;
    requiredRegion: string;
    configuredRegion: string | null;
    reason: string | null;
    blockers: string[];
  };
  sources: PlacedonSource[];
};

export type PlacedonLegalTask =
  | "held_law"
  | "case_discovery"
  | "live_docket"
  | "document_review"
  | "drafting"
  | "public_research";

export function resolveLegalTaskForSubmission(input: {
  selectedTask: PlacedonLegalTask | null;
  publicWebSelected: boolean;
  mode: "ask" | "deep_research";
}): PlacedonLegalTask | null {
  return input.selectedTask ??
    (input.publicWebSelected || input.mode === "deep_research" ? "public_research" : null);
}

/** Scope public-web consent to one question and clear all selections on chat changes. */
export function resetResearchSelection(
  scope: "question" | "chat",
  selectedSourceIds: string[] = [],
  sources: PlacedonSource[] = [],
): { allowPublicWeb: false; selectedSourceIds: string[] } {
  return {
    allowPublicWeb: false,
    selectedSourceIds: scope === "chat"
      ? []
      : selectedSourceIds.filter((id) =>
          sources.some((source) => source.id === id && source.tier !== "PUBLIC"),
        ),
  };
}

export type LegalResearchRun = {
  id: string;
  chat_id: string;
  request_id: string;
  question: string;
  task: string | null;
  requested_source_ids?: string[];
  orchestration?: { mode?: "ASK" | "DEEP_RESEARCH"; researchQueries?: { id: string; label: string; query: string }[] } | null;
  status: string;
  blocked_reason: string | null;
  classification: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  trace: Record<string, unknown>[];
  created_at: string;
};

export type LegalResearchRunCursor = string;

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(`/api/legal-research${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      body && typeof body === "object" && "detail" in body &&
      typeof body.detail === "string"
        ? body.detail
        : "Legal research request could not be completed. Try again.";
    throw new Error(detail);
  }
  return body as T;
}

type NativeLegalSource = {
  id: string;
  name: string;
  summary?: string;
  officialPortalUrl?: string;
  tier: PlacedonSource["tier"];
  availability: "AVAILABLE" | "NOT_CONNECTED" | "LICENSE_REQUIRED" | "TEMPORARILY_UNAVAILABLE";
  defaultFor?: PlacedonLegalTask[];
  rights: {
    commercialUse: "ALLOWED" | "PERMISSION_REQUIRED" | "PROHIBITED" | "UNKNOWN";
    aiProcessing: "ALLOWED" | "PERMISSION_REQUIRED" | "PROHIBITED" | "UNKNOWN";
    display: "ALLOWED" | "PERMISSION_REQUIRED" | "PROHIBITED" | "UNKNOWN";
  };
};

export async function getLegalResearchSources(chatId?: string): Promise<LegalResearchSources> {
  const response = await requestJson<{
    research_ready: boolean;
    harness?: {
      default_route: "placedon_harness";
      request_recording: boolean;
      answer_generation: boolean;
      required_region: string;
      configured_region: string | null;
      reason: string | null;
      blockers: string[];
    };
    sources: NativeLegalSource[];
  }>(`/sources${chatId ? `?chat_id=${encodeURIComponent(chatId)}` : ""}`);

  return {
    canSubmit: true,
    researchReady: response.research_ready,
    harness: {
      defaultRoute: response.harness?.default_route ?? "placedon_harness",
      requestRecording: response.harness?.request_recording ?? true,
      answerGeneration: response.harness?.answer_generation ?? response.research_ready,
      requiredRegion: response.harness?.required_region ?? "ap-south-2",
      configuredRegion: response.harness?.configured_region ?? null,
      reason: response.harness?.reason ?? null,
      blockers: response.harness?.blockers ?? [],
    },
    sources: response.sources
      // Older staging APIs exposed Companies Act 2013 as a disconnected
      // source beside the bundled multi-Act corpus. The corpus already
      // contains that Act, so keep one authoritative picker entry while old
      // and new API versions coexist during deployment.
      .filter((source) => source.id !== "in.companies_act_2013")
      .map((source) => {
        const rights = [source.rights.commercialUse, source.rights.aiProcessing, source.rights.display];
        const isPublicWeb = source.id === "in.public_web";
        const availability = source.availability === "AVAILABLE"
          ? "Available"
          : source.availability === "LICENSE_REQUIRED"
            ? "Licence required"
            : source.availability === "TEMPORARILY_UNAVAILABLE"
              ? "Temporarily unavailable"
              : "Not connected";
        const status = isPublicWeb
          ? "Not connected · rights unconfirmed"
          : rights.includes("PROHIBITED")
          ? "Not permitted"
          : rights.includes("PERMISSION_REQUIRED")
            ? "Permission required"
            : rights.includes("UNKNOWN")
              ? source.availability === "AVAILABLE"
                ? "Rights unconfirmed"
                : `${availability} · rights unconfirmed`
              : availability;
        const summary = source.summary ?? SOURCE_SUMMARIES[source.id];
        return {
          id: source.id,
          label: source.id === "in.central_corporate_law"
            ? "Indian corporate & commercial legislation"
            : source.name,
          ...(summary ? { summary } : {}),
          ...(OFFICIAL_SOURCE_PORTALS[source.id]
            ? { officialPortalUrl: OFFICIAL_SOURCE_PORTALS[source.id] }
            : {}),
          tier: source.tier,
          ...(source.defaultFor ? { defaultFor: source.defaultFor } : {}),
          status,
          reason: status,
          // A source is selectable only when the server confirms both a live
          // connector and the rights needed to use and display its results.
          // The backend still owns the final route and policy checks.
          // Retrieval/display can be available while the separate model-use
          // gate remains closed (for example, public-web research leads).
          switchable: !isPublicWeb && source.availability === "AVAILABLE" &&
            rights.every((right) => right === "ALLOWED"),
          icon: source.id.includes("court") ? "case" as const
            : source.tier === "PUBLIC" ? "web" as const : "legislation" as const,
        };
      }),
  };
}

export async function createLegalResearchRun(input: {
  chatId: string;
  requestId: string;
  question: string;
  task?: PlacedonLegalTask | null;
  mode?: "ask" | "deep_research";
  sources?: string[];
  publicWebConsent: boolean;
}) {
  return requestJson<{
    run: LegalResearchRun;
    replay: boolean;
    detail: string;
  }>("/runs", {
    method: "POST",
    body: JSON.stringify({
      chat_id: input.chatId,
      request_id: input.requestId,
      question: input.question,
      ...(input.task ? { task: input.task } : {}),
      ...(input.mode ? { mode: input.mode } : {}),
      ...(input.sources !== undefined ? { source_ids: input.sources } : {}),
      public_web_consent: input.publicWebConsent,
    }),
  });
}

export async function getLegalResearchRuns(chatId: string, before?: LegalResearchRunCursor) {
  const query = before ? `?before=${encodeURIComponent(before)}` : "";
  return requestJson<{ runs: LegalResearchRun[]; next_cursor: LegalResearchRunCursor | null }>(
    `/chats/${encodeURIComponent(chatId)}/runs${query}`,
  );
}

export async function getLegalResearchRun(runId: string) {
  const response = await requestJson<{ run: LegalResearchRun }>(
    `/runs/${encodeURIComponent(runId)}`,
  );
  return response.run;
}
