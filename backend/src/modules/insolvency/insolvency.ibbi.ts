import { createHash } from "node:crypto";
import {
  normalizeCompanyName,
  validateAndDecodeCin,
} from "../company-registry/companyRegistry.service";

/**
 * IBBI Public Announcements connector (CIRP, Liquidation, Voluntary Liquidation, Pre-Pack).
 *
 * Faithful TypeScript port of placedon-law-backend/checker/feeds/ibbi.py:
 *   - LICENCE = ATTRIBUTION (IBBI Copyright Policy permits reproduction accurately,
 *     in non-misleading context, with prominent source acknowledgement).
 *   - BLINDNESS = FLOOR (each bounded page shows at most the listed rows out of ~14,835+;
 *     absence never proves a company is solvent or free of insolvency proceedings).
 *   - Positional table header verification: if IBBI reorders columns, parser refuses
 *     cleanly (`headerMatched: false`, `announcements: []`) rather than swapping columns.
 */

export const IBBI_SOURCE_ID = "in.ibbi.public_announcement" as const;
export const IBBI_HOST = "ibbi.gov.in" as const;
export const IBBI_ENTRY_URL = "https://ibbi.gov.in/public-announcement" as const;
export const IBBI_LICENCE = "ATTRIBUTION" as const;
export const IBBI_BLINDNESS = "FLOOR" as const;
export const IBBI_ATTRIBUTION_TEXT =
  "Source: Insolvency and Bankruptcy Board of India (ibbi.gov.in), public announcements. Reproduced under IBBI's Copyright Policy.";

export const IBBI_EXPECTED_HEADER = [
  "s. no.",
  "type of pa",
  "date of announcement",
  "last date of submission",
  "name of corporate debtor",
  "name of applicant",
  "name of insolvency professional",
  "public announcement",
  "remarks",
] as const;

export type ProceedingCategory =
  | "CIRP"
  | "LIQUIDATION"
  | "VOLUNTARY_LIQUIDATION"
  | "PRE_PACK_CIRP"
  | "OTHER";

export type IbbiAnnouncement = {
  dedupKey: string;
  paType: string;
  proceedingCategory: ProceedingCategory;
  announcedRaw: string;
  announcedDate: string | null;
  lastSubmissionRaw: string;
  lastSubmissionDate: string | null;
  corporateDebtor: string;
  corporateDebtorNormalized: string;
  embeddedCin: string | null;
  applicant: string;
  insolvencyProfessional: string;
  documentUrl: string;
  remarks: string;
};

export type IbbiFetchObservation = {
  sourceId: typeof IBBI_SOURCE_ID;
  licence: typeof IBBI_LICENCE;
  blindness: typeof IBBI_BLINDNESS;
  attribution: typeof IBBI_ATTRIBUTION_TEXT;
  entryUrl: string;
  pageNumber: number;
  contentSha256: string;
  retrievedAt: string;
  headerMatched: boolean;
  totalRecordsStated: number | null;
  parsedCount: number;
  announcements: IbbiAnnouncement[];
  emptyMeans: string;
  absenceMeans: string;
};

export type IbbiFetchOptions = {
  page?: number;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  now?: () => Date;
};

export const MAX_IBBI_PAGE = 25;
export const MAX_IBBI_HTML_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

const TOTAL_RECORDS_REGEX = /Total\s+Records\s*-?\s*([\d,]+)/i;
const TABLE_ROW_REGEX = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
const TABLE_CELL_REGEX = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
const PDF_HREF_REGEX = /href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/i;
const EMBEDDED_CIN_REGEX = /\b([LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6})\b/i;

export class IbbiFetchError extends Error {
  readonly code: "invalid_page" | "redirect_refused" | "network_error" | "http_error" | "response_too_large";

  constructor(
    code: IbbiFetchError["code"],
    message: string,
  ) {
    super(message);
    this.name = "IbbiFetchError";
    this.code = code;
  }
}

export function ibbiPageUrl(page = 1): string {
  if (!Number.isInteger(page) || page < 1) {
    throw new IbbiFetchError("invalid_page", `IBBI page numbering starts at 1, got ${String(page)}`);
  }
  if (page > MAX_IBBI_PAGE) {
    throw new IbbiFetchError(
      "invalid_page",
      `Bounded IBBI acquisition caps page parameter at ${MAX_IBBI_PAGE}, got ${page}`,
    );
  }
  return page === 1 ? IBBI_ENTRY_URL : `${IBBI_ENTRY_URL}?page=${page}`;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    });
}

function stripTagsAndNormalizeSpace(rawHtml: string): string {
  const withoutTags = rawHtml.replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

function extractCells(rowHtml: string): string[] {
  const cells: string[] = [];
  TABLE_CELL_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TABLE_CELL_REGEX.exec(rowHtml)) !== null) {
    cells.push(stripTagsAndNormalizeSpace(match[1]));
  }
  return cells;
}

