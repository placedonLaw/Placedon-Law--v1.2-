import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { join } from "node:path";
import type { LegalTask, RetrievedLegalPassage } from "./legalResearch.policy";

export const INDIAN_CORPORATE_CORPUS_VERSION = "open-india-law-central-corporate-2026.08.1";
const SOURCE_ID = "in.central_corporate_law";
const CORPUS_PATH = join(process.cwd(), "data", "indian-corporate-law", `${INDIAN_CORPORATE_CORPUS_VERSION}.jsonl.gz`);
const MAX_QUERY_CHARS = 4_000;
const STOP_WORDS = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "how", "in", "is", "it", "of", "on", "or", "the", "to", "under", "was", "what", "when", "where", "which", "who", "why", "with"]);

type CorpusSection = {
  act_id: string;
  chunk_id: string;
  title: string;
  chapter: string;
  section_number: string;
  section_title: string;
  text: string;
  act_status: string;
  year: number | null;
  source_url: string;
  source_publisher: string;
};

export type RetrievedCorporatePassage = RetrievedLegalPassage & {
  title: string;
  chapter: string;
  sectionNumber: string;
  sectionTitle: string;
  sourceUrl: string;
  publisher: string;
  actStatus: string;
  year: number | null;
};

let corpusPromise: Promise<CorpusSection[]> | null = null;

