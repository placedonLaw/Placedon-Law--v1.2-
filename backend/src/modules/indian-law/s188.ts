/**
 * s.188 — related-party transactions.
 *
 * Two-tier approval:
 *   1. Board approval for ALL RPTs (first proviso to s.188(1))
 *   2. Members' ordinary resolution when the aggregate exceeds Rule 15(3) thresholds
 *
 * Transactions in the ordinary course of business AND at arm's length are exempt entirely.
 * WOS whose accounts are consolidated with the holding company: exempt from members' approval.
 *
 * Thresholds (post-G.S.R. 857(E), 18 Nov 2019):
 *   (i)   sale/purchase/supply of goods:   10% of turnover
 *   (ii)  selling/buying property:          10% of net worth
 *   (iii) leasing of property:              10% of turnover
 *   (iv)  availing/rendering of services:   10% of turnover
 *   (v)   office or place of profit:        monthly remuneration > Rs 2.5 lakh
 *   (vi)  underwriting:                     > 1% of net worth
 *
 * Ported from: checker/s188.py (placedon-law-backend) + research on Rule 15(3)
 */

import { Money } from "./companyProfile.js";

export type Category =
  | "SALE_PURCHASE_SUPPLY"
  | "PROPERTY"
  | "LEASING"
  | "SERVICES"
  | "OFFICE_PROFIT"
  | "UNDERWRITING";

export interface RptFacts {
  readonly category: Category;
  readonly aggregateAmount: Money;
  readonly turnover?: Money;
  readonly netWorth?: Money;
  readonly isOrdinaryCourseArmLength?: boolean;
  readonly isWosConsolidated?: boolean;
}

export const BOARD_ONLY = "BOARD_ONLY" as const;
export const NEEDS_MEMBERS = "NEEDS_MEMBERS" as const;
export const EXEMPT = "EXEMPT" as const;
export const UNKNOWN = "UNKNOWN" as const;
export type Outcome =
  | typeof BOARD_ONLY
  | typeof NEEDS_MEMBERS
  | typeof EXEMPT
  | typeof UNKNOWN;

export interface Determination {
  readonly outcome: Outcome;
  readonly threshold: Money | null;
  readonly basis: string;
}

const OFFICE_PROFIT_MONTHLY = new Money(250_000);
const PERCENT_10 = 0.10;
const PERCENT_1 = 0.01;

function pct10(base: Money): Money {
  return new Money(Math.round(base.rupees * PERCENT_10));
}

function pct1(base: Money): Money {
  return new Money(Math.round(base.rupees * PERCENT_1));
}

function thresholdFor(f: RptFacts): { threshold: Money; basis: string } | null {
  switch (f.category) {
    case "SALE_PURCHASE_SUPPLY":
    case "LEASING":
    case "SERVICES":
      if (f.turnover == null) return null;
      return { threshold: pct10(f.turnover), basis: `10% of turnover ${f.turnover}` };
    case "PROPERTY":
      if (f.netWorth == null) return null;
      return { threshold: pct10(f.netWorth), basis: `10% of net worth ${f.netWorth}` };
    case "OFFICE_PROFIT":
      return { threshold: OFFICE_PROFIT_MONTHLY, basis: "monthly remuneration of Rs 2.5 lakh" };
    case "UNDERWRITING":
      if (f.netWorth == null) return null;
      return { threshold: pct1(f.netWorth), basis: `1% of net worth ${f.netWorth}` };
  }
}

export function assess(f: RptFacts): Determination {
  if (f.isOrdinaryCourseArmLength === true) {
    return {
      outcome: EXEMPT,
      threshold: null,
      basis: "transaction is in the ordinary course of business and at arm's length; s.188(1) approval requirements do not apply",
    };
  }

  if (f.isWosConsolidated === true) {
    const t = thresholdFor(f);
    return {
      outcome: BOARD_ONLY,
      threshold: t?.threshold ?? null,
      basis: "fourth proviso: transaction between holding company and WOS whose accounts are consolidated; members' approval not required",
    };
  }

  const t = thresholdFor(f);
  if (t == null) {
    const missing = (f.category === "PROPERTY" || f.category === "UNDERWRITING") ? "net worth" : "turnover";
    return {
      outcome: UNKNOWN,
      threshold: null,
      basis: `cannot compute the Rule 15(3) threshold for ${f.category}: ${missing} not supplied`,
    };
  }

  if (f.aggregateAmount.rupees < t.threshold.rupees) {
    return {
      outcome: BOARD_ONLY,
      threshold: t.threshold,
      basis: `aggregate ${f.aggregateAmount} is below the Rule 15(3) threshold of ${t.threshold} (${t.basis}); Board approval suffices`,
    };
  }

  return {
    outcome: NEEDS_MEMBERS,
    threshold: t.threshold,
    basis: `aggregate ${f.aggregateAmount} meets or exceeds the Rule 15(3) threshold of ${t.threshold} (${t.basis}); members' ordinary resolution required under the second proviso`,
  };
}
