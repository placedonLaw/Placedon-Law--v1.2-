import type { LegalTask } from "./legalResearch.policy";

export type LegalTaskClassification =
  | { status: "CLASSIFIED"; task: LegalTask; method: "USER_SELECTED" | "RULE_BASED" }
  | { status: "NEEDS_CLARIFICATION"; candidates: LegalTask[] };

const EXPLICIT_DATE = "(?:\\d{4}(?:-\\d{1,2}(?:-\\d{1,2})?)?|\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+[a-z]+\\s+\\d{4}|[a-z]+\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})";

/** The bundled statute corpus has no temporal amendment/commencement history. */
export function requiresHistoricalLawSnapshot(question: string): boolean {
  if (!/\b(?:law|act|statute|provision|regulation|section)\b/i.test(question)) return false;
  return new RegExp(`\\b(?:as of|as at|as it stood on|stood on|in force on|applicable on|was applicable on|effective on|on)\\s+${EXPLICIT_DATE}\\b`, "i").test(question);
}

/**
 * Conservative first-pass classification. An explicit user selection wins;
 * ambiguous language asks for clarification instead of silently choosing a
 * source or task. This is routing logic, not a legal conclusion.
 */
export function classifyLegalTask(input: {
  question: string;
  selectedTask?: LegalTask;
}): LegalTaskClassification {
  if (input.selectedTask) {
    return { status: "CLASSIFIED", task: input.selectedTask, method: "USER_SELECTED" };
  }

  const question = input.question.trim().toLowerCase();
  if (!question) return { status: "NEEDS_CLARIFICATION", candidates: [] };

  const matches: LegalTask[] = [];
  if (/\b(docket|case status|next hearing|cause list|filing status|case number)\b/.test(question)) {
    matches.push("live_docket");
  }
  if (/\b(draft|prepare|write|redline|revise|amend|compose|create)\b/.test(question)) {
    matches.push("drafting");
  }
  if (/\b(review|check|analy[sz]e|compare|summari[sz]e)\b/.test(question) &&
      /\b(document|contract|agreement|clause|file|draft)\b/.test(question)) {
    matches.push("document_review");
  }
  if (/\b(judgment|judgement|precedent|case law|nclt|nclat|supreme court|high court)\b/.test(question)) {
    matches.push("case_discovery");
  }
  if (/\b(public web|news|web search|internet search|online research)\b/.test(question)) {
    matches.push("public_research");
  }
  // Include common informal/typo forms for the Companies Act, while keeping
  // the match narrow enough that unrelated company questions still clarify.
  if (/\b(compan(?:y|ies|ys)) act\b|\bcompan(?:y|ies|ys) 2013\b|\bcorporate law\b|\bsection \d+\b|\bprovision\b|\bstatute\b|\bregulation\b|\blaw in force\b/.test(question) || requiresHistoricalLawSnapshot(question)) {
    matches.push("held_law");
  }

  const uniqueMatches = [...new Set(matches)];
  if (uniqueMatches.length === 1) {
    return { status: "CLASSIFIED", task: uniqueMatches[0]!, method: "RULE_BASED" };
  }
  return { status: "NEEDS_CLARIFICATION", candidates: uniqueMatches };
}

export type LegalWorkflowStep = {
  id: string;
  kind: "AUTHORIZE" | "RETRIEVE" | "EXTRACT" | "COMPARE" | "GENERATE" | "VERIFY" | "HUMAN_REVIEW";
  dependsOn: string[];
  permission: "READ_ONLY" | "MODEL_AFTER_EVIDENCE" | "LAWYER_APPROVAL";
};

export type LegalResearchMode = "ASK" | "DEEP_RESEARCH";

export type LegalResearchQuery = {
  id: string;
  label: string;
  query: string;
};

/**
 * Deep Research currently uses a deterministic, bounded query expansion rather
 * than model-generated issue decomposition. This keeps source-only research
 * useful while inference is unavailable and makes every retrieval question
 * inspectable. It is a retrieval plan, not a legal issue analysis.
 */
export function buildDeepResearchQueries(question: string): LegalResearchQuery[] {
  const normalized = question.trim().replace(/\s+/g, " ");
  if (!normalized) return [];
  const core = normalized.slice(0, 4_000);
  return [
    { id: "core_question", label: "Core question", query: core },
    { id: "scope_and_definitions", label: "Scope and definitions", query: `${core} scope definitions applicability` },
    { id: "requirements_and_exceptions", label: "Requirements and exceptions", query: `${core} requirements conditions exceptions` },
  ];
}

export type LegalOrchestrationPlan = {
  version: 1;
  task: LegalTask;
  mode: LegalResearchMode;
  researchQueries: LegalResearchQuery[];
  steps: LegalWorkflowStep[];
  requiresHumanReview: true;
  modelMayRun: false;
};

