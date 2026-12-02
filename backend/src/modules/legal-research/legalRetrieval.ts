/**
 * RAG retrieval over the held Indian corporate law corpus.
 * Pure TypeScript, no external services — keyword/TF scoring over in-memory sections.
 */
import {
  corpusAvailable,
  loadIndex,
  loadSection,
  loadSections,
  stripHtml,
  sectionToPassage,
  type CorpusSection,
  type CorpusIndex,
} from "../../__tests__/benchmark/corpusBridge";
import type { RetrievedLegalPassage } from "./legalResearch.policy";

export type SearchResult = {
  sourceId: string;
  sectionNumber: string;
  sectionId: string;
  title: string;
  text: string;
  score: number;
};

type IndexedSection = {
  sectionNumber: string;
  sectionId: number;
  title: string;
  titleLower: string;
  textLower: string;
  termFreqs: Map<string, number>;
  totalTerms: number;
};

// ponytail: global in-memory index, rebuild if corpus changes on disk (won't in prod)
let _indexed: IndexedSection[] | null = null;
let _index: CorpusIndex | null = null;

function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(t => t.length > 1);
}

function buildTermFreqs(tokens: string[]): Map<string, number> {
  const freqs = new Map<string, number>();
  for (const t of tokens) freqs.set(t, (freqs.get(t) ?? 0) + 1);
  return freqs;
}

function ensureIndex(): IndexedSection[] {
  if (_indexed) return _indexed;
  if (!corpusAvailable()) return [];

  _index = loadIndex();
  if (!_index) return [];

  const sections: IndexedSection[] = [];
  for (const [sectionNumber, entry] of Object.entries(_index.entries)) {
    const raw = loadSection(entry.section_id);
    if (!raw) continue;
    const text = stripHtml(raw.content);
    const tokens = tokenize(`${entry.title} ${text}`);
    sections.push({
      sectionNumber,
      sectionId: entry.section_id,
      title: entry.title,
      titleLower: entry.title.toLowerCase(),
      textLower: text.toLowerCase(),
      termFreqs: buildTermFreqs(tokens),
      totalTerms: tokens.length,
    });
  }

  _indexed = sections;
  return sections;
}

function scoreSection(section: IndexedSection, queryTokens: string[]): number {
  if (queryTokens.length === 0 || section.totalTerms === 0) return 0;

  let score = 0;
  for (const qt of queryTokens) {
    const tf = section.termFreqs.get(qt) ?? 0;
    if (tf > 0) {
      score += tf / section.totalTerms;
      // bonus for title match
      if (section.titleLower.includes(qt)) score += 0.3;
    }
  }
  return score / queryTokens.length;
}

export function searchCorpus(
  query: string,
  options: { sources?: string[]; maxResults?: number; minRelevance?: number } = {},
): SearchResult[] {
  const { maxResults = 10, minRelevance = 0.001, sources } = options;
  if (!query.trim()) return [];

  if (sources && !sources.includes("in.companies_act_2013")) return [];

  const indexed = ensureIndex();
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const scored = indexed
    .map(s => ({ section: s, score: scoreSection(s, queryTokens) }))
    .filter(r => r.score >= minRelevance)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults);

  return scored.map(({ section, score }) => {
    const raw = loadSection(section.sectionId);
    return {
      sourceId: "in.companies_act_2013",
      sectionNumber: section.sectionNumber,
      sectionId: String(section.sectionId),
      title: section.title,
      text: raw ? stripHtml(raw.content).slice(0, 2000) : "",
      score,
    };
  });
}

export function getSection(sourceId: string, sectionId: string): SearchResult | null {
  if (sourceId !== "in.companies_act_2013") return null;
  if (!corpusAvailable()) return null;

  const index = _index ?? loadIndex();
  if (!index) return null;

  for (const [sectionNumber, entry] of Object.entries(index.entries)) {
    if (String(entry.section_id) === sectionId) {
      const raw = loadSection(entry.section_id);
      if (!raw) return null;
      return {
        sourceId: "in.companies_act_2013",
        sectionNumber,
        sectionId,
        title: entry.title,
        text: stripHtml(raw.content).slice(0, 2000),
        score: 1,
      };
    }
  }
  return null;
}

export function getSectionsByKeyword(keyword: string): SearchResult[] {
  return searchCorpus(keyword, { maxResults: 20 });
}

export function corpusToEvidencePassages(results: SearchResult[]): RetrievedLegalPassage[] {
  return results.map(r => ({
    id: `ca2013-s${r.sectionId}`,
    sourceId: r.sourceId,
    sourceVersion: "held-corpus-v1",
    text: r.text,
    authorizedForRequest: true,
  }));
}

/** Reset the in-memory index (for testing). */
export function _resetIndex(): void {
  _indexed = null;
  _index = null;
}
