/**
 * Dated statutory thresholds with provenance tracking.
 *
 * s.2(85) delegates the small-company limits to Rules. The Act states a floor
 * and a ceiling; the operative number is in a delegated instrument.
 *
 * Two instruments in sequence:
 *   G.S.R. 700(E) of 15-09-2022 — ₹4 crore / ₹40 crore
 *   G.S.R. 880(E) of 01-12-2025 — ₹10 crore / ₹100 crore (supersedes 700(E))
 *
 * Provenance: each threshold carries how well we know it. Only SERVABLE
 * amounts are returned by lookup(). The registration/attestation scripts are
 * not ported to this codebase, so prescribed amounts start UNRESOLVED.
 * The Act's own bounds are VERIFIED (verbatim in our corpus).
 *
 * Ported from: checker/prescribed_thresholds.py (placedon-law-backend)
 */

import { Money } from "./companyProfile.js";

// ── Provenance states (subset of checker.provenance) ─────────────────────
export const VERIFIED = "VERIFIED" as const;
export const CORROBORATED = "CORROBORATED" as const;
export const UNRESOLVED = "UNRESOLVED" as const;
export type ProvenanceState = typeof VERIFIED | typeof CORROBORATED | typeof UNRESOLVED;

const SERVABLE: ReadonlySet<ProvenanceState> = new Set([CORROBORATED, VERIFIED]);

export interface Threshold {
  readonly key: string;
  readonly amount: Money;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly instrument: string;
  readonly sourceUrl: string;
  readonly state: ProvenanceState;
  readonly note: string;
}

function covers(t: Threshold, asOf: string): boolean {
  if (asOf < t.effectiveFrom) return false;
  return t.effectiveTo == null || asOf <= t.effectiveTo;
}

function isServable(t: Threshold): boolean {
  return SERVABLE.has(t.state);
}

export class ThresholdUnavailable extends Error {
  readonly key: string;
  readonly asOf: string;
  readonly held: readonly Threshold[];

  constructor(key: string, asOf: string, held: readonly Threshold[]) {
    const msg = held.length
      ? `the prescribed limit in force on ${asOf} is set by an instrument we cannot yet rely on: ${held.map((t) => `${t.instrument} — ${t.note || "not available"}`).join("; ")}`
      : `no instrument on record sets this prescribed limit on ${asOf}`;
    super(msg);
    this.name = "ThresholdUnavailable";
    this.key = key;
    this.asOf = asOf;
    this.held = held;
  }
}

const INDIA_CODE = "https://indiacode.gov.in/handle/123456789";

const GSR880_FROM = "2025-12-01";

function dayBefore(iso: string): string {
  const [y, m, day] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day - 1));
  return dt.toISOString().slice(0, 10);
}

const ACT_BOUNDS: readonly Threshold[] = [
  {
    key: "small_company.paid_up_capital.statutory_floor",
    amount: Money.lakh(50),
    effectiveFrom: "2013-08-30", effectiveTo: null,
    instrument: "Companies Act 2013, s.2(85)(i)",
    sourceUrl: `${INDIA_CODE}/2114`,
    state: VERIFIED,
    note: "the amount that applies absent any prescription; held verbatim in our corpus of the Act",
  },
  {
    key: "small_company.paid_up_capital.prescription_ceiling",
    amount: Money.crore(10),
    effectiveFrom: "2013-08-30", effectiveTo: null,
    instrument: "Companies Act 2013, s.2(85)(i)",
    sourceUrl: `${INDIA_CODE}/2114`,
    state: VERIFIED,
    note: "no prescribed amount may exceed this",
  },
  {
    key: "small_company.turnover.statutory_floor",
    amount: Money.crore(2),
    effectiveFrom: "2013-08-30", effectiveTo: null,
    instrument: "Companies Act 2013, s.2(85)(ii)",
    sourceUrl: `${INDIA_CODE}/2114`,
    state: VERIFIED,
    note: "turnover as per the profit and loss account for the immediately preceding financial year",
  },
  {
    key: "small_company.turnover.prescription_ceiling",
    amount: Money.crore(100),
    effectiveFrom: "2013-08-30", effectiveTo: null,
    instrument: "Companies Act 2013, s.2(85)(ii)",
    sourceUrl: `${INDIA_CODE}/2114`,
    state: VERIFIED,
    note: "no prescribed amount may exceed this",
  },
];

