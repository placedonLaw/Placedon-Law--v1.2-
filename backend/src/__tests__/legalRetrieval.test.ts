import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  searchCorpus,
  getSection,
  getSectionsByKeyword,
  corpusToEvidencePassages,
  _resetIndex,
} from "../modules/legal-research/legalRetrieval";
import { corpusAvailable } from "./benchmark/corpusBridge";
import { gateRetrievedEvidence, type ResearchPlan } from "../modules/legal-research/legalResearch.policy";

const readyPlan = (sourceIds: string[]): ResearchPlan => ({
  status: "READY_TO_RETRIEVE" as const,
  sourceIds,
  persistEvidenceText: false,
  modelMayRun: false as const,
});

const skip = !corpusAvailable();

describe.skipIf(skip)("legalRetrieval — RAG pipeline", () => {
  beforeAll(() => _resetIndex());

  describe("searchCorpus", () => {
    it("returns relevant sections for 'director duties'", () => {
      const results = searchCorpus("director duties");
      expect(results.length).toBeGreaterThan(0);
      const titles = results.map(r => r.title.toLowerCase());
      expect(titles.some(t => t.includes("director"))).toBe(true);
    });

    it("returns relevant sections for 'annual general meeting'", () => {
      const results = searchCorpus("annual general meeting");
      expect(results.length).toBeGreaterThan(0);
      const titles = results.map(r => r.title.toLowerCase());
      expect(titles.some(t => t.includes("annual") || t.includes("general meeting"))).toBe(true);
    });

    it("returns relevant sections for 'share capital'", () => {
      const results = searchCorpus("share capital");
      expect(results.length).toBeGreaterThan(0);
    });

    it("returns empty for empty query", () => {
      expect(searchCorpus("")).toEqual([]);
      expect(searchCorpus("   ")).toEqual([]);
    });

    it("returns empty for non-matching source filter", () => {
      const results = searchCorpus("director", { sources: ["in.rbi_act"] });
      expect(results).toEqual([]);
    });

    it("respects maxResults", () => {
      const results = searchCorpus("company", { maxResults: 3 });
      expect(results.length).toBeLessThanOrEqual(3);
    });

    it("results are attributed with sourceId", () => {
      const results = searchCorpus("memorandum");
      for (const r of results) {
        expect(r.sourceId).toBe("in.companies_act_2013");
        expect(r.sectionNumber).toBeTruthy();
        expect(r.title).toBeTruthy();
        expect(r.text.length).toBeGreaterThan(0);
      }
    });

    it("results are sorted by score descending", () => {
      const results = searchCorpus("audit auditor");
      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });
  });

  describe("getSection", () => {
    it("returns exact section by ID", () => {
      const result = getSection("in.companies_act_2013", "184");
      expect(result).not.toBeNull();
      expect(result!.sectionNumber).toBe("1");
      expect(result!.title).toContain("Short title");
    });

    it("returns null for unknown source", () => {
      expect(getSection("in.rbi_act", "184")).toBeNull();
    });

    it("returns null for unknown section ID", () => {
      expect(getSection("in.companies_act_2013", "999999")).toBeNull();
    });
  });

  describe("getSectionsByKeyword", () => {
    it("delegates to searchCorpus", () => {
      const results = getSectionsByKeyword("winding up");
      expect(results.length).toBeGreaterThan(0);
    });
  });

  describe("corpusToEvidencePassages", () => {
    it("converts search results to evidence format", () => {
      const results = searchCorpus("director", { maxResults: 3 });
      const passages = corpusToEvidencePassages(results);
      expect(passages.length).toBe(results.length);
      for (const p of passages) {
        expect(p.id).toMatch(/^ca2013-s/);
        expect(p.sourceId).toBe("in.companies_act_2013");
        expect(p.sourceVersion).toBe("held-corpus-v1");
        expect(p.text.length).toBeGreaterThan(0);
        expect(p.authorizedForRequest).toBe(true);
      }
    });

    it("passages pass through evidence gate when authorized", () => {
      const results = searchCorpus("board of directors", { maxResults: 5 });
      const passages = corpusToEvidencePassages(results);
      const gate = gateRetrievedEvidence(
        readyPlan(["in.companies_act_2013"]),
        passages,
      );
      expect(gate.status).toBe("EVIDENCE_READY");
      expect(gate.modelMayRun).toBe(true);
      expect(gate.passages.length).toBe(passages.length);
    });

    it("passages fail evidence gate when source not authorized", () => {
      const results = searchCorpus("director", { maxResults: 2 });
      const passages = corpusToEvidencePassages(results);
      const gate = gateRetrievedEvidence(readyPlan(["in.sebi_act"]), passages);
      expect(gate.status).toBe("ABSTAINED");
      expect(gate.modelMayRun).toBe(false);
    });
  });
});
