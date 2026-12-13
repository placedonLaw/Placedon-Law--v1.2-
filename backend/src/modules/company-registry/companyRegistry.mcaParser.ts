import { createHash } from "node:crypto";
import { MCA_STATE_CODES } from "./companyRegistry.cin";

/**
 * User-uploaded MCA Company Master Data text parser.
 *
 * Ported faithfully from placedon-law-backend/checker/sources/mca_master_data.py:
 *   1. Cuts Directors / Signatory details BEFORE parsing so personal data (DINs,
 *      director names) never enters company facts or persistence.
 *   2. Marks every parsed fact as `confirmed: false` with a verbatim quoted span
 *      from the uploaded document and an explicit `sourceLabel`.
 *   3. Derives `state` longest-first from `registered_address` while quoting the
 *      exact address line (never lifting an unquoted token).
 *   4. Refuses ambiguous "Whether listed" values rather than defaulting to "no".
 *   5. Runs a post-parse personal-data leak guard refusing any 8-digit DIN outside
 *      the CIN field or any line reproduced from the cut director section.
 */

export type McaFactField =
  | "cin"
  | "name"
  | "roc"
  | "incorporated_on"
  | "registered_address"
  | "listed"
  | "status"
  | "state";

export type ExtractedCompanyFact = {
  field: McaFactField;
  value: string;
  basis: "COMPANY_FACT";
  quotedSpan: string;
  sourceLabel: string;
  confirmed: false;
  canVerify: false;
};

export type ParsedMcaMasterData = {
  sourceId: "user.mca_upload";
  sourceLabel: string;
  uploadedOn: string;
  contentHash: string;
  facts: ExtractedCompanyFact[];
  byField: Partial<Record<McaFactField, ExtractedCompanyFact>>;
  unmatched: string[];
  directorLinesDropped: number;
};

export class CannotReadMcaDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CannotReadMcaDocumentError";
  }
}

export class McaPersonalDataLeakError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McaPersonalDataLeakError";
  }
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DIN_REGEX = /\b\d{8}\b/;

const DIRECTOR_HEADINGS = [
  "directors/signatory details",
  "director/signatory details",
  "signatory details",
  "directors details",
  "director details",
  "din/pan",
  "charges/assets",
  "charges",
] as const;

const FIELD_LABELS: ReadonlyArray<{ field: Exclude<McaFactField, "state">; labels: readonly string[] }> = [
  { field: "cin", labels: ["corporate identity number", "cin"] },
  { field: "name", labels: ["company name", "company / llp name"] },
  { field: "roc", labels: ["roc code", "roc name", "roc"] },
  { field: "incorporated_on", labels: ["date of incorporation", "incorporation date"] },
  { field: "registered_address", labels: ["registered office address", "registered address", "address other than r/o"] },
  { field: "listed", labels: ["whether listed or not", "whether listed"] },
  { field: "status", labels: ["company status(for efiling)", "company status (for efiling)", "company status", "status"] },
];

const KNOWN_INDIAN_STATES: readonly string[] = Array.from(
  new Set([
    ...Object.values(MCA_STATE_CODES),
    "Daman and Diu",
    "Dadra and Nagar Haveli",
    "Pondicherry",
    "Orissa",
    "Uttaranchal",
  ]),
).sort((a, b) => b.length - a.length);

export function mcaUploadSourceLabel(uploadedOn: string): string {
  if (!ISO_DATE_REGEX.test(uploadedOn)) {
    throw new CannotReadMcaDocumentError(
      `uploadedOn must be an ISO date (YYYY-MM-DD), got ${JSON.stringify(uploadedOn)}`,
    );
  }
  return `MCA master data, as uploaded by the user on ${uploadedOn}`;
}

export function splitDirectorSection(text: string): { body: string; dropped: string[] } {
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const trimmed = lines[idx].trim().toLowerCase();
    if (
      DIRECTOR_HEADINGS.some(
        (heading) => trimmed === heading || trimmed.startsWith(`${heading} `) || trimmed.startsWith(`${heading}:`),
      )
    ) {
      return {
        body: lines.slice(0, idx).join("\n"),
        dropped: lines.slice(idx).filter((line) => line.trim().length > 0),
      };
    }
  }
  return { body: text, dropped: [] };
}

function extractValueAfterLabel(line: string, label: string): string {
  const trimmed = line.trim();
  const rest = trimmed.slice(label.length);
  return rest.replace(/^[\s:?.\-]+/, "").trim();
}

