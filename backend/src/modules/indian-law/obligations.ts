/**
 * The obligation register — rows generated from a company, not from documents.
 *
 * In tabular contract review a row is A DOCUMENT YOU HAVE.
 * In a compliance matrix a row is AN OBLIGATION THE LAW IMPOSES.
 *
 * The most valuable rows are the ones with NO document behind them.
 *
 * Five row states, deliberately not three:
 *   APPLIES_SATISFIED       duty attaches and evidence shows it met
 *   APPLIES_NOT_SATISFIED   duty attaches and evidence shows it unmet
 *   APPLIES_UNDETERMINED    duty attaches; cannot say whether met
 *   DOES_NOT_APPLY          duty does not attach to this company
 *   CANNOT_DETERMINE        cannot say whether the duty even attaches
 *
 * Ported from: checker/obligations.py (placedon-law-backend)
 */

import type { CompanyProfile, Figure } from "./companyProfile.js";
export type { CompanyProfile, Figure };
import { Money } from "./companyProfile.js";
import { review as reviewBoard, NOT_COMPLIANT } from "./s173Slice.js";
import type { EntityGraph } from "./entityGraph.js";
import { assess as assessS180, WITHIN_LIMIT, EXEMPT as S180_EXEMPT } from "./s180.js";
import { assess as assessS184, INTERESTED, NOT_INTERESTED } from "./s184.js";
import { assess as assessS185, PROHIBITED, CONDITIONAL, NOT_CAUGHT, EXEMPT as S185_EXEMPT } from "./s185.js";
import { assess as assessS186, WITHIN_CEILING, EXEMPT as S186_EXEMPT } from "./s186.js";
import { assess as assessS188, BOARD_ONLY, NEEDS_MEMBERS, EXEMPT as S188_EXEMPT, type Category as RptCategory } from "./s188.js";

// ── Applicability result (from applicability.py) ────────────────────────────
export const APPLIES = "APPLIES" as const;
export const DOES_NOT_APPLY_RESULT = "DOES_NOT_APPLY" as const;
export const INSUFFICIENT_DATA = "INSUFFICIENT_DATA" as const;
export type ApplicabilityResult =
  | typeof APPLIES
  | typeof DOES_NOT_APPLY_RESULT
  | typeof INSUFFICIENT_DATA;

// ── Row states ──────────────────────────────────────────────────────────────
export const APPLIES_SATISFIED = "APPLIES_SATISFIED" as const;
export const APPLIES_NOT_SATISFIED = "APPLIES_NOT_SATISFIED" as const;
export const APPLIES_UNDETERMINED = "APPLIES_UNDETERMINED" as const;
export const DOES_NOT_APPLY = "DOES_NOT_APPLY" as const;
export const CANNOT_DETERMINE = "CANNOT_DETERMINE" as const;
export const IN_PROGRESS = "IN_PROGRESS" as const;

export type RowState =
  | typeof APPLIES_SATISFIED
  | typeof APPLIES_NOT_SATISFIED
  | typeof APPLIES_UNDETERMINED
  | typeof DOES_NOT_APPLY
  | typeof CANNOT_DETERMINE;

export const ROW_STATES: readonly RowState[] = [
  APPLIES_SATISFIED, APPLIES_NOT_SATISFIED, APPLIES_UNDETERMINED,
  DOES_NOT_APPLY, CANNOT_DETERMINE,
];

const NEEDS_ATTENTION: readonly RowState[] = [
  APPLIES_NOT_SATISFIED, APPLIES_UNDETERMINED, CANNOT_DETERMINE,
];

// ── Evidence ────────────────────────────────────────────────────────────────
export interface Evidence {
  readonly agmDates?: readonly string[] | null;
  readonly financialYearEnd?: string | null;
  readonly boardMeetings?: readonly string[] | null;
  readonly calendarYear?: number | null;
  readonly totalBoardStrength?: number | null;
  readonly specialResolutionForExcessDirectors?: boolean | null;
  readonly firstFinancialYearEnd?: string | null;
  readonly aoc4FiledOn?: string | null;
  readonly annualReturnFiledOn?: string | null;
  readonly residentDirectorDays?: number | null;
  readonly residencyFinancialYear?: string | null;
  readonly incorporatedThisFinancialYear?: boolean | null;
  readonly readOn?: string | null;
  // expansion batch 2
  readonly annualReturnFiledFys?: readonly string[] | null;
  readonly firstAuditorAppointedOn?: string | null;
  readonly specialResolutionsS117?: readonly [string, string | null][] | null;
  readonly financialsSentOn?: string | null;
  readonly chargesS77?: readonly [string, string | null][] | null;
  readonly registeredOfficeFrom?: string | null;
  // ── transaction evidence (s.180/184/185/186/188) ──────────────────
  readonly entityGraph?: EntityGraph | null;
  // s.180
  readonly proposedBorrowingAmount?: Money | null;
  readonly isTempBankerLoan?: boolean | null;
  // s.186
  readonly proposedInvestmentAmount?: Money | null;
  readonly isWosJvHolding?: boolean | null;
  // s.188
  readonly rptCategory?: RptCategory | null;
  readonly rptAggregateAmount?: Money | null;
  readonly isRptOrdinaryCourseArmLength?: boolean | null;
  readonly isRptWosConsolidated?: boolean | null;
  // s.185
  readonly loanRecipient?: string | null;
  readonly isLoanWos?: boolean | null;
  readonly isOrdinaryBusinessLender?: boolean | null;
  // s.184
  readonly interestedDirector?: string | null;
  readonly contractCounterparty?: string | null;
  readonly s184DisclosureMade?: boolean | null;
  readonly s184DirectorAbstained?: boolean | null;
}

