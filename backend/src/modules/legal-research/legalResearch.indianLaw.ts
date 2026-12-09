import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { LegalTask, RetrievedLegalPassage } from "./legalResearch.policy";

const DB_PATH = join(process.cwd(), "data", "indian-law.db");
const SOURCE_ID = "in.indian_law";
const SOURCE_VERSION = "gsms-b-indian-legal-mcp-102-acts-v1";
const MAX_QUERY_CHARS = 4_000;

export type RetrievedStatutoryPassage = RetrievedLegalPassage & {
  actCode: string;
  actName: string;
  chapter: string;
  sectionNumber: string;
  sectionTitle: string;
  actStatus: string;
  year: number | null;
};

let db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (!db) {
    if (!existsSync(DB_PATH)) {
      throw new Error(
        `Indian law database not found at ${DB_PATH}. Run: npm run build:indian-law-db`
      );
    }
    db = new DatabaseSync(DB_PATH, { readOnly: true });
  }
  return db;
}

export function closeIndianLawDb(): void {
  db?.close();
  db = null;
}

export function getSection(actCode: string, sectionNumber: string): RetrievedStatutoryPassage | null {
  const conn = getDb();
  const row = conn.prepare(`
    SELECT s.act_code, a.act_name, a.year, a.status, s.chapter_number, s.chapter_title,
           s.section_number, s.section_title, s.text
    FROM sections s JOIN acts a ON s.act_code = a.act_code
    WHERE s.act_code = ? AND s.section_number = ?
  `).get(actCode.toUpperCase(), sectionNumber) as Record<string, unknown> | undefined;

  if (!row) return null;
  return rowToPassage(row);
}

export function searchKeyword(query: string, actCode?: string, limit = 15): RetrievedStatutoryPassage[] {
  if (!query.trim() || query.length > MAX_QUERY_CHARS) return [];
  const conn = getDb();

  const STOPWORDS = new Set(["the", "of", "and", "in", "to", "for", "is", "on", "at", "by", "an", "be", "as", "or", "if", "it", "no", "not", "are", "was", "with", "that", "this", "from", "which", "under", "shall", "may", "any", "such", "section", "act"]);
  const tokens = (query.match(/[\p{L}\p{N}]+/gu) ?? []).filter(t => t.length > 1 && !STOPWORDS.has(t.toLowerCase()));
  if (!tokens.length) return [];

  const ftsExpr = tokens.map(t => `"${t}"`).join(" OR ");

  const sql = actCode
    ? `SELECT s.act_code, a.act_name, a.year, a.status, s.chapter_number, s.chapter_title,
             s.section_number, s.section_title, s.text,
             bm25(sections_fts, 10.0, 1.0) as rank
       FROM sections_fts fts
       JOIN sections s ON fts.rowid = s.id
       JOIN acts a ON s.act_code = a.act_code
       WHERE sections_fts MATCH ? AND s.act_code = ?
       ORDER BY rank LIMIT ?`
    : `SELECT s.act_code, a.act_name, a.year, a.status, s.chapter_number, s.chapter_title,
             s.section_number, s.section_title, s.text,
             bm25(sections_fts, 10.0, 1.0) as rank
       FROM sections_fts fts
       JOIN sections s ON fts.rowid = s.id
       JOIN acts a ON s.act_code = a.act_code
       WHERE sections_fts MATCH ?
       ORDER BY rank LIMIT ?`;

  const rows = actCode
    ? conn.prepare(sql).all(ftsExpr, actCode.toUpperCase(), limit) as Record<string, unknown>[]
    : conn.prepare(sql).all(ftsExpr, limit) as Record<string, unknown>[];

  return rows.map(rowToPassage);
}

export function resolveAct(query: string): Array<{ actCode: string; actName: string; year: number | null }> {
  const conn = getDb();
  const q = query.trim().toUpperCase();

  // Direct code match
  const direct = conn.prepare("SELECT act_code, act_name, year FROM acts WHERE act_code = ?").get(q) as Record<string, unknown> | undefined;
  if (direct) return [{ actCode: String(direct.act_code), actName: String(direct.act_name), year: direct.year as number | null }];

  // Name search
  const rows = conn.prepare("SELECT act_code, act_name, year FROM acts WHERE act_name LIKE ? LIMIT 10")
    .all(`%${query.trim()}%`) as Record<string, unknown>[];

  return rows.map(r => ({ actCode: String(r.act_code), actName: String(r.act_name), year: r.year as number | null }));
}

export async function retrieveIndianLaw(input: {
  question: string;
  task: LegalTask;
  sourceIds: readonly string[];
  limit?: number;
}): Promise<RetrievedStatutoryPassage[]> {
  if (input.question.length > MAX_QUERY_CHARS || !input.question.trim()) return [];
  if (!input.sourceIds.includes(SOURCE_ID) && !input.sourceIds.includes("in.central_corporate_law")) return [];
  if (!["held_law", "public_research"].includes(input.task)) return [];

  const limit = Math.min(Math.max(input.limit ?? 8, 1), 15);
  const question = input.question;

  // Extract explicit section reference
  const sectionMatch = question.match(/\b(?:section|sec\.?|s\.?)\s*(\d+[a-zA-Z]?)\b/i);
  const actMatch = question.match(/\b(?:companies\s+act|CA)\b/i) ? "CA"
    : question.match(/\b(?:IBC|insolvency)\b/i) ? "IBC"
    : question.match(/\b(?:SEBI)\b/i) ? "SEBI"
    : undefined;

  const results: RetrievedStatutoryPassage[] = [];
  const seen = new Set<string>();

  // If explicit section + act, do direct lookup first
  if (sectionMatch && actMatch) {
    const direct = getSection(actMatch, sectionMatch[1]);
    if (direct) {
      seen.add(`${direct.actCode}:${direct.sectionNumber}`);
      results.push(direct);
    }
  }

  // FTS search
  const ftsResults = searchKeyword(question, actMatch, limit);
  for (const r of ftsResults) {
    const key = `${r.actCode}:${r.sectionNumber}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(r);
    if (results.length >= limit) break;
  }

  return results;
}

function rowToPassage(row: Record<string, unknown>): RetrievedStatutoryPassage {
  const actCode = String(row.act_code);
  const sectionNumber = String(row.section_number);
  return {
    id: `${actCode.toLowerCase()}_s${sectionNumber}`,
    sourceId: SOURCE_ID,
    sourceVersion: SOURCE_VERSION,
    text: String(row.text || "").slice(0, 8_000),
    authorizedForRequest: true,
    actCode,
    actName: String(row.act_name || ""),
    chapter: String(row.chapter_number || ""),
    sectionNumber,
    sectionTitle: String(row.section_title || ""),
    actStatus: String(row.status || "current"),
    year: typeof row.year === "number" ? row.year : null,
    relevanceScore: typeof row.rank === "number" ? row.rank : undefined,
  };
}
