import { createHash } from "node:crypto";
import {
  type CompanyIdentityCandidate,
  type CompanyRegistry,
} from "../legal-datasets/legalDatasets.service";
import { retrieveMcaCompanyMaster } from "../legal-research/legalResearch.service";
import {
  type DecodedCin,
  type InferredCompanyClass,
  normalizeCin,
  normalizeCompanyName,
  scoreCompanyNameSimilarity,
  validateAndDecodeCin,
} from "./companyRegistry.cin";
import type { CompanyProfile } from "../indian-law/indianLaw.service";

export const OFFICIAL_MCA_PORTAL_URLS = {
  mcaMasterData: "https://www.mca.gov.in/",
  dataGovCatalog: "https://data.gov.in/catalog/company-master-data",
} as const;

export type CompanyResolutionStatus =
  | "RESOLVED_SINGLE"
  | "AMBIGUOUS"
  | "DETERMINISTIC_CIN_ONLY"
  | "NOT_FOUND"
  | "INVALID_CIN";

export type EnrichedCompanyCandidate = CompanyIdentityCandidate & {
  normalizedName: string;
  decodedCin: DecodedCin | null;
  sourceUrl: string | null;
  sourceUpdatedAt: string | null;
  requiresHumanConfirmation: true;
};

export type CompanyResolutionResult = {
  status: CompanyResolutionStatus;
  query: string | null;
  normalizedCin: string | null;
  decodedCin: DecodedCin | null;
  mcaSourceStatus: "AVAILABLE" | "NOT_CONNECTED" | "UNAVAILABLE";
  mcaSourceWarning: string | null;
  requiresHumanReview: boolean;
  ambiguityReason: string | null;
  officialPortalUrls: typeof OFFICIAL_MCA_PORTAL_URLS;
  candidates: EnrichedCompanyCandidate[];
};

export type RetrieveMcaFn = typeof retrieveMcaCompanyMaster;

export type CompanyRegistryLookupOptions = {
  retrieveMca?: RetrieveMcaFn;
  env?: Record<string, string | undefined>;
  now?: () => Date;
};

function parseKeyValueField(text: string, labels: readonly string[]): string | null {
  const lines = text.split(/\r?\n|\s*\|\s*/);
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`^${escaped}\\s*[:=-]?\\s*(.+)$`, "i");
    for (const rawLine of lines) {
      const match = regex.exec(rawLine.trim());
      if (match?.[1]) {
        const value = match[1].trim();
        if (value && !["-", "--", "NA", "N/A", "null"].includes(value)) {
          return value;
        }
      }
    }
  }
  return null;
}