type AppliesWhen = (p: CompanyProfile) => [ApplicabilityResult, string];
type Decider = (p: CompanyProfile, ev: Evidence) => [boolean | string | null, string];

export interface Obligation {
  readonly obligationId: string;
  readonly duty: string;
  readonly provision: string;
  readonly appliesWhen: AppliesWhen;
  readonly evidenceNeeded?: readonly string[];
  readonly note?: string;
  readonly decidedBy?: Decider | null;
  readonly limbsNotDecided?: readonly string[];
}

export interface Row {
  readonly obligationId: string;
  readonly duty: string;
  readonly provision: string;
  readonly state: RowState;
  readonly basis: string;
  readonly missingFacts: readonly string[];
  readonly blockedBy: string;
  readonly evidence: readonly string[];
  readonly period: string;
  readonly needsAttention: boolean;
}

function mkRow(
  o: Pick<Obligation, "obligationId" | "duty" | "provision">,
  state: RowState, basis: string,
  opts?: { missingFacts?: readonly string[]; blockedBy?: string; evidence?: readonly string[]; period?: string },
): Row {
  return {
    obligationId: o.obligationId, duty: o.duty, provision: o.provision,
    state, basis,
    missingFacts: opts?.missingFacts ?? [],
    blockedBy: opts?.blockedBy ?? "",
    evidence: opts?.evidence ?? [],
    period: opts?.period ?? "",
    needsAttention: (NEEDS_ATTENTION as readonly string[]).includes(state),
  };
}

// ── Date helpers ────────────────────────────────────────────────────────────
function d(iso: string): Date { return new Date(iso + "T00:00:00"); }
function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}
function addMonths(dt: Date, months: number): Date {
  const r = new Date(dt);
  r.setMonth(r.getMonth() + months);
  if (r.getDate() < dt.getDate()) r.setDate(0);
  return r;
}
function addDays(dt: Date, days: number): Date {
  const r = new Date(dt); r.setDate(r.getDate() + days); return r;
}
function isoDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

const FY_RE = /^\s*(\d{4})\s*[-–—/]\s*(\d{2}|\d{4})\s*$/;
function fyEnd(fy: string | null | undefined): Date | null {
  if (!fy) return null;
  const m = FY_RE.exec(fy);
  if (!m) return null;
  const first = parseInt(m[1], 10);
  const second = parseInt(m[2], 10);
  const nxt = first + 1;
  if ((m[2].length === 2 ? second !== nxt % 100 : second !== nxt) || first < 1900) return null;
  return new Date(nxt, 2, 31); // March 31
}

// ── Applicability functions ─────────────────────────────────────────────────
function everyCompany(_p: CompanyProfile): [ApplicabilityResult, string] {
  return [APPLIES, "applies to every company registered under the Act"];
}

function agmApplies(p: CompanyProfile): [ApplicabilityResult, string] {
  if (p.companyClass === "opc") return [DOES_NOT_APPLY_RESULT, "s.96(1) excludes a One Person Company"];
  return [APPLIES, "s.96(1) reaches every company other than an OPC"];
}

function notOpcSingleDirector(p: CompanyProfile): [ApplicabilityResult, string] {
  if (p.companyClass !== "opc") return [APPLIES, "not a one-person company, so s.173 applies in full"];
  if (p.directorCount == null) return [INSUFFICIENT_DATA,
    "a one-person company with only one director is outside s.173; the director count is not on the profile"];
  if (p.directorCount === 1) return [DOES_NOT_APPLY_RESULT, "one-person company with a single director"];
  return [APPLIES, "one-person company with more than one director"];
}

function auditCommittee(p: CompanyProfile): [ApplicabilityResult, string] {
  if (p.companyClass === "public" && p.isListed === true)
    return [APPLIES, "a listed public company must constitute an Audit Committee (s.177(1))"];
  if (p.isListed == null && p.companyClass === "public")
    return [INSUFFICIENT_DATA,
      "a public company whose listing status is unknown: a listed public company must have an Audit Committee (s.177(1)); the prescribed class for others is Rule 6, not yet reviewed (S-177-RULES)"];
  return [INSUFFICIENT_DATA,
    "not a listed public company: whether an Audit Committee is required turns on the prescribed class under Rule 6 of the Companies (Meetings of Board and its Powers) Rules, 2014, held but not reviewed (S-177-RULES)"];
}

function kmpApplies(_p: CompanyProfile): [ApplicabilityResult, string] {
  return [INSUFFICIENT_DATA,
    "the whole-time KMP requirement applies to a prescribed class of companies; that class is set by the Companies (Appointment and Remuneration of Managerial Personnel) Rules, 2014, not held or reviewed (S-203-RULES)"];
}

// ponytail: small_company needs prescribed_thresholds (unported), stub with INSUFFICIENT_DATA
function smallCompany(p: CompanyProfile): [ApplicabilityResult, string] {
  if (p.companyClass === "public") return [DOES_NOT_APPLY_RESULT, "a public company is not a small company under s.2(85)"];
  return [INSUFFICIENT_DATA,
    "small-company status under s.2(85) depends on prescribed thresholds from delegated rules not yet ported (S-003)"];
}

const CSR_TESTS: [string, Money][] = [
  ["netWorth", Money.crore(500)],
  ["turnover", Money.crore(1000)],
  ["netProfit", Money.crore(5)],
];

