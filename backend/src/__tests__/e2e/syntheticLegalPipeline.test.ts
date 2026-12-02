import { describe, expect, it } from "vitest";
import {
  buildResearchPlan,
  gateRetrievedEvidence,
  validateDraftClaims,
  type ResearchPlanInput,
  type RetrievedLegalPassage,
  type DraftedLegalClaim,
  type LegalSourceDescriptor,
} from "../../modules/legal-research/legalResearch.policy";

const COMPANIES_ACT: LegalSourceDescriptor = {
  id: "in.companies_act_2013",
  tier: "HELD",
  availability: "AVAILABLE",
  rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
  tasks: ["held_law", "document_review", "drafting"],
  defaultFor: ["held_law", "document_review", "drafting"],
};

const SUPREME_COURT: LegalSourceDescriptor = {
  id: "in.supreme_court",
  tier: "OFFICIAL_LIVE",
  availability: "AVAILABLE",
  rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
  tasks: ["case_discovery", "live_docket"],
  defaultFor: ["case_discovery"],
};

function basePlanInput(overrides?: Partial<ResearchPlanInput>): ResearchPlanInput {
  return {
    userId: "user-001",
    organizationId: "org-placedon",
    hasOrganizationAccess: true,
    matterId: "matter-board-meetings",
    hasMatterAccess: true,
    task: "held_law",
    authorizedSourceIds: [COMPANIES_ACT.id],
    sources: [COMPANIES_ACT],
    ...overrides,
  };
}

function passage(id: string, text: string, sourceId = COMPANIES_ACT.id): RetrievedLegalPassage {
  return { id, sourceId, sourceVersion: "2013-rev-2024", text, authorizedForRequest: true };
}

