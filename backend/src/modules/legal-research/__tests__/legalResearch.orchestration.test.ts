import { describe, expect, it } from "vitest";
import { buildLegalOrchestrationPlan, buildDeepResearchQueries, classifyLegalTask, requiresHistoricalLawSnapshot } from "../legalResearch.orchestration";

describe("Placedon legal orchestration harness", () => {
  it("builds a bounded, deterministic multi-query plan for deep research", () => {
    const queries = buildDeepResearchQueries("What does section 135 of the Companies Act, 2013 cover?");
    expect(queries).toHaveLength(3);
    expect(queries[0]).toMatchObject({ id: "core_question", query: "What does section 135 of the Companies Act, 2013 cover?" });
    expect(queries.map(({ id }) => id)).toEqual([
      "core_question", "scope_and_definitions", "requirements_and_exceptions",
    ]);
    expect(queries[1]?.query).toContain("scope definitions applicability");
    expect(queries[2]?.query).toContain("requirements conditions exceptions");
    expect(buildDeepResearchQueries("  ")).toEqual([]);
  });

  it("keeps Ask to a single primary search while recording mode in the plan", () => {
    const ask = buildLegalOrchestrationPlan("held_law", "ASK", "What does section 135 cover?");
    const deep = buildLegalOrchestrationPlan("held_law", "DEEP_RESEARCH", "What does section 135 cover?");
    expect(ask.mode).toBe("ASK");
    expect(ask.researchQueries).toEqual([]);
    expect(deep.mode).toBe("DEEP_RESEARCH");
    expect(deep.researchQueries).toHaveLength(3);
    expect(deep.modelMayRun).toBe(false);
  });

  it.each([
    ["What does section 173 of the Companies Act say?", "held_law"],
    ["What does company act 2013 section 135 say?", "held_law"],
    ["What does companys act 2013 say?", "held_law"],
    ["Find NCLAT judgments on oppression and mismanagement", "case_discovery"],
    ["What is the current case status and next hearing?", "live_docket"],
    ["Review this contract and identify risky clauses", "document_review"],
    ["Review this agreement for missing protections", "document_review"],
    ["Draft a board resolution", "drafting"],
    ["Find recent public web reporting about this company", "public_research"],
  ] as const)("routes a clear request to %s", (question, task) => {
    expect(classifyLegalTask({ question })).toEqual({
      status: "CLASSIFIED", task, method: "RULE_BASED",
    });
  });

  it("honors an explicit task and asks when rule-based intent is ambiguous", () => {
    expect(classifyLegalTask({ question: "", selectedTask: "held_law" })).toEqual({
      status: "CLASSIFIED", task: "held_law", method: "USER_SELECTED",
    });
    expect(classifyLegalTask({ question: "Help me with this matter" })).toEqual({
      status: "NEEDS_CLARIFICATION", candidates: [],
    });
  });

  it.each([
    "What did the Companies Act require as of 1 April 2020?",
    "What law was in force on 2020-04-01?",
    "What law applied as of 2020?",
    "Show the applicable statute on 01/04/2020",
    "What law stood on 1 April 2020?",
  ])("identifies a historical law request without treating Act-year references as dates: %s", (question) => {
    expect(requiresHistoricalLawSnapshot(question)).toBe(true);
  });

  it("routes an undated-Act-name historical law question to the held-law guard", () => {
    expect(classifyLegalTask({ question: "What law was in force on 2020-04-01?" })).toEqual({
      status: "CLASSIFIED", task: "held_law", method: "RULE_BASED",
    });
  });

  it("does not mistake the Act year for a historical effective date", () => {
    expect(requiresHistoricalLawSnapshot("What does the Companies Act, 2013 say?")).toBe(false);
  });

  it.each([
    "held_law", "case_discovery", "live_docket", "document_review", "drafting", "public_research",
  ] as const)("keeps %s generation behind evidence and lawyer review", (task) => {
    const plan = buildLegalOrchestrationPlan(task);
    const stepIds = new Set(plan.steps.map((step) => step.id));
    const generationSteps = plan.steps.filter((step) => step.permission === "MODEL_AFTER_EVIDENCE");
    const reviewStep = plan.steps.find((step) => step.kind === "HUMAN_REVIEW");

    expect(plan.requiresHumanReview).toBe(true);
    expect(plan.modelMayRun).toBe(false);
    expect(plan.steps[0]).toMatchObject({ kind: "AUTHORIZE", dependsOn: [] });
    expect(generationSteps.length).toBeGreaterThan(0);
    expect(reviewStep).toBeDefined();
    for (const step of plan.steps) {
      expect(step.dependsOn.every((dependency) => stepIds.has(dependency))).toBe(true);
    }
    for (const step of generationSteps) {
      expect(step.dependsOn.length).toBeGreaterThan(0);
      expect(plan.steps.find((candidate) => candidate.id === step.dependsOn[0])?.kind)
        .toMatch(/RETRIEVE|VERIFY|COMPARE|EXTRACT/);
    }
  });

  it("requires explicit public consent before public retrieval", () => {
    const plan = buildLegalOrchestrationPlan("public_research");
    const retrieval = plan.steps.find((step) => step.id === "retrieve_public_sources");
    expect(retrieval?.dependsOn).toEqual(["require_public_consent"]);
  });

  it("uses official docket retrieval for live status", () => {
    const plan = buildLegalOrchestrationPlan("live_docket");
    expect(plan.steps.map((step) => step.id)).toContain("retrieve_official_docket");
    expect(plan.steps.map((step) => step.id)).not.toContain("retrieve_public_sources");
  });
});