function csrApplies(p: CompanyProfile): [ApplicabilityResult, string] {
  const met: string[] = [];
  const unknown: string[] = [];
  for (const [fieldName, limit] of CSR_TESTS) {
    const fig = (p as unknown as Record<string, unknown>)[fieldName] as Figure | null | undefined;
    if (fig == null) { unknown.push(fieldName); continue; }
    if (fig.amount.rupees >= limit.rupees)
      met.push(`${fieldName.replace(/([A-Z])/g, " $1").toLowerCase()} ${fig.amount} reaches ${limit}`);
  }
  if (met.length) return [APPLIES, met.join("; ")];
  if (unknown.length)
    return [INSUFFICIENT_DATA,
      `no known figure reaches its s.135(1) threshold, but ${unknown.join(", ")} ${unknown.length === 1 ? "is" : "are"} unknown -- any one could cross, so applicability cannot be ruled out`];
  return [DOES_NOT_APPLY_RESULT,
    "net worth, turnover and net profit are all below the s.135(1) thresholds of Rs 500 crore, Rs 1000 crore and Rs 5 crore"];
}

// ── Deciders ────────────────────────────────────────────────────────────────

function decideAgm(_p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.agmDates == null) return [null, "no AGM dates were supplied"];
  const ds = [...ev.agmDates].sort().map(d);
  if (!ds.length) {
    const due = ev.firstFinancialYearEnd ? addMonths(d(ev.firstFinancialYearEnd), 9)
      : ev.financialYearEnd ? addMonths(d(ev.financialYearEnd), 6) : null;
    if (due && ev.readOn && d(ev.readOn) <= due)
      return [IN_PROGRESS, `no annual general meeting yet, and s.96(1) allows until ${isoDate(due)}; on ${ev.readOn} that is not a breach`];
    return [false, "no annual general meeting was held"];
  }
  const years = new Set(ds.map(dt => dt.getFullYear()));
  const minY = Math.min(...years), maxY = Math.max(...years);
  const missed: number[] = [];
  for (let y = minY; y <= maxY; y++) if (!years.has(y)) missed.push(y);
  if (missed.length)
    return [false, `no annual general meeting was held in ${missed.join(", ")}; s.96(1) requires one in each year`];

  const fy = ev.financialYearEnd ? d(ev.financialYearEnd) : null;
  const firstEnd = ev.firstFinancialYearEnd ? d(ev.firstFinancialYearEnd) : null;
  const latest = ds[ds.length - 1];
  const isFirst = ds.length === 1 && firstEnd !== null;
  const undecided: string[] = [];

  if (isFirst) {
    const limit = addMonths(firstEnd!, 9);
    if (latest > limit)
      return [false, `the first annual general meeting was held on ${isoDate(latest)}, past the nine-month limit of ${isoDate(limit)} from the close of the first financial year`];
  } else if (fy) {
    const limit = addMonths(fy, 6);
    if (latest > limit)
      return [false, `the annual general meeting was held on ${isoDate(latest)}, past the six-month limit of ${isoDate(limit)} from the close of the financial year`];
  } else {
    undecided.push("the six-month deadline, which runs from the close of the financial year and was not supplied");
  }

  if (ds.length < 2) {
    const note = "only one AGM date is on record; the fifteen-month gap needs the previous one as well";
    return [null, undecided.length ? `${note}; also ${undecided.join("; ")}` : note];
  }
  const prev = ds[ds.length - 2];
  const gap = daysBetween(prev, latest);
  const limit15 = addMonths(prev, 15);
  if (latest <= limit15) {
    const passed = `gap of ${gap} days from ${isoDate(prev)} to ${isoDate(latest)}, within the fifteen-month limit of ${isoDate(limit15)}`;
    return undecided.length ? [null, `${passed}; but ${undecided.join("; ")}`] : [true, passed];
  }
  return [false, `gap of ${gap} days from ${isoDate(prev)} to ${isoDate(latest)} exceeds the fifteen-month limit of ${isoDate(limit15)}`];
}

const MIN_DIRECTORS: Record<string, number> = { public: 3, private: 2, opc: 1 };
const MAX_DIRECTORS = 15;

function decideBoardSize(p: CompanyProfile, ev: Evidence): [boolean | null, string] {
  const n = p.directorCount;
  if (n == null) return [null, "the number of directors is not on the profile"];
  const floor = MIN_DIRECTORS[p.companyClass];
  if (floor == null) return [null, `no statutory minimum is registered for '${p.companyClass}'`];
  if (n < floor)
    return [false, `${n} director${n !== 1 ? "s" : ""} against the s.149(1)(a) minimum of ${floor} for a ${p.companyClass} company`];
  if (n > MAX_DIRECTORS) {
    const sr = ev.specialResolutionForExcessDirectors;
    if (sr === true) return [true, `${n} directors, above the s.149(1)(b) maximum of ${MAX_DIRECTORS}, permitted by the special resolution recorded (numbers limbs only)`];
    if (sr === false) return [false, `${n} directors exceeds the s.149(1)(b) maximum of ${MAX_DIRECTORS} and no special resolution was passed`];
    return [null, `${n} directors is above the s.149(1)(b) maximum of ${MAX_DIRECTORS}, which the first proviso permits after a special resolution — we were not told whether one was passed`];
  }
  return [true, `${n} directors: at or above the minimum of ${floor} and not above the maximum of ${MAX_DIRECTORS} (numbers limbs only)`];
}