describe("synthetic Indian corporate law pipeline", () => {
  describe("board meeting quorum (Section 174)", () => {
    const quorumPassage = passage(
      "s174-quorum",
      "Section 174(1): The quorum for a meeting of the Board of Directors of a company shall be one third of its total strength or two directors, whichever is higher.",
    );

    it("plans retrieval for a quorum question", () => {
      const plan = buildResearchPlan(basePlanInput());
      expect(plan.status).toBe("READY_TO_RETRIEVE");
      expect(plan.sourceIds).toEqual([COMPANIES_ACT.id]);
      expect(plan.modelMayRun).toBe(false);
    });

    it("gates evidence with valid quorum passage", () => {
      const plan = buildResearchPlan(basePlanInput());
      const gate = gateRetrievedEvidence(plan, [quorumPassage]);
      expect(gate.status).toBe("EVIDENCE_READY");
      expect(gate.modelMayRun).toBe(true);
      expect(gate.passages).toHaveLength(1);
    });

    it("validates a correctly cited claim about quorum", () => {
      const plan = buildResearchPlan(basePlanInput());
      const claim: DraftedLegalClaim = {
        text: "Board meeting quorum is one third of total strength or two directors, whichever is higher.",
        citations: [{ passageId: "s174-quorum", quote: "one third of its total strength or two directors, whichever is higher" }],
      };
      const result = validateDraftClaims(plan, [quorumPassage], [claim]);
      expect(result.status).toBe("CITATIONS_COMPLETE");
      expect(result.invalidCitationClaimIndexes).toEqual([]);
      expect(result.requiresHumanLegalReview).toBe(true);
    });
  });

  describe("penalties for non-compliance with Section 134", () => {
    const s134Passage = passage(
      "s134-penalties",
      "Section 134(8): If a company contravenes the provisions of this section, the company shall be punishable with fine which shall not be less than fifty thousand rupees but which may extend to twenty-five lakh rupees and every officer of the company who is in default shall be punishable with imprisonment for a term which may extend to three years or with fine.",
    );

    it("full pipeline — plan → evidence → valid claim", () => {
      const plan = buildResearchPlan(basePlanInput());
      expect(plan.status).toBe("READY_TO_RETRIEVE");

      const gate = gateRetrievedEvidence(plan, [s134Passage]);
      expect(gate.status).toBe("EVIDENCE_READY");

      const claim: DraftedLegalClaim = {
        text: "Non-compliance with Section 134 may result in a fine between Rs 50,000 and Rs 25 lakh for the company.",
        citations: [{ passageId: "s134-penalties", quote: "fine which shall not be less than fifty thousand rupees but which may extend to twenty-five lakh rupees" }],
      };
      const result = validateDraftClaims(plan, [s134Passage], [claim]);
      expect(result.status).toBe("CITATIONS_COMPLETE");
      expect(result.requiresHumanLegalReview).toBe(true);
      expect(result.modelMayRun).toBe(false);
    });
  });

  describe("private company debentures (Section 71)", () => {
    const s71Passage = passage(
      "s71-debentures",
      "Section 71(1): A company may issue debentures with an option to convert such debentures into shares, either wholly or partly at the time of redemption. Provided that the issue of debentures with an option to convert shall be approved by a special resolution passed at a general meeting.",
    );

    it("gates evidence and validates multi-citation claim", () => {
      const plan = buildResearchPlan(basePlanInput({ task: "document_review" }));
      expect(plan.status).toBe("READY_TO_RETRIEVE");

      const gate = gateRetrievedEvidence(plan, [s71Passage]);
      expect(gate.status).toBe("EVIDENCE_READY");

      const claim: DraftedLegalClaim = {
        text: "A company may issue debentures but convertible debentures require special resolution at a general meeting.",
        citations: [{ passageId: "s71-debentures", quote: "A company may issue debentures with an option to convert such debentures into shares" }],
      };
      const result = validateDraftClaims(plan, [s71Passage], [claim]);
      expect(result.status).toBe("CITATIONS_COMPLETE");
      expect(result.requiresHumanLegalReview).toBe(true);
    });
  });

  describe("BLOCKED plans", () => {
    it("blocks when user identity is missing", () => {
      const plan = buildResearchPlan(basePlanInput({ userId: "" }));
      expect(plan).toEqual({ status: "BLOCKED", reason: "IDENTITY_REQUIRED", sourceIds: [], modelMayRun: false });
    });

    it("blocks when organization access is denied", () => {
      const plan = buildResearchPlan(basePlanInput({ hasOrganizationAccess: false }));
      expect(plan).toEqual({ status: "BLOCKED", reason: "ORGANIZATION_ACCESS_REQUIRED", sourceIds: [], modelMayRun: false });
    });

    it("blocks when matter access is denied", () => {
      const plan = buildResearchPlan(basePlanInput({ hasMatterAccess: false }));
      expect(plan).toEqual({ status: "BLOCKED", reason: "MATTER_ACCESS_REQUIRED", sourceIds: [], modelMayRun: false });
    });

    it("blocks when source is not available", () => {
      const unavailable: LegalSourceDescriptor = { ...COMPANIES_ACT, availability: "NOT_CONNECTED" };
      const plan = buildResearchPlan(basePlanInput({ sources: [unavailable] }));
      expect(plan.status).toBe("BLOCKED");
      expect(plan.reason).toBe("NO_ELIGIBLE_SOURCE");
    });

    it("blocks when source rights are unknown", () => {
      const noRights: LegalSourceDescriptor = {
        ...COMPANIES_ACT,
        rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN", cacheEvidenceText: "UNKNOWN" },
      };
      const plan = buildResearchPlan(basePlanInput({ sources: [noRights] }));
      expect(plan.status).toBe("BLOCKED");
      expect(plan.reason).toBe("SOURCE_RIGHTS_REQUIRED");
    });

    it("blocks when requesting an unauthorized source", () => {
      const plan = buildResearchPlan(basePlanInput({
        requestedSourceIds: ["in.supreme_court"],
        sources: [COMPANIES_ACT, SUPREME_COURT],
        authorizedSourceIds: [COMPANIES_ACT.id],
      }));
      expect(plan.status).toBe("BLOCKED");
    });
  });

  describe("evidence gate edge cases", () => {
    it("abstains when no passages provided", () => {
      const plan = buildResearchPlan(basePlanInput());
      const gate = gateRetrievedEvidence(plan, []);
      expect(gate.status).toBe("ABSTAINED");
      expect(gate.modelMayRun).toBe(false);
    });

    it("abstains when passage is from unauthorized source", () => {
      const plan = buildResearchPlan(basePlanInput());
      const badPassage = passage("bad-1", "Some text", "in.unlicensed_source");
      const gate = gateRetrievedEvidence(plan, [badPassage]);
      expect(gate.status).toBe("ABSTAINED");
    });

    it("abstains on duplicate passage IDs", () => {
      const plan = buildResearchPlan(basePlanInput());
      const p1 = passage("dup-id", "Text one");
      const p2 = passage("dup-id", "Text two");
      const gate = gateRetrievedEvidence(plan, [p1, p2]);
      expect(gate.status).toBe("ABSTAINED");
    });

    it("abstains when passage text is empty", () => {
      const plan = buildResearchPlan(basePlanInput());
      const empty = passage("empty-1", "   ");
      const gate = gateRetrievedEvidence(plan, [empty]);
      expect(gate.status).toBe("ABSTAINED");
    });

    it("abstains when passage is not authorized for request", () => {
      const plan = buildResearchPlan(basePlanInput());
      const unauth: RetrievedLegalPassage = { ...passage("unauth-1", "Some text"), authorizedForRequest: false };
      const gate = gateRetrievedEvidence(plan, [unauth]);
      expect(gate.status).toBe("ABSTAINED");
    });
  });

  describe("claim validation edge cases", () => {
    const validPassage = passage("s1", "The Companies Act 2013 requires annual general meetings within six months of the close of the financial year.");

    it("rejects claim with no citations", () => {
      const plan = buildResearchPlan(basePlanInput());
      const claim: DraftedLegalClaim = { text: "AGMs must be held annually.", citations: [] };
      const result = validateDraftClaims(plan, [validPassage], [claim]);
      expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
      expect(result.invalidCitationClaimIndexes).toContain(0);
    });

    it("rejects claim citing a nonexistent passage", () => {
      const plan = buildResearchPlan(basePlanInput());
      const claim: DraftedLegalClaim = {
        text: "AGMs must be held annually.",
        citations: [{ passageId: "nonexistent", quote: "annual general meetings" }],
      };
      const result = validateDraftClaims(plan, [validPassage], [claim]);
      expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
    });

    it("rejects claim with quote not found in passage text", () => {
      const plan = buildResearchPlan(basePlanInput());
      const claim: DraftedLegalClaim = {
        text: "AGMs must be held annually.",
        citations: [{ passageId: "s1", quote: "this text does not appear in the passage" }],
      };
      const result = validateDraftClaims(plan, [validPassage], [claim]);
      expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
    });

    it("always requires human legal review even with valid citations", () => {
      const plan = buildResearchPlan(basePlanInput());
      const claim: DraftedLegalClaim = {
        text: "AGMs within six months of financial year close.",
        citations: [{ passageId: "s1", quote: "annual general meetings within six months of the close of the financial year" }],
      };
      const result = validateDraftClaims(plan, [validPassage], [claim]);
      expect(result.status).toBe("CITATIONS_COMPLETE");
      expect(result.requiresHumanLegalReview).toBe(true);
      expect(result.modelMayRun).toBe(false);
    });

    it("validates multiple claims with mixed validity", () => {
      const plan = buildResearchPlan(basePlanInput());
      const claims: DraftedLegalClaim[] = [
        { text: "Valid claim.", citations: [{ passageId: "s1", quote: "annual general meetings" }] },
        { text: "Invalid claim.", citations: [{ passageId: "s1", quote: "text not in passage" }] },
        { text: "Another valid.", citations: [{ passageId: "s1", quote: "close of the financial year" }] },
      ];
      const result = validateDraftClaims(plan, [validPassage], claims);
      expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
      expect(result.invalidCitationClaimIndexes).toEqual([1]);
    });
  });
});