function parseIsoDateCandidate(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(trimmed);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

function parsePassageToCandidate(
  passage: {
    id: string;
    sourceId: string;
    sourceVersion: string;
    text: string;
    title?: string;
    url?: string;
  },
  query: string,
  cinMode: boolean,
  retrievedAt: string,
): EnrichedCompanyCandidate | null {
  const rawCin = parseKeyValueField(passage.text, ["CIN", "Corporate Identification Number"]);
  const cinCheck = rawCin ? validateAndDecodeCin(rawCin) : null;
  const normalizedCinValue = cinCheck?.valid ? cinCheck.decoded.cin : (rawCin ? normalizeCin(rawCin) : null);

  const name =
    parseKeyValueField(passage.text, ["CompanyName", "Company Name", "Name"])
    ?? passage.title?.trim()
    ?? null;
  if (!name && !normalizedCinValue) return null;

  const displayName = name ?? normalizedCinValue!;
  const status = parseKeyValueField(passage.text, ["CompanyStatus", "Company Status", "Status"]);
  const state =
    parseKeyValueField(passage.text, ["State", "StateCode"])
    ?? (cinCheck?.valid ? cinCheck.decoded.stateName : null);
  const roc = parseKeyValueField(passage.text, ["ROC", "ROCCode", "ROC Location"]);
  const address = parseKeyValueField(passage.text, ["RegisteredAddress", "Registered Office Address", "Address"]);
  const updatedAt = parseKeyValueField(passage.text, [
    "Updated",
    "UpdatedDate",
    "LastUpdated",
    "SourceUpdatedAt",
    "Date of Last Update",
  ]);
  const incorporationDate = parseIsoDateCandidate(
    parseKeyValueField(passage.text, ["DateofIncorporation", "Date of Incorporation", "IncorporationDate"]),
  );

  const matchConfidence = cinMode
    ? (normalizedCinValue && normalizedCinValue === normalizeCin(query) ? 1 : 0)
    : scoreCompanyNameSimilarity(query, displayName);

  const contentHash = createHash("sha256").update(passage.text, "utf8").digest("hex");

  return {
    cin: normalizedCinValue,
    companyName: displayName,
    normalizedName: normalizeCompanyName(displayName),
    companyClass: cinCheck?.valid ? cinCheck.decoded.inferredClass : null,
    incorporationDate,
    registeredOffice: address,
    state,
    roc,
    companyStatus: status,
    isListed: cinCheck?.valid ? cinCheck.decoded.listingStatus === "listed" : null,
    sourceId: passage.sourceId,
    sourceVersion: passage.sourceVersion,
    sourceUrl: passage.url ?? OFFICIAL_MCA_PORTAL_URLS.dataGovCatalog,
    sourceUpdatedAt: updatedAt,
    decodedCin: cinCheck?.valid ? cinCheck.decoded : null,
    matchConfidence,
    contentHash,
    retrievedAt,
    requiresHumanConfirmation: true,
  };
}

export function isMcaApiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!(
    env.DATA_GOV_IN_API_KEY?.trim()
    && (env.DATA_GOV_IN_MCA_RESOURCE_ID?.trim() || env.DATA_GOV_IN_MCA_RESOURCE_UUID?.trim())
  );
}

export function createDataGovCompanyRegistry(
  options: CompanyRegistryLookupOptions = {},
): CompanyRegistry {
  const retrieve = options.retrieveMca ?? retrieveMcaCompanyMaster;
  const now = options.now ?? (() => new Date());

  return {
    async findByCin(cin: string): Promise<CompanyIdentityCandidate | null> {
      const normalized = normalizeCin(cin);
      if (!normalized) return null;
      const passages = await retrieve({ question: normalized, limit: 5 });
      const retrievedAt = now().toISOString();
      const candidates = passages
        .map((p) => parsePassageToCandidate(p, normalized, true, retrievedAt))
        .filter((candidate): candidate is EnrichedCompanyCandidate => candidate !== null);
      return candidates.find((candidate) => candidate.cin === normalized) ?? candidates[0] ?? null;
    },

    async searchByName(query: string, limit = 10): Promise<CompanyIdentityCandidate[]> {
      const trimmed = query.trim();
      if (!trimmed) return [];
      const capped = Math.max(1, Math.min(limit, 25));
      const passages = await retrieve({ question: trimmed, limit: capped });
      const retrievedAt = now().toISOString();
      return passages
        .map((p) => parsePassageToCandidate(p, trimmed, false, retrievedAt))
        .filter((candidate): candidate is EnrichedCompanyCandidate => candidate !== null)
        .sort((a, b) => b.matchConfidence - a.matchConfidence);
    },
  };
}