function decideResidentDirector(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  const days = ev.residentDirectorDays;
  if (days == null) return [null, "no director's days-in-India were supplied; s.149(3) needs at least one director present 182 days in the year"];
  if (ev.incorporatedThisFinancialYear === true)
    return [null, `the most-present director was in India ${days} days, but this company was incorporated during the financial year, so s.149(3)'s proviso applies the requirement PROPORTIONATELY -- a flat 182-day test would be wrong and the proportionate figure is not computed here`];
  if (days >= 182) return [true, `a director was resident in India ${days} days, at or above the 182-day minimum`];
  const fy = ev.residencyFinancialYear || p.latestFinancialYear;
  const end = fyEnd(fy);
  if (end && ev.readOn) {
    const remaining = daysBetween(d(ev.readOn), end);
    if (remaining > 0 && days + remaining < 182)
      return [false, `the most-present director was in India ${days} days, and only ${remaining} days of financial year ${fy} remain after ${ev.readOn} -- so the total CANNOT reach the 182 days s.149(3) requires, whatever happens next. The shortfall is already certain, not merely likely`];
    if (remaining > 0)
      return [IN_PROGRESS, `financial year ${fy} has not ended on ${ev.readOn} (it closes ${isoDate(end)}); ${days} days so far is not a shortfall of the 182 s.149(3) requires during the year, and ${remaining} days remain in which to reach it`];
  }
  return [false, `the most-present director was in India ${days} days, short of the 182-day minimum in s.149(3)`];
}

function decideAoc4(_p: CompanyProfile, ev: Evidence): [boolean | null, string] {
  if (!ev.agmDates?.length) return [null, "the thirty days run from the AGM, and no AGM date was given"];
  const agm = d([...ev.agmDates].sort().pop()!);
  const due = addDays(agm, 30);
  if (ev.aoc4FiledOn == null) return [null, `the filing was due by ${isoDate(due)} (thirty days from the AGM on ${isoDate(agm)}); we were not told whether it was filed`];
  const filed = d(ev.aoc4FiledOn);
  if (filed <= due) return [true, `filed ${ev.aoc4FiledOn}, within thirty days of the AGM on ${isoDate(agm)} (due ${isoDate(due)})`];
  const late = daysBetween(due, filed);
  return [false, `filed ${ev.aoc4FiledOn}, ${late} day${late !== 1 ? "s" : ""} after the thirty-day limit of ${isoDate(due)}`];
}

function decideAnnualReturn(_p: CompanyProfile, ev: Evidence): [boolean | null, string] {
  let due: Date; let basis: string;
  if (ev.agmDates?.length) {
    const agm = d([...ev.agmDates].sort().pop()!);
    due = addDays(agm, 60); basis = `sixty days from the AGM on ${isoDate(agm)}`;
  } else if (ev.agmDates !== undefined && ev.agmDates !== null && ev.financialYearEnd) {
    const should = addMonths(d(ev.financialYearEnd), 6);
    due = addDays(should, 60);
    basis = `no AGM was held, so s.92(4) runs sixty days from ${isoDate(should)}, the date it should have been held`;
  } else {
    return [null, "the sixty days run from the AGM, or from the date one should have been held; neither is established"];
  }
  if (ev.annualReturnFiledOn == null) return [null, `the annual return was due by ${isoDate(due)} (${basis}); we were not told whether it was filed`];
  const filed = d(ev.annualReturnFiledOn);
  if (filed <= due) return [true, `filed ${ev.annualReturnFiledOn}, within ${basis} (due ${isoDate(due)})`];
  const late = daysBetween(due, filed);
  return [false, `filed ${ev.annualReturnFiledOn}, ${late} day${late !== 1 ? "s" : ""} after the limit of ${isoDate(due)} (${basis})`];
}

function decideS164Disq(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.annualReturnFiledFys == null) return [null, "no information on which financial years have annual returns filed; s.164(2)(a) disqualifies directors after three continuous years of non-filing by the company"];
  const fy = p.latestFinancialYear;
  if (!fy) return [null, "the latest financial year is needed to identify the relevant 3-year window"];
  const end = fyEnd(fy);
  if (!end) return [null, `cannot parse financial year ${fy}`];
  const filed = new Set(ev.annualReturnFiledFys);
  const fys: string[] = [];
  const yr = end.getFullYear();
  for (let i = 4; i >= 0; i--) fys.push(`${yr - 1 - i}-${String((yr - i) % 100).padStart(2, "0")}`);
  let streak = 0, maxStreak = 0;
  for (const f of fys) { if (!filed.has(f)) { streak++; maxStreak = Math.max(maxStreak, streak); } else streak = 0; }
  if (maxStreak >= 3)
    return [false, `annual returns not filed for ${maxStreak} continuous financial years; s.164(2)(a) disqualifies every person from being appointed as a director of any company`];
  return [true, `no continuous period of three financial years without annual returns in the last five years (${fys.join(", ")})`];
}

function decideS139Auditor(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.firstAuditorAppointedOn == null) return [null, "no first-auditor appointment date supplied; s.139(6) requires the Board to appoint within thirty days of incorporation"];
  if (!p.incorporationDate) return [null, "incorporation date is needed to compute the s.139(6) deadline"];
  const due = addDays(d(p.incorporationDate), 30);
  const appointed = d(ev.firstAuditorAppointedOn);
  if (appointed <= due) return [true, `first auditor appointed ${ev.firstAuditorAppointedOn}, within thirty days of incorporation on ${p.incorporationDate} (due ${isoDate(due)})`];
  const late = daysBetween(due, appointed);
  return [false, `first auditor appointed ${ev.firstAuditorAppointedOn}, ${late} day${late !== 1 ? "s" : ""} after the thirty-day limit of ${isoDate(due)} from incorporation on ${p.incorporationDate}`];
}

