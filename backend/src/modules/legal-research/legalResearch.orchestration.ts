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
 * Deterministic legal issue decomposition for Deep Research.
 *
 * Instead of appending generic keywords to the same question (which returns
 * near-identical BM25 results), this extracts structural legal dimensions:
 *
 * 1. Core question — the user's question as-is
 * 2. Statutory framework — extracted section/Act references, or inferred
 *    governing provisions when the question names a legal concept
 * 3. Compliance angle — obligations, penalties, exceptions, exemptions
 * 4. Procedural angle — filing, timeline, authority, approval requirements
 *
 * Each angle is a genuinely different retrieval target. The first three
 * always run; the procedural angle runs only when the question suggests
 * a compliance or transactional context.
 */
export function buildDeepResearchQueries(question: string): LegalResearchQuery[] {
  const normalized = question.trim().replace(/\s+/g, " ");
  if (!normalized) return [];
  const core = normalized.slice(0, 4_000);

  const queries: LegalResearchQuery[] = [
    { id: "core_question", label: "Core question", query: core },
  ];

  const sectionRefs = extractStatutoryReferences(core);
  const legalConcepts = extractLegalConcepts(core);

  if (sectionRefs.length > 0) {
    // The user cited specific sections — search for definitions, scope, and
    // cross-references of those sections rather than repeating the question.
    const sectionQuery = sectionRefs
      .map((ref) => `${ref.act ? ref.act + " " : ""}section ${ref.section} ${ref.subsection ? "(" + ref.subsection + ")" : ""}`)
      .join(", ");
    queries.push({
      id: "statutory_framework",
      label: "Statutory framework and definitions",
      query: `${sectionQuery} interpretation definitions scope applicability`,
    });
  } else if (legalConcepts.length > 0) {
    // No explicit sections — search for governing provisions of the named concepts.
    queries.push({
      id: "statutory_framework",
      label: "Governing provisions",
      query: `${legalConcepts.join(" ")} Companies Act 2013 applicable section provision`,
    });
  } else {
    queries.push({
      id: "statutory_framework",
      label: "Scope and definitions",
      query: `${core} definition interpretation scope`,
    });
  }

  // Compliance angle — obligations, penalties, exemptions
  const complianceTerms = hasComplianceContext(core)
    ? "penalty contravention non-compliance exemption"
    : "requirements conditions exceptions exemptions";
  queries.push({
    id: "compliance_obligations",
    label: "Obligations, penalties, and exemptions",
    query: sectionRefs.length > 0
      ? `${sectionRefs.map((r) => `section ${r.section}`).join(" ")} ${complianceTerms}`
      : `${core} ${complianceTerms}`,
  });

  // Procedural angle — only when the question implies a transactional/compliance context
  if (hasProceduralContext(core)) {
    queries.push({
      id: "procedural_requirements",
      label: "Procedural and filing requirements",
      query: sectionRefs.length > 0
        ? `${sectionRefs.map((r) => `section ${r.section}`).join(" ")} filing procedure timeline form ROC approval resolution`
        : `${core} procedure filing timeline approval ROC form`,
    });
  }

  return queries;
}

type StatutoryReference = { section: string; subsection?: string; act?: string };

function extractStatutoryReferences(text: string): StatutoryReference[] {
  const refs: StatutoryReference[] = [];
  const sectionPattern = /\bsections?\s+(\d+[A-Z]?)(?:\s*\((\d+)\))?/gi;
  for (const match of text.matchAll(sectionPattern)) {
    refs.push({ section: match[1]!, subsection: match[2], act: undefined });
  }
  // "Section 135 of the Companies Act" or "s.135 Companies Act 2013"
  const actPattern = /\b(?:section|s\.?)\s*(\d+[A-Z]?)(?:\s*\((\d+)\))?\s+(?:of\s+)?(?:the\s+)?((?:companies|insolvency|sebi|rbi|fema|income[- ]?tax|gst|contract|negotiable instruments?)\s+act(?:\s+\d{4})?)/gi;
  for (const match of text.matchAll(actPattern)) {
    const existing = refs.find((r) => r.section === match[1]);
    if (existing) { existing.act = match[3]; }
    else { refs.push({ section: match[1]!, subsection: match[2], act: match[3] }); }
  }
  // Deduplicate by section number
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = `${ref.section}:${ref.subsection ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const LEGAL_CONCEPT_PATTERNS = [
  /\b(CSR|corporate social responsibility)\b/i,
  /\b(related party transactions?)\b/i,
  /\b(annual return|annual filing)\b/i,
  /\b(board (?:meeting|composition|resolution))\b/i,
  /\b(independent director)\b/i,
  /\b(statutory audit(?:or)?)\b/i,
  /\b(winding up|liquidation|dissolution)\b/i,
  /\b(merger|amalgamation|demerger)\b/i,
  /\b(oppression|mismanagement)\b/i,
  /\b(share capital|allotment|buyback)\b/i,
  /\b(dividend|interim dividend)\b/i,
  /\b(registered office|registered agent)\b/i,
  /\b(director(?:s)?(?:'s)? (?:duties|liability|disqualification|appointment|removal))\b/i,
  /\b(one person company|OPC|private company|public company|small company)\b/i,
  /\b(memorandum|articles of association|MOA|AOA)\b/i,
  /\b(charge|debenture|secured creditor)\b/i,
  /\b(strike off|dormant company)\b/i,
  /\b(insider trading|UPSI)\b/i,
  /\b(NCLT|NCLAT|tribunal)\b/i,
] as const;

function extractLegalConcepts(text: string): string[] {
  const concepts: string[] = [];
  for (const pattern of LEGAL_CONCEPT_PATTERNS) {
    const match = text.match(pattern);
    if (match) concepts.push(match[1]!);
  }
  return concepts.slice(0, 4);
}

function hasComplianceContext(text: string): boolean {
  return /\b(penalty|fine|contravention|non-?compliance|prosecution|offence|imprisonment|compoundable)\b/i.test(text);
}

function hasProceduralContext(text: string): boolean {
  return /\b(filing|file|ROC|registrar|form|procedure|how to|steps to|process for|timeline|deadline|resolution|approval|e-?form)\b/i.test(text);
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
