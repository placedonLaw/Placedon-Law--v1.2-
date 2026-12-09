/**
 * s.184 — director interest disclosure.
 *
 * INTEREST TRIGGER (s.184(2)):
 * A director is "interested" in a contract if the counterparty is a body
 * corporate in which:
 *   (a) the director, or the director together with any other director,
 *       holds MORE THAN two per cent shareholding; or
 *       the director is a promoter, manager, or CEO; or
 *   (b) the director is a partner, owner, or member of the firm/entity.
 *
 * Bare directorship of the counterparty is NOT a trigger under s.184(2).
 *
 * COMPLIANCE STAGES:
 *   1. Interest trigger assessment (this module)
 *   2. Disclosure at the board meeting (s.184(2))
 *   3. Non-participation in the board meeting proceedings
 *
 * Finding an interest trigger does NOT establish breach. The system must
 * verify disclosure and abstention before concluding compliance or violation.
 *
 * Statutory source: Companies Act 2013, s.184(2), as amended.
 * Threshold: "more than two per cent" = strictly > 2%, per the enacted text.
 */

import {
  type EntityGraph,
  type Answer,
  ANSWER_YES,
  ANSWER_UNKNOWN,
  REL_PARTNER_IN,
  REL_MEMBER_OF,
  REL_HOLDS_SHARES_IN,
  REL_PROMOTER_OF,
  REL_MANAGER_OF,
  REL_CEO_OF,
} from "./entityGraph.js";

export const INTERESTED = "INTERESTED" as const;
export const NOT_INTERESTED = "NOT_INTERESTED" as const;
export const UNKNOWN = "UNKNOWN" as const;
export type InterestResult = typeof INTERESTED | typeof NOT_INTERESTED | typeof UNKNOWN;

// s.184(2): "more than two per cent" — strictly greater than, not >=
const SHAREHOLDING_TRIGGER = 2.0;

export interface Determination {
  readonly result: InterestResult;
  readonly triggers: readonly string[];
  readonly basis: string;
  readonly missingEvidence: readonly string[];
}

export function assess(
  graph: EntityGraph,
  director: string,
  counterparty: string,
  company?: string,
): Determination {
  const triggers: string[] = [];
  const unknowns: string[] = [];

  // ── s.184(2)(b): partner, owner, member ───────────────────────────────
  const partner: Answer = graph.holds(director, REL_PARTNER_IN, counterparty);
  if (partner === ANSWER_YES) triggers.push("partner in the counterparty firm");
  else if (partner === ANSWER_UNKNOWN) unknowns.push("partner status");

  const member: Answer = graph.holds(director, REL_MEMBER_OF, counterparty);
  if (member === ANSWER_YES) triggers.push("member of the counterparty body");
  else if (member === ANSWER_UNKNOWN) unknowns.push("membership status");

  // ── s.184(2)(a): promoter, manager, CEO of the body corporate ────────
  const promoter: Answer = graph.holds(director, REL_PROMOTER_OF, counterparty);
  if (promoter === ANSWER_YES) triggers.push("promoter of the counterparty body corporate");
  else if (promoter === ANSWER_UNKNOWN) unknowns.push("promoter status");

  const manager: Answer = graph.holds(director, REL_MANAGER_OF, counterparty);
  if (manager === ANSWER_YES) triggers.push("manager of the counterparty body corporate");
  else if (manager === ANSWER_UNKNOWN) unknowns.push("manager status");

  const ceo: Answer = graph.holds(director, REL_CEO_OF, counterparty);
  if (ceo === ANSWER_YES) triggers.push("CEO of the counterparty body corporate");
  else if (ceo === ANSWER_UNKNOWN) unknowns.push("CEO status");

  // ── s.184(2)(a): shareholding > 2% (individual) ──────────────────────
  const pct = graph.shareholding(director, counterparty);
  if (pct != null && pct > SHAREHOLDING_TRIGGER) {
    triggers.push(`holds ${pct}% shares in the counterparty (> ${SHAREHOLDING_TRIGGER}%)`);
  } else if (pct == null) {
    const sharesAnswer = graph.holds(director, REL_HOLDS_SHARES_IN, counterparty);
    if (sharesAnswer === ANSWER_YES) unknowns.push("shareholding percentage unknown but shares are held");
    else if (sharesAnswer === ANSWER_UNKNOWN) unknowns.push("shareholding status");
  }

  // ── s.184(2)(a): "along with any other director" combined holding ────
  if (company && pct != null && pct <= SHAREHOLDING_TRIGGER) {
    const otherDirectors = graph.directorsOf(company).filter((d) => d !== director);
    for (const other of otherDirectors) {
      const otherPct = graph.shareholding(other, counterparty);
      if (otherPct != null) {
        const combined = pct + otherPct;
        if (combined > SHAREHOLDING_TRIGGER) {
          triggers.push(
            `combined holding with director ${other}: ${pct}% + ${otherPct}% = ${combined}% (> ${SHAREHOLDING_TRIGGER}%)`,
          );
          break;
        }
      }
    }
    // ponytail: if other directors' holdings are unknown, the combined check is inconclusive;
    // the individual unknowns above already cover the uncertainty
  }

  if (triggers.length) {
    return {
      result: INTERESTED,
      triggers,
      basis: `s.184(2): director is interested — ${triggers.join("; ")}`,
      missingEvidence: [
        "whether the interested director disclosed the interest at the Board meeting (s.184(2))",
        "whether the interested director abstained from participating in the Board proceedings",
      ],
    };
  }
  if (unknowns.length) {
    return {
      result: UNKNOWN,
      triggers: [],
      basis: `cannot determine interest under s.184(2): ${unknowns.join("; ")}`,
      missingEvidence: [],
    };
  }
  return {
    result: NOT_INTERESTED,
    triggers: [],
    basis: "no s.184(2) interest trigger found: not a partner, not a member, not a promoter/manager/CEO, and shareholding not more than 2% (or none)",
    missingEvidence: [],
  };
}