function decideS117SpecialRes(_p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.specialResolutionsS117 == null) return [null, "no special resolutions supplied; s.117(1) requires filing within thirty days of passing"];
  if (!ev.specialResolutionsS117.length) return [true, "no special resolutions were passed (told)"];
  const late: string[] = [];
  for (const [passedOn, filedOn] of ev.specialResolutionsS117) {
    const due = addDays(d(passedOn), 30);
    if (filedOn == null) late.push(`passed ${passedOn}: not filed (due ${isoDate(due)})`);
    else if (d(filedOn) > due) { const days = daysBetween(due, d(filedOn)); late.push(`passed ${passedOn}: filed ${filedOn}, ${days} day${days !== 1 ? "s" : ""} late`); }
  }
  if (late.length) return [false, `${late.length} of ${ev.specialResolutionsS117.length} special resolution(s) not filed within thirty days; ${late[0]}`];
  return [true, `all ${ev.specialResolutionsS117.length} special resolution(s) filed within thirty days`];
}

function decideS136Circulate(_p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.financialsSentOn == null) return [null, "no date supplied for when financial statements were sent to members; s.136(1) requires not less than twenty-one days before the AGM"];
  if (!ev.agmDates?.length) return [null, "the AGM date is needed to compute the s.136(1) deadline; statements must be sent not less than twenty-one days before it"];
  const agm = d([...ev.agmDates].sort().pop()!);
  const gap = daysBetween(d(ev.financialsSentOn), agm);
  if (gap >= 21) return [true, `financial statements sent ${ev.financialsSentOn}, ${gap} days before the AGM on ${isoDate(agm)} (minimum twenty-one)`];
  return [false, `financial statements sent ${ev.financialsSentOn}, only ${gap} day${gap !== 1 ? "s" : ""} before the AGM on ${isoDate(agm)}; s.136(1) requires not less than twenty-one`];
}

function decideS77Charge(_p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.chargesS77 == null) return [null, "no charges supplied; s.77(1) requires registration within thirty days of creation"];
  if (!ev.chargesS77.length) return [true, "no charges were created (told)"];
  const late: string[] = [];
  for (const [createdOn, registeredOn] of ev.chargesS77) {
    const due = addDays(d(createdOn), 30);
    if (registeredOn == null) late.push(`created ${createdOn}: not registered (due ${isoDate(due)})`);
    else if (d(registeredOn) > due) { const days = daysBetween(due, d(registeredOn)); late.push(`created ${createdOn}: registered ${registeredOn}, ${days} day${days !== 1 ? "s" : ""} late`); }
  }
  if (late.length) return [false, `${late.length} of ${ev.chargesS77.length} charge(s) not registered within thirty days; ${late[0]}`];
  return [true, `all ${ev.chargesS77.length} charge(s) registered within thirty days`];
}

function decideS12RegOffice(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.registeredOfficeFrom == null) return [null, "no date supplied for when the registered office was established; s.12(3) requires one from the thirtieth day after incorporation"];
  if (!p.incorporationDate) return [null, "incorporation date is needed to compute the s.12(3) deadline"];
  const due = addDays(d(p.incorporationDate), 30);
  const est = d(ev.registeredOfficeFrom);
  if (est <= due) return [true, `registered office established ${ev.registeredOfficeFrom}, within thirty days of incorporation on ${p.incorporationDate} (due ${isoDate(due)})`];
  const late = daysBetween(due, est);
  return [false, `registered office established ${ev.registeredOfficeFrom}, ${late} day${late !== 1 ? "s" : ""} after the thirty-day deadline of ${isoDate(due)} from incorporation on ${p.incorporationDate}`];
}

function s173Class(p: CompanyProfile): string {
  if (p.companyClass === "opc") return "one_person_company";
  if (p.isDormant === true) return "dormant_company";
  // ponytail: small_company only when verified through s.2(85); cannot be inferred (S-003 blocked)
  return p.companyClass;
}

function decideBoard(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.boardMeetings == null) return [null, "no board meeting dates were supplied"];
  if (ev.calendarYear == null) return [null, "board meeting dates were supplied without the year they belong to"];
  const r = reviewBoard({
    companyClass: s173Class(p),
    calendarYear: ev.calendarYear,
    meetings: [...ev.boardMeetings],
    totalBoardStrength: ev.totalBoardStrength ?? undefined,
  });
  if (r.status === NOT_COMPLIANT) {
    const failed = r.findings.filter((f) => f.satisfied === false).map((f) => f.rule).join("; ");
    return [false, `s.173 review: ${failed}`];
  }
  // ponytail: s173Slice never returns COMPLIANT (quorum unestablished), so INDETERMINATE is the best case
  const summary = r.findings.map((f) => `${f.rule}: ${f.satisfied === true ? "ok" : f.satisfied === false ? "fail" : "?"}`).join("; ");
  return [null, `s.173 review: ${summary}. ${r.openQuestions[0] ?? ""}`];
}

// ── Transaction decider adapters ───────────────────────────────────────

