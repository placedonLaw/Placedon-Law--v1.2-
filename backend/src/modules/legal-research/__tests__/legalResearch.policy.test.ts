import { describe, expect, it } from "vitest";
import {
  authorizeModelGeneration,
  buildResearchPlan,
  gateRetrievedEvidence,
  listLegalSources,
  validateDraftClaims,
  REQUIRED_MODEL_REGION,
  type LegalSourceDescriptor,
  type LegalSourceRights,
} from "../legalResearch.policy";

const sources: LegalSourceDescriptor[] = [
  {
    id: "in.companies_act_2013",
    tier: "HELD",
    availability: "AVAILABLE",
    rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
    tasks: ["held_law"],
    defaultFor: ["held_law"],
  },
  {
    id: "in.public_web",
    tier: "PUBLIC",
    availability: "AVAILABLE",
    rights: { commercialUse: "ALLOWED", aiProcessing: "PERMISSION_REQUIRED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
    tasks: ["public_research"],
    defaultFor: [],
    requiresPublicConsent: true,
  },
  {
    id: "in.supreme_court",
    tier: "OFFICIAL_LIVE",
    availability: "NOT_CONNECTED",
    rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
    tasks: ["case_discovery", "live_docket"],
    defaultFor: ["case_discovery", "live_docket"],
  },
];

describe("native legal research policy", () => {
  const authorizedSourceIds = sources.map((source) => source.id);

  it("lists core sources plus connectors whose availability is configuration-gated", () => {
    expect(listLegalSources().slice(0, 5).map(({ id, availability, defaultFor }) => [id, availability, defaultFor])).toEqual([
      ["in.indian_law", "NOT_CONNECTED", []],
      ["in.central_corporate_law", "LICENSE_REQUIRED", []],
      ["in.supreme_court", "NOT_CONNECTED", []],
      ["in.high_courts", "NOT_CONNECTED", []],
      ["in.public_web", "NOT_CONNECTED", []],
    ]);
    const listings = listLegalSources();
    expect(listings.map(({ id }) => id)).toEqual(expect.arrayContaining([
      "in.ecourtsindia", "in.sebi_rss", "in.rbi_rss", "in.nse_rss", "in.mca_company_master",
      "in.cbic", "in.bse", "in.india_code", "in.egazette", "in.tribunal_portals",
    ]));
    expect(listings.find(({ id }) => id === "in.ecourtsindia")).toMatchObject({
      tier: "LICENSED", tasks: ["case_discovery", "live_docket", "public_research"], defaultFor: [],
    });
    expect(listLegalSources()[0]).toMatchObject({
      name: "Indian legislation (102 Acts)",
      summary: "Not connected · the 102-Act SQLite corpus is not included in this deployment",
      officialPortalUrl: "https://indiacode.gov.in/",
    });
    expect(listLegalSources().find(({ id }) => id === "in.supreme_court")?.officialPortalUrl)
      .toBe("https://scr.sci.gov.in/scrsearch/");
    expect(listLegalSources().find(({ id }) => id === "in.high_courts")?.officialPortalUrl)
      .toBe("https://judgments.ecourts.gov.in/");
  });

  it("keeps eCourtsIndia disabled until explicit API and rights approval", () => {
    const keys = ["ECOURTSINDIA_API_ENABLED", "ECOURTSINDIA_API_TOKEN", "PLACEDON_SOURCE_ECOURTSINDIA_RIGHTS_APPROVED"] as const;
    const previous = keys.map((key) => process.env[key]);
    try {
      process.env.ECOURTSINDIA_API_TOKEN = "test-token";
      process.env.PLACEDON_SOURCE_ECOURTSINDIA_RIGHTS_APPROVED = "true";
      delete process.env.ECOURTSINDIA_API_ENABLED;
      expect(listLegalSources().find(({ id }) => id === "in.ecourtsindia")?.availability).toBe("LICENSE_REQUIRED");
      process.env.ECOURTSINDIA_API_ENABLED = "true";
      expect(listLegalSources().find(({ id }) => id === "in.ecourtsindia")?.availability).toBe("AVAILABLE");
    } finally {
      keys.forEach((key, index) => {
        const value = previous[index];
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      });
    }
  });

  it("enables the bundled corpus only when its independent usage rights are approved", () => {
    const suffixes = ["COMMERCIAL_USE", "AI_PROCESSING", "DISPLAY", "CACHE_EVIDENCE"] as const;
    const keys = suffixes.map((suffix) => `PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_${suffix}_APPROVED`);
    const previous = keys.map((key) => process.env[key]);
    try {
      keys.forEach((key) => { process.env[key] = "true"; });
      expect(listLegalSources().find(({ id }) => id === "in.central_corporate_law")).toMatchObject({
        availability: "AVAILABLE",
        defaultFor: ["held_law", "public_research"],
        rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
      });
    } finally {
      keys.forEach((key, index) => {
        if (previous[index] === undefined) delete process.env[key];
        else process.env[key] = previous[index]!;
      });
    }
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

  it.each([
    ["commercial use", { commercialUse: "PERMISSION_REQUIRED" }],
    ["AI processing", { aiProcessing: "PERMISSION_REQUIRED" }],
    ["display", { display: "PERMISSION_REQUIRED" }],
    ["unknown commercial use", { commercialUse: "UNKNOWN" }],
    ["unknown AI processing", { aiProcessing: "UNKNOWN" }],
    ["unknown display rights", { display: "UNKNOWN" }],
    ["prohibited commercial use", { commercialUse: "PROHIBITED" }],
    ["prohibited AI processing", { aiProcessing: "PROHIBITED" }],
    ["prohibited display", { display: "PROHIBITED" }],
  ] as const)("blocks a connected source when %s rights are unresolved", (_label, unresolvedRights) => {
    const source = {
      ...sources[0]!,
      rights: { ...sources[0]!.rights, ...unresolvedRights } as LegalSourceRights,
    };
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds: [source.id], sources: [source],
    })).toMatchObject({
      status: "BLOCKED", reason: "SOURCE_RIGHTS_REQUIRED", sourceIds: [], modelMayRun: false,
    });
  });

  it("allows permitted ephemeral retrieval without implying permission to persist source text", () => {
    const source = {
      ...sources[0]!,
      rights: { ...sources[0]!.rights, cacheEvidenceText: "PERMISSION_REQUIRED" as const },
    };
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds: [source.id], sources: [source],
    })).toMatchObject({
      status: "READY_TO_RETRIEVE", sourceIds: [source.id], persistEvidenceText: false,
    });
  });

  it("requires explicit cache rights when the workflow persists source text", () => {
    const source = {
      ...sources[0]!,
      rights: { ...sources[0]!.rights, cacheEvidenceText: "UNKNOWN" as const },
    };
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", persistEvidenceText: true,
      authorizedSourceIds: [source.id], sources: [source],
    })).toMatchObject({
      status: "BLOCKED", reason: "SOURCE_RIGHTS_REQUIRED", sourceIds: [], modelMayRun: false,
    });
  });

  it("blocks persistence when cache permission is required but not granted", () => {
    const source = {
      ...sources[0]!,
      rights: { ...sources[0]!.rights, cacheEvidenceText: "PERMISSION_REQUIRED" as const },
    };
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", persistEvidenceText: true,
      authorizedSourceIds: [source.id], sources: [source],
    })).toMatchObject({
      status: "BLOCKED", reason: "SOURCE_RIGHTS_REQUIRED", sourceIds: [], modelMayRun: false,
    });
  });

  it("does not silently search public web without consent, even when requested", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "public_research", requestedSourceIds: ["in.public_web"], authorizedSourceIds, sources,
    })).toMatchObject({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [] });
  });

  it("permits public research only for the explicitly selected, consented source", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "public_research", requestedSourceIds: ["in.public_web"],
      publicWebConsent: true, authorizedSourceIds, sources,
    });
    expect(plan).toMatchObject({ status: "READY_TO_RETRIEVE", sourceIds: ["in.public_web"], aiProcessingAllowed: false });
    const passage = {
      id: "web:one", sourceId: "in.public_web", sourceVersion: "tavily-search-api:2026-12-05",
      text: "Search result excerpt", authorizedForRequest: true, relevanceScore: -10,
    };
    expect(authorizeModelGeneration(plan, [passage], { approved: true, region: REQUIRED_MODEL_REGION }, "summarize this evidence"))
      .toMatchObject({ status: "BLOCKED", reason: "SOURCE_RIGHTS_REQUIRED", modelMayRun: false });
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
    const gate = gateRetrievedEvidence(plan, [passage], "board meeting frequency");
    expect(gate).toMatchObject({ status: "EVIDENCE_READY", modelMayRun: false });
    expect(authorizeModelGeneration(plan, [passage], { approved: false, region: REQUIRED_MODEL_REGION }, "board meeting frequency"))
      .toMatchObject({ status: "BLOCKED", reason: "MODEL_ROUTE_NOT_APPROVED", modelMayRun: false });
    expect(authorizeModelGeneration(plan, [passage], { approved: true, region: "ap-south-1" }, "board meeting frequency"))
      .toMatchObject({ status: "BLOCKED", reason: "REGION_POLICY_MISMATCH", modelMayRun: false });
    expect(authorizeModelGeneration(plan, [passage], { approved: true, region: REQUIRED_MODEL_REGION }, "board meeting frequency"))
      .toMatchObject({ status: "READY_TO_GENERATE", modelMayRun: true, passages: [passage] });
    expect(validateDraftClaims(plan, [passage], [{
      text: "The board must meet at least four times a year.",
      citations: [{ passageId: "p1", quote: "at least four times in every year" }],
    }], "board meeting frequency")).toMatchObject({
      status: "CITATIONS_COMPLETE", invalidCitationClaimIndexes: [],
      requiresHumanLegalReview: true, modelMayRun: false,
    });
    expect(validateDraftClaims(plan, [passage], [{
      text: "A board has no meeting duty.", citations: [{ passageId: "p1", quote: "no meeting duty" }],
    }], "board meeting frequency")).toMatchObject({ status: "MISSING_OR_INVALID_CITATION", invalidCitationClaimIndexes: [0] });
    expect(validateDraftClaims(plan, [{
      ...passage, sourceId: "in.supreme_court",
    }], [{
      text: "Claim with unauthorized citation.", citations: [{ passageId: "p1", quote: "board meeting" }],
    }], "board meeting frequency")).toMatchObject({ status: "MISSING_OR_INVALID_CITATION", requiresHumanLegalReview: true });
  });

  it("does not let the client select a source without a server-resolved grant", () => {
    expect(buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", requestedSourceIds: ["in.companies_act_2013"],
      authorizedSourceIds: [], sources,
    })).toMatchObject({ status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [] });
  });

  it("returns NO_MATCH when passages have poor BM25 scores and no key-term overlap with the query", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const irrelevantPassage = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2026-01-01",
      text: "The company shall maintain a register of members.",
      authorizedForRequest: true,
      relevanceScore: -2.0,
    };
    const result = gateRetrievedEvidence(plan, [irrelevantPassage], "loans to directors section 185");
    expect(result.status).toBe("NO_MATCH");
    expect(result.insufficientEvidenceReason).toContain("relevance threshold");
  });

  it("passes relevance gate when BM25 score is strong even without term overlap", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const passage = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2026-01-01",
      text: "No company shall directly or indirectly make any loan to directors.",
      authorizedForRequest: true,
      relevanceScore: -12.0,
    };
    expect(gateRetrievedEvidence(plan, [passage], "loans to directors").status).toBe("EVIDENCE_READY");
  });

  it("passes relevance gate on key-term overlap even without BM25 score", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const passage = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2026-01-01",
      text: "Loans to directors and entities in which directors are interested are prohibited.",
      authorizedForRequest: true,
    };
    expect(gateRetrievedEvidence(plan, [passage], "loans to directors").status).toBe("EVIDENCE_READY");
  });

  it("fails closed when no question or no searchable terms are provided", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const passage = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2026-01-01",
      text: "Anything at all.", authorizedForRequest: true,
    };
    expect(gateRetrievedEvidence(plan, [passage])).toMatchObject({
      status: "NO_MATCH", modelMayRun: false,
      insufficientEvidenceReason: "A non-empty query is required to verify passage relevance.",
    });
    expect(gateRetrievedEvidence(plan, [passage], "the and of").status).toBe("NO_MATCH");
  });

  it("rejects unrelated passages when the retrieval adapter omits a score", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const unrelated = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2026-01-01",
      text: "The company shall maintain a register of members.", authorizedForRequest: true,
    };
    expect(gateRetrievedEvidence(plan, [unrelated], "loans to directors section 185").status).toBe("NO_MATCH");
  });

  it("authorizeModelGeneration blocks with NO_MATCH when passages are irrelevant", () => {
    const plan = buildResearchPlan({
      userId: "user-1", organizationId: null, matterId: null, hasMatterAccess: true,
      task: "held_law", authorizedSourceIds, sources,
    });
    const irrelevantPassage = {
      id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2026-01-01",
      text: "Register of members shall be maintained.", authorizedForRequest: true,
      relevanceScore: -1.0,
    };
    expect(authorizeModelGeneration(plan, [irrelevantPassage], { approved: true, region: REQUIRED_MODEL_REGION }, "oppression and mismanagement remedies"))
      .toMatchObject({ status: "BLOCKED", reason: "NO_MATCH", modelMayRun: false });
  });
});