const WORKFLOW_STEPS: Record<LegalTask, readonly LegalWorkflowStep[]> = {
  held_law: [
    { id: "authorize", kind: "AUTHORIZE", dependsOn: [], permission: "READ_ONLY" },
    { id: "retrieve_held_law", kind: "RETRIEVE", dependsOn: ["authorize"], permission: "READ_ONLY" },
    { id: "validate_passages", kind: "VERIFY", dependsOn: ["retrieve_held_law"], permission: "READ_ONLY" },
    { id: "draft_answer", kind: "GENERATE", dependsOn: ["validate_passages"], permission: "MODEL_AFTER_EVIDENCE" },
    { id: "verify_claims", kind: "VERIFY", dependsOn: ["draft_answer"], permission: "READ_ONLY" },
    { id: "lawyer_review", kind: "HUMAN_REVIEW", dependsOn: ["verify_claims"], permission: "LAWYER_APPROVAL" },
  ],
  case_discovery: [
    { id: "authorize", kind: "AUTHORIZE", dependsOn: [], permission: "READ_ONLY" },
    { id: "retrieve_cases", kind: "RETRIEVE", dependsOn: ["authorize"], permission: "READ_ONLY" },
    { id: "compare_authority", kind: "COMPARE", dependsOn: ["retrieve_cases"], permission: "READ_ONLY" },
    { id: "draft_answer", kind: "GENERATE", dependsOn: ["compare_authority"], permission: "MODEL_AFTER_EVIDENCE" },
    { id: "verify_claims", kind: "VERIFY", dependsOn: ["draft_answer"], permission: "READ_ONLY" },
    { id: "lawyer_review", kind: "HUMAN_REVIEW", dependsOn: ["verify_claims"], permission: "LAWYER_APPROVAL" },
  ],
  live_docket: [
    { id: "authorize", kind: "AUTHORIZE", dependsOn: [], permission: "READ_ONLY" },
    { id: "retrieve_official_docket", kind: "RETRIEVE", dependsOn: ["authorize"], permission: "READ_ONLY" },
    { id: "verify_status_timestamp", kind: "VERIFY", dependsOn: ["retrieve_official_docket"], permission: "READ_ONLY" },
    { id: "draft_status_summary", kind: "GENERATE", dependsOn: ["verify_status_timestamp"], permission: "MODEL_AFTER_EVIDENCE" },
    { id: "lawyer_review", kind: "HUMAN_REVIEW", dependsOn: ["draft_status_summary"], permission: "LAWYER_APPROVAL" },
  ],
  document_review: [
    { id: "authorize", kind: "AUTHORIZE", dependsOn: [], permission: "READ_ONLY" },
    { id: "extract_document", kind: "EXTRACT", dependsOn: ["authorize"], permission: "READ_ONLY" },
    { id: "verify_page_evidence", kind: "VERIFY", dependsOn: ["extract_document"], permission: "READ_ONLY" },
    { id: "prepare_findings", kind: "GENERATE", dependsOn: ["verify_page_evidence"], permission: "MODEL_AFTER_EVIDENCE" },
    { id: "lawyer_review", kind: "HUMAN_REVIEW", dependsOn: ["prepare_findings"], permission: "LAWYER_APPROVAL" },
  ],
  drafting: [
    { id: "authorize", kind: "AUTHORIZE", dependsOn: [], permission: "READ_ONLY" },
    { id: "retrieve_context", kind: "RETRIEVE", dependsOn: ["authorize"], permission: "READ_ONLY" },
    { id: "draft_changes", kind: "GENERATE", dependsOn: ["retrieve_context"], permission: "MODEL_AFTER_EVIDENCE" },
    { id: "verify_citations", kind: "VERIFY", dependsOn: ["draft_changes"], permission: "READ_ONLY" },
    { id: "lawyer_review", kind: "HUMAN_REVIEW", dependsOn: ["verify_citations"], permission: "LAWYER_APPROVAL" },
  ],
  public_research: [
    { id: "authorize", kind: "AUTHORIZE", dependsOn: [], permission: "READ_ONLY" },
    { id: "require_public_consent", kind: "VERIFY", dependsOn: ["authorize"], permission: "READ_ONLY" },
    { id: "retrieve_public_sources", kind: "RETRIEVE", dependsOn: ["require_public_consent"], permission: "READ_ONLY" },
    { id: "draft_research_leads", kind: "GENERATE", dependsOn: ["retrieve_public_sources"], permission: "MODEL_AFTER_EVIDENCE" },
    { id: "verify_sources", kind: "VERIFY", dependsOn: ["draft_research_leads"], permission: "READ_ONLY" },
    { id: "lawyer_review", kind: "HUMAN_REVIEW", dependsOn: ["verify_sources"], permission: "LAWYER_APPROVAL" },
  ],
};

/** Return an immutable-by-convention plan; execution remains behind the policy gate. */
export function buildLegalOrchestrationPlan(
  task: LegalTask,
  mode: LegalResearchMode = "ASK",
  question = "",
): LegalOrchestrationPlan {
  return {
    version: 1,
    task,
    mode,
    researchQueries: mode === "DEEP_RESEARCH" ? buildDeepResearchQueries(question) : [],
    steps: WORKFLOW_STEPS[task].map((step) => ({ ...step, dependsOn: [...step.dependsOn] })),
    requiresHumanReview: true,
    // Planning never authorizes generation. Retrieval and rights gates must pass at runtime.
    modelMayRun: false,
  };
}
