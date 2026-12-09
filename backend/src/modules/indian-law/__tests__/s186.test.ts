import { describe, it, expect } from "vitest";
import { Money } from "../companyProfile.js";
import { assess, WITHIN_CEILING, EXCEEDS_NEEDS_SR, EXEMPT } from "../s186.js";

function facts(overrides: {
  puc?: number; fr?: number; sp?: number;
  proposed?: number; wos?: boolean;
}) {
  return {
    paidUpCapital: Money.crore(overrides.puc ?? 10),
    freeReserves: Money.crore(overrides.fr ?? 20),
    securitiesPremium: Money.crore(overrides.sp ?? 5),
    proposedAmount: Money.crore(overrides.proposed ?? 10),
    isWosJvHolding: overrides.wos,
  };
}

describe("s186 — investment ceiling", () => {
  // ceiling = max(60% of (10+20+5), 100% of (20+5)) = max(21, 25) = 25cr
  it("within ceiling", () => {
    const r = assess(facts({ proposed: 25 }));
    expect(r.outcome).toBe(WITHIN_CEILING);
    expect(r.ceiling.rupees).toBe(Money.crore(25).rupees);
  });

  it("exceeds ceiling needs special resolution", () => {
    const r = assess(facts({ proposed: 26 }));
    expect(r.outcome).toBe(EXCEEDS_NEEDS_SR);
  });

  it("WOS/JV/holding is exempt regardless of amount", () => {
    const r = assess(facts({ proposed: 1000, wos: true }));
    expect(r.outcome).toBe(EXEMPT);
  });

  it("ceiling uses 60% when that is higher", () => {
    // PUC=100, FR=5, SP=5 → 60% of 110 = 66, 100% of 10 = 10 → ceiling = 66
    const r = assess(facts({ puc: 100, fr: 5, sp: 5, proposed: 60 }));
    expect(r.outcome).toBe(WITHIN_CEILING);
    expect(r.ceiling.rupees).toBe(Money.crore(66).rupees);
  });

  it("ceiling uses FR+SP when that is higher", () => {
    // PUC=10, FR=50, SP=10 → 60% of 70 = 42, 100% of 60 = 60 → ceiling = 60
    const r = assess(facts({ puc: 10, fr: 50, sp: 10, proposed: 50 }));
    expect(r.outcome).toBe(WITHIN_CEILING);
    expect(r.ceiling.rupees).toBe(Money.crore(60).rupees);
  });

  it("exactly at ceiling is within", () => {
    const r = assess(facts({ proposed: 25 }));
    expect(r.outcome).toBe(WITHIN_CEILING);
  });

  it("basis mentions s.186(2)", () => {
    const r = assess(facts({ proposed: 10 }));
    expect(r.basis).toContain("s.186(2)");
  });
});
