import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  configureServiceAuth,
  createServiceToken,
  createServiceSession,
  verifyServiceToken,
  isServiceAuthConfigured,
} from "../../lib/serviceAuth";
import {
  buildResearchPlan,
  gateRetrievedEvidence,
  validateDraftClaims,
  listLegalSources,
  type ResearchPlanInput,
  type RetrievedLegalPassage,
  type DraftedLegalClaim,
  type LegalSourceDescriptor,
  type UpstreamSourceGrant,
} from "../../modules/legal-research/legalResearch.policy";

const SECRET = "test-secret-32-chars-minimum-pad!";
const TENANT = "tenant-placedon-legal";

const COMPANIES_ACT_GRANT: UpstreamSourceGrant = {
  id: "in.companies_act_2013",
  availability: "AVAILABLE",
  rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
};

function availableSources(grants: UpstreamSourceGrant[] = [COMPANIES_ACT_GRANT]): LegalSourceDescriptor[] {
  return listLegalSources(grants).filter((s) => s.availability === "AVAILABLE");
}

function planInput(userId: string, overrides?: Partial<ResearchPlanInput>): ResearchPlanInput {
  const sources = availableSources();
  return {
    userId,
    organizationId: "org-001",
    hasOrganizationAccess: true,
    matterId: "matter-agm-review",
    hasMatterAccess: true,
    task: "held_law",
    authorizedSourceIds: sources.map((s) => s.id),
    sources,
    ...overrides,
  };
}

function passage(id: string, text: string, sourceId = "in.companies_act_2013"): RetrievedLegalPassage {
  return { id, sourceId, sourceVersion: "2013-rev-2024", text, authorizedForRequest: true };
}

const AGM_PASSAGE = passage(
  "s96-agm",
  "Section 96(1): Every company other than a One Person Company shall in each year hold in addition to any other meetings, a general meeting as its annual general meeting and shall specify the meeting as such in the notices calling it.",
);

const DIRECTOR_PASSAGE = passage(
  "s149-directors",
  "Section 149(1): Every company shall have a Board of Directors consisting of individuals as directors. Section 149(3): Every company shall have a minimum number of three directors in the case of a public company, two directors in the case of a private company, and one director in the case of a One Person Company.",
);

