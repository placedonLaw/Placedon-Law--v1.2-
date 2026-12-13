/**
 * Deterministic Indian Corporate Identification Number (CIN) validator and decoder.
 *
 * Format (21 characters, Ministry of Corporate Affairs):
 *   [L|U] + [5-digit NIC] + [2-char State] + [4-digit Year] + [3-char Category] + [6-digit ROC serial]
 *
 * Only states facts deterministically encoded in the CIN itself. Never invents
 * exact incorporation day/month, paid-up capital, or live MCA status.
 */

export type ListingStatus = "listed" | "unlisted";
export type InferredCompanyClass = "private" | "public" | "opc";

export type CinCategoryDescriptor = {
  code: string;
  label: string;
  inferredClass: InferredCompanyClass | null;
};

export type DecodedCin = {
  cin: string;
  listingStatus: ListingStatus;
  listingCode: "L" | "U";
  nicCode: string;
  stateCode: string;
  stateName: string;
  incorporationYear: number;
  categoryCode: string;
  categoryLabel: string;
  inferredClass: InferredCompanyClass | null;
  rocRegistrationNumber: string;
};

export type CinValidationResult =
  | { valid: true; decoded: DecodedCin }
  | { valid: false; reason: string; normalizedInput: string };

const CIN_REGEX = /^([LU])([0-9]{5})([A-Z]{2})([0-9]{4})([A-Z]{3})([0-9]{6})$/;
const MIN_CIN_YEAR = 1850;

export const MCA_STATE_CODES: Readonly<Record<string, string>> = {
  AN: "Andaman and Nicobar Islands",
  AP: "Andhra Pradesh",
  AR: "Arunachal Pradesh",
  AS: "Assam",
  BR: "Bihar",
  CG: "Chhattisgarh",
  CH: "Chandigarh",
  CT: "Chhattisgarh",
  DD: "Dadra and Nagar Haveli and Daman and Diu",
  DL: "Delhi",
  DN: "Dadra and Nagar Haveli and Daman and Diu",
  GA: "Goa",
  GJ: "Gujarat",
  HP: "Himachal Pradesh",
  HR: "Haryana",
  JH: "Jharkhand",
  JK: "Jammu and Kashmir",
  KA: "Karnataka",
  KL: "Kerala",
  LA: "Ladakh",
  LD: "Lakshadweep",
  MH: "Maharashtra",
  ML: "Meghalaya",
  MN: "Manipur",
  MP: "Madhya Pradesh",
  MZ: "Mizoram",
  NL: "Nagaland",
  OD: "Odisha",
  OR: "Odisha",
  PB: "Punjab",
  PY: "Puducherry",
  RJ: "Rajasthan",
  SK: "Sikkim",
  TG: "Telangana",
  TN: "Tamil Nadu",
  TR: "Tripura",
  TS: "Telangana",
  UK: "Uttarakhand",
  UP: "Uttar Pradesh",
  UR: "Uttarakhand",
  UT: "Uttarakhand",
  WB: "West Bengal",
};

const CATEGORY_MAP: Readonly<Record<string, Omit<CinCategoryDescriptor, "code">>> = {
  PTC: { label: "Private Limited Company", inferredClass: "private" },
  PLC: { label: "Public Limited Company", inferredClass: "public" },
  OPC: { label: "One Person Company", inferredClass: "opc" },
  SGC: { label: "State Government Company", inferredClass: "public" },
  GOI: { label: "Union Government Company", inferredClass: "public" },
  GAP: { label: "Company limited by Guarantee (Public)", inferredClass: "public" },
  GAT: { label: "Company limited by Guarantee", inferredClass: null },
  NPL: { label: "Non-profit / Section 8 License Company", inferredClass: null },
  ULL: { label: "Unlimited Liability Company", inferredClass: null },
  FTC: { label: "Foreign Company Branch/Subsidiary", inferredClass: null },
  FLC: { label: "Foreign Company", inferredClass: null },
};

