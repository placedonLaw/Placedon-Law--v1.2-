import { describe, it, expect } from "vitest";
import { Money } from "../companyProfile.js";
import { assess, WITHIN_LIMIT, EXCEEDS_NEEDS_SR, EXEMPT } from "../s180.js";

function facts(overrides: {
  puc?: number; fr?: number; sp?: number;
  proposed?: number; tempBanker?: boolean;
}) {
  return {
    paidUpCapital: Money.crore(overrides.puc ?? 10),
    freeReserves: Money.crore(overrides.fr ?? 5),
    securitiesPremium: Money.crore(overrides.sp ?? 2),
    proposedAmount: Money.crore(overrides.proposed ?? 10),
    isTempBankerLoan: overrides.tempBanker,
  };
}

describe("s180 — borrowing limit", () => {
  it("within limit: proposed <= PUC + FR + SP", () => {
    const r = assess(facts({ proposed: 17 })); // limit = 10+5+2 = 17cr
    expect(r.outcome).toBe(WITHIN_LIMIT);
    expect(r.limit.rupees).toBe(Money.crore(17).rupees);
  });

  it("exactly at limit is within", () => {
    const r = assess(facts({ puc: 10, fr: 5, sp: 5, proposed: 20 }));
    expect(r.outcome).toBe(WITHIN_LIMIT);
  });

  it("exceeds limit needs special resolution", () => {
    const r = assess(facts({ proposed: 18 })); // 18 > 17
    expect(r.outcome).toBe(EXCEEDS_NEEDS_SR);
    expect(r.basis).toContain("special resolution");
  });

  it("temporary banker loan is exempt regardless of amount", () => {
    const r = assess(facts({ proposed: 1000, tempBanker: true }));
    expect(r.outcome).toBe(EXEMPT);
  });

  it("non-temp banker loan above limit is not exempt", () => {
    const r = assess(facts({ proposed: 1000, tempBanker: false }));
    expect(r.outcome).toBe(EXCEEDS_NEEDS_SR);
  });

  it("zero borrowing is within limit", () => {
    const r = assess(facts({ proposed: 0 }));
    expect(r.outcome).toBe(WITHIN_LIMIT);
  });

  it("limit with all zeros is zero", () => {
    const r = assess(facts({ puc: 0, fr: 0, sp: 0, proposed: 1 }));
    expect(r.outcome).toBe(EXCEEDS_NEEDS_SR);
    expect(r.limit.rupees).toBe(0);
  });
});