export function normalizeIbbiPdfUrl(rowHtml: string): string {
  const match = PDF_HREF_REGEX.exec(rowHtml);
  if (!match?.[1]) return "";
  const href = decodeHtmlEntities(match[1]).trim();
  if (!href) return "";

  let resolved: URL;
  try {
    resolved = new URL(href, `https://${IBBI_HOST}/`);
  } catch {
    return "";
  }

  if (resolved.protocol !== "https:" || (resolved.hostname !== IBBI_HOST && resolved.hostname !== `www.${IBBI_HOST}`)) {
    return "";
  }

  resolved.pathname = resolved.pathname.replace(/\/{2,}/g, "/");
  return resolved.toString();
}

export function parseIbbiDateToIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let year: number;
  let month: number;
  let day: number;

  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(trimmed);
  if (dmy) {
    day = Number.parseInt(dmy[1], 10);
    month = Number.parseInt(dmy[2], 10);
    year = Number.parseInt(dmy[3], 10);
  } else if (ymd) {
    year = Number.parseInt(ymd[1], 10);
    month = Number.parseInt(ymd[2], 10);
    day = Number.parseInt(ymd[3], 10);
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year
    || utc.getUTCMonth() !== month - 1
    || utc.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function classifyAnnouncementType(paType: string): ProceedingCategory {
  const lower = paType.toLowerCase();
  if (lower.includes("voluntary liquidation")) return "VOLUNTARY_LIQUIDATION";
  if (lower.includes("pre-packaged") || lower.includes("pre-pack") || lower.includes("ppirp")) return "PRE_PACK_CIRP";
  if (lower.includes("liquidation")) return "LIQUIDATION";
  if (lower.includes("corporate insolvency resolution") || /\bcirp\b/.test(lower)) return "CIRP";
  return "OTHER";
}

function extractEmbeddedCin(corporateDebtor: string, remarks: string): string | null {
  for (const text of [corporateDebtor, remarks]) {
    const m = EMBEDDED_CIN_REGEX.exec(text);
    if (m?.[1]) {
      const check = validateAndDecodeCin(m[1]);
      if (check.valid) return check.decoded.cin;
    }
  }
  return null;
}

export function buildIbbiAbsenceDisclaimer(totalRecordsStated: number | null): string {
  const totalText = totalRecordsStated !== null ? String(totalRecordsStated) : "many";
  return (
    `not among the newest announcements inspected on this bounded view; NOT 'this company is ` +
    `not in insolvency' or solvent -- blindness ${IBBI_BLINDNESS} (one page out of ${totalText} stated records)`
  );
}

export function parseIbbiListingHtml(html: string): {
  announcements: IbbiAnnouncement[];
  totalRecordsStated: number | null;
  headerMatched: boolean;
} {
  const totalMatch = TOTAL_RECORDS_REGEX.exec(html);
  const totalRecordsStated = totalMatch?.[1]
    ? Number.parseInt(totalMatch[1].replace(/,/g, ""), 10)
    : null;

  const tableStart = html.indexOf("<table");
  if (tableStart === -1) {
    return { announcements: [], totalRecordsStated, headerMatched: false };
  }
  const tableEnd = html.indexOf("</table>", tableStart);
  const tableSlice = tableEnd === -1 ? html.slice(tableStart) : html.slice(tableStart, tableEnd + 8);

  const rows: string[] = [];
  TABLE_ROW_REGEX.lastIndex = 0;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = TABLE_ROW_REGEX.exec(tableSlice)) !== null) {
    rows.push(rowMatch[1]);
  }
  if (rows.length === 0) {
    return { announcements: [], totalRecordsStated, headerMatched: false };
  }

  const headerCells = extractCells(rows[0]).map((c) => c.toLowerCase());
  const headerMatched =
    headerCells.length === IBBI_EXPECTED_HEADER.length
    && IBBI_EXPECTED_HEADER.every((expected, idx) => headerCells[idx] === expected);

  if (!headerMatched) {
    return { announcements: [], totalRecordsStated, headerMatched: false };
  }

  const announcements: IbbiAnnouncement[] = [];
  for (const rowHtml of rows.slice(1)) {
    const cells = extractCells(rowHtml);
    if (cells.length < 9) continue;

    const paType = cells[1];
    const announcedRaw = cells[2];
    const lastSubmissionRaw = cells[3];
    const corporateDebtor = cells[4];
    const applicant = cells[5];
    const insolvencyProfessional = cells[6];
    const documentUrl = normalizeIbbiPdfUrl(rowHtml);
    const remarks = cells[8];

    if (!corporateDebtor) continue;
    const corporateDebtorNormalized = normalizeCompanyName(corporateDebtor);
    if (!corporateDebtorNormalized) continue;

    const dedupKey = `${corporateDebtorNormalized}|${announcedRaw.trim()}|${documentUrl}`;

    announcements.push({
      dedupKey,
      paType,
      proceedingCategory: classifyAnnouncementType(paType),
      announcedRaw,
      announcedDate: parseIbbiDateToIso(announcedRaw),
      lastSubmissionRaw,
      lastSubmissionDate: parseIbbiDateToIso(lastSubmissionRaw),
      corporateDebtor,
      corporateDebtorNormalized,
      embeddedCin: extractEmbeddedCin(corporateDebtor, remarks),
      applicant,
      insolvencyProfessional,
      documentUrl,
      remarks,
    });
  }

  return { announcements, totalRecordsStated, headerMatched: true };
}