describe("E2E: auth → policy → evidence → draft pipeline", () => {
  beforeAll(() => {
    configureServiceAuth({
      PLACEDON_SERVICE_SECRET: SECRET,
      PLACEDON_DEFAULT_TENANT_ID: TENANT,
    } as unknown as NodeJS.ProcessEnv);
  });

  afterAll(() => {
    configureServiceAuth({} as NodeJS.ProcessEnv);
  });

  // --- Auth → Policy ---

  it("authenticated user gets READY_TO_RETRIEVE plan", () => {
    const session = createServiceSession("user-e2e-001");
    const claims = verifyServiceToken(session.token, SECRET);
    expect(claims).not.toBeNull();
    expect(claims!.actorId).toBe("user-e2e-001");

    const plan = buildResearchPlan(planInput(claims!.actorId));
    expect(plan.status).toBe("READY_TO_RETRIEVE");
    expect(plan.modelMayRun).toBe(false);
  });

  it("expired token is rejected before policy runs", () => {
    const token = createServiceToken("user-expired", undefined, 0);
    const future = Math.floor(Date.now() / 1000) + 400;
    const claims = verifyServiceToken(token, SECRET, future);
    expect(claims).toBeNull();
  });

  it("wrong secret rejects token", () => {
    const session = createServiceSession("user-wrong-secret");
    const claims = verifyServiceToken(session.token, "wrong-secret-also-32-chars-long!!");
    expect(claims).toBeNull();
  });

  it("user with no source grants gets BLOCKED", () => {
    const session = createServiceSession("user-no-sources");
    const claims = verifyServiceToken(session.token, SECRET)!;
    const sources = listLegalSources();
    const plan = buildResearchPlan(planInput(claims.actorId, {
      authorizedSourceIds: [],
      sources,
    }));
    expect(plan.status).toBe("BLOCKED");
  });

  // --- Policy → Evidence ---

  it("HELD source with authorized passages → EVIDENCE_READY", () => {
    const session = createServiceSession("user-evidence-ok");
    const claims = verifyServiceToken(session.token, SECRET)!;
    const plan = buildResearchPlan(planInput(claims.actorId));
    expect(plan.status).toBe("READY_TO_RETRIEVE");
    const gate = gateRetrievedEvidence(plan, [AGM_PASSAGE]);
    expect(gate.status).toBe("EVIDENCE_READY");
    expect(gate.modelMayRun).toBe(true);
  });

  it("empty passages → ABSTAIN, modelMayRun false", () => {
    const plan = buildResearchPlan(planInput("user-empty-ev"));
    const gate = gateRetrievedEvidence(plan, []);
    expect(gate.status).toBe("ABSTAINED");
    expect(gate.modelMayRun).toBe(false);
  });

  it("passages from unauthorized source → ABSTAIN", () => {
    const plan = buildResearchPlan(planInput("user-bad-src"));
    const badPassage = passage("rogue-1", "Some text", "in.unlicensed_corpus");
    const gate = gateRetrievedEvidence(plan, [badPassage]);
    expect(gate.status).toBe("ABSTAINED");
    expect(gate.modelMayRun).toBe(false);
  });

  it("duplicate passage IDs → ABSTAIN", () => {
    const plan = buildResearchPlan(planInput("user-dup"));
    const gate = gateRetrievedEvidence(plan, [
      passage("dup-id", "Text A"),
      passage("dup-id", "Text B"),
    ]);
    expect(gate.status).toBe("ABSTAINED");
  });

  // --- Evidence → Draft ---

  it("valid citations → CITATIONS_COMPLETE", () => {
    const plan = buildResearchPlan(planInput("user-cite-ok"));
    const claim: DraftedLegalClaim = {
      text: "Every company must hold an AGM each year.",
      citations: [{ passageId: "s96-agm", quote: "Every company other than a One Person Company shall in each year hold" }],
    };
    const result = validateDraftClaims(plan, [AGM_PASSAGE], [claim]);
    expect(result.status).toBe("CITATIONS_COMPLETE");
    expect(result.requiresHumanLegalReview).toBe(true);
    expect(result.modelMayRun).toBe(false);
  });

  it("claim missing citations → MISSING_OR_INVALID_CITATION", () => {
    const plan = buildResearchPlan(planInput("user-no-cite"));
    const claim: DraftedLegalClaim = { text: "Directors must exist.", citations: [] };
    const result = validateDraftClaims(plan, [DIRECTOR_PASSAGE], [claim]);
    expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
    expect(result.invalidCitationClaimIndexes).toContain(0);
  });

  it("fabricated quote → MISSING_OR_INVALID_CITATION", () => {
    const plan = buildResearchPlan(planInput("user-fab"));
    const claim: DraftedLegalClaim = {
      text: "Directors appointed by the registrar.",
      citations: [{ passageId: "s149-directors", quote: "appointed by the registrar of companies" }],
    };
    const result = validateDraftClaims(plan, [DIRECTOR_PASSAGE], [claim]);
    expect(result.status).toBe("MISSING_OR_INVALID_CITATION");
  });

  // --- Full pipeline happy path ---

  it("complete happy path: auth → plan → evidence → draft", () => {
    const session = createServiceSession("user-happy");
    const claims = verifyServiceToken(session.token, SECRET)!;
    expect(claims.actorId).toBe("user-happy");
    expect(claims.tenantId).toBe(TENANT);

    const plan = buildResearchPlan(planInput(claims.actorId));
    expect(plan.status).toBe("READY_TO_RETRIEVE");
    expect(plan.modelMayRun).toBe(false);

    const gate = gateRetrievedEvidence(plan, [AGM_PASSAGE, DIRECTOR_PASSAGE]);
    expect(gate.status).toBe("EVIDENCE_READY");
    expect(gate.modelMayRun).toBe(true);

    const claims2: DraftedLegalClaim[] = [
      {
        text: "Every company must hold an AGM each year as required by Section 96.",
        citations: [{ passageId: "s96-agm", quote: "shall in each year hold in addition to any other meetings, a general meeting" }],
      },
      {
        text: "A public company needs at least three directors per Section 149.",
        citations: [{ passageId: "s149-directors", quote: "a minimum number of three directors in the case of a public company" }],
      },
    ];
    const validation = validateDraftClaims(plan, [AGM_PASSAGE, DIRECTOR_PASSAGE], claims2);
    expect(validation.status).toBe("CITATIONS_COMPLETE");
    expect(validation.invalidCitationClaimIndexes).toEqual([]);
    expect(validation.requiresHumanLegalReview).toBe(true);
    expect(validation.modelMayRun).toBe(false);
  });

  // --- Full pipeline blocked path ---

  it("complete blocked path: no sources → plan blocks → no model run", () => {
    const session = createServiceSession("user-blocked");
    const claims = verifyServiceToken(session.token, SECRET)!;

    const noGrants = listLegalSources();
    const plan = buildResearchPlan(planInput(claims.actorId, {
      authorizedSourceIds: [],
      sources: noGrants,
    }));
    expect(plan.status).toBe("BLOCKED");
    expect(plan.modelMayRun).toBe(false);

    const gate = gateRetrievedEvidence(plan, [AGM_PASSAGE]);
    expect(gate.status).toBe("ABSTAINED");
    expect(gate.modelMayRun).toBe(false);
  });

  // --- Full pipeline abstain path ---

  it("complete abstain path: source granted but passages empty → no model run", () => {
    const session = createServiceSession("user-abstain");
    const claims = verifyServiceToken(session.token, SECRET)!;

    const plan = buildResearchPlan(planInput(claims.actorId));
    expect(plan.status).toBe("READY_TO_RETRIEVE");

    const gate = gateRetrievedEvidence(plan, []);
    expect(gate.status).toBe("ABSTAINED");
    expect(gate.modelMayRun).toBe(false);
  });

  // --- Safety invariants ---

  it("modelMayRun is NEVER true without evidence gate passing", () => {
    const plan = buildResearchPlan(planInput("user-safety"));
    expect(plan.modelMayRun).toBe(false);

    const blockedPlan = buildResearchPlan(planInput("", {}));
    expect(blockedPlan.modelMayRun).toBe(false);

    const abstained = gateRetrievedEvidence(plan, []);
    expect(abstained.modelMayRun).toBe(false);

    const ready = gateRetrievedEvidence(plan, [AGM_PASSAGE]);
    expect(ready.modelMayRun).toBe(true);
    expect(ready.status).toBe("EVIDENCE_READY");
  });

  it("requiresHumanLegalReview is ALWAYS true on draft validation", () => {
    const plan = buildResearchPlan(planInput("user-human-review"));
    const valid = validateDraftClaims(plan, [AGM_PASSAGE], [{
      text: "AGM required.",
      citations: [{ passageId: "s96-agm", quote: "annual general meeting" }],
    }]);
    expect(valid.requiresHumanLegalReview).toBe(true);

    const invalid = validateDraftClaims(plan, [AGM_PASSAGE], [{
      text: "Made up.", citations: [],
    }]);
    expect(invalid.requiresHumanLegalReview).toBe(true);
  });

  it("token actorId matches userId throughout the pipeline", () => {
    const userId = "user-identity-chain";
    const session = createServiceSession(userId);
    const claims = verifyServiceToken(session.token, SECRET)!;
    expect(claims.actorId).toBe(userId);
    expect(session.actorId).toBe(userId);

    const plan = buildResearchPlan(planInput(claims.actorId));
    expect(plan.status).toBe("READY_TO_RETRIEVE");
  });
});
