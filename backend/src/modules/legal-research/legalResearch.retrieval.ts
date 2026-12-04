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
      if (term.length > 5 && term.endsWith("ies")) return `${term.slice(0, -3)}y`;
      if (term.length > 4 && term.endsWith("s") && !term.endsWith("ss")) return term.slice(0, -1);
      return term;
    }).filter((term) => term.length > 1 && !STOP_WORDS.has(term)) ?? [];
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
    if (querySection && row.section_number.toLocaleLowerCase("en-IN") === querySection) score += 2.5;
    const titleTerms = new Set(tokenize(row.title));
    score += queryTerms.filter((term) => titleTerms.has(term)).length * 0.75;
    if (normalizedQuery.length > 5 && row.title.toLocaleLowerCase("en-IN").includes(normalizedQuery)) score += 3;
    return { row, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.row.chunk_id.localeCompare(b.row.chunk_id));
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
  const rows = await corpusPromise;
  const limit = Math.min(Math.max(input.limit ?? 6, 1), 12);
  return scoreSections(input.question, rows).slice(0, limit).map(({ row }) => ({
    id: row.chunk_id,
    sourceId: SOURCE_ID,
    sourceVersion: INDIAN_CORPORATE_CORPUS_VERSION,
    text: row.text.slice(0, 8_000),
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