export function buildIbbiObservation(input: {
  html: string;
  entryUrl?: string;
  pageNumber?: number;
  retrievedAt?: string;
}): IbbiFetchObservation {
  const html = input.html ?? "";
  const pageNumber = input.pageNumber ?? 1;
  const entryUrl = input.entryUrl ?? ibbiPageUrl(pageNumber);
  const retrievedAt = input.retrievedAt ?? new Date().toISOString();
  const contentSha256 = createHash("sha256").update(html, "utf8").digest("hex");

  const parsed = parseIbbiListingHtml(html);
  const emptyMeans = parsed.announcements.length
    ? ""
    : parsed.headerMatched
      ? "the bounded IBBI page returned zero data rows; NOT 'no announcements exist'"
      : "the table could not be read as expected (column order changed, or no table on the page); NOT 'no announcements were published'";

  return {
    sourceId: IBBI_SOURCE_ID,
    licence: IBBI_LICENCE,
    blindness: IBBI_BLINDNESS,
    attribution: IBBI_ATTRIBUTION_TEXT,
    entryUrl,
    pageNumber,
    contentSha256,
    retrievedAt,
    headerMatched: parsed.headerMatched,
    totalRecordsStated: parsed.totalRecordsStated,
    parsedCount: parsed.announcements.length,
    announcements: parsed.announcements,
    emptyMeans,
    absenceMeans: buildIbbiAbsenceDisclaimer(parsed.totalRecordsStated),
  };
}

function isAllowedIbbiUrl(target: URL): boolean {
  return target.protocol === "https:" && (target.hostname === IBBI_HOST || target.hostname === `www.${IBBI_HOST}`);
}

export async function fetchIbbiListingPage(
  options: IbbiFetchOptions = {},
): Promise<IbbiFetchObservation> {
  const pageNumber = options.page ?? 1;
  let currentUrl = ibbiPageUrl(pageNumber);
  const fetchImpl = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_IBBI_HTML_BYTES;
  const now = options.now ?? (() => new Date());

  let responseText: string | null = null;
  let finalUrl = currentUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const parsedUrl = new URL(currentUrl);
    if (!isAllowedIbbiUrl(parsedUrl)) {
      throw new IbbiFetchError("redirect_refused", `Refused non-IBBI URL host '${parsedUrl.hostname}'.`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": "Placedon-Compliance-Research/1.0 (+https://placedon.in)",
        },
        signal: controller.signal,
      });
    } catch (error) {
      throw new IbbiFetchError(
        "network_error",
        error instanceof Error ? `Failed to reach ibbi.gov.in: ${error.message}` : "Failed to reach ibbi.gov.in.",
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new IbbiFetchError("redirect_refused", `IBBI returned redirect status ${response.status} without Location.`);
      }
      const nextUrl = new URL(location, parsedUrl);
      if (!isAllowedIbbiUrl(nextUrl)) {
        throw new IbbiFetchError(
          "redirect_refused",
          `Refused off-host redirect from ibbi.gov.in to '${nextUrl.hostname}'.`,
        );
      }
      currentUrl = nextUrl.toString();
      finalUrl = currentUrl;
      continue;
    }

    if (!response.ok) {
      throw new IbbiFetchError("http_error", `IBBI returned HTTP status ${response.status}.`);
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredBytes = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
        throw new IbbiFetchError(
          "response_too_large",
          `IBBI response Content-Length (${declaredBytes} bytes) exceeds limit (${maxBytes}).`,
        );
      }
    }

    const buf = await response.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new IbbiFetchError(
        "response_too_large",
        `IBBI HTML body (${buf.byteLength} bytes) exceeds limit (${maxBytes}).`,
      );
    }

    responseText = Buffer.from(buf).toString("utf8");
    break;
  }

  if (responseText === null) {
    throw new IbbiFetchError("redirect_refused", "Exceeded maximum IBBI redirects.");
  }

  return buildIbbiObservation({
    html: responseText,
    entryUrl: finalUrl,
    pageNumber,
    retrievedAt: now().toISOString(),
  });
}