function decideS180(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.proposedBorrowingAmount == null) return [null, "no proposed borrowing amount supplied"];
  const puc = p.paidUpCapital?.amount;
  const fr = p.freeReserves?.amount;
  const sp = p.securitiesPremium?.amount;
  if (!puc || !fr || !sp) return [null, "paid-up capital, free reserves and securities premium are all needed to compute the s.180(1)(c) limit"];
  const r = assessS180({ paidUpCapital: puc, freeReserves: fr, securitiesPremium: sp, proposedAmount: ev.proposedBorrowingAmount, isTempBankerLoan: ev.isTempBankerLoan ?? undefined });
  if (r.outcome === S180_EXEMPT) return [true, r.basis];
  if (r.outcome === WITHIN_LIMIT) return [true, r.basis];
  return [false, r.basis];
}

function decideS184(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (!ev.entityGraph) return [null, "no entity graph supplied; s.184 interest assessment requires the director–counterparty relationship graph"];
  if (!ev.interestedDirector || !ev.contractCounterparty) return [null, "both interestedDirector and contractCounterparty must be supplied to assess s.184 interest"];
  const company = p.cin ?? p.incorporationDate;
  const r = assessS184(ev.entityGraph, ev.interestedDirector, ev.contractCounterparty, company);
  if (r.result === INTERESTED) {
    // Interest found, but compliance requires disclosure AND abstention — neither is evidenced.
    // Returning null forces APPLIES_UNDETERMINED, never a premature breach or compliance conclusion.
    return [null, `${r.basis}. Compliance cannot be determined: ${r.missingEvidence.join("; ")}`];
  }
  if (r.result === NOT_INTERESTED) return [true, r.basis];
  return [null, r.basis];
}

function decideS185(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (!ev.entityGraph) return [null, "no entity graph supplied; s.185 loan assessment requires the director–recipient relationship graph"];
  if (!ev.loanRecipient) return [null, "loanRecipient must be supplied to assess s.185"];
  const cin = p.cin ?? p.incorporationDate;
  const r = assessS185(ev.entityGraph, { company: cin, recipient: ev.loanRecipient, isWos: ev.isLoanWos ?? undefined, isOrdinaryBusinessLender: ev.isOrdinaryBusinessLender ?? undefined });
  if (r.outcome === PROHIBITED) return [false, r.basis];
  if (r.outcome === CONDITIONAL) return [false, r.basis];
  if (r.outcome === S185_EXEMPT || r.outcome === NOT_CAUGHT) return [true, r.basis];
  return [null, r.basis];
}

function decideS186(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.proposedInvestmentAmount == null) return [null, "no proposed investment amount supplied"];
  const puc = p.paidUpCapital?.amount;
  const fr = p.freeReserves?.amount;
  const sp = p.securitiesPremium?.amount;
  if (!puc || !fr || !sp) return [null, "paid-up capital, free reserves and securities premium are all needed to compute the s.186(2) ceiling"];
  const r = assessS186({ paidUpCapital: puc, freeReserves: fr, securitiesPremium: sp, proposedAmount: ev.proposedInvestmentAmount, isWosJvHolding: ev.isWosJvHolding ?? undefined });
  if (r.outcome === S186_EXEMPT) return [true, r.basis];
  if (r.outcome === WITHIN_CEILING) return [true, r.basis];
  return [false, r.basis];
}

function decideS188(p: CompanyProfile, ev: Evidence): [boolean | string | null, string] {
  if (ev.rptCategory == null || ev.rptAggregateAmount == null) return [null, "rptCategory and rptAggregateAmount must be supplied to assess s.188 RPT approval"];
  const r = assessS188({
    category: ev.rptCategory,
    aggregateAmount: ev.rptAggregateAmount,
    turnover: p.turnover?.amount,
    netWorth: p.netWorth?.amount,
    isOrdinaryCourseArmLength: ev.isRptOrdinaryCourseArmLength ?? undefined,
    isWosConsolidated: ev.isRptWosConsolidated ?? undefined,
  });
  if (r.outcome === S188_EXEMPT) return [true, r.basis];
  if (r.outcome === BOARD_ONLY) return [true, r.basis];
  if (r.outcome === NEEDS_MEMBERS) return [false, r.basis];
  return [null, r.basis];
}

