/**
 * s.180(1)(c) — borrowing limit.
 *
 * Board can borrow up to (paid-up capital + free reserves + securities premium).
 * Exceeding that requires a special resolution.
 * Temporary loans from bankers in the ordinary course are exempt.
 *
 * Ported from: checker/s180.py (placedon-law-backend)
 */

import { Money } from "./companyProfile.js";

export interface BorrowingFacts {
  readonly paidUpCapital: Money;
  readonly freeReserves: Money;
  readonly securitiesPremium: Money;
  readonly proposedAmount: Money;
  readonly isTempBankerLoan?: boolean;
}

export const WITHIN_LIMIT = "WITHIN_LIMIT" as const;
export const EXCEEDS_NEEDS_SR = "EXCEEDS_NEEDS_SR" as const;
export const EXEMPT = "EXEMPT" as const;
export type Outcome = typeof WITHIN_LIMIT | typeof EXCEEDS_NEEDS_SR | typeof EXEMPT;

export interface Determination {
  readonly outcome: Outcome;
  readonly limit: Money;
  readonly basis: string;
}

function limit(f: BorrowingFacts): Money {
  return new Money(f.paidUpCapital.rupees + f.freeReserves.rupees + f.securitiesPremium.rupees);
}

export function assess(f: BorrowingFacts): Determination {
  if (f.isTempBankerLoan === true) {
    return {
      outcome: EXEMPT,
      limit: limit(f),
      basis: "temporary loan from bankers in the ordinary course of business is exempt from s.180(1)(c)",
    };
  }
  const cap = limit(f);
  if (f.proposedAmount.rupees <= cap.rupees) {
    return {
      outcome: WITHIN_LIMIT,
      limit: cap,
      basis: `proposed ${f.proposedAmount} is within the s.180(1)(c) limit of ${cap} (PUC + FR + SP)`,
    };
  }
  return {
    outcome: EXCEEDS_NEEDS_SR,
    limit: cap,
    basis: `proposed ${f.proposedAmount} exceeds the s.180(1)(c) limit of ${cap}; a special resolution under the first proviso is required`,
  };
}
