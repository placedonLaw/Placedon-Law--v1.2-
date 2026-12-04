import {
  authorizeModelGeneration,
  gateRetrievedEvidence,
  validateClaimCitationsAgainstEvidence,
  validateDraftClaims,
  type DraftedLegalClaim,
  type LegalTask,
  type ModelRouteAuthorization,
  type ResearchPlan,
  type RetrievedLegalPassage,
} from "./legalResearch.policy";
import type { LegalOrchestrationPlan, LegalWorkflowStep } from "./legalResearch.orchestration";

export type LegalWorkflowTraceEntry = {
  step: string;
  status: "COMPLETED" | "BLOCKED" | "NOT_RUN" | "FAILED";
  reason?: string;
};

export type LegalWorkflowResult = {
  status: "BLOCKED" | "NEEDS_LAWYER" | "UNANSWERED" | "FAILED";
  blockedReason: string | null;
  /** Claim text is returned only after citation integrity checks. */
  claims: DraftedLegalClaim[];
  /** Attributed source passages, including when answer generation is blocked. */
  passages: RetrievedLegalPassage[];
  trace: LegalWorkflowTraceEntry[];
  modelCallMade: boolean;
  reviewId: string | null;
};

export type LegalWorkflowAdapters = {
  /** Retrieval/extraction/comparison are server-owned and rights-cleared. */
  runEvidenceStep?: (input: {
    step: LegalWorkflowStep;
    task: LegalTask;
    question: string;
    sourceIds: readonly string[];
    passages: readonly RetrievedLegalPassage[];
    signal?: AbortSignal;
  }) => Promise<
    | { status: "COMPLETED"; passages: RetrievedLegalPassage[] }
    | { status: "BLOCKED"; reason: string }
    | { status: "FAILED"; reason: string }
  >;
  /** Called only after source rights, evidence, and approved-region gates pass. */
  generate?: (input: {
    task: LegalTask;
    question: string;
    passages: readonly RetrievedLegalPassage[];
    idempotencyKey: string;
    signal?: AbortSignal;
  }) => Promise<DraftedLegalClaim[]>;
  /** Queues a qualified reviewer; it must never mark work legally approved. */
  requestLawyerReview?: (input: {
    task: LegalTask;
    question: string;
    claims: readonly DraftedLegalClaim[];
    passages: readonly RetrievedLegalPassage[];
    idempotencyKey: string;
    signal?: AbortSignal;
  }) => Promise<{ reviewId: string }>;
};

export type LegalWorkflowExecutionInput = {
  plan: LegalOrchestrationPlan;
  question: string;
  authorization: { allowed: boolean; reason?: string };
  researchPlan: ResearchPlan | null;
  documentContextAvailable: boolean;
  /** IDs are resolved from the authenticated user's authorized chat/matter files. */
  authorizedDocumentSourceIds?: readonly string[];
  /** Resolved from tenant policy and file handling terms, never from the request body. */
  documentAiProcessingApproved: boolean;
  modelRoute: ModelRouteAuthorization;
  adapters?: LegalWorkflowAdapters;
  idempotencyKey: string;
  signal?: AbortSignal;
};

function stop(
  trace: LegalWorkflowTraceEntry[],
  status: LegalWorkflowResult["status"],
  blockedReason: string,
  modelCallMade = false,
): LegalWorkflowResult {
  return { status, blockedReason, claims: [], passages: [], trace, modelCallMade, reviewId: null };
}

function areAuthorizedDocumentPassages(
  passages: readonly RetrievedLegalPassage[],
  authorizedSourceIds: readonly string[],
): boolean {
  const sources = new Set(authorizedSourceIds);
  return passages.length > 0 && passages.every((passage) =>
    passage.authorizedForRequest && sources.has(passage.sourceId) && passage.id.trim().length > 0 &&
    passage.sourceVersion.trim().length > 0 && passage.text.trim().length > 0
  ) && new Set(passages.map(({ id }) => id)).size === passages.length;
}