export function normalizeCin(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

export function isCinLike(raw: string): boolean {
  const normalized = normalizeCin(raw);
  return /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(normalized);
}

export function validateAndDecodeCin(
  raw: string,
  maxYear: number = new Date().getUTCFullYear() + 1,
): CinValidationResult {
  const normalizedInput = normalizeCin(raw);
  if (!normalizedInput) {
    return { valid: false, reason: "CIN is empty.", normalizedInput };
  }
  const match = CIN_REGEX.exec(normalizedInput);
  if (!match) {
    return {
      valid: false,
      reason: "CIN must be 21 characters matching [L|U][5-digit NIC][2-letter State][4-digit Year][3-letter Category][6-digit Serial].",
      normalizedInput,
    };
  }

  const [, listingCodeRaw, nicCode, stateCode, yearStr, categoryCode, rocRegistrationNumber] = match;
  const stateName = MCA_STATE_CODES[stateCode];
  if (!stateName) {
    return {
      valid: false,
      reason: `Unknown MCA jurisdiction state code '${stateCode}' in CIN.`,
      normalizedInput,
    };
  }

  const incorporationYear = Number.parseInt(yearStr, 10);
  if (incorporationYear < MIN_CIN_YEAR || incorporationYear > maxYear) {
    return {
      valid: false,
      reason: `Incorporation year ${incorporationYear} in CIN is out of valid range (${MIN_CIN_YEAR}..${maxYear}).`,
      normalizedInput,
    };
  }

  const listingCode = listingCodeRaw as "L" | "U";
  const category = CATEGORY_MAP[categoryCode];

  return {
    valid: true,
    decoded: {
      cin: normalizedInput,
      listingCode,
      listingStatus: listingCode === "L" ? "listed" : "unlisted",
      nicCode,
      stateCode,
      stateName,
      incorporationYear,
      categoryCode,
      categoryLabel: category?.label ?? `Unclassified MCA category (${categoryCode})`,
      inferredClass: category?.inferredClass ?? null,
      rocRegistrationNumber,
    },
  };
}

const LEGAL_SUFFIX_TOKENS = new Set([
  "private",
  "pvt",
  "limited",
  "ltd",
  "public",
  "opc",
  "llp",
  "company",
  "co",
  "india",
  "the",
  "and",
]);

/** Canonicalizes spacing and casing for deterministic indexing without discarding legal suffixes. */
export function normalizeCompanyName(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function significantTokens(normalized: string): string[] {
  return normalized
    .split(" ")
    .filter((token) => token.length > 0 && !LEGAL_SUFFIX_TOKENS.has(token));
}

function diceBigrams(text: string): string[] {
  if (text.length < 2) return text ? [text] : [];
  const out: string[] = [];
  for (let i = 0; i < text.length - 1; i += 1) {
    out.push(text.slice(i, i + 2));
  }
  return out;
}

function diceSimilarity(a: string, b: string): number {
  const bigramsA = diceBigrams(a);
  const bigramsB = diceBigrams(b);
  if (bigramsA.length === 0 || bigramsB.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const bg of bigramsA) {
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }
  let intersection = 0;
  for (const bg of bigramsB) {
    const count = counts.get(bg) ?? 0;
    if (count > 0) {
      intersection += 1;
      counts.set(bg, count - 1);
    }
  }
  return (2 * intersection) / (bigramsA.length + bigramsB.length);
}

/**
 * Ditto-inspired deterministic lexical similarity score in [0, 1] for candidate ranking.
 * Combines normalized string Dice similarity with legal-suffix-stripped token Jaccard overlap
 * so "Acme Widgets Pvt Ltd" vs "ACME WIDGETS PRIVATE LIMITED" matches strongly while
 * "Acme Textiles Private Limited" vs "Acme Steel Private Limited" stays clearly separated.
 */
export function scoreCompanyNameSimilarity(query: string, candidateName: string): number {
  const normA = normalizeCompanyName(query);
  const normB = normalizeCompanyName(candidateName);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const coreA = significantTokens(normA);
  const coreB = significantTokens(normB);
  const coreJoinedA = coreA.join(" ");
  const coreJoinedB = coreB.join(" ");
  if (coreJoinedA && coreJoinedA === coreJoinedB) return 0.96;

  const setA = new Set(coreA);
  const setB = new Set(coreB);
  let unionSize = setA.size;
  let overlapSize = 0;
  for (const token of setB) {
    if (setA.has(token)) overlapSize += 1;
    else unionSize += 1;
  }
  const jaccard = unionSize === 0 ? 0 : overlapSize / unionSize;
  const dice = diceSimilarity(coreJoinedA || normA, coreJoinedB || normB);

  return Number((0.6 * jaccard + 0.4 * dice).toFixed(4));
}
