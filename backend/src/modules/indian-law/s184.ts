/**
 * s.184 — director interest disclosure.
 *
 * A director is "interested" in a contract if the counterparty is a body
 * the director is a partner in, a member of, or holds >= 2% shares in.
 * Bare directorship is NOT a trigger under s.184(2).
 *
 * Returns tri-state: INTERESTED, NOT_INTERESTED, or UNKNOWN.
 * NOT_INTERESTED only when completeness is declared + no unmodelled roles
 * apply.
 *
 * Ported from: checker/s184.py (placedon-law-backend)
 */

import {
  type EntityGraph,
  type Answer,
  ANSWER_YES,
  ANSWER_UNKNOWN,
  REL_PARTNER_IN,
  REL_MEMBER_OF,
  REL_HOLDS_SHARES_IN,
} from "./entityGraph.js";

export const INTERESTED = "INTERESTED" as const;
export const NOT_INTERESTED = "NOT_INTERESTED" as const;
export const UNKNOWN = "UNKNOWN" as const;
export type InterestResult = typeof INTERESTED | typeof NOT_INTERESTED | typeof UNKNOWN;

const SHAREHOLDING_TRIGGER = 2.0;

export interface Determination {
  readonly result: InterestResult;
  readonly triggers: readonly string[];
  readonly basis: string;
}

export function assess(
  graph: EntityGraph,
  director: string,
  counterparty: string,
): Determination {
  const triggers: string[] = [];
  const unknowns: string[] = [];

  const partner: Answer = graph.holds(director, REL_PARTNER_IN, counterparty);
  if (partner === ANSWER_YES) triggers.push("partner in the counterparty firm");
  else if (partner === ANSWER_UNKNOWN) unknowns.push("partner status");

  const member: Answer = graph.holds(director, REL_MEMBER_OF, counterparty);
  if (member === ANSWER_YES) triggers.push("member of the counterparty body");
  else if (member === ANSWER_UNKNOWN) unknowns.push("membership status");

  const pct = graph.shareholding(director, counterparty);
  if (pct != null && pct >= SHAREHOLDING_TRIGGER) {
    triggers.push(`holds ${pct}% shares in the counterparty (>= ${SHAREHOLDING_TRIGGER}%)`);
  } else if (pct == null) {
    const sharesAnswer = graph.holds(director, REL_HOLDS_SHARES_IN, counterparty);
    if (sharesAnswer === ANSWER_YES) unknowns.push("shareholding percentage unknown but shares are held");
    else if (sharesAnswer === ANSWER_UNKNOWN) unknowns.push("shareholding status");
  }
  // pct < 2% — no trigger, no unknown

  if (triggers.length) {
    return {
      result: INTERESTED,
      triggers,
      basis: `s.184(2): director is interested — ${triggers.join("; ")}`,
    };
  }
  if (unknowns.length) {
    return {
      result: UNKNOWN,
      triggers: [],
      basis: `cannot determine interest under s.184(2): ${unknowns.join("; ")}`,
    };
  }
  return {
    result: NOT_INTERESTED,
    triggers: [],
    basis: "no s.184(2) interest trigger found: not a partner, not a member, and shareholding below 2% (or none)",
  };
}
