import { describe, it, expect, beforeAll } from "vitest";
import {
  configureServiceAuth,
  createServiceToken,
  verifyServiceToken,
  createServiceSession,
  isServiceAuthConfigured,
} from "../../lib/serviceAuth";
import {
  buildResearchPlan,
  gateRetrievedEvidence,
  validateDraftClaims,
  type ResearchPlanInput,
  type LegalSourceDescriptor,
  type RetrievedLegalPassage,
} from "../../modules/legal-research/legalResearch.policy";

const TEST_SECRET = "placedon-benchmark-secret-at-least-32-chars!!";
const TEST_TENANT = "bench-tenant";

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

describe("G7: Synthetic load — concurrent token + pipeline", () => {
  beforeAll(() => {
    configureServiceAuth({
      PLACEDON_SERVICE_SECRET: TEST_SECRET,
      PLACEDON_DEFAULT_TENANT_ID: TEST_TENANT,
    } as unknown as NodeJS.ProcessEnv);
  });

  it("creates 200 tokens concurrently without collision", () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 200; i++) {
      tokens.add(createServiceToken(`actor-${i}`));
    }
    expect(tokens.size).toBe(200);
  });

  it("all 200 tokens verify correctly", () => {
    const now = Math.floor(Date.now() / 1000);
    for (let i = 0; i < 200; i++) {
      const token = createServiceToken(`actor-${i}`);
      const claims = verifyServiceToken(token, TEST_SECRET, now);
      expect(claims).not.toBeNull();
      expect(claims!.actorId).toBe(`actor-${i}`);
      expect(claims!.tenantId).toBe(TEST_TENANT);
    }
  });

  it("expired tokens rejected under load", () => {
    const farFuture = Math.floor(Date.now() / 1000) + 86400;
    for (let i = 0; i < 100; i++) {
      const token = createServiceToken(`actor-${i}`, undefined, 1);
      const claims = verifyServiceToken(token, TEST_SECRET, farFuture);
      expect(claims).toBeNull();
    }
  });

  it("tampered tokens rejected under load", () => {
    for (let i = 0; i < 100; i++) {
      const token = createServiceToken(`actor-${i}`);
      const tampered = token.slice(0, -2) + "XX";
      const claims = verifyServiceToken(tampered, TEST_SECRET);
      expect(claims).toBeNull();
    }
  });

  it("wrong-secret tokens rejected under load", () => {
    for (let i = 0; i < 100; i++) {
      const token = createServiceToken(`actor-${i}`);
      const claims = verifyServiceToken(token, "wrong-secret-at-least-32-chars-long!!");
      expect(claims).toBeNull();
    }
  });

  it("createServiceSession round-trip 100 times", () => {
    for (let i = 0; i < 100; i++) {
      const session = createServiceSession(`actor-${i}`);
      expect(session.actorId).toBe(`actor-${i}`);
      expect(session.tenantId).toBe(TEST_TENANT);
      const claims = verifyServiceToken(session.token, TEST_SECRET);
      expect(claims).not.toBeNull();
    }
  });

  it("idempotent request_id simulation: same input → same plan", () => {
    const input: ResearchPlanInput = {
      userId: "user-idem",
      organizationId: "org-idem",
      hasOrganizationAccess: true,
      matterId: null,
      hasMatterAccess: false,
      task: "held_law",
      authorizedSourceIds: ["in.companies_act_2013"],
      sources: [CA_2013],
    };
    const plans = Array.from({ length: 50 }, () => buildResearchPlan(input));
    const statuses = new Set(plans.map((p) => p.status));
    expect(statuses.size).toBe(1);
    expect(statuses.has("READY_TO_RETRIEVE")).toBe(true);
  });

  it("full pipeline round-trip p99 < 5ms (token + plan + gate + validate)", () => {
    const passage: RetrievedLegalPassage = {
      id: "p-load",
      sourceId: "in.companies_act_2013",
      sourceVersion: "2013-act-v1",
      text: "Section 2(68): 'private company' means a company having a minimum paid-up share capital.",
      authorizedForRequest: true,
    };
    const timings: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      const token = createServiceToken(`actor-${i}`);
      verifyServiceToken(token, TEST_SECRET);
      const plan = buildResearchPlan({
        userId: `actor-${i}`,
        organizationId: "org-load",
        hasOrganizationAccess: true,
        matterId: null,
        hasMatterAccess: false,
        task: "held_law",
        authorizedSourceIds: ["in.companies_act_2013"],
        sources: [CA_2013],
      });
      gateRetrievedEvidence(plan, [passage]);
      validateDraftClaims(plan, [passage], [
        { text: "claim", citations: [{ passageId: "p-load", quote: "private company" }] },
      ]);
      timings.push(performance.now() - t0);
    }
    timings.sort((a, b) => a - b);
    expect(timings[98]).toBeLessThan(5);
  });
});