export async function resolveCompanyIdentity(
  input: { cin?: string | null; query?: string | null; limit?: number },
  options: CompanyRegistryLookupOptions = {},
): Promise<CompanyResolutionResult> {
  const env = options.env ?? process.env;
  const retrieve = options.retrieveMca ?? retrieveMcaCompanyMaster;
  const now = options.now ?? (() => new Date());
  const rawCin = input.cin?.trim() || null;
  const rawQuery = input.query?.trim() || null;

  let decodedCin: DecodedCin | null = null;
  let normalizedCinValue: string | null = null;

  if (rawCin) {
    const check = validateAndDecodeCin(rawCin);
    if (!check.valid) {
      return {
        status: "INVALID_CIN",
        query: rawQuery,
        normalizedCin: check.normalizedInput || null,
        decodedCin: null,
        mcaSourceStatus: isMcaApiConfigured(env) ? "AVAILABLE" : "NOT_CONNECTED",
        mcaSourceWarning: null,
        requiresHumanReview: true,
        ambiguityReason: check.reason,
        officialPortalUrls: OFFICIAL_MCA_PORTAL_URLS,
        candidates: [],
      };
    }
    decodedCin = check.decoded;
    normalizedCinValue = check.decoded.cin;
  }

  let mcaSourceStatus: "AVAILABLE" | "NOT_CONNECTED" | "UNAVAILABLE" =
    isMcaApiConfigured(env) || options.retrieveMca ? "AVAILABLE" : "NOT_CONNECTED";
  let mcaSourceWarning: string | null =
    mcaSourceStatus === "NOT_CONNECTED"
      ? "data.gov.in MCA Company Master API is not configured; falling back to deterministic CIN inspection and user-uploaded MCA Master Data."
      : null;

  let candidates: EnrichedCompanyCandidate[] = [];
  if (mcaSourceStatus === "AVAILABLE") {
    const searchTerm = normalizedCinValue ?? rawQuery ?? "";
    if (searchTerm) {
      try {
        const passages = await retrieve({
          question: searchTerm,
          limit: Math.max(1, Math.min(input.limit ?? 10, 25)),
        });
        const retrievedAt = now().toISOString();
        candidates = passages
          .map((p) => parsePassageToCandidate(p, searchTerm, !!normalizedCinValue, retrievedAt))
          .filter((c): c is EnrichedCompanyCandidate => c !== null)
          .sort((a, b) => b.matchConfidence - a.matchConfidence);
      } catch {
        mcaSourceStatus = "UNAVAILABLE";
        mcaSourceWarning =
          "data.gov.in MCA lookup failed transiently; verify company details on mca.gov.in or upload MCA Master Data.";
      }
    }
  }

  if (decodedCin && candidates.length === 0) {
    return {
      status: "DETERMINISTIC_CIN_ONLY",
      query: rawQuery,
      normalizedCin: decodedCin.cin,
      decodedCin,
      mcaSourceStatus,
      mcaSourceWarning,
      requiresHumanReview: true,
      ambiguityReason:
        "Company name, registered office address, exact incorporation day/month, and financial thresholds cannot be inferred from CIN alone; confirm name and upload MCA Master Data.",
      officialPortalUrls: OFFICIAL_MCA_PORTAL_URLS,
      candidates: [],
    };
  }

  if (candidates.length === 0) {
    return {
      status: "NOT_FOUND",
      query: rawQuery,
      normalizedCin: normalizedCinValue,
      decodedCin,
      mcaSourceStatus,
      mcaSourceWarning,
      requiresHumanReview: true,
      ambiguityReason: "No company matched the query in configured sources.",
      officialPortalUrls: OFFICIAL_MCA_PORTAL_URLS,
      candidates: [],
    };
  }

  if (normalizedCinValue) {
    const exactCinMatches = candidates.filter((c) => c.cin === normalizedCinValue);
    if (exactCinMatches.length === 1) {
      return {
        status: "RESOLVED_SINGLE",
        query: rawQuery,
        normalizedCin: normalizedCinValue,
        decodedCin,
        mcaSourceStatus,
        mcaSourceWarning: "data.gov.in Company Master Data lags the live MCA21 register; treat updated date beside the record as a lead requiring confirmation.",
        requiresHumanReview: true,
        ambiguityReason: null,
        officialPortalUrls: OFFICIAL_MCA_PORTAL_URLS,
        candidates: exactCinMatches,
      };
    }
  }

  const top = candidates[0];
  const second = candidates[1];
  const clearMargin = !second || top.matchConfidence - second.matchConfidence >= 0.15;

  if (candidates.length === 1 || (top.matchConfidence >= 0.9 && clearMargin)) {
    return {
      status: "RESOLVED_SINGLE",
      query: rawQuery,
      normalizedCin: top.cin ?? normalizedCinValue,
      decodedCin: top.decodedCin ?? decodedCin,
      mcaSourceStatus,
      mcaSourceWarning: "Name match resolved to a leading candidate; lawyer confirmation is required before statutory compliance checks.",
      requiresHumanReview: true,
      ambiguityReason: null,
      officialPortalUrls: OFFICIAL_MCA_PORTAL_URLS,
      candidates,
    };
  }

  return {
    status: "AMBIGUOUS",
    query: rawQuery,
    normalizedCin: normalizedCinValue,
    decodedCin,
    mcaSourceStatus,
    mcaSourceWarning,
    requiresHumanReview: true,
    ambiguityReason: `Multiple candidate companies (${candidates.length}) matched; select CIN explicitly or upload MCA Master Data.`,
    officialPortalUrls: OFFICIAL_MCA_PORTAL_URLS,
    candidates,
  };
}