/**
 * Run a legal workflow in dependency order. Every external capability is
 * injected by the server; absent adapters stop the workflow instead of
 * returning a fabricated answer or silently falling back to another source.
 */
export async function executeLegalWorkflow(
  input: LegalWorkflowExecutionInput,
): Promise<LegalWorkflowResult> {
  const { plan } = input;
  const trace: LegalWorkflowTraceEntry[] = [];
  const completed = new Set<string>();
  let passages: RetrievedLegalPassage[] = [];
  let claims: DraftedLegalClaim[] = [];
  let generated = false;
  let reviewScheduled = false;
  let reviewId: string | null = null;
  const stopWithEvidence = (
    status: LegalWorkflowResult["status"],
    reason: string,
    modelCallMade = generated,
  ): LegalWorkflowResult => ({ ...stop(trace, status, reason, modelCallMade), passages: [...passages] });

  for (const step of plan.steps) {
    if (input.signal?.aborted) return stopWithEvidence("FAILED", "WORKFLOW_LEASE_LOST", generated);
    const isPostGenerationVerification = step.kind === "VERIFY" && step.dependsOn.some((dependency) =>
      plan.steps.some((candidate) => candidate.id === dependency && candidate.kind === "GENERATE")
    );
    if (!step.dependsOn.every((dependency) => completed.has(dependency))) {
      return stopWithEvidence("FAILED", "INVALID_WORKFLOW_DEPENDENCY");
    }

    if (step.kind === "AUTHORIZE") {
      if (!input.authorization.allowed) {
        trace.push({ step: step.id, status: "BLOCKED", reason: input.authorization.reason ?? "ACCESS_DENIED" });
        return stopWithEvidence("BLOCKED", input.authorization.reason ?? "ACCESS_DENIED");
      }
      trace.push({ step: step.id, status: "COMPLETED" });
      completed.add(step.id);
      continue;
    }

    if (step.id === "require_public_consent" && plan.task === "public_research" &&
        input.researchPlan?.status !== "READY_TO_RETRIEVE") {
      const reason = input.researchPlan?.status === "BLOCKED"
        ? input.researchPlan.reason
        : "PUBLIC_WEB_CONSENT_REQUIRED";
      trace.push({ step: step.id, status: "BLOCKED", reason });
      return stopWithEvidence("BLOCKED", reason);
    }

    if (step.kind === "RETRIEVE" || step.kind === "EXTRACT" || step.kind === "COMPARE" ||
        (step.kind === "VERIFY" && !isPostGenerationVerification)) {
      if (step.kind === "EXTRACT" && !input.documentContextAvailable) {
        trace.push({ step: step.id, status: "BLOCKED", reason: "DOCUMENT_CONTEXT_REQUIRED" });
        return stopWithEvidence("BLOCKED", "DOCUMENT_CONTEXT_REQUIRED");
      }
      if (step.kind === "EXTRACT" && !(input.authorizedDocumentSourceIds?.length)) {
        trace.push({ step: step.id, status: "BLOCKED", reason: "DOCUMENT_AUTHORIZATION_REQUIRED" });
        return stopWithEvidence("BLOCKED", "DOCUMENT_AUTHORIZATION_REQUIRED");
      }
      if (plan.task !== "document_review" && step.kind !== "EXTRACT" && input.researchPlan?.status !== "READY_TO_RETRIEVE") {
        const reason = input.researchPlan?.status === "BLOCKED"
          ? input.researchPlan.reason
          : "SOURCE_PREFLIGHT_REQUIRED";
        trace.push({ step: step.id, status: "BLOCKED", reason });
        return stopWithEvidence("BLOCKED", reason);
      }
      if (!input.adapters?.runEvidenceStep) {
        trace.push({ step: step.id, status: "BLOCKED", reason: "EVIDENCE_ADAPTER_NOT_CONFIGURED" });
        return stopWithEvidence("BLOCKED", "EVIDENCE_ADAPTER_NOT_CONFIGURED");
      }
      let evidenceResult: Awaited<ReturnType<NonNullable<LegalWorkflowAdapters["runEvidenceStep"]>>>;
      try {
        evidenceResult = await input.adapters.runEvidenceStep({
          step,
          task: plan.task,
          question: input.question,
          sourceIds: step.kind === "EXTRACT"
            ? input.authorizedDocumentSourceIds ?? []
            : input.researchPlan?.status === "READY_TO_RETRIEVE" ? input.researchPlan.sourceIds : [],
          passages,
          signal: input.signal,
        });
      } catch {
        trace.push({ step: step.id, status: "FAILED", reason: "EVIDENCE_STEP_FAILED" });
        return stopWithEvidence("FAILED", "EVIDENCE_STEP_FAILED");
      }
      if (input.signal?.aborted) return stopWithEvidence("FAILED", "WORKFLOW_LEASE_LOST", generated);
      if (evidenceResult.status !== "COMPLETED") {
        trace.push({ step: step.id, status: evidenceResult.status, reason: evidenceResult.reason });
        return stopWithEvidence(evidenceResult.status === "FAILED" ? "FAILED" : "BLOCKED", evidenceResult.reason);
      }
      const candidatePassages = evidenceResult.passages;
      const documentPassagesAreValid = areAuthorizedDocumentPassages(candidatePassages, input.authorizedDocumentSourceIds ?? []);
      if ((step.kind === "RETRIEVE" &&
          gateRetrievedEvidence(input.researchPlan ?? { status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [], modelMayRun: false }, candidatePassages).status !== "EVIDENCE_READY") ||
          (plan.task === "document_review" && !documentPassagesAreValid)) {
        // Never include an adapter response in the saved result until its
        // source authorization and passage integrity have passed.
        trace.push({ step: step.id, status: "BLOCKED", reason: "INVALID_OR_EMPTY_EVIDENCE" });
        return stopWithEvidence("UNANSWERED", "INVALID_OR_EMPTY_EVIDENCE");
      }
      passages = candidatePassages;
      trace.push({ step: step.id, status: "COMPLETED" });
      completed.add(step.id);
      continue;
    }

    if (step.kind === "GENERATE") {
      if (plan.task === "document_review") {
        const documentEvidenceReady = input.documentAiProcessingApproved &&
          areAuthorizedDocumentPassages(passages, input.authorizedDocumentSourceIds ?? []);
        if (!documentEvidenceReady) {
          const reason = input.documentAiProcessingApproved
            ? "DOCUMENT_EVIDENCE_NOT_READY"
            : "DOCUMENT_AI_PROCESSING_NOT_APPROVED";
          trace.push({ step: step.id, status: "BLOCKED", reason });
          return stopWithEvidence("BLOCKED", reason);
        }
        if (!input.modelRoute.approved) {
          trace.push({ step: step.id, status: "BLOCKED", reason: "MODEL_ROUTE_NOT_APPROVED" });
          return stopWithEvidence("BLOCKED", "MODEL_ROUTE_NOT_APPROVED");
        }
        if (input.modelRoute.region !== "ap-south-2") {
          trace.push({ step: step.id, status: "BLOCKED", reason: "REGION_POLICY_MISMATCH" });
          return stopWithEvidence("BLOCKED", "REGION_POLICY_MISMATCH");
        }
      } else {
        const generationGate = authorizeModelGeneration(
          input.researchPlan ?? { status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE", sourceIds: [], modelMayRun: false },
          passages,
          input.modelRoute,
        );
        if (generationGate.status !== "READY_TO_GENERATE") {
          trace.push({ step: step.id, status: "BLOCKED", reason: generationGate.reason });
          return stopWithEvidence("BLOCKED", generationGate.reason);
        }
      }
      if (!input.adapters?.generate) {
        trace.push({ step: step.id, status: "BLOCKED", reason: "MODEL_ADAPTER_NOT_CONFIGURED" });
        return stopWithEvidence("BLOCKED", "MODEL_ADAPTER_NOT_CONFIGURED");
      }
      try {
        claims = await input.adapters.generate({
          task: plan.task,
          question: input.question,
          passages,
          idempotencyKey: input.idempotencyKey,
          signal: input.signal,
        });
      } catch {
        trace.push({ step: step.id, status: "FAILED", reason: "MODEL_GENERATION_FAILED" });
        return stopWithEvidence("FAILED", "MODEL_GENERATION_FAILED", true);
      }
      if (input.signal?.aborted) return stopWithEvidence("FAILED", "WORKFLOW_LEASE_LOST", true);
      generated = true;
      trace.push({ step: step.id, status: "COMPLETED" });
      completed.add(step.id);
      continue;
    }

    if (step.kind === "HUMAN_REVIEW") {
      if (!generated) {
        trace.push({ step: step.id, status: "BLOCKED", reason: "ANSWER_NOT_GENERATED" });
        return stopWithEvidence("UNANSWERED", "ANSWER_NOT_GENERATED");
      }
      const validation = plan.task === "document_review"
        ? validateClaimCitationsAgainstEvidence(passages, claims)
        : validateDraftClaims(input.researchPlan!, passages, claims);
      if (validation.status !== "CITATIONS_COMPLETE") {
        trace.push({ step: step.id, status: "BLOCKED", reason: "CITATION_INTEGRITY_FAILED" });
        return stopWithEvidence("UNANSWERED", "CITATION_INTEGRITY_FAILED", true);
      }
      if (!input.adapters?.requestLawyerReview) {
        trace.push({ step: step.id, status: "BLOCKED", reason: "LAWYER_REVIEW_ADAPTER_NOT_CONFIGURED" });
        return stopWithEvidence("BLOCKED", "LAWYER_REVIEW_ADAPTER_NOT_CONFIGURED", true);
      }
      try {
        const review = await input.adapters.requestLawyerReview({
          task: plan.task,
          question: input.question,
          claims,
          passages,
          idempotencyKey: input.idempotencyKey,
          signal: input.signal,
        });
        if (!review.reviewId.trim()) throw new Error("Missing review identifier");
        reviewId = review.reviewId;
      } catch {
        trace.push({ step: step.id, status: "FAILED", reason: "LAWYER_REVIEW_QUEUE_FAILED" });
        return stopWithEvidence("FAILED", "LAWYER_REVIEW_QUEUE_FAILED", true);
      }
      if (input.signal?.aborted) return stopWithEvidence("FAILED", "WORKFLOW_LEASE_LOST", true);
      reviewScheduled = true;
      trace.push({ step: step.id, status: "COMPLETED" });
      completed.add(step.id);
      continue;
    }

    // Post-generation verification is centrally enforced at the human-review
    // boundary; it must not be delegated to a model or a client adapter.
    if (isPostGenerationVerification) {
      const validation = plan.task === "document_review"
        ? validateClaimCitationsAgainstEvidence(passages, claims)
        : validateDraftClaims(input.researchPlan!, passages, claims);
      if (validation.status !== "CITATIONS_COMPLETE") {
        trace.push({ step: step.id, status: "BLOCKED", reason: "CITATION_INTEGRITY_FAILED" });
        return stopWithEvidence("UNANSWERED", "CITATION_INTEGRITY_FAILED", generated);
      }
      trace.push({ step: step.id, status: "COMPLETED" });
      completed.add(step.id);
      continue;
    }

    return stopWithEvidence("FAILED", "UNSUPPORTED_WORKFLOW_STEP");
  }

  if (reviewScheduled) {
    return { status: "NEEDS_LAWYER", blockedReason: null, claims, passages, trace, modelCallMade: true, reviewId };
  }
  return stopWithEvidence("UNANSWERED", "WORKFLOW_ENDED_WITHOUT_REVIEW", generated);
}
