/**
 * s.185 — loans to directors.
 *
 * s.185(1): absolute prohibition on loans/guarantees/securities to:
 *   - a director of the company or its holding company
 *   - a relative of such director
 *   - a partner of such director
 *   - a firm in which such director or relative is a partner
 *
 * s.185(2): conditional permit for loans to "any person in whom any of
 * the directors is interested" (>= 25% voting control or director of
 * the lending company is also a director/member of the borrower).
 *
 * Exemptions: wholly-owned subsidiaries, ordinary-business lenders.
 *
 * NOT_CAUGHT only when the graph PROVES no caught relationship exists.
 *
 * Ported from: checker/s185.py (placedon-law-backend)
 */

import {
  type EntityGraph,
  ANSWER_YES,
  ANSWER_UNKNOWN,
  REL_DIRECTOR_OF,
  REL_PARTNER_IN,
  REL_CONTROLS,
} from "./entityGraph.js";

export const PROHIBITED = "PROHIBITED" as const;
export const CONDITIONAL = "CONDITIONAL" as const;
export const NOT_CAUGHT = "NOT_CAUGHT" as const;
export const UNKNOWN = "UNKNOWN" as const;
export const EXEMPT = "EXEMPT" as const;
export type Outcome =
  | typeof PROHIBITED
  | typeof CONDITIONAL
  | typeof NOT_CAUGHT
  | typeof UNKNOWN
  | typeof EXEMPT;

export interface LoanFacts {
  readonly company: string;
  readonly recipient: string;
  readonly isWos?: boolean;
  readonly isOrdinaryBusinessLender?: boolean;
}

export interface Determination {
  readonly outcome: Outcome;
  readonly reasons: readonly string[];
  readonly basis: string;
}

export function assess(
  graph: EntityGraph,
  facts: LoanFacts,
): Determination {
  if (facts.isWos === true) {
    return {
      outcome: EXEMPT,
      reasons: ["wholly-owned subsidiary"],
      basis: "s.185(1) third proviso: a loan by a wholly-owned subsidiary is exempt",
    };
  }
  if (facts.isOrdinaryBusinessLender === true) {
    return {
      outcome: EXEMPT,
      reasons: ["ordinary course of business lender"],
      basis: "s.185(1) second proviso: lending in the ordinary course of business is exempt",
    };
  }

  const prohibitReasons: string[] = [];
  const unknownReasons: string[] = [];

  const directors = graph.directorsOf(facts.company);

  for (const dir of directors) {
    // direct director
    if (dir === facts.recipient) {
      prohibitReasons.push(`${dir} is a director of the company and the loan recipient`);
      continue;
    }
    // relative of director
    const relativeAnswer = graph.areRelatives(dir, facts.recipient);
    if (relativeAnswer === ANSWER_YES) {
      prohibitReasons.push(`${facts.recipient} is a relative of director ${dir}`);
    } else if (relativeAnswer === ANSWER_UNKNOWN) {
      unknownReasons.push(`relative status of ${facts.recipient} to director ${dir}`);
    }
    // partner of director
    const partnerRels = graph.out(dir, REL_PARTNER_IN);
    for (const r of partnerRels) {
      if (r.dst === facts.recipient) {
        prohibitReasons.push(`${facts.recipient} is a firm in which director ${dir} is a partner`);
      }
    }
    // also check if recipient is the director's partner
    const dirPartnerInRecipient = graph.holds(dir, REL_PARTNER_IN, facts.recipient);
    if (dirPartnerInRecipient === ANSWER_YES && !prohibitReasons.some((r) => r.includes("partner"))) {
      prohibitReasons.push(`director ${dir} is a partner in the recipient firm ${facts.recipient}`);
    } else if (dirPartnerInRecipient === ANSWER_UNKNOWN && !unknownReasons.some((r) => r.includes("partner"))) {
      unknownReasons.push(`partner status of director ${dir} in ${facts.recipient}`);
    }
  }

  // Also check holding company directors
  const holdingCos = graph.into(facts.company, REL_CONTROLS);
  for (const hRel of holdingCos) {
    const holdingDirectors = graph.directorsOf(hRel.src);
    for (const hDir of holdingDirectors) {
      if (hDir === facts.recipient) {
        prohibitReasons.push(`${hDir} is a director of holding company ${hRel.src} and the loan recipient`);
      }
    }
  }

  if (prohibitReasons.length) {
    return {
      outcome: PROHIBITED,
      reasons: prohibitReasons,
      basis: `s.185(1): loan is absolutely prohibited — ${prohibitReasons[0]}`,
    };
  }

  // s.185(2): "interested person" — conditional permit (needs board approval + SR)
  const conditionalReasons: string[] = [];
  for (const dir of directors) {
    const controlAnswer = graph.holds(dir, REL_CONTROLS, facts.recipient);
    if (controlAnswer === ANSWER_YES) {
      conditionalReasons.push(`director ${dir} controls the recipient ${facts.recipient}`);
    }
    const dirOfRecipient = graph.holds(dir, REL_DIRECTOR_OF, facts.recipient);
    if (dirOfRecipient === ANSWER_YES) {
      conditionalReasons.push(`director ${dir} is also a director of recipient ${facts.recipient}`);
    }
  }

  if (conditionalReasons.length) {
    return {
      outcome: CONDITIONAL,
      reasons: conditionalReasons,
      basis: `s.185(2): loan to an interested person — ${conditionalReasons[0]}; requires prior approval by special resolution`,
    };
  }

  if (unknownReasons.length) {
    return {
      outcome: UNKNOWN,
      reasons: unknownReasons,
      basis: `cannot rule out s.185 prohibition: ${unknownReasons[0]}`,
    };
  }

  // Check completeness: can only say NOT_CAUGHT if we know the full director set
  if (!graph.completeInto(facts.company, REL_DIRECTOR_OF)) {
    return {
      outcome: UNKNOWN,
      reasons: ["director list for the company is not declared complete"],
      basis: "cannot rule out s.185 prohibition: the full set of directors is not known",
    };
  }

  return {
    outcome: NOT_CAUGHT,
    reasons: [],
    basis: "no s.185(1) or s.185(2) relationship found between any director and the loan recipient",
  };
}
