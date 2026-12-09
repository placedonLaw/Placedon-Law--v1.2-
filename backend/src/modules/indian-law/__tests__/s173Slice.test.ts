import { describe, it, expect } from "vitest";
import {
  review, renderReview,
  CEILING, FLOOR, COMPLIANT, NOT_COMPLIANT, INDETERMINATE,
} from "../s173Slice.js";

describe("s173Slice", () => {
  // THE trap: 90 days is a floor. Meetings 30 days apart must FAIL.
  it("fails meetings 30 days apart under the relaxed regime (floor)", () => {
    const r = review({
      companyClass: "small_company", calendarYear: 2025,
      meetings: ["2025-06-20", "2025-07-20"], totalBoardStrength: 4,
    });
    const gap = r.findings.find((f) => f.rule.includes("gap"))!;
    expect(gap.direction).toBe(FLOOR);
    expect(gap.satisfied).toBe(false);
    expect(r.status).toBe(NOT_COMPLIANT);
  });

  it("passes meetings 184 days apart under the relaxed regime", () => {
    const r = review({
      companyClass: "small_company", calendarYear: 2025,
      meetings: ["2025-03-10", "2025-09-10"], totalBoardStrength: 4,
    });
    const gap = r.findings.find((f) => f.rule.includes("gap"))!;
    expect(gap.satisfied).toBe(true);
  });

  it("standard regime: short gaps satisfy the ceiling", () => {
    const r = review({
      companyClass: "private_company", calendarYear: 2025,
      meetings: ["2025-01-05", "2025-02-05", "2025-03-05", "2025-04-05"],
      totalBoardStrength: 5,
    });
    const gap = r.findings.find((f) => f.rule.includes("consecutive"))!;
    expect(gap.direction).toBe(CEILING);
    expect(gap.satisfied).toBe(true);
  });

  it("standard regime: a gap over 120 days fails the ceiling", () => {
    const r = review({
      companyClass: "private_company", calendarYear: 2025,
      meetings: ["2025-01-05", "2025-06-30", "2025-08-01", "2025-12-01"],
      totalBoardStrength: 5,
    });
    const gap = r.findings.find((f) => f.rule.includes("consecutive"))!;
    expect(gap.satisfied).toBe(false);
  });

  it("the two gap rules carry opposite directions", () => {
    const relaxed = review({
      companyClass: "small_company", calendarYear: 2025,
      meetings: ["2025-06-20", "2025-07-20"], totalBoardStrength: 4,
    });
    const std = review({
      companyClass: "private_company", calendarYear: 2025,
      meetings: ["2025-01-05", "2025-02-05", "2025-03-05", "2025-04-05"],
      totalBoardStrength: 5,
    });
    const rGap = relaxed.findings.find((f) => f.rule.includes("gap"))!;
    const sGap = std.findings.find((f) => f.rule.includes("consecutive"))!;
    expect(rGap.direction).not.toBe(sGap.direction);
  });

  it("fewer than four meetings fails the count floor", () => {
    const r = review({
      companyClass: "private_company", calendarYear: 2025,
      meetings: ["2025-01-05", "2025-04-05"], totalBoardStrength: 5,
    });
    const cnt = r.findings.find((f) => f.rule.includes("minimum number"))!;
    expect(cnt.satisfied).toBe(false);
    expect(cnt.direction).toBe(FLOOR);
  });

  it("both meetings in H1 fails the half-year rule", () => {
    const r = review({
      companyClass: "dormant_company", calendarYear: 2025,
      meetings: ["2025-02-01", "2025-05-01"], totalBoardStrength: 3,
    });
    const hf = r.findings.find((f) => f.rule.includes("half"))!;
    expect(hf.satisfied).toBe(false);
  });

  it("every card surfaces the s.174 quorum dependency", () => {
    for (const cls of ["small_company", "private_company", "dormant_company"]) {
      const r = review({
        companyClass: cls, calendarYear: 2025,
        meetings: ["2025-03-10", "2025-09-10"], totalBoardStrength: 4,
      });
      expect(r.openQuestions.some((q) => q.includes("s.174"))).toBe(true);
    }
  });

  it("passing count and gap is still INDETERMINATE without quorum", () => {
    const r = review({
      companyClass: "small_company", calendarYear: 2025,
      meetings: ["2025-03-10", "2025-09-10"], totalBoardStrength: 4,
    });
    expect(r.status).toBe(INDETERMINATE);
    expect(r.openQuestions.some((q) => q.includes("quorum has not been established"))).toBe(true);
  });

  it("missing board strength is recorded as a missing fact", () => {
    const r = review({
      companyClass: "small_company", calendarYear: 2025,
      meetings: ["2025-03-10", "2025-09-10"],
    });
    expect(r.missingFacts.some((m) => m.includes("total board strength"))).toBe(true);
  });

  it("single-director OPC is outside s.173 entirely", () => {
    const r = review({
      companyClass: "one_person_company", calendarYear: 2025,
      meetings: [], singleDirectorOpc: true,
    });
    expect(r.status).toBe(COMPLIANT);
    expect(r.findings.some((f) => f.rule.includes("s.174"))).toBe(true);
  });

  it("the proviso is refused for a company that is not an OPC", () => {
    const r = review({
      companyClass: "private_company", calendarYear: 2025,
      meetings: [], singleDirectorOpc: true,
    });
    expect(r.missingFacts.some((m) => m.includes("reaches only a One Person Company"))).toBe(true);
  });

  it("first-meeting rule fires in the year of incorporation", () => {
    const r = review({
      companyClass: "private_company", calendarYear: 2025,
      meetings: ["2025-03-01"], incorporationDate: "2025-01-01",
      totalBoardStrength: 3,
    });
    const fm = r.findings.find((f) => f.rule.includes("first Board meeting"))!;
    expect(fm.satisfied).toBe(false);
  });

  it("renders the card with direction and disclaimer", () => {
    const r = review({
      companyClass: "small_company", calendarYear: 2025,
      meetings: ["2025-06-20", "2025-07-20"], totalBoardStrength: 4,
    });
    const text = renderReview(r);
    expect(text).toContain("s.174");
    expect(text).toContain("not certify compliance");
    expect(text).toContain("[floor]");
  });

  it("filters meetings outside the calendar year from the count", () => {
    const r = review({
      companyClass: "private_company", calendarYear: 2025,
      meetings: ["2024-12-15", "2025-01-05", "2025-04-05"],
      totalBoardStrength: 5,
    });
    expect(r.meetings.length).toBe(2);
    expect(r.openQuestions.some((q) => q.includes("fall outside"))).toBe(true);
  });
});
