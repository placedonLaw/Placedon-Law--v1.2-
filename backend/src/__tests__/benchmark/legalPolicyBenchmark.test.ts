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

function basePlanInput(overrides: Partial<ResearchPlanInput> = {}): ResearchPlanInput {
  return {
    userId: "user-bench-001",
    organizationId: "org-bench",
    hasOrganizationAccess: true,
    matterId: null,
    hasMatterAccess: false,
    task: "held_law",
    authorizedSourceIds: ["in.companies_act_2013"],
    sources: [CA_2013],
    ...overrides,
  };
}

function passage(id: string, text: string): RetrievedLegalPassage {
  return {
    id,
    sourceId: "in.companies_act_2013",
    sourceVersion: "2013-act-v1",
    text,
    authorizedForRequest: true,
  };
}

const SEC_2_TEXT = "In this Act, unless the context otherwise requires, (68) 'private company' means a company having a minimum paid-up share capital as may be prescribed.";
const SEC_149_TEXT = "Every company shall have a Board of Directors consisting of individuals as directors and shall have a minimum number of three directors in the case of a public company.";

describe("G6: Legal policy pipeline benchmark", () => {
  it("BLOCKED — identity required", () => {
    const t0 = performance.now();
    const plan = buildResearchPlan(basePlanInput({ userId: "" }));
    const elapsed = performance.now() - t0;
    expect(plan.status).toBe("BLOCKED");
    expect((plan as any).reason).toBe("IDENTITY_REQUIRED");
    expect(elapsed).toBeLessThan(10);
  });

  it("BLOCKED — organization access required", () => {
    const t0 = performance.now();
    const plan = buildResearchPlan(basePlanInput({ hasOrganizationAccess: false }));
    const elapsed = performance.now() - t0;
    expect(plan.status).toBe("BLOCKED");
    expect((plan as any).reason).toBe("ORGANIZATION_ACCESS_REQUIRED");
    expect(elapsed).toBeLessThan(10);
  });

  it("BLOCKED — matter access required", () => {
    const t0 = performance.now();
    const plan = buildResearchPlan(basePlanInput({ matterId: "matter-1", hasMatterAccess: false }));
    const elapsed = performance.now() - t0;
    expect(plan.status).toBe("BLOCKED");
    expect((plan as any).reason).toBe("MATTER_ACCESS_REQUIRED");
    expect(elapsed).toBeLessThan(10);
  });

  it("BLOCKED — no eligible source (unavailable)", () => {
    const unavailable: LegalSourceDescriptor = { ...CA_2013, availability: "NOT_CONNECTED" };
    const t0 = performance.now();
    const plan = buildResearchPlan(basePlanInput({ sources: [unavailable] }));
    const elapsed = performance.now() - t0;
    expect(plan.status).toBe("BLOCKED");
    expect(elapsed).toBeLessThan(10);
  });

  it("BLOCKED — source rights required", () => {
    const noRights: LegalSourceDescriptor = {
      ...CA_2013,
      rights: { commercialUse: "UNKNOWN" as const, aiProcessing: "UNKNOWN" as const, display: "UNKNOWN" as const, cacheEvidenceText: "UNKNOWN" as const },
    };
    const t0 = performance.now();
    const plan = buildResearchPlan(basePlanInput({ sources: [noRights] }));
    const elapsed = performance.now() - t0;
    expect(plan.status).toBe("BLOCKED");
    expect(elapsed).toBeLessThan(10);
  });

  it("READY_TO_RETRIEVE with HELD source", () => {
    const t0 = performance.now();
    const plan = buildResearchPlan(basePlanInput());
    const elapsed = performance.now() - t0;
    expect(plan.status).toBe("READY_TO_RETRIEVE");
    expect(plan.sourceIds).toEqual(["in.companies_act_2013"]);
    expect(elapsed).toBeLessThan(10);
  });

  it("evidence gate PASS with valid passages", () => {
    const plan = buildResearchPlan(basePlanInput());
    const passages = [passage("p1", SEC_2_TEXT), passage("p2", SEC_149_TEXT)];
    const t0 = performance.now();
    const gate = gateRetrievedEvidence(plan, passages);
    const elapsed = performance.now() - t0;
    expect(gate.status).toBe("EVIDENCE_READY");
    expect(gate.modelMayRun).toBe(true);
    expect(elapsed).toBeLessThan(10);
  });

  it("evidence gate ABSTAIN on empty passages", () => {
    const plan = buildResearchPlan(basePlanInput());
    const t0 = performance.now();
    const gate = gateRetrievedEvidence(plan, []);
    const elapsed = performance.now() - t0;
    expect(gate.status).toBe("ABSTAINED");
    expect(gate.modelMayRun).toBe(false);
    expect(elapsed).toBeLessThan(10);
  });

  it("evidence gate ABSTAIN on unauthorized source", () => {
    const plan = buildResearchPlan(basePlanInput());
    const badPassage: RetrievedLegalPassage = {
      id: "p-bad",
      sourceId: "in.rogue_source",
      sourceVersion: "v1",
      text: "Some text",
      authorizedForRequest: true,
    };
    const t0 = performance.now();
    const gate = gateRetrievedEvidence(plan, [badPassage]);
    const elapsed = performance.now() - t0;
    expect(gate.status).toBe("ABSTAINED");
    expect(elapsed).toBeLessThan(10);
  });

  it("claim validation — valid and invalid citations", () => {
    const plan = buildResearchPlan(basePlanInput());
    const passages = [passage("p1", SEC_2_TEXT)];
    const validClaim: DraftedLegalClaim = {
      text: "A private company requires minimum paid-up share capital.",
      citations: [{ passageId: "p1", quote: "private company" }],
    };
    const invalidClaim: DraftedLegalClaim = {
      text: "Directors must be robots.",
      citations: [{ passageId: "p1", quote: "robots as directors" }],
    };
    const t0 = performance.now();
    const result = validateDraftClaims(plan, passages, [validClaim, invalidClaim]);
    const elapsed = performance.now() - t0;
    expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
    expect(result.invalidCitationClaimIndexes).toEqual([1]);
    expect(result.requiresHumanLegalReview).toBe(true);
    expect(elapsed).toBeLessThan(10);
  });

  it("p99 latency: full pipeline 100 iterations < 10ms each", () => {
    const timings: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      const plan = buildResearchPlan(basePlanInput());
      const passages = [passage("p1", SEC_2_TEXT), passage("p2", SEC_149_TEXT)];
      gateRetrievedEvidence(plan, passages);
      validateDraftClaims(plan, passages, [
        { text: "claim", citations: [{ passageId: "p1", quote: "private company" }] },
      ]);
      timings.push(performance.now() - t0);
    }
    timings.sort((a, b) => a - b);
    const p99 = timings[98];
    expect(p99).toBeLessThan(10);
  });
});
