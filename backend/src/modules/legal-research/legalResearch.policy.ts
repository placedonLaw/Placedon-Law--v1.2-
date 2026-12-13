import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Placedon's native request/evidence gate.
 *
 * This module is deliberately provider-free: identity and matter access are
 * resolved by the application before planning, and only approved source
 * adapters and the existing model layer may execute a returned plan.
 */

export type LegalTask =
  | "held_law"
  | "case_discovery"
  | "live_docket"
  | "document_review"
  | "drafting"
  | "public_research";

export type LegalSourceTier = "HELD" | "LICENSED" | "OFFICIAL_LIVE" | "PUBLIC";
export type LegalSourceAvailability =
  | "AVAILABLE"
  | "NOT_CONNECTED"
  | "LICENSE_REQUIRED"
  | "TEMPORARILY_UNAVAILABLE";
export type LegalSourceRightStatus =
  | "ALLOWED"
  | "PERMISSION_REQUIRED"
  | "PROHIBITED"
  | "UNKNOWN";

/** Rights are a separate server-owned gate; network access does not grant them. */
export type LegalSourceRights = {
  commercialUse: LegalSourceRightStatus;
  aiProcessing: LegalSourceRightStatus;
  display: LegalSourceRightStatus;
  cacheEvidenceText: LegalSourceRightStatus;
};

export type LegalSourceDescriptor = {
  id: string;
  tier: LegalSourceTier;
  availability: LegalSourceAvailability;
  /** Resolved by Placedon policy/configuration, never accepted from the client. */
  rights: LegalSourceRights;
  tasks: readonly LegalTask[];
  defaultFor: readonly LegalTask[];
  requiresPublicConsent?: boolean;
};

/** Public-safe source picker state; presence here never means the source was searched. */
export type LegalSourceListing = LegalSourceDescriptor & {
  name: string;
  /** Short, user-facing scope and provenance shown in the source picker. */
  summary?: string;
  /** Official public portal for user-directed lookup; this is not an API connector. */
  officialPortalUrl?: string;
};

