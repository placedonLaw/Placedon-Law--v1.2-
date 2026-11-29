import { describe, expect, it } from "vitest";
import {
  buildResearchPlan,
  gateRetrievedEvidence,
  listLegalSources,
  validateDraftClaims,
  type LegalSourceDescriptor,
} from "../legalResearch.policy";

const sources: LegalSourceDescriptor[] = [
  {
    id: "in.companies_act_2013",
    tier: "HELD",
    availability: "AVAILABLE",
    tasks: ["held_law"],
    defaultFor: ["held_law"],
  },
  {
    id: "in.public_web",
    tier: "PUBLIC",
    availability: "AVAILABLE",
    tasks: ["public_research"],
    defaultFor: [],
    requiresPublicConsent: true,
  },
  {
    id: "in.supreme_court",
    tier: "OFFICIAL_LIVE",
    availability: "NOT_CONNECTED",
    tasks: ["case_discovery", "live_docket"],
    defaultFor: ["case_discovery", "live_docket"],
  },
];

describe("native legal research policy", () => {
  const authorizedSourceIds = sources.map((source) => source.id);

  it("lists planned sources without claiming any connector is operational", () => {
    expect(listLegalSources().map(({ id, availability, defaultFor }) => [id, availability, defaultFor])).toEqual([
      ["in.companies_act_2013", "NOT_CONNECTED", []],
      ["in.supreme_court", "NOT_CONNECTED", []],
      ["in.high_courts", "NOT_CONNECTED", []],
      ["in.public_web", "NOT_CONNECTED", []],
    ]);
  });

  it("requires an authenticated principal before planning retrieval", () => {
    expect(buildResearchPlan({
      userId: " ", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "IDENTITY_REQUIRED", modelMayRun: false });
  });

  it("refuses a matter request when server-side access was not established", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: "org-1", matterId: "matter-1",
      hasOrganizationAccess: true, hasMatterAccess: false, task: "held_law",
      authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "MATTER_ACCESS_REQUIRED", sourceIds: [] });
  });

  it("refuses an organization request without verified membership", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: "org-1", matterId: null,
      hasMatterAccess: true, hasOrganizationAccess: false, task: "held_law", authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "ORGANIZATION_ACCESS_REQUIRED", sourceIds: [] });
  });

  it("defaults to the available held source for a held-law task", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    })).toMatchObject({ status: "READY_TO_RETRIEVE", sourceIds: ["in.companies_act_2013"], modelMayRun: false });
  });

  it("does not silently search public web without consent, even when requested", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "public_research", requestedSourceIds: ["in.public_web"], authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [] });
  });

  it("permits public research only for the explicitly selected, consented source", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "public_research", requestedSourceIds: ["in.public_web"],
      publicWebConsent: true, authorizedSourceIds, sources,
    })).toMatchObject({ status: "READY_TO_RETRIEVE", sourceIds: ["in.public_web"] });
  });

  it("keeps disconnected court sources unavailable rather than implying coverage", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "case_discovery", authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [] });
  });

  it("does not allow user-selected ids to bypass source status or task coverage", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", requestedSourceIds: ["in.supreme_court"], authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE" });
  });

  it("fails the whole request if any explicitly selected source is unavailable", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", requestedSourceIds: ["in.companies_act_2013", "in.supreme_court"], authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [] });
  });

  it("blocks model generation when retrieval returned no evidence", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    expect(gateRetrievedEvidence(plan, [])).toMatchObject({ status: "ABSTAINED", modelMayRun: false });
  });

  it("rejects passages outside selected sources or the authorized request", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const valid = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2026-01-01",
      text: "selected source passage", authorizedForRequest: true,
    };
    expect(gateRetrievedEvidence(plan, [valid, {
      id: "p2", sourceId: "in.supreme_court", sourceVersion: "2026-01-01",
      text: "unrelated", authorizedForRequest: true,
    }])).toMatchObject({ status: "ABSTAINED", modelMayRun: false, passages: [] });
    expect(gateRetrievedEvidence(plan, [valid, { ...valid }])).toMatchObject({
      status: "ABSTAINED", modelMayRun: false, passages: [],
    });
  });

  it("accepts claim citations only when the quote matches a selected passage", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const passage = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "consolidation-2026-01",
      text: "A board meeting shall be held at least four times in every year.",
      authorizedForRequest: true,
    };
    const gate = gateRetrievedEvidence(plan, [passage]);
    expect(gate).toMatchObject({ status: "EVIDENCE_READY", modelMayRun: true });
    expect(validateDraftClaims(plan, [passage], [{
      text: "The board must meet at least four times a year.",
      citations: [{ passageId: "p1", quote: "at least four times in every year" }],
    }])).toMatchObject({
      status: "CITATIONS_COMPLETE", invalidCitationClaimIndexes: [],
      requiresHumanLegalReview: true, modelMayRun: false,
    });
    expect(validateDraftClaims(plan, [passage], [{
      text: "A board has no meeting duty.", citations: [{ passageId: "p1", quote: "no meeting duty" }],
    }])).toMatchObject({ status: "MISSING_OR_INVALID_CITATION", invalidCitationClaimIndexes: [0] });
    expect(validateDraftClaims(plan, [{
      ...passage, sourceId: "in.supreme_court",
    }], [{
      text: "Claim with unauthorized citation.", citations: [{ passageId: "p1", quote: "board meeting" }],
    }])).toMatchObject({ status: "MISSING_OR_INVALID_CITATION", requiresHumanLegalReview: true });
  });

  it("does not let the client select a source without a server-resolved grant", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", requestedSourceIds: ["in.companies_act_2013"],
      authorizedSourceIds: [], sources,
    })).toMatchObject({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [] });
  });
});