// ponytail: provenance chain (register_gsr700e/880e) not ported.
// Prescribed amounts are recorded with their known values but marked UNRESOLVED
// until the registration scripts land. This is correct: the engine refuses
// rather than serving an unverified figure.
let _prescribedState: ProvenanceState = UNRESOLVED;
let _prescribedNote = "the registration and attestation scripts for this instrument are not yet ported to this codebase (S-003)";

const _2022 = "G.S.R. 700(E), Companies (Specification of Definition Details) Amendment Rules, 2022, dated 15-09-2022";
const _2025 = "G.S.R. 880(E), Companies (Specification of Definition Details) Amendment Rules, 2025, dated 01-12-2025";

function prescribed(): readonly Threshold[] {
  const superseded = " Superseded by G.S.R. 880(E) with effect from 01-12-2025.";
  return [
    {
      key: "small_company.paid_up_capital.prescribed",
      amount: Money.crore(4),
      effectiveFrom: "2022-09-15", effectiveTo: dayBefore(GSR880_FROM),
      instrument: _2022, sourceUrl: `${INDIA_CODE}/508916`,
      state: _prescribedState, note: _prescribedNote + superseded,
    },
    {
      key: "small_company.turnover.prescribed",
      amount: Money.crore(40),
      effectiveFrom: "2022-09-15", effectiveTo: dayBefore(GSR880_FROM),
      instrument: _2022, sourceUrl: `${INDIA_CODE}/508916`,
      state: _prescribedState, note: _prescribedNote + superseded,
    },
    {
      key: "small_company.paid_up_capital.prescribed",
      amount: Money.crore(10),
      effectiveFrom: GSR880_FROM, effectiveTo: null,
      instrument: _2025, sourceUrl: "UNRESOLVED — see scripts/register_gsr880e.py",
      state: _prescribedState, note: _prescribedNote,
    },
    {
      key: "small_company.turnover.prescribed",
      amount: Money.crore(100),
      effectiveFrom: GSR880_FROM, effectiveTo: null,
      instrument: _2025, sourceUrl: "UNRESOLVED — see scripts/register_gsr880e.py",
      state: _prescribedState, note: _prescribedNote,
    },
  ];
}

export function allThresholds(): readonly Threshold[] {
  return [...ACT_BOUNDS, ...prescribed()];
}

export function held(key: string, asOf: string): Threshold[] {
  return allThresholds().filter((t) => t.key === key && covers(t, asOf));
}

export function lookup(key: string, asOf: string): Threshold {
  const candidates = held(key, asOf);
  const servable = candidates.filter(isServable);
  if (!servable.length) throw new ThresholdUnavailable(key, asOf, candidates);
  return servable.reduce((a, b) => (a.effectiveFrom >= b.effectiveFrom ? a : b));
}

export function operativeSmallCompanyLimits(asOf: string): [Money, Money] {
  const cap = lookup("small_company.paid_up_capital.prescribed", asOf);
  const turn = lookup("small_company.turnover.prescribed", asOf);
  return [cap.amount, turn.amount];
}

// ── test support: override provenance for deterministic tests ────────────
export function _stubPrescribedState(state: ProvenanceState, note: string): () => void {
  const prev = { state: _prescribedState, note: _prescribedNote };
  _prescribedState = state;
  _prescribedNote = note;
  return () => { _prescribedState = prev.state; _prescribedNote = prev.note; };
}
