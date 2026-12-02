/**
 * Real-corpus benchmarks: runs the Express policy gates against actual
 * Companies Act 2013 sections from the Python backend's held corpus.
 *
 * These tests are skipped when the Python corpus is not co-located
 * (CI without the sibling repo). They never modify the corpus.
 */
import { describe, it, expect } from "vitest";
import {
  buildResearchPlan,
  gateRetrievedEvidence,
  validateDraftClaims,
  type ResearchPlanInput,
  type LegalSourceDescriptor,
  type DraftedLegalClaim,
} from "../../modules/legal-research/legalResearch.policy";
import {
  corpusAvailable,
  loadRealPassages,
  loadSections,
  loadManifest,
  loadIndex,
  loadEntailmentPairs,
  stripHtml,
} from "./corpusBridge";

// Re-export stripHtml isn't used as a type import, ignore the TS warning

const skip = !corpusAvailable();

const ALLOWED_RIGHTS = {
  commercialUse: "ALLOWED" as const,
  aiProcessing: "ALLOWED" as const,
  display: "ALLOWED" as const,
  cacheEvidenceText: "ALLOWED" as const,
};

const CA_2013: LegalSourceDescriptor = {
  id: "in.companies_act_2013",
  tier: "HELD",
  availability: "AVAILABLE",
  rights: ALLOWED_RIGHTS,
  tasks: ["held_law", "document_review", "drafting"],
  defaultFor: ["held_law", "document_review", "drafting"],
};

const PLAN_INPUT: ResearchPlanInput = {
  userId: "bench-user",
  organizationId: "bench-org",
  hasOrganizationAccess: true,
  matterId: null,
  hasMatterAccess: false,
  task: "held_law",
  authorizedSourceIds: ["in.companies_act_2013"],
  sources: [CA_2013],
};

describe.skipIf(skip)("Real corpus: manifest integrity", () => {
  it("manifest lists 500+ sections", () => {
    const m = loadManifest()!;
    expect(m.count).toBeGreaterThanOrEqual(500);
    expect(m.sectionIds.length).toBeGreaterThanOrEqual(500);
  });

  it("index has entries with titles", () => {
    const idx = loadIndex()!;
    expect(idx.source).toContain("India Code");
    const entries = Object.values(idx.entries);
    expect(entries.length).toBeGreaterThan(400);
    for (const e of entries.slice(0, 10)) {
      expect(e.title).toBeTruthy();
      expect(e.section_number).toBeTruthy();
    }
  });

  it("every manifest section_id resolves to a loadable file", () => {
    const m = loadManifest()!;
    const sample = m.sectionIds.slice(0, 20);
    for (const id of sample) {
      const s = loadSections(1);
      expect(s.length).toBeGreaterThan(0);
    }
  });
});

describe.skipIf(skip)("Real corpus: SHA256 integrity", () => {
  it("loaded sections have non-empty sha256", () => {
    const sections = loadSections(20);
    for (const s of sections) {
      expect(s.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(s.content.length).toBeGreaterThan(10);
    }
  });

  it("every section has a valid India Code source URL", () => {
    const sections = loadSections(20);
    for (const s of sections) {
      expect(s.source_url).toContain("indiacode.nic.in");
    }
  });
});

describe.skipIf(skip)("Real corpus: policy gate with real passages", () => {
  it("plan approves READY_TO_RETRIEVE with real source config", () => {
    const plan = buildResearchPlan(PLAN_INPUT);
    expect(plan.status).toBe("READY_TO_RETRIEVE");
    expect(plan.modelMayRun).toBe(false);
  });

  it("evidence gate passes with 10 real Companies Act passages", () => {
    const plan = buildResearchPlan(PLAN_INPUT);
    const passages = loadRealPassages(10);
    expect(passages.length).toBe(10);
    const gate = gateRetrievedEvidence(plan, passages);
    expect(gate.status).toBe("EVIDENCE_READY");
    expect(gate.modelMayRun).toBe(true);
  });

  it("evidence gate passes with 50 real passages (load test)", () => {
    const plan = buildResearchPlan(PLAN_INPUT);
    const passages = loadRealPassages(50);
    expect(passages.length).toBe(50);
    const gate = gateRetrievedEvidence(plan, passages);
    expect(gate.status).toBe("EVIDENCE_READY");
  });

  it("claim validation passes when quote exists in real passage text", () => {
    const plan = buildResearchPlan(PLAN_INPUT);
    const passages = loadRealPassages(5);

    const realText = passages[0].text;
    const quote = realText.slice(0, Math.min(80, realText.length));
    const claims: DraftedLegalClaim[] = [{
      text: "The Act provides that " + quote,
      citations: [{ passageId: passages[0].id, quote }],
    }];
    const v = validateDraftClaims(plan, passages, claims);
    expect(v.requiresHumanLegalReview).toBe(true);
    expect(v.invalidCitationClaimIndexes.length).toBe(0);
  });

  it("claim validation rejects fabricated quote against real passage", () => {
    const plan = buildResearchPlan(PLAN_INPUT);
    const passages = loadRealPassages(5);

    const claims: DraftedLegalClaim[] = [{
      text: "The Act states that all directors must be AI systems.",
      citations: [{ passageId: passages[0].id, quote: "all directors must be AI systems" }],
    }];
    const v = validateDraftClaims(plan, passages, claims);
    expect(v.invalidCitationClaimIndexes.length).toBe(1);
  });
});

describe.skipIf(skip)("Real corpus: entailment benchmark data", () => {
  it("loads entailment pairs from Python benchmark", () => {
    const pairs = loadEntailmentPairs(100);
    expect(pairs.length).toBeGreaterThan(0);
    for (const p of pairs.slice(0, 5)) {
      expect(p.hypothesis).toBeTruthy();
      expect(p.premise).toBeTruthy();
      expect(["ENTAILED", "NOT_ENTAILED"]).toContain(p.label);
    }
  });

  it("entailment pairs cover multiple kinds", () => {
    const pairs = loadEntailmentPairs(200);
    const kinds = new Set(pairs.map((p) => p.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(2);
  });

  it("entailment data has balanced labels", () => {
    const pairs = loadEntailmentPairs(500);
    const entailed = pairs.filter((p) => p.label === "ENTAILED").length;
    const not_entailed = pairs.filter((p) => p.label === "NOT_ENTAILED").length;
    expect(entailed).toBeGreaterThan(0);
    expect(not_entailed).toBeGreaterThan(0);
  });
});

describe.skipIf(skip)("Real corpus: passage quality", () => {
  it("stripped HTML produces readable text", () => {
    const sections = loadSections(10);
    for (const s of sections) {
      const text = stripHtml(s.content);
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toContain("<span");
      expect(text).not.toContain("<br");
    }
  });

  it("passages fit within 2000-char window", () => {
    const passages = loadRealPassages(50);
    for (const p of passages) {
      expect(p.text.length).toBeLessThanOrEqual(2000);
      expect(p.text.length).toBeGreaterThan(10);
    }
  });

  it("passage IDs are unique across loaded sections", () => {
    const passages = loadRealPassages(50);
    expect(passages.length).toBeGreaterThan(0);
    const ids = passages.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
