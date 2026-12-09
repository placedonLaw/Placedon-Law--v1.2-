/**
 * s.173 board meetings — count and spacing reviewer.
 *
 * Two regimes, same section, opposite operators:
 *   s.173(1) CEILING: not more than 120 days between consecutive meetings
 *   s.173(5) FLOOR:   not less than 90 days between the two meetings
 *
 * Quorum (s.174) is surfaced, never assumed.
 *
 * Ported from: checker/s173_slice.py (placedon-law-backend)
 */

const FIRST_MEETING_DAYS = 30;
const MIN_MEETINGS_PER_YEAR = 4;
const MAX_GAP_DAYS = 120;
const MIN_GAP_DAYS_RELAXED = 90;
const RELAXED_CLASSES = new Set(["one_person_company", "small_company", "dormant_company"]);

export const CEILING = "ceiling" as const;
export const FLOOR = "floor" as const;
export const COMPLIANT = "COMPLIANT" as const;
export const NOT_COMPLIANT = "NOT_COMPLIANT" as const;
export const INDETERMINATE = "INDETERMINATE" as const;
export type ReviewStatus = typeof COMPLIANT | typeof NOT_COMPLIANT | typeof INDETERMINATE;

export interface Finding {
  readonly rule: string;
  readonly direction: typeof CEILING | typeof FLOOR | null;
  readonly limit: number | null;
  readonly observed: string;
  readonly satisfied: boolean | null;
  readonly citation: string;
  readonly note?: string;
}

