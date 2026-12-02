/**
 * Corpus bridge: loads real Indian corporate law sections from the Python
 * backend's held corpus for use in Express-side benchmarks.
 *
 * Read-only. Never modifies the Python backend repository.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { RetrievedLegalPassage } from "../../modules/legal-research/legalResearch.policy";

function findCorpus(): string {
  // Walk up from this file until we find the sibling repo
  let dir = __dirname;
  for (let i = 0; i < 10; i++) {
    const candidate = join(dir, "..", "placedon-law-backend", "corpus", "companies_act");
    if (existsSync(join(candidate, "_manifest.json"))) return candidate;
    dir = join(dir, "..");
  }
  // Fallback: absolute path for the inspection layout
  return "/tmp/placedon-inspect/placedon-law-backend/corpus/companies_act";
}

const PYTHON_CORPUS = findCorpus();

export type CorpusSection = {
  section_id: string;
  act_id: string;
  content: string;
  sha256: string;
  source_url: string;
  fetched_at: string;
};

export type CorpusIndex = {
  source: string;
  entries: Record<string, { section_number: string; title: string; section_id: number }>;
};

export type EntailmentPair = {
  id: string;
  hypothesis: string;
  premise: string;
  kind: string;
  label: "ENTAILED" | "NOT_ENTAILED";
};

export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function corpusAvailable(): boolean {
  return existsSync(join(PYTHON_CORPUS, "_manifest.json"));
}

export function loadSection(sectionId: number): CorpusSection | null {
  const p = join(PYTHON_CORPUS, `${sectionId}.json`);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf-8")) as CorpusSection;
}

export function loadIndex(): CorpusIndex | null {
  const p = join(PYTHON_CORPUS, "_index.json");
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf-8")) as CorpusIndex;
}

export function loadManifest(): { actId: string; sectionIds: string[]; count: number } | null {
  const p = join(PYTHON_CORPUS, "_manifest.json");
  if (!existsSync(p)) return null;
  const raw = JSON.parse(readFileSync(p, "utf-8"));
  return { actId: raw.act_id, sectionIds: raw.section_ids, count: raw.count };
}

export function loadSections(limit = 50): CorpusSection[] {
  if (!corpusAvailable()) return [];
  const manifest = loadManifest();
  if (!manifest) return [];
  const ids = manifest.sectionIds.slice(0, limit);
  const out: CorpusSection[] = [];
  for (const id of ids) {
    const s = loadSection(Number(id));
    if (s) out.push(s);
  }
  return out;
}

export function sectionToPassage(s: CorpusSection): RetrievedLegalPassage {
  return {
    id: `ca2013-s${s.section_id}`,
    sourceId: "in.companies_act_2013",
    sourceVersion: s.sha256.slice(0, 16),
    text: stripHtml(s.content).slice(0, 2000),
    authorizedForRequest: true,
  };
}

export function loadRealPassages(count = 10): RetrievedLegalPassage[] {
  return loadSections(count).map(sectionToPassage);
}

export function loadEntailmentPairs(limit = 50): EntailmentPair[] {
  const benchDir = join(PYTHON_CORPUS, "..", "benchmark");
  const p = join(benchDir, "entailment_pairs.jsonl");
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, "utf-8").split("\n").filter(Boolean);
  return lines.slice(0, limit).map((l) => JSON.parse(l) as EntailmentPair);
}
