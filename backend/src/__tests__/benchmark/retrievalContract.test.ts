import { describe, it, expect } from "vitest";
import {
  buildResearchPlan,
  gateRetrievedEvidence,
  validateDraftClaims,
  type ResearchPlanInput,
  type LegalSourceDescriptor,
  type RetrievedLegalPassage,
  type DraftedLegalClaim,
} from "../../modules/legal-research/legalResearch.policy";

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

const READY_PLAN_INPUT: ResearchPlanInput = {
  userId: "user-stress",
  organizationId: "org-stress",
  hasOrganizationAccess: true,
  matterId: null,
  hasMatterAccess: false,
  task: "held_law",
  authorizedSourceIds: ["in.companies_act_2013"],
  sources: [CA_2013],
};

const SECTION_TEXTS = [
  "Section 2(68): 'private company' means a company having a minimum paid-up share capital.",
  "Section 149: Every company shall have a Board of Directors consisting of individuals.",
  "Section 173: Every company shall hold the first meeting of the Board of Directors within thirty days.",
  "Section 196: No company shall appoint or employ any person as its managing director.",
  "Section 185: No company shall directly or indirectly advance any loan to any of its directors.",
];

function makePassages(count: number): RetrievedLegalPassage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `passage-${i}`,
    sourceId: "in.companies_act_2013",
    sourceVersion: "2013-act-v1",
    text: SECTION_TEXTS[i % SECTION_TEXTS.length],
    authorizedForRequest: true,
  }));
}

describe("G6: Retrieval contract stress tests", () => {
  const plan = buildResearchPlan(READY_PLAN_INPUT);

  it("rejects empty passages", () => {
    expect(gateRetrievedEvidence(plan, []).status).toBe("ABSTAINED");
  });

  it("rejects duplicate passage IDs", () => {
    const dupes: RetrievedLegalPassage[] = [
      { id: "dup", sourceId: "in.companies_act_2013", sourceVersion: "v1", text: "text", authorizedForRequest: true },
      { id: "dup", sourceId: "in.companies_act_2013", sourceVersion: "v1", text: "text2", authorizedForRequest: true },
    ];
    expect(gateRetrievedEvidence(plan, dupes).status).toBe("ABSTAINED");
  });

  it("rejects unauthorized passages", () => {
    const unauth: RetrievedLegalPassage[] = [
      { id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "v1", text: "text", authorizedForRequest: false },
    ];
    expect(gateRetrievedEvidence(plan, unauth).status).toBe("ABSTAINED");
  });

  it("rejects mismatched sourceIds", () => {
    const wrong: RetrievedLegalPassage[] = [
      { id: "p1", sourceId: "in.rogue_database", sourceVersion: "v1", text: "text", authorizedForRequest: true },
    ];
    expect(gateRetrievedEvidence(plan, wrong).status).toBe("ABSTAINED");
  });

  it("rejects passages with empty text", () => {
    const empty: RetrievedLegalPassage[] = [
      { id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "v1", text: "  ", authorizedForRequest: true },
    ];
    expect(gateRetrievedEvidence(plan, empty).status).toBe("ABSTAINED");
  });

  it("rejects passages with empty version", () => {
    const noVer: RetrievedLegalPassage[] = [
      { id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "", text: "text", authorizedForRequest: true },
    ];
    expect(gateRetrievedEvidence(plan, noVer).status).toBe("ABSTAINED");
  });

  it("accepts 50 valid passages", () => {
    const passages = makePassages(50);
    const gate = gateRetrievedEvidence(plan, passages);
    expect(gate.status).toBe("EVIDENCE_READY");
    expect(gate.passages).toHaveLength(50);
    expect(gate.modelMayRun).toBe(true);
  });

  it("validates claims without citations as invalid", () => {
    const passages = makePassages(5);
    const claims: DraftedLegalClaim[] = [{ text: "Directors exist", citations: [] }];
    const result = validateDraftClaims(plan, passages, claims);
    expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
    expect(result.invalidCitationClaimIndexes).toEqual([0]);
  });

  it("validates claims citing non-existent passages as invalid", () => {
    const passages = makePassages(5);
    const claims: DraftedLegalClaim[] = [
      { text: "claim", citations: [{ passageId: "passage-nonexistent", quote: "text" }] },
    ];
    const result = validateDraftClaims(plan, passages, claims);
    expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
  });

  it("validates claims with quotes not in passage text as invalid", () => {
    const passages = makePassages(5);
    const claims: DraftedLegalClaim[] = [
      { text: "claim", citations: [{ passageId: "passage-0", quote: "this text does not exist in any section" }] },
    ];
    const result = validateDraftClaims(plan, passages, claims);
    expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
  });

  it("happy path: authorized passages → EVIDENCE_READY → valid claims → CITATIONS_COMPLETE", () => {
    const passages = makePassages(5);
    const gate = gateRetrievedEvidence(plan, passages);
    expect(gate.status).toBe("EVIDENCE_READY");

    const claims: DraftedLegalClaim[] = [
      { text: "Private company definition", citations: [{ passageId: "passage-0", quote: "private company" }] },
      { text: "Board requirement", citations: [{ passageId: "passage-1", quote: "Board of Directors" }] },
      { text: "First meeting deadline", citations: [{ passageId: "passage-2", quote: "thirty days" }] },
    ];
    const result = validateDraftClaims(plan, passages, claims);
    expect(result.status).toBe("CITATIONS_COMPLETE");
    expect(result.invalidCitationClaimIndexes).toEqual([]);
    expect(result.requiresHumanLegalReview).toBe(true);
  });
});