// This server-owned catalog separates the locally bundled, attributed statute
// slice from connectors whose access or usage rights are still unverified.
function configuredSourceRights(sourceKey: string): LegalSourceRights {
  // A provider credential is not a grant of data rights. An explicit operator
  // approval is required before a source can enter research or model context.
  const approved = process.env[`PLACEDON_SOURCE_${sourceKey}_RIGHTS_APPROVED`] === "true";
  return approved
    ? { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" }
    : { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" };
}

function configuredCorpusRights(): LegalSourceRights {
  const approved = (use: "COMMERCIAL_USE" | "AI_PROCESSING" | "DISPLAY" | "CACHE_EVIDENCE") =>
    process.env[`PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_${use}_APPROVED`] === "true" ? "ALLOWED" as const : "UNKNOWN" as const;
  return {
    commercialUse: approved("COMMERCIAL_USE"),
    aiProcessing: approved("AI_PROCESSING"),
    display: approved("DISPLAY"),
    cacheEvidenceText: approved("CACHE_EVIDENCE"),
  };
}

function corpusCanBeUsedForResearch(): boolean {
  const rights = configuredCorpusRights();
  return rights.commercialUse === "ALLOWED" && rights.aiProcessing === "ALLOWED" && rights.display === "ALLOWED";
}

const LEGAL_SOURCE_CATALOG: readonly LegalSourceListing[] = [
  {
    id: "in.indian_law",
    name: "Indian legislation (102 Acts)",
    summary: "Not connected · the 102-Act SQLite corpus is not included in this deployment",
    officialPortalUrl: "https://indiacode.gov.in/",
    tier: "HELD",
    availability: "NOT_CONNECTED",
    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" },
    tasks: ["held_law", "public_research"],
    defaultFor: [],
  },
  {
    id: "in.central_corporate_law",
    name: "Indian corporate & commercial legislation",
    summary: "5 Acts · 2,240 sections · Open India Law · in-memory BM25",
    officialPortalUrl: "https://indiacode.gov.in/",
    tier: "HELD",
    availability: corpusCanBeUsedForResearch() ? "AVAILABLE" : "LICENSE_REQUIRED",
    rights: configuredCorpusRights(),
    tasks: ["held_law", "public_research"],
    defaultFor: corpusCanBeUsedForResearch()
      ? ["held_law", "public_research"]
      : [],
  },
  {
    id: "in.supreme_court",
    name: "Supreme Court judgments",
    summary: "Search the official e-SCR portal · not connected to Placedon",
    officialPortalUrl: "https://scr.sci.gov.in/scrsearch/",
    tier: "OFFICIAL_LIVE",
    availability: "NOT_CONNECTED",
    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" },
    tasks: ["case_discovery", "live_docket"],
    defaultFor: [],
  },
  {
    id: "in.high_courts",
    name: "High Court judgments",
    summary: "Search the official eCourts judgments portal · not connected to Placedon",
    officialPortalUrl: "https://judgments.ecourts.gov.in/",
    tier: "OFFICIAL_LIVE",
    availability: "NOT_CONNECTED",
    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" },
    tasks: ["case_discovery", "live_docket"],
    defaultFor: [],
  },
  {
    id: "in.public_web",
    name: "Public web",
    summary: "Not connected · no search provider is approved for legal use, evidence retention, and India-only query handling",
    tier: "PUBLIC",
    availability: "NOT_CONNECTED",
    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" },
    tasks: ["public_research"],
    defaultFor: [],
    requiresPublicConsent: true,
  },
  {
    id: "in.ecourtsindia",
    name: "Indian court cases · eCourtsIndia",
    summary: "Independent data provider · partner API credential and rights approval required",
    officialPortalUrl: "https://ecourtsindia.com/",
    tier: "LICENSED",
    availability: "LICENSE_REQUIRED",
    rights: configuredSourceRights("ECOURTSINDIA"),
    tasks: ["case_discovery", "live_docket", "public_research"],
    defaultFor: [],
  },
  {
    id: "in.sebi_rss", name: "SEBI circulars and releases", summary: "Official RSS headlines and links; source terms approval required",
    officialPortalUrl: "https://www.sebi.gov.in/sebirss.xml", tier: "OFFICIAL_LIVE",
    availability: process.env.PLACEDON_SOURCE_SEBI_RSS_RIGHTS_APPROVED === "true" ? "AVAILABLE" : "NOT_CONNECTED",
    rights: configuredSourceRights("SEBI_RSS"), tasks: ["public_research"], defaultFor: [],
  },
  {
    id: "in.rbi_rss", name: "RBI notifications and releases", summary: "Official RSS headlines and links; source terms approval required",
    officialPortalUrl: "https://www.rbi.org.in/Scripts/rss.aspx", tier: "OFFICIAL_LIVE",
    availability: process.env.PLACEDON_SOURCE_RBI_RSS_RIGHTS_APPROVED === "true" ? "AVAILABLE" : "NOT_CONNECTED",
    rights: configuredSourceRights("RBI_RSS"), tasks: ["public_research"], defaultFor: [],
  },
  {
    id: "in.nse_rss", name: "NSE announcements and circulars", summary: "Official RSS headlines and links; source terms approval required",
    officialPortalUrl: "https://www.nseindia.in/static/rss-feed", tier: "OFFICIAL_LIVE",
    availability: process.env.PLACEDON_SOURCE_NSE_RSS_RIGHTS_APPROVED === "true" && Boolean(process.env.PLACEDON_NSE_RSS_URL?.trim()) ? "AVAILABLE" : "NOT_CONNECTED",
    rights: configuredSourceRights("NSE_RSS"), tasks: ["public_research"], defaultFor: [],
  },
  {
    id: "in.mca_company_master", name: "MCA Company Master Data", summary: "Open Government Data India catalog · API key and resource ID required",
    officialPortalUrl: "https://data.gov.in/catalog/company-master-data", tier: "OFFICIAL_LIVE",
    availability: process.env.DATA_GOV_IN_API_KEY?.trim() && process.env.DATA_GOV_IN_COMPANY_MASTER_RESOURCE_ID?.trim() ? "AVAILABLE" : "NOT_CONNECTED",
    rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
    tasks: ["public_research"], defaultFor: [],
  },
  ...([
    ["in.cbic", "CBIC notifications", "https://www.cbic.gov.in/"],
    ["in.bse", "BSE filings", "https://www.bseindia.com/"],
    ["in.india_code", "India Code", "https://www.indiacode.gov.in/"],
    ["in.egazette", "e-Gazette of India", "https://egazette.gov.in/"],
    ["in.tribunal_portals", "Tribunal portals", "https://ecourts.gov.in/"],
  ] as const).map(([id, name, officialPortalUrl]) => ({
    id, name, officialPortalUrl,
    summary: id === "in.bse" ? "Provider adapter reserved; confirm exchange access and terms before connecting" : "Portal link only; no undocumented API or scraping",
    tier: "OFFICIAL_LIVE" as const, availability: "NOT_CONNECTED" as const,
    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" } as LegalSourceRights,
    tasks: ["public_research"] as readonly LegalTask[], defaultFor: [] as readonly LegalTask[],
  })),
];

const INDIAN_LAW_DB_PATH = join(process.cwd(), "data", "indian-law.db");

export function listLegalSources(options?: { indianLawDbExists?: boolean }): LegalSourceListing[] {
  const indianLawDbAvailable = options?.indianLawDbExists ?? existsSync(INDIAN_LAW_DB_PATH);
  return LEGAL_SOURCE_CATALOG.map((source) => {
    if (source.id === "in.indian_law") {
      return {
        ...source,
        availability: indianLawDbAvailable ? "AVAILABLE" as const : "NOT_CONNECTED" as const,
        defaultFor: indianLawDbAvailable ? [...source.defaultFor] : [],
      };
    }
    if (source.id === "in.central_corporate_law") {
      const corpusAvailable = corpusCanBeUsedForResearch();
      return {
        ...source,
        availability: corpusAvailable ? "AVAILABLE" as const : "LICENSE_REQUIRED" as const,
        rights: configuredCorpusRights(),
        defaultFor: indianLawDbAvailable
          ? (corpusAvailable ? [...source.defaultFor] : [])
          : (corpusAvailable ? ["held_law", "public_research"] : []),
      };
    }
    if (source.id === "in.ecourtsindia") {
      const enabled = !!(
        process.env.ECOURTSINDIA_API_TOKEN?.trim()
        && process.env.ECOURTSINDIA_API_ENABLED === "true"
        && process.env.PLACEDON_SOURCE_ECOURTSINDIA_RIGHTS_APPROVED === "true"
      );
      return {
        ...source,
        availability: enabled ? "AVAILABLE" as const : "LICENSE_REQUIRED" as const,
        rights: configuredSourceRights("ECOURTSINDIA"),
        defaultFor: enabled ? [...source.defaultFor] : [],
      };
    }
    return {
      ...source,
      // Never preselect an unavailable source in the conversation composer.
      defaultFor: source.availability === "AVAILABLE" ? [...source.defaultFor] : [],
    };
  });
}

export type ResearchPlanInput = {
  userId: string;
  organizationId: string | null;
  hasOrganizationAccess?: boolean;
  matterId: string | null;
  hasMatterAccess: boolean;
  task: LegalTask;
  requestedSourceIds?: readonly string[];
  publicWebConsent?: boolean;
  /** Defaults to false; cache rights are checked only when source text is persisted. */
  persistEvidenceText?: boolean;
  /** Server-resolved source grants; never copied directly from request input. */
  authorizedSourceIds: readonly string[];
  sources: readonly LegalSourceDescriptor[];
};

export type ResearchPlan =
  | {
      status: "BLOCKED";
      reason: "IDENTITY_REQUIRED" | "ORGANIZATION_ACCESS_REQUIRED" | "MATTER_ACCESS_REQUIRED" | "NO_ELIGIBLE_SOURCE" | "SOURCE_RIGHTS_REQUIRED";
      sourceIds: [];
      modelMayRun: false;
    }
  | {
      status: "READY_TO_RETRIEVE";
      sourceIds: string[];
      persistEvidenceText: boolean;
      /** True only when every selected source permits sending results to a model. */
      aiProcessingAllowed?: boolean;
      modelMayRun: false;
    };

export function buildResearchPlan(input: ResearchPlanInput): ResearchPlan {
  if (!input.userId.trim()) {
    return { status: "BLOCKED", reason: "IDENTITY_REQUIRED", sourceIds: [], modelMayRun: false };
  }
  if (input.organizationId && input.hasOrganizationAccess !== true) {
    return { status: "BLOCKED", reason: "ORGANIZATION_ACCESS_REQUIRED", sourceIds: [], modelMayRun: false };
  }
  if (input.matterId && (!input.organizationId || !input.hasMatterAccess)) {
    return { status: "BLOCKED", reason: "MATTER_ACCESS_REQUIRED", sourceIds: [], modelMayRun: false };
  }

  // `undefined` means use the visible task defaults; an explicit empty list
  // means the user removed all sources and must not silently regain defaults.
  const requested = input.requestedSourceIds !== undefined
    ? [...new Set(input.requestedSourceIds)]
    : null;
  const eligible = requested
    ? requested.map((id) => input.sources.find((source) => source.id === id))
    : input.sources.filter((source) => source.defaultFor.includes(input.task));
  if (eligible.some((source) =>
    !source ||
    !input.authorizedSourceIds.includes(source.id) ||
    source.availability !== "AVAILABLE" ||
    !source.tasks.includes(input.task) ||
    (source.requiresPublicConsent && input.publicWebConsent !== true)
  )) {
    return { status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [], modelMayRun: false };
  }

  if (eligible.length === 0 || eligible.some((source) => !source)) {
    return { status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [], modelMayRun: false };
  }

  // Retrieval/display rights are distinct from the right to send retrieved
  // text to a model. A source can return reviewable leads while generation
  // stays blocked by `aiProcessingAllowed`. Cache rights are conditional.
  if (eligible.some((source) =>
    source!.rights.commercialUse !== "ALLOWED" ||
    (source!.rights.aiProcessing !== "ALLOWED" &&
      !(source!.tier === "PUBLIC" && source!.rights.aiProcessing === "PERMISSION_REQUIRED")) ||
    source!.rights.display !== "ALLOWED" ||
    (input.persistEvidenceText === true && source!.rights.cacheEvidenceText !== "ALLOWED")
  )) {
    return { status: "BLOCKED", reason: "SOURCE_RIGHTS_REQUIRED", sourceIds: [], modelMayRun: false };
  }

  return {
    status: "READY_TO_RETRIEVE",
    sourceIds: eligible.map((source) => source!.id),
    persistEvidenceText: input.persistEvidenceText === true,
    aiProcessingAllowed: eligible.every((source) => source!.rights.aiProcessing === "ALLOWED"),
    // Retrieval must return authorized passages before any model call.
    modelMayRun: false,
  };
}

export type RetrievedLegalPassage = {
  id: string;
  sourceId: string;
  sourceVersion: string;
  text: string;
  authorizedForRequest: boolean;
  title?: string;
  chapter?: string;
  sectionNumber?: string;
  sectionTitle?: string;
  sourceUrl?: string;
  publisher?: string;
  actStatus?: string;
  year?: number | null;
  documentType?: string;
  court?: string;
  decisionDate?: string;
  caseNumber?: string;
  cnr?: string;
  sourceClass?: "OFFICIAL" | "LICENSED" | "THIRD_PARTY";
  retrievedAt?: string;
  relevanceScore?: number;
};

export type DraftedLegalClaim = {
  text: string;
  citations: readonly { passageId: string; quote: string }[];
};

export type RetrievalGate = {
  status: "EVIDENCE_READY" | "ABSTAINED" | "NO_MATCH";
  passages: RetrievedLegalPassage[];
  /** Evidence alone never authorizes a model invocation. */
  modelMayRun: false;
  insufficientEvidenceReason?: string;
};

export type ModelRouteAuthorization = {
  approved: boolean;
  /** AWS/Azure region identifier resolved from server configuration. */
  region: string | null;
};

export type ModelGenerationGate =
  | { status: "READY_TO_GENERATE"; passages: RetrievedLegalPassage[]; modelMayRun: true }
  | {
      status: "BLOCKED";
      reason: "RETRIEVAL_NOT_READY" | "SOURCE_RIGHTS_REQUIRED" | "MODEL_ROUTE_NOT_APPROVED" | "REGION_POLICY_MISMATCH" | "NO_MATCH";
      passages: [];
      modelMayRun: false;
    };

/** Placedon's current residency policy is Hyderabad only (AWS ap-south-2). */
export const REQUIRED_MODEL_REGION = "ap-south-2";

export type ClaimValidation = {
  /** Citation integrity only; this does not establish legal or semantic support. */
  status: "CITATIONS_COMPLETE" | "MISSING_OR_INVALID_CITATION";
  invalidCitationClaimIndexes: number[];
  requiresHumanLegalReview: true;
  modelMayRun: false;
};

const BM25_RELEVANCE_THRESHOLD = -8.0;
const TERM_OVERLAP_THRESHOLD = 0.15;

function extractKeyTerms(text: string): Set<string> {
  const STOPWORDS = new Set(["the", "of", "and", "in", "to", "for", "is", "on", "at", "by", "an", "be", "as", "or", "if", "it", "no", "not", "are", "was", "with", "that", "this", "from", "which", "under", "shall", "may", "any", "such", "section", "act", "a"]);
  return new Set(
    (text.match(/[\p{L}\p{N}]+/gu) ?? [])
      .map(t => t.toLowerCase())
      .filter(t => t.length > 1 && !STOPWORDS.has(t))
  );
}

function computeTermOverlap(queryTerms: Set<string>, passageText: string): number {
  if (queryTerms.size === 0) return 0;
  const passageTerms = extractKeyTerms(passageText);
  let matches = 0;
  for (const term of queryTerms) {
    if (passageTerms.has(term)) matches++;
  }
  return matches / queryTerms.size;
}

/** Fail closed before generation if retrieval is empty, crosses the source boundary, or lacks relevance. */
export function gateRetrievedEvidence(
  plan: ResearchPlan,
  passages: readonly RetrievedLegalPassage[],
  question?: string,
): RetrievalGate {
  if (plan.status !== "READY_TO_RETRIEVE" || passages.length === 0) {
    return { status: "ABSTAINED", passages: [], modelMayRun: false };
  }

  const allowedSourceIds = new Set(plan.sourceIds);
  const passageIds = new Set<string>();
  const containsInvalidOrDuplicatePassage = passages.some((passage) => {
    const invalid = !passage.authorizedForRequest ||
      !passage.id.trim() ||
      !allowedSourceIds.has(passage.sourceId) ||
      !passage.sourceVersion.trim() ||
      !passage.text.trim() ||
      passageIds.has(passage.id);
    passageIds.add(passage.id);
    return invalid;
  });
  if (containsInvalidOrDuplicatePassage) {
    return { status: "ABSTAINED", passages: [], modelMayRun: false };
  }

  if (!question?.trim()) {
    return {
      status: "NO_MATCH",
      passages: [],
      modelMayRun: false,
      insufficientEvidenceReason: "A non-empty query is required to verify passage relevance.",
    };
  }

  // Relevance gate: check BM25 score and key-term overlap
  const queryTerms = extractKeyTerms(question);
  if (queryTerms.size === 0) {
    return {
      status: "NO_MATCH",
      passages: [],
      modelMayRun: false,
      insufficientEvidenceReason: "The query has no searchable terms for relevance verification.",
    };
  }
  const relevantPassages = passages.filter(p => {
    const hasGoodScore = typeof p.relevanceScore === "number" && Number.isFinite(p.relevanceScore) &&
      p.relevanceScore <= BM25_RELEVANCE_THRESHOLD;
    const termOverlap = computeTermOverlap(queryTerms, p.text);
    return hasGoodScore || termOverlap >= TERM_OVERLAP_THRESHOLD;
  });

  if (relevantPassages.length === 0) {
    return {
      status: "NO_MATCH",
      passages: [],
      modelMayRun: false,
      insufficientEvidenceReason: "Retrieved passages do not meet the relevance threshold for the query. No statutory provisions matched with sufficient confidence.",
    };
  }

  return { status: "EVIDENCE_READY", passages: [...relevantPassages], modelMayRun: false };
}

/**
 * Evidence retrieval and model authorization are separate gates. A passage
 * cannot authorize generation unless the server has explicitly approved a
 * Hyderabad-only route for this workspace.
 */
export function authorizeModelGeneration(
  plan: ResearchPlan,
  passages: readonly RetrievedLegalPassage[],
  route: ModelRouteAuthorization,
  question?: string,
): ModelGenerationGate {
  const evidence = gateRetrievedEvidence(plan, passages, question);
  if (evidence.status === "NO_MATCH") {
    return { status: "BLOCKED", reason: "NO_MATCH", passages: [], modelMayRun: false };
  }
  if (evidence.status !== "EVIDENCE_READY") {
    return { status: "BLOCKED", reason: "RETRIEVAL_NOT_READY", passages: [], modelMayRun: false };
  }
  if (!route.approved) {
    return { status: "BLOCKED", reason: "MODEL_ROUTE_NOT_APPROVED", passages: [], modelMayRun: false };
  }
  if (route.region !== REQUIRED_MODEL_REGION) {
    return { status: "BLOCKED", reason: "REGION_POLICY_MISMATCH", passages: [], modelMayRun: false };
  }
  if (plan.status !== "READY_TO_RETRIEVE" || plan.aiProcessingAllowed === false) {
    return { status: "BLOCKED", reason: plan.status === "READY_TO_RETRIEVE" ? "SOURCE_RIGHTS_REQUIRED" : "RETRIEVAL_NOT_READY", passages: [], modelMayRun: false };
  }
  return { status: "READY_TO_GENERATE", passages: evidence.passages, modelMayRun: true };
}

export function validateDraftClaims(
  plan: ResearchPlan,
  passages: readonly RetrievedLegalPassage[],
  claims: readonly DraftedLegalClaim[],
  question?: string,
): ClaimValidation {
  const retrieval = gateRetrievedEvidence(plan, passages, question);
  if (retrieval.status !== "EVIDENCE_READY") {
    return {
      status: "MISSING_OR_INVALID_CITATION",
      invalidCitationClaimIndexes: claims.map((_, index) => index),
      requiresHumanLegalReview: true,
      modelMayRun: false,
    };
  }
  return validateClaimCitationsAgainstEvidence(retrieval.passages, claims);
}

/** Use only after a separate source or document authorization gate succeeded. */
export function validateClaimCitationsAgainstEvidence(
  passages: readonly RetrievedLegalPassage[],
  claims: readonly DraftedLegalClaim[],
): ClaimValidation {
  const byId = new Map(passages.map((passage) => [passage.id, passage]));
  const invalidCitationClaimIndexes = claims.flatMap((claim, index) => {
    const citationsArePresentAndVerifiable = claim.citations.length > 0 && claim.citations.every(({ passageId, quote }) => {
      const passage = byId.get(passageId);
      const normalizedQuote = quote.trim();
      return Boolean(passage && normalizedQuote.length > 0 && passage.text.includes(normalizedQuote));
    });
    return citationsArePresentAndVerifiable ? [] : [index];
  });

  return {
    status: claims.length > 0 && invalidCitationClaimIndexes.length === 0
      ? "CITATIONS_COMPLETE"
      : "MISSING_OR_INVALID_CITATION",
    invalidCitationClaimIndexes,
    requiresHumanLegalReview: true,
    modelMayRun: false,
  };
}
