/**
 * s.186 — investment ceiling (loans, guarantees, securities, acquisitions).
 *
 * Ceiling = max(60% of (PUC+FR+SP), 100% of (FR+SP)).
 * Exceeding requires a special resolution.
 * WOS, joint ventures, and holding companies are exempt.
 * Layers limb (s.186(1)) not modelled.
 *
 * Ported from: checker/s186.py (placedon-law-backend)
 */

import { Money } from "./companyProfile.js";

export interface InvestmentFacts {
  readonly paidUpCapital: Money;
  readonly freeReserves: Money;
  readonly securitiesPremium: Money;
  readonly proposedAmount: Money;
  readonly isWosJvHolding?: boolean;
}

export const WITHIN_CEILING = "WITHIN_CEILING" as const;
export const EXCEEDS_NEEDS_SR = "EXCEEDS_NEEDS_SR" as const;
export const EXEMPT = "EXEMPT" as const;
export type Outcome = typeof WITHIN_CEILING | typeof EXCEEDS_NEEDS_SR | typeof EXEMPT;

export interface Determination {
  readonly outcome: Outcome;
  readonly ceiling: Money;
  readonly basis: string;
}

function ceiling(f: InvestmentFacts): Money {
  const total = f.paidUpCapital.rupees + f.freeReserves.rupees + f.securitiesPremium.rupees;
  const frSp = f.freeReserves.rupees + f.securitiesPremium.rupees;
  return new Money(Math.max(Math.round(total * 0.6), frSp));
}

export function assess(f: InvestmentFacts): Determination {
  if (f.isWosJvHolding === true) {
    return {
      outcome: EXEMPT,
      ceiling: ceiling(f),
      basis: "investment in a wholly-owned subsidiary, joint venture, or by a holding company is exempt from the s.186(2) ceiling",
    };
  }
  const cap = ceiling(f);
  if (f.proposedAmount.rupees <= cap.rupees) {
    return {
      outcome: WITHIN_CEILING,
      ceiling: cap,
      basis: `proposed ${f.proposedAmount} is within the s.186(2) ceiling of ${cap} (max of 60% of PUC+FR+SP and 100% of FR+SP)`,
    };
  }
  return {
    outcome: EXCEEDS_NEEDS_SR,
    ceiling: cap,
    basis: `proposed ${f.proposedAmount} exceeds the s.186(2) ceiling of ${cap}; a prior special resolution under s.186(3) is required`,
  };
}