// ── REGISTER ────────────────────────────────────────────────────────────────
export const REGISTER: readonly Obligation[] = [
  { obligationId: "CA13-S96-AGM", duty: "Hold an annual general meeting, and within the statutory gap", provision: "Companies Act 2013, s.96(1)", appliesWhen: agmApplies, evidenceNeeded: ["date of the last AGM", "date of this AGM", "date of closing of the financial year"], decidedBy: decideAgm, limbsNotDecided: ["any extension of up to three months granted by the Registrar under the third proviso, which we cannot see"] },
  { obligationId: "CA13-S173-BOARD", duty: "Hold the minimum number of board meetings, correctly spaced", provision: "Companies Act 2013, s.173(1)", appliesWhen: notOpcSingleDirector, evidenceNeeded: ["dates of every board meeting in the year"], decidedBy: decideBoard },
  { obligationId: "CA13-S149-BOARD-SIZE", duty: "Have enough directors, and not more than the maximum", provision: "Companies Act 2013, s.149(1)", appliesWhen: everyCompany, evidenceNeeded: ["number of directors", "whether a special resolution was passed, if there are more than fifteen"], decidedBy: decideBoardSize, limbsNotDecided: ["whether a woman director is required, which the second proviso delegates to rules this system does not hold"], note: "the numbers limbs only. The second proviso requires at least one woman director for prescribed classes, and that prescription is delegated legislation this system does not hold, so it is surfaced and never decided here" },
  { obligationId: "CA13-S149-3-RESIDENT", duty: "Have at least one director resident in India for 182 days", provision: "Companies Act 2013, s.149(3)", appliesWhen: everyCompany, evidenceNeeded: ["days in India this financial year of the most-present director", "whether the company was incorporated during this financial year"], decidedBy: decideResidentDirector },
  { obligationId: "CA13-S137-AOC4", duty: "File the financial statements with the Registrar in time", provision: "Companies Act 2013, s.137(1)", appliesWhen: everyCompany, evidenceNeeded: ["date of the annual general meeting", "date the financial statements were filed"], decidedBy: decideAoc4 },
  { obligationId: "CA13-S92-RETURN", duty: "File the annual return with the Registrar in time", provision: "Companies Act 2013, s.92(4)", appliesWhen: everyCompany, evidenceNeeded: ["date of the annual general meeting", "date the annual return was filed"], decidedBy: decideAnnualReturn, note: "missing the AGM does not postpone the return: where none is held, the sixty days run from the date it should have been held" },
  { obligationId: "CA13-S135-CSR", duty: "Constitute a CSR committee, if the company crosses a CSR threshold", provision: "Companies Act 2013, s.135(1)", appliesWhen: csrApplies, evidenceNeeded: ["net worth, turnover or net profit for the immediately preceding financial year"], limbsNotDecided: ["whether the CSR committee was in fact constituted", "its composition, including the independent-director requirement", "the s.135(5) spend of two per cent of average net profits"] },
  { obligationId: "CA13-S2-85-SMALL", duty: "Establish whether the company is a small company", provision: "Companies Act 2013, s.2(85)", appliesWhen: smallCompany, evidenceNeeded: ["paid-up share capital", "turnover for the immediately preceding financial year", "holding or subsidiary status"] },
  { obligationId: "CA13-S185-LOANS-DIRECTORS", duty: "Ensure no loan/guarantee/security is given to a director or connected person", provision: "Companies Act 2013, s.185", appliesWhen: everyCompany, evidenceNeeded: ["the company's loans, guarantees and securities, and the director/relative/partner graph"], decidedBy: decideS185, limbsNotDecided: ["whether a required special resolution was in fact passed for s.185(2) conditional loans", "holding company directors beyond one layer up"] },
  { obligationId: "CA13-S186-LOAN-INVESTMENT", duty: "Keep loans/investments within the s.186(2) limit, or authorise the excess", provision: "Companies Act 2013, s.186", appliesWhen: everyCompany, evidenceNeeded: ["the company's loans, guarantees, securities and acquisitions, with paid-up capital, free reserves and securities premium"], decidedBy: decideS186, limbsNotDecided: ["s.186(1): investment through not more than two layers of investment companies", "s.186(5): the Board resolution with all directors present", "whether any required special resolution was in fact passed"] },
  { obligationId: "CA13-S188-RPT", duty: "Obtain the required approvals for related-party transactions", provision: "Companies Act 2013, s.188", appliesWhen: everyCompany, evidenceNeeded: ["the company's contracts of the s.188(1) types with related parties, and the s.2(76) relationship graph", "turnover and net worth from latest audited financials"], decidedBy: decideS188, limbsNotDecided: ["whether the required Board / members' resolutions were in fact obtained", "SEBI/LODR Reg.23 thresholds for listed companies (separate from Rule 15)"] },
  { obligationId: "CA13-S177-AUDIT-CTTE", duty: "Constitute an Audit Committee, if required", provision: "Companies Act 2013, s.177", appliesWhen: auditCommittee, evidenceNeeded: ["listing status"], limbsNotDecided: ["whether the committee was in fact constituted", "its composition — minimum three directors, independent-director majority (s.177(2))"] },
  { obligationId: "CA13-S203-KMP", duty: "Appoint whole-time key managerial personnel, if in the prescribed class", provision: "Companies Act 2013, s.203", appliesWhen: kmpApplies, evidenceNeeded: ["the Companies (Appointment and Remuneration of Managerial Personnel) Rules, 2014"] },
  { obligationId: "CA13-S180-BORROWING-LIMIT", duty: "Keep borrowings within the s.180(1)(c) limit, or authorise the excess", provision: "Companies Act 2013, s.180(1)(c)", appliesWhen: everyCompany, evidenceNeeded: ["the company's proposed and existing borrowings, with paid-up share capital, free reserves and securities premium"], decidedBy: decideS180, limbsNotDecided: ["s.180(1)(a): sale/lease/disposal of the whole or substantially the whole of an undertaking", "whether any required special resolution was in fact passed"] },
  { obligationId: "CA13-S184-DIRECTOR-INTEREST", duty: "Ensure an interested director discloses and abstains", provision: "Companies Act 2013, s.184", appliesWhen: everyCompany, evidenceNeeded: ["the (director, counterparty) pairs for the company's contracts, with the s.184 interest graph"], decidedBy: decideS184, limbsNotDecided: ["whether the disclosure was in fact made at the Board meeting (s.184(2))", "whether the interested director in fact abstained from participating", "s.184(1): the annual general disclosure of interest in Form MBP-1"] },
  { obligationId: "CA13-S164-2A-DISQ", duty: "Avoid director disqualification by filing annual returns every year", provision: "Companies Act 2013, s.164(2)(a)", appliesWhen: everyCompany, evidenceNeeded: ["the financial years for which annual returns have been filed"], decidedBy: decideS164Disq, limbsNotDecided: ["filing of financial statements (s.164(2)(a) triggers on annual returns OR financial statements; only annual returns are checked here)"] },
  { obligationId: "CA13-S139-AUDITOR", duty: "Appoint the first auditor within thirty days of incorporation", provision: "Companies Act 2013, s.139(6)", appliesWhen: everyCompany, evidenceNeeded: ["date the first auditor was appointed by the Board"], decidedBy: decideS139Auditor, limbsNotDecided: ["s.139(1): appointment of auditor at the AGM for a five-year term", "s.139(2): rotation of auditor for prescribed classes of companies"] },
  { obligationId: "CA13-S117-SPECIAL-RES", duty: "File every special resolution with the Registrar within thirty days", provision: "Companies Act 2013, s.117(1)", appliesWhen: everyCompany, evidenceNeeded: ["date each special resolution was passed", "date each was filed with the Registrar"], decidedBy: decideS117SpecialRes },
  { obligationId: "CA13-S136-CIRCULATE-FS", duty: "Send financial statements to members at least twenty-one days before the AGM", provision: "Companies Act 2013, s.136(1)", appliesWhen: everyCompany, evidenceNeeded: ["date the financial statements were sent to members", "date of the annual general meeting"], decidedBy: decideS136Circulate },
  { obligationId: "CA13-S77-CHARGE-REG", duty: "Register every charge with the Registrar within thirty days of creation", provision: "Companies Act 2013, s.77(1)", appliesWhen: everyCompany, evidenceNeeded: ["date each charge was created", "date each was registered with the Registrar"], decidedBy: decideS77Charge },
  { obligationId: "CA13-S12-REG-OFFICE", duty: "Have a registered office from the thirtieth day after incorporation", provision: "Companies Act 2013, s.12(3)(a)", appliesWhen: everyCompany, evidenceNeeded: ["date the registered office was established"], decidedBy: decideS12RegOffice },
];

