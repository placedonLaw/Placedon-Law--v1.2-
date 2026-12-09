import { describe, it, expect } from "vitest";
import { Money } from "../companyProfile.js";
import {
  assess,
  BOARD_ONLY,
  NEEDS_MEMBERS,
  EXEMPT,
  UNKNOWN,
  type RptFacts,
} from "../s188.js";

const M = (cr: number) => Money.crore(cr);

describe("s188 — related-party transactions", () => {
  it("ordinary-course + arm's-length is exempt", () => {
    const f: RptFacts = {
      category: "SALE_PURCHASE_SUPPLY",
      aggregateAmount: M(500),
      turnover: M(100),
      isOrdinaryCourseArmLength: true,
    };
    const r = assess(f);
    expect(r.outcome).toBe(EXEMPT);
  });

  it("WOS consolidated gets board-only regardless of amount", () => {
    const f: RptFacts = {
      category: "SALE_PURCHASE_SUPPLY",
      aggregateAmount: M(500),
      turnover: M(100),
      isWosConsolidated: true,
    };
    const r = assess(f);
    expect(r.outcome).toBe(BOARD_ONLY);
  });

  it("sale/purchase below 10% turnover → board only", () => {
    const f: RptFacts = {
      category: "SALE_PURCHASE_SUPPLY",
      aggregateAmount: M(9),
      turnover: M(100),
    };
    const r = assess(f);
    expect(r.outcome).toBe(BOARD_ONLY);
    expect(r.threshold!.rupees).toBe(M(10).rupees);
  });

  it("sale/purchase at 10% turnover → needs members", () => {
    const f: RptFacts = {
      category: "SALE_PURCHASE_SUPPLY",
      aggregateAmount: M(10),
      turnover: M(100),
    };
    const r = assess(f);
    expect(r.outcome).toBe(NEEDS_MEMBERS);
  });

  it("property at 10% net worth → needs members", () => {
    const f: RptFacts = {
      category: "PROPERTY",
      aggregateAmount: M(50),
      netWorth: M(500),
    };
    const r = assess(f);
    expect(r.outcome).toBe(NEEDS_MEMBERS);
  });

  it("property below 10% net worth → board only", () => {
    const f: RptFacts = {
      category: "PROPERTY",
      aggregateAmount: M(49),
      netWorth: M(500),
    };
    const r = assess(f);
    expect(r.outcome).toBe(BOARD_ONLY);
  });

  it("office/profit above Rs 2.5 lakh monthly → needs members", () => {
    const f: RptFacts = {
      category: "OFFICE_PROFIT",
      aggregateAmount: new Money(300_000),
    };
    const r = assess(f);
    expect(r.outcome).toBe(NEEDS_MEMBERS);
    expect(r.threshold!.rupees).toBe(250_000);
  });

  it("office/profit below Rs 2.5 lakh → board only", () => {
    const f: RptFacts = {
      category: "OFFICE_PROFIT",
      aggregateAmount: new Money(200_000),
    };
    const r = assess(f);
    expect(r.outcome).toBe(BOARD_ONLY);
  });

  it("underwriting above 1% net worth → needs members", () => {
    const f: RptFacts = {
      category: "UNDERWRITING",
      aggregateAmount: M(6),
      netWorth: M(500),
    };
    const r = assess(f);
    expect(r.outcome).toBe(NEEDS_MEMBERS);
    expect(r.threshold!.rupees).toBe(M(5).rupees);
  });

  it("missing turnover for services → UNKNOWN", () => {
    const f: RptFacts = {
      category: "SERVICES",
      aggregateAmount: M(10),
    };
    const r = assess(f);
    expect(r.outcome).toBe(UNKNOWN);
    expect(r.threshold).toBeNull();
  });

  it("leasing uses turnover not net worth", () => {
    const f: RptFacts = {
      category: "LEASING",
      aggregateAmount: M(11),
      turnover: M(100),
    };
    const r = assess(f);
    expect(r.outcome).toBe(NEEDS_MEMBERS);
  });
});
