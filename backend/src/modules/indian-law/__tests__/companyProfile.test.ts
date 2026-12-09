import { describe, it, expect } from "vitest";
import {
  Money,
  FigureYearError,
  type CompanyProfile,
  type Figure,
  profileGet,
  amountFor,
  unknowns,
  known,
} from "../companyProfile.js";

describe("Money", () => {
  it("4 crore is 40,000,000 rupees", () => {
    expect(Money.crore(4).rupees).toBe(40_000_000);
  });

  it("50 lakh is 5,000,000 rupees", () => {
    expect(Money.lakh(50).rupees).toBe(5_000_000);
  });

  it("crore renders back", () => {
    expect(Money.crore(4).toString()).toBe("₹4 crore");
  });

  it("lakh renders back", () => {
    expect(Money.lakh(50).toString()).toBe("₹50 lakh");
  });

  it("4 crore is not 4 — the scaling bug this exists to prevent", () => {
    expect(Money.crore(4).rupees).not.toBe(4);
  });

  it("a float rupee amount is refused", () => {
    expect(() => new Money(4.5)).toThrow(TypeError);
  });
});

describe("CompanyProfile", () => {
  const profile: CompanyProfile = {
    companyClass: "private",
    incorporationDate: "2019-06-01",
    asOf: "2026-08-31",
    paidUpCapital: { amount: Money.crore(2), financialYear: "2024-25" },
    turnover: { amount: Money.crore(30), financialYear: "2024-25" },
    latestFinancialYear: "2024-25",
  };

  it("an unsupplied figure is null via profileGet", () => {
    expect(profileGet(profile, "netWorth")).toBeNull();
  });

  it("an unsupplied figure is listed as unknown", () => {
    expect(unknowns(profile)).toContain("netWorth");
  });

  it("a supplied figure is not unknown", () => {
    expect(unknowns(profile)).not.toContain("paidUpCapital");
  });

  it("profileGet returns rupees for a Figure field", () => {
    expect(profileGet(profile, "paidUpCapital")).toBe(20_000_000);
  });

  it("amountFor reads for the matching financial year", () => {
    expect(amountFor(profile, "turnover", "2024-25")).toBe(300_000_000);
  });

  it("amountFor refuses a figure from the wrong year", () => {
    expect(() => amountFor(profile, "turnover", "2023-24")).toThrow(
      FigureYearError,
    );
  });

  it("amountFor returns null for an unknown figure", () => {
    expect(amountFor(profile, "netWorth", "2024-25")).toBeNull();
  });

  it("known() reports supplied facts", () => {
    expect(known(profile, "paidUpCapital", "turnover")).toBe(true);
  });

  it("known() is false when any is missing", () => {
    expect(known(profile, "paidUpCapital", "netWorth")).toBe(false);
  });
});