export type HydratedProfileOutcome =
  | { ok: true; profile: CompanyProfile }
  | { ok: false; missingRequiredFields: string[]; reason: string };

/**
 * Hydrates a Companies Act compliance profile using ONLY known facts.
 * Missing statutory facts stay null — never coerced to 0 or false.
 */
export function buildComplianceProfileFromFacts(input: {
  cin?: string | null;
  companyClass?: InferredCompanyClass | null;
  incorporationDate?: string | null;
  listingStatus?: "listed" | "unlisted" | null;
  asOf: string;
  overrides?: Partial<Omit<CompanyProfile, "asOf">>;
}): HydratedProfileOutcome {
  const decoded = input.cin ? validateAndDecodeCin(input.cin) : null;
  const resolvedClass =
    input.overrides?.companyClass
    ?? input.companyClass
    ?? (decoded?.valid ? decoded.decoded.inferredClass : null);
  const resolvedIncorporationDate =
    input.overrides?.incorporationDate
    ?? input.incorporationDate
    ?? null;

  const missing: string[] = [];
  if (!resolvedClass) missing.push("companyClass");
  if (!resolvedIncorporationDate) missing.push("incorporationDate");

  if (missing.length > 0) {
    return {
      ok: false,
      missingRequiredFields: missing,
      reason: `Cannot evaluate statutory applicability without verified ${missing.join(" and ")}.`,
    };
  }

  const resolvedListed =
    input.overrides?.isListed !== undefined
      ? input.overrides.isListed
      : input.listingStatus === "listed"
        ? true
        : input.listingStatus === "unlisted"
          ? false
          : decoded?.valid
            ? decoded.decoded.listingStatus === "listed"
            : null;

  return {
    ok: true,
    profile: {
      companyClass: resolvedClass!,
      incorporationDate: resolvedIncorporationDate!,
      asOf: input.asOf,
      cin: input.overrides?.cin !== undefined ? input.overrides.cin : (input.cin ?? null),
      isListed: resolvedListed,
      isSection8: input.overrides?.isSection8 ?? null,
      isGovernmentCompany: input.overrides?.isGovernmentCompany ?? null,
      isNidhi: input.overrides?.isNidhi ?? null,
      isProducerCompany: input.overrides?.isProducerCompany ?? null,
      governedBySpecialAct: input.overrides?.governedBySpecialAct ?? null,
      isHoldingCompany: input.overrides?.isHoldingCompany ?? null,
      isSubsidiaryCompany: input.overrides?.isSubsidiaryCompany ?? null,
      isDormant: input.overrides?.isDormant ?? null,
      paidUpCapital: input.overrides?.paidUpCapital ?? null,
      turnover: input.overrides?.turnover ?? null,
      netWorth: input.overrides?.netWorth ?? null,
      netProfit: input.overrides?.netProfit ?? null,
      freeReserves: input.overrides?.freeReserves ?? null,
      securitiesPremium: input.overrides?.securitiesPremium ?? null,
      borrowings: input.overrides?.borrowings ?? null,
      depositsAccepted: input.overrides?.depositsAccepted ?? null,
      memberCount: input.overrides?.memberCount ?? null,
      directorCount: input.overrides?.directorCount ?? null,
      independentDirectorCount: input.overrides?.independentDirectorCount ?? null,
      womenDirectorCount: input.overrides?.womenDirectorCount ?? null,
      latestFinancialYear: input.overrides?.latestFinancialYear ?? null,
    },
  };
}