async function readCorpusFile(): Promise<CorpusSection[]> {
  const rows: CorpusSection[] = [];
  const lines = createInterface({ input: createReadStream(CORPUS_PATH).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    const value: unknown = JSON.parse(line);
    if (!isCorpusSection(value)) throw new Error("Indian legislation corpus contains an invalid record");
    rows.push(value);
  }
  return rows;
}

function isCorpusSection(value: unknown): value is CorpusSection {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return ["act_id", "chunk_id", "title", "chapter", "section_number", "section_title", "text", "act_status", "source_url", "source_publisher"]
    .every((key) => typeof row[key] === "string") &&
    typeof row.year === "number" && Number.isFinite(row.year) &&
    typeof row.source_url === "string" && row.source_url.startsWith("https://www.indiacode.nic.in/");
}

function tokenize(value: string): string[] {
  return value.normalize("NFKC").toLocaleLowerCase("en-IN")
    .match(/[\p{L}\p{N}]+/gu)?.map((term) => {
      if (term === "companys") return "companies";
      if (term.length > 5 && term.endsWith("ies")) return `${term.slice(0, -3)}y`;
      if (term.length > 4 && term.endsWith("s") && !term.endsWith("ss")) return term.slice(0, -1);
      return term;
    }).filter((term) => term.length > 1 && !STOP_WORDS.has(term)) ?? [];
}

function normalizeActName(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-IN")
    .replace(/\bcompanys\b/g, "companies")
    .replace(/\bthe\s+/g, "")
    .replace(/\b(?:18\d{2}|19\d{2}|20\d{2})\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Restrict ranking to a named Act when the question identifies one. */
function scopeRowsToNamedAct(query: string, rows: readonly CorpusSection[]): readonly CorpusSection[] {
  const normalizedQuery = normalizeActName(query);
  if (!normalizedQuery) return rows;
  const matchingTitles = [...new Set(rows.map((row) => row.title))]
    .filter((title) => {
      const actName = normalizeActName(title);
      return actName.length >= 8 && normalizedQuery.includes(actName);
    });
  if (matchingTitles.length !== 1) return rows;
  return rows.filter((row) => row.title === matchingTitles[0]);
}

function sectionHeading(row: CorpusSection): string {
  const escapedSectionNumber = row.section_number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = row.text.match(new RegExp(`Section\\s+${escapedSectionNumber}\\s*:\\s*([^.*\\n]+)`, "i"));
  return match?.[1] ?? "";
}

/** Remove repeated corpus metadata headers; the evidence card carries these fields separately. */
function statuteBody(text: string): string {
  return text.replace(/^Act:[^\n]*\n/, "").replace(/^Chapter [^\n]*\n/, "").trim();
}

function scoreSections(query: string, rows: readonly CorpusSection[]) {
  const queryTerms = [...new Set(tokenize(query))];
  if (!queryTerms.length || !rows.length) return [];

  const tokenized = rows.map((row) => tokenize(`${row.title} ${row.chapter} ${row.section_number} ${row.section_title} ${row.text}`));
  const averageLength = tokenized.reduce((sum, terms) => sum + terms.length, 0) / tokenized.length || 1;
  const documentFrequency = new Map<string, number>();
  const termCounts = tokenized.map((terms) => {
    const counts = new Map<string, number>();
    for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
    for (const term of counts.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    return counts;
  });

  const normalizedQuery = query.normalize("NFKC").toLocaleLowerCase("en-IN").replace(/\s+/g, " ").trim();
  const querySection = normalizedQuery.match(/\b(?:section|sec\.?|s\.?)[\s-]*(\d+[a-z]?)\b/i)?.[1]?.toLocaleLowerCase("en-IN");
  const queryTopic = normalizedQuery.match(/\b(?:cover|covers|govern|governs|address|addresses|deal|deals with)\s+([\p{L}\p{N}-]+)/u)?.[1];
  return rows.map((row, index) => {
    const counts = termCounts[index]!;
    let score = 0;
    for (const term of queryTerms) {
      const frequency = counts.get(term) ?? 0;
      if (!frequency) continue;
      const df = documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (rows.length - df + 0.5) / (df + 0.5));
      const length = tokenized[index]!.length;
      score += idf * (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * length / averageLength));
    }
    const exactSectionMatch = Boolean(querySection && row.section_number.toLocaleLowerCase("en-IN") === querySection);
    const titleTerms = new Set(tokenize(row.title));
    score += queryTerms.filter((term) => titleTerms.has(term)).length * 0.75;
    // Corpus metadata stores the Act title in `section_title`; extract the
    // actual section heading from the attributed passage so topical queries
    // rank the governing provision above repeated/general Act references.
    const heading = sectionHeading(row).normalize("NFKC").toLocaleLowerCase("en-IN").replace(/\s+/g, " ").trim();
    const headingTerms = new Set(tokenize(heading));
    score += queryTerms.filter((term) => headingTerms.has(term)).length * 8;
    if (queryTopic && headingTerms.has(queryTopic)) {
      // A provision whose heading directly states the requested topic should
      // rank ahead of later provisions that mention the topic as a side effect.
      score += heading.startsWith(queryTopic) ? 18 : 4;
    }
    if (normalizedQuery.length > 5 && row.title.toLocaleLowerCase("en-IN").includes(normalizedQuery)) score += 3;
    return { row, score, exactSectionMatch };
  }).filter(({ score }) => score > 0).sort((a, b) => {
    if (a.exactSectionMatch !== b.exactSectionMatch) return Number(b.exactSectionMatch) - Number(a.exactSectionMatch);
    // The corpus splits long statutory sections into ordered, overlapping
    // chunks. For an exact section query, show the opening passage first;
    // lexical score alone can otherwise put a later penalty subsection first.
    if (a.exactSectionMatch && b.exactSectionMatch && a.row.act_id === b.row.act_id) {
      return a.row.chunk_id.localeCompare(b.row.chunk_id);
    }
    return b.score - a.score || a.row.chunk_id.localeCompare(b.row.chunk_id);
  });
}

/** Deterministic, local BM25 retrieval over a versioned and attributed statutes slice. */
export async function retrieveIndianCorporateLaw(input: {
  question: string;
  task: LegalTask;
  sourceIds: readonly string[];
  limit?: number;
}): Promise<RetrievedCorporatePassage[]> {
  if (input.question.length > MAX_QUERY_CHARS || !input.question.trim()) return [];
  if (!input.sourceIds.includes(SOURCE_ID) || !["held_law", "public_research"].includes(input.task)) return [];
  corpusPromise ??= readCorpusFile().catch((error: unknown) => {
    corpusPromise = null;
    throw error;
  });
  const corpusRows = await corpusPromise;
  const rows = scopeRowsToNamedAct(input.question, corpusRows);
  const limit = Math.min(Math.max(input.limit ?? 6, 1), 12);
  return scoreSections(input.question, rows).slice(0, limit).map(({ row }) => ({
    id: row.chunk_id,
    sourceId: SOURCE_ID,
    sourceVersion: INDIAN_CORPORATE_CORPUS_VERSION,
    text: statuteBody(row.text).slice(0, 8_000),
    authorizedForRequest: true,
    title: row.title,
    chapter: row.chapter,
    sectionNumber: row.section_number,
    sectionTitle: row.section_title,
    sourceUrl: row.source_url,
    publisher: row.source_publisher,
    actStatus: row.act_status,
    year: row.year,
  }));
}

export function resetIndianCorporateCorpusForTests(): void {
  corpusPromise = null;
}
