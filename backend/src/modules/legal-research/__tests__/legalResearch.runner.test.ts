import { describe, expect, it, vi } from "vitest";
import { buildLegalOrchestrationPlan } from "../legalResearch.orchestration";
import { executeLegalWorkflow } from "../legalResearch.runner";
import { buildResearchPlan, REQUIRED_MODEL_REGION, type LegalSourceDescriptor } from "../legalResearch.policy";

const source: LegalSourceDescriptor = {
  id: "in.companies_act_2013",
  tier: "HELD",
  availability: "AVAILABLE",
  rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED", cacheEvidenceText: "ALLOWED" },
  tasks: ["held_law"],
  defaultFor: ["held_law"],
};
const passage = {
  id: "passage-1",
  sourceId: source.id,
  sourceVersion: "2026-11-consolidation",
  text: "A board must meet at least four times in every year.",
  authorizedForRequest: true,
};
const claim = {
  text: "The board must meet at least four times in every year.",
  citations: [{ passageId: passage.id, quote: "at least four times in every year" }],
};
const researchPlan = buildResearchPlan({
  userId: "user-1",
  organizationId: "org-1",
  hasOrganizationAccess: true,
  matterId: null,
  hasMatterAccess: true,
  task: "held_law",
  authorizedSourceIds: [source.id],
  sources: [source],
});

describe("fail-closed legal workflow runner", () => {
  const baseInput = {
    plan: buildLegalOrchestrationPlan("held_law"),
    question: "What does the Companies Act say?",
    authorization: { allowed: true },
    researchPlan,
    documentContextAvailable: false,
    documentAiProcessingApproved: false,
    modelRoute: { approved: true, region: REQUIRED_MODEL_REGION },
    idempotencyKey: "request-1",
  } as const;

  it("stops and records a blocked source preflight without calling any adapter", async () => {
    const runEvidenceStep = vi.fn();
    const result = await executeLegalWorkflow({
      ...baseInput,
      researchPlan: { status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [], modelMayRun: false },
      adapters: { runEvidenceStep },
    });
    expect(result).toMatchObject({ status: "BLOCKED", blockedReason: "NO_ELIGIBLE_SOURCE", modelCallMade: false });
    expect(result.trace).toEqual([
      { step: "authorize", status: "COMPLETED" },
      { step: "retrieve_held_law", status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE" },
    ]);
    expect(runEvidenceStep).not.toHaveBeenCalled();
  });

  it("requires an approved Hyderabad route even after valid passages are retrieved", async () => {
    const generate = vi.fn(async () => [claim]);
    const result = await executeLegalWorkflow({
      ...baseInput,
      modelRoute: { approved: true, region: "ap-south-1" },
      adapters: {
        runEvidenceStep: async () => ({ status: "COMPLETED", passages: [passage] }),
        generate,
      },
    });
    expect(result).toMatchObject({ status: "BLOCKED", blockedReason: "REGION_POLICY_MISMATCH", modelCallMade: false });
    expect(result.passages).toEqual([passage]);
    expect(generate).not.toHaveBeenCalled();
  });

  it("does not expose generated claims as final until a lawyer-review job is scheduled", async () => {
    const result = await executeLegalWorkflow({
      ...baseInput,
      adapters: {
        runEvidenceStep: async () => ({ status: "COMPLETED", passages: [passage] }),
        generate: async () => [claim],
      },
    });
    expect(result).toMatchObject({
      status: "BLOCKED",
      blockedReason: "LAWYER_REVIEW_ADAPTER_NOT_CONFIGURED",
      claims: [],
      modelCallMade: true,
    });
  });

  it("returns claims only as needing lawyer review after citations pass and review is queued", async () => {
    const requestLawyerReview = vi.fn(async () => ({ reviewId: "review-1" }));
    const result = await executeLegalWorkflow({
      ...baseInput,
      adapters: {
        runEvidenceStep: async () => ({ status: "COMPLETED", passages: [passage] }),
        generate: async () => [claim],
        requestLawyerReview,
      },
    });
    expect(requestLawyerReview).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: "NEEDS_LAWYER", blockedReason: null, claims: [claim], modelCallMade: true });
  });

  it("rejects retrieved passages outside the authorized source boundary before generation", async () => {
    const generate = vi.fn(async () => [claim]);
    const result = await executeLegalWorkflow({
      ...baseInput,
      adapters: {
        runEvidenceStep: async () => ({ status: "COMPLETED", passages: [{ ...passage, sourceId: "in.other_source" }] }),
        generate,
      },
    });
    expect(result).toMatchObject({ status: "UNANSWERED", blockedReason: "INVALID_OR_EMPTY_EVIDENCE", modelCallMade: false });
    expect(generate).not.toHaveBeenCalled();
  });

  it("requires server-approved AI processing before using authorized document evidence", async () => {
    const documentPassage = { ...passage, sourceId: "file-1" };
    const generate = vi.fn(async () => [claim]);
    const result = await executeLegalWorkflow({
      ...baseInput,
      plan: buildLegalOrchestrationPlan("document_review"),
      researchPlan: null,
      documentContextAvailable: true,
      authorizedDocumentSourceIds: ["file-1"],
      documentAiProcessingApproved: false,
      adapters: {
        runEvidenceStep: async () => ({ status: "COMPLETED", passages: [documentPassage] }),
        generate,
      },
    });
    expect(result).toMatchObject({
      status: "BLOCKED", blockedReason: "DOCUMENT_AI_PROCESSING_NOT_APPROVED", modelCallMade: false,
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it("can queue document findings for review when document processing, evidence, and region are approved", async () => {
    const documentPassage = { ...passage, sourceId: "file-1" };
    const requestLawyerReview = vi.fn(async () => ({ reviewId: "review-doc-1" }));
    const result = await executeLegalWorkflow({
      ...baseInput,
      plan: buildLegalOrchestrationPlan("document_review"),
      researchPlan: null,
      documentContextAvailable: true,
      authorizedDocumentSourceIds: ["file-1"],
      documentAiProcessingApproved: true,
      adapters: {
        runEvidenceStep: async () => ({ status: "COMPLETED", passages: [documentPassage] }),
        generate: async () => [{ ...claim, citations: [{ passageId: documentPassage.id, quote: "at least four times in every year" }] }],
        requestLawyerReview,
      },
    });
    expect(result).toMatchObject({ status: "NEEDS_LAWYER", reviewId: "review-doc-1", modelCallMade: true });
    expect(requestLawyerReview).toHaveBeenCalledOnce();
  });
});