function findLabelledLine(lines: readonly string[], labels: readonly string[]): { value: string; line: string } | null {
  for (const label of labels) {
    for (const line of lines) {
      const lower = line.trim().toLowerCase();
      if (lower.startsWith(label)) {
        const nextChar = lower.slice(label.length, label.length + 1);
        if (nextChar && !/[\s:(\-?/]/.test(nextChar)) continue;
        const value = extractValueAfterLabel(line, label);
        if (value && !["-", "--", "NA", "N/A", "na", "n/a"].includes(value)) {
          return { value, line };
        }
      }
    }
  }
  return null;
}

export function extractStateFromAddress(address: string): string | null {
  const lower = address.toLowerCase();
  for (const state of KNOWN_INDIAN_STATES) {
    if (lower.includes(state.toLowerCase())) {
      return state;
    }
  }
  return null;
}

function parseListedValue(raw: string): "yes" | "no" | null {
  const lower = raw.trim().toLowerCase();
  if (lower.startsWith("listed") || ["yes", "y", "true"].includes(lower)) return "yes";
  if (lower.startsWith("unlisted") || ["no", "n", "false"].includes(lower)) return "no";
  return null;
}

function assertNoPersonalDataLeak(facts: readonly ExtractedCompanyFact[], dropped: readonly string[]): void {
  const blob = facts.map((f) => `${f.value}\n${f.quotedSpan}`).join("\n");
  for (const fact of facts) {
    if (fact.field !== "cin" && DIN_REGEX.test(`${fact.quotedSpan} ${fact.value}`)) {
      throw new McaPersonalDataLeakError(
        `${fact.field}: an 8-digit DIN-shaped token reached the output (${JSON.stringify(fact.quotedSpan.slice(0, 60))})`,
      );
    }
  }
  for (const line of dropped) {
    const stripped = line.trim();
    if (stripped.length > 8 && blob.includes(stripped)) {
      throw new McaPersonalDataLeakError(
        `a line from the director block reached the output (${JSON.stringify(stripped.slice(0, 60))})`,
      );
    }
  }
}

export function parseMcaMasterText(input: {
  text: string;
  uploadedOn: string;
}): ParsedMcaMasterData {
  const sourceLabel = mcaUploadSourceLabel(input.uploadedOn);
  const rawText = input.text ?? "";
  if (!rawText.trim()) {
    throw new CannotReadMcaDocumentError(
      "the document carries no text at all. That is 'we could not read it', not "
      + "'the company has no details' -- an empty parse would read as a fact about the company",
    );
  }
  if (rawText.trimStart().startsWith("%PDF-")) {
    throw new CannotReadMcaDocumentError(
      "raw binary PDF header detected without extracted text layer; extract readable text before parsing.",
    );
  }

  const contentHash = createHash("sha256").update(rawText, "utf8").digest("hex");
  const { body, dropped } = splitDirectorSection(rawText);
  const lines = body.split(/\r?\n/);

  const facts: ExtractedCompanyFact[] = [];
  const unmatched: string[] = [];

  for (const entry of FIELD_LABELS) {
    const found = findLabelledLine(lines, entry.labels);
    if (!found) {
      unmatched.push(`${entry.field} (looked for: ${entry.labels.join(", ")})`);
      continue;
    }

    let value = found.value;
    if (entry.field === "listed") {
      const normalizedListed = parseListedValue(value);
      if (!normalizedListed) {
        unmatched.push(`${entry.field} (found the label, could not read ${JSON.stringify(found.value)} as listed/unlisted)`);
        continue;
      }
      value = normalizedListed;
    }

    facts.push({
      field: entry.field,
      value,
      basis: "COMPANY_FACT",
      quotedSpan: found.line.trim(),
      sourceLabel,
      confirmed: false,
      canVerify: false,
    });
  }

  const addressFact = facts.find((f) => f.field === "registered_address");
  if (addressFact) {
    const derivedState = extractStateFromAddress(addressFact.value);
    if (derivedState) {
      facts.push({
        field: "state",
        value: derivedState,
        basis: "COMPANY_FACT",
        quotedSpan: addressFact.quotedSpan,
        sourceLabel,
        confirmed: false,
        canVerify: false,
      });
    } else {
      unmatched.push("state (no known State name appears in the registered address; it is ABSENT rather than guessed)");
    }
  } else {
    unmatched.push("state (no registered address to read it from)");
  }

  assertNoPersonalDataLeak(facts, dropped);

  const byField: Partial<Record<McaFactField, ExtractedCompanyFact>> = {};
  for (const fact of facts) {
    byField[fact.field] = fact;
  }

  return {
    sourceId: "user.mca_upload",
    sourceLabel,
    uploadedOn: input.uploadedOn,
    contentHash,
    facts,
    byField,
    unmatched,
    directorLinesDropped: dropped.length,
  };
}