// ── build() ─────────────────────────────────────────────────────────────────
export function build(
  profile: CompanyProfile,
  register: readonly Obligation[] = REGISTER,
  evidence?: Evidence,
): Row[] {
  const ev: Evidence = { ...evidence };
  const readOn = ev.readOn ?? profile.asOf ?? null;
  const evWithReadOn: Evidence = readOn ? { ...ev, readOn } : ev;
  const rows: Row[] = [];

  for (const ob of register) {
    const [verdict, basis] = ob.appliesWhen(profile);

    if (verdict === DOES_NOT_APPLY_RESULT) {
      rows.push(mkRow(ob, DOES_NOT_APPLY, basis));
      continue;
    }

    if (verdict === INSUFFICIENT_DATA) {
      const blockerMatch = basis.match(/S-\d{3}(?:-RULES)?/);
      const blocked = blockerMatch ? blockerMatch[0] : "";
      const need = ob.evidenceNeeded ?? [];
      rows.push(mkRow(ob, CANNOT_DETERMINE, basis, { missingFacts: need, blockedBy: blocked }));
      continue;
    }

    const [met, why] = ob.decidedBy
      ? ob.decidedBy(profile, evWithReadOn)
      : [null, "no decision procedure is registered for this duty"];

    if (met === IN_PROGRESS) {
      rows.push(mkRow(ob, APPLIES_UNDETERMINED, `IN PROGRESS: ${basis}. ${why}`, { period: IN_PROGRESS }));
    } else if (met === true && ob.limbsNotDecided?.length) {
      rows.push(mkRow(ob, APPLIES_UNDETERMINED,
        `${basis}. ${why} — but this system does not decide ${ob.limbsNotDecided.join("; ")}, so compliance with the whole provision is not established`,
        { missingFacts: ob.limbsNotDecided, evidence: [why] }));
    } else if (met === true) {
      rows.push(mkRow(ob, APPLIES_SATISFIED, `${basis}. ${why}`, { evidence: [why] }));
    } else if (met === false) {
      rows.push(mkRow(ob, APPLIES_NOT_SATISFIED, `${basis}. ${why}`, { evidence: [why] }));
    } else {
      rows.push(mkRow(ob, APPLIES_UNDETERMINED, `${basis}; ${why}`, { missingFacts: ob.evidenceNeeded }));
    }
  }
  return rows;
}

export function render(profile: CompanyProfile, rows: readonly Row[]): string {
  const L = [
    "=".repeat(74),
    "COMPLIANCE MATRIX — generated from company facts, not from documents",
    "=".repeat(74),
    `  company class : ${profile.companyClass}`,
    `  as of         : ${profile.asOf}`,
    `  financial year: ${profile.latestFinancialYear ?? "not set"}`,
    "",
  ];
  for (const r of rows) {
    const flag = r.needsAttention ? "!" : " ";
    L.push(` ${flag} ${r.obligationId}`);
    L.push(`     duty      : ${r.duty}`);
    L.push(`     provision : ${r.provision}`);
    L.push(`     state     : ${r.state}`);
    L.push(`     basis     : ${r.basis.slice(0, 150)}`);
    if (r.missingFacts.length) L.push(`     needs     : ${r.missingFacts.slice(0, 4).join(", ")}`);
    if (r.blockedBy) L.push(`     BLOCKED   : ${r.blockedBy}`);
    L.push("");
  }
  const n = rows.filter((r) => r.needsAttention).length;
  L.push(`  ${n} of ${rows.length} rows need attention.`);
  L.push("  No row claims compliance. Establishing that a duty was MET needs");
  L.push("  the documents, and that is the workflow, not the register.");
  L.push("=".repeat(74));
  return L.join("\n");
}