export interface BoardMeetingReview {
  readonly companyClass: string;
  readonly calendarYear: number;
  readonly meetings: readonly string[];
  readonly regime: string;
  readonly findings: Finding[];
  readonly openQuestions: string[];
  readonly missingFacts: string[];
  readonly status: ReviewStatus;
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function d(iso: string): Date { return new Date(iso + "T00:00:00"); }
function iso(dt: Date): string { return dt.toISOString().slice(0, 10); }

function halves(year: number): [[Date, Date], [Date, Date]] {
  return [
    [new Date(year, 0, 1), new Date(year, 5, 30)],
    [new Date(year, 6, 1), new Date(year, 11, 31)],
  ];
}

export interface ReviewInput {
  companyClass: string;
  calendarYear: number;
  meetings: readonly string[];
  incorporationDate?: string | null;
  singleDirectorOpc?: boolean;
  totalBoardStrength?: number | null;
}

export function review(input: ReviewInput): BoardMeetingReview {
  const { companyClass, calendarYear, singleDirectorOpc, totalBoardStrength, incorporationDate } = input;
  const allDates = [...input.meetings].sort();
  const ms = allDates.filter((s) => d(s).getFullYear() === calendarYear);
  const outside = allDates.filter((s) => d(s).getFullYear() !== calendarYear);
  const relaxed = RELAXED_CLASSES.has(companyClass);
  const regime = relaxed
    ? "s.173(5) relaxed — OPC, small or dormant company"
    : "s.173(1) standard";

  const findings: Finding[] = [];
  const openQuestions: string[] = [];
  const missingFacts: string[] = [];

  if (outside.length) {
    openQuestions.push(
      `${outside.length} supplied meeting date(s) fall outside ${calendarYear} ` +
      `(${outside.slice(0, 4).join(", ")}${outside.length > 4 ? "…" : ""}) ` +
      `and were not counted toward this year's minimum; they are still used for the interval between consecutive meetings`,
    );
  }

  if (singleDirectorOpc) {
    if (companyClass !== "one_person_company") {
      missingFacts.push(
        "single_director_opc was asserted for a company that is not an OPC; " +
        "the s.173(5) proviso reaches only a One Person Company",
      );
    } else {
      findings.push({
        rule: "s.173 and s.174 do not apply", direction: null, limit: null,
        observed: "One Person Company with one director", satisfied: true,
        citation: "s.173(5) proviso",
        note: "a resolution entered and signed in the minutes book under s.118 is " +
              "deemed a Board meeting (s.122(4)); nothing here is computed",
      });
      openQuestions.push(
        "whether the company had only one director throughout the year is a " +
        "fact this workflow takes as given, not one it verifies",
      );
      return { companyClass, calendarYear, meetings: ms, regime, findings, openQuestions, missingFacts, status: COMPLIANT };
    }
  }

  if (incorporationDate && d(incorporationDate).getFullYear() === calendarYear) {
    const first = ms.length ? ms[0] : null;
    const due = new Date(d(incorporationDate));
    due.setDate(due.getDate() + FIRST_MEETING_DAYS);
    findings.push({
      rule: "first Board meeting after incorporation", direction: CEILING, limit: FIRST_MEETING_DAYS,
      observed: `${first ?? "no meeting recorded"} (due ${iso(due)})`,
      satisfied: first != null && d(first) <= due,
      citation: "s.173(1)",
    });
  }

  if (relaxed) {
    const [[h1s, h1e], [h2s, h2e]] = halves(calendarYear);
    const inH1 = ms.filter((s) => { const dt = d(s); return dt >= h1s && dt <= h1e; });
    const inH2 = ms.filter((s) => { const dt = d(s); return dt >= h2s && dt <= h2e; });
    findings.push({
      rule: "one meeting in each half of the calendar year", direction: FLOOR, limit: 1,
      observed: `H1: ${inH1.length}, H2: ${inH2.length}`,
      satisfied: inH1.length > 0 && inH2.length > 0, citation: "s.173(5)",
    });
    if (inH1.length && inH2.length) {
      const gap = daysBetween(d(inH1[inH1.length - 1]), d(inH2[0]));
      findings.push({
        rule: "gap between the two meetings", direction: FLOOR, limit: MIN_GAP_DAYS_RELAXED,
        observed: `${gap} days`, satisfied: gap >= MIN_GAP_DAYS_RELAXED, citation: "s.173(5)",
        note: "this is a MINIMUM. The gap must be not less than ninety days; a shorter gap fails, a longer one does not",
      });
    } else {
      findings.push({
        rule: "gap between the two meetings", direction: FLOOR, limit: MIN_GAP_DAYS_RELAXED,
        observed: "cannot be computed — a meeting is missing from one half",
        satisfied: null, citation: "s.173(5)",
      });
    }
  } else {
    findings.push({
      rule: "minimum number of Board meetings in the year", direction: FLOOR,
      limit: MIN_MEETINGS_PER_YEAR, observed: `${ms.length} recorded`,
      satisfied: ms.length >= MIN_MEETINGS_PER_YEAR, citation: "s.173(1)",
    });
    if (ms.length >= 2) {
      const gaps = ms.slice(1).map((s, i) => daysBetween(d(ms[i]), d(s)));
      const worst = Math.max(...gaps);
      findings.push({
        rule: "gap between two consecutive meetings", direction: CEILING, limit: MAX_GAP_DAYS,
        observed: `longest gap ${worst} days`, satisfied: worst <= MAX_GAP_DAYS, citation: "s.173(1)",
        note: "this is a MAXIMUM, the inverse of the s.173(5) floor. The two must not be compared with the same operator",
      });
    } else {
      findings.push({
        rule: "gap between two consecutive meetings", direction: CEILING, limit: MAX_GAP_DAYS,
        observed: "fewer than two meetings recorded", satisfied: null, citation: "s.173(1)",
      });
    }
  }

  openQuestions.push(
    "whether each meeting was quorate is governed by s.174 — one-third of " +
    "total strength or two directors, whichever is higher — and is NOT " +
    "computed here. A meeting that satisfies s.173 on count and gap may " +
    "still have been inquorate.",
  );
  if (totalBoardStrength == null) {
    missingFacts.push(
      "total board strength, without which s.174 quorum cannot be assessed even in principle",
    );
  }

  let status: ReviewStatus;
  if (findings.some((f) => f.satisfied === false)) {
    status = NOT_COMPLIANT;
  } else if (findings.some((f) => f.satisfied === null) || missingFacts.length) {
    status = INDETERMINATE;
  } else {
    status = INDETERMINATE;
    openQuestions.push(
      "count and gap are satisfied; the status stays INDETERMINATE because quorum has not been established",
    );
  }

  return { companyClass, calendarYear, meetings: ms, regime, findings, openQuestions, missingFacts, status };
}

export function renderReview(r: BoardMeetingReview): string {
  const L = [
    "=".repeat(72),
    "EVIDENCE CARD — s.173  Meetings of Board",
    "=".repeat(72),
    `  company class   : ${r.companyClass}`,
    `  calendar year   : ${r.calendarYear}`,
    `  regime          : ${r.regime}`,
    `  meetings held   : ${r.meetings.join(", ") || "(none recorded)"}`,
    "", "  FINDINGS",
  ];
  for (const f of r.findings) {
    const mark = f.satisfied ? "ok " : (f.satisfied === false ? "XX " : "?? ");
    const dir = f.direction ? ` [${f.direction}]` : "";
    L.push(`    ${mark}${f.rule}${dir}`);
    L.push(`       limit    : ${f.limit ?? "-"}`);
    L.push(`       observed : ${f.observed}`);
    L.push(`       citation : ${f.citation}`);
    if (f.note) L.push(`       note     : ${f.note}`);
  }
  if (r.missingFacts.length) {
    L.push("", "  MISSING FACTS");
    for (const m of r.missingFacts) L.push(`    - ${m}`);
  }
  L.push("", "  OPEN — not decided by this workflow");
  for (const q of r.openQuestions) L.push(`    - ${q}`);
  L.push("", `  STATUS          : ${r.status}`, "  REVIEW          : PENDING", "");
  if (r.status !== COMPLIANT) {
    L.push(
      "  This card does not certify compliance. Where a finding is",
      "  unsatisfied or undetermined, the position must be established",
      "  by a reviewer.", "",
    );
  }
  return L.join("\n");
}
