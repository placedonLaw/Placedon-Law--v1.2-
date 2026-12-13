import { describe, it, expect, afterEach } from "vitest";
import { Money } from "../companyProfile.js";
import {
  allThresholds, held, lookup, operativeSmallCompanyLimits,
  ThresholdUnavailable, VERIFIED, CORROBORATED, UNRESOLVED,
  _stubPrescribedState,
} from "../prescribedThresholds.js";
import type { ProvenanceState } from "../prescribedThresholds.js";

describe("prescribedThresholds", () => {
  let restore: (() => void) | null = null;
  afterEach(() => { restore?.(); restore = null; });

  it("the statutory floor is ₹50 lakh (VERIFIED, always servable)", () => {
    const t = lookup("small_company.paid_up_capital.statutory_floor", "2026-08-31");
    expect(t.amount.rupees).toBe(Money.lakh(50).rupees);
    expect(t.state).toBe(VERIFIED);
  });

  it("the turnover ceiling is ₹100 crore (VERIFIED)", () => {
    const t = lookup("small_company.turnover.prescription_ceiling", "2026-08-31");
    expect(t.amount.rupees).toBe(Money.crore(100).rupees);
  });

  it("every threshold names its instrument and source", () => {
    for (const t of allThresholds()) {
      expect(t.instrument).toBeTruthy();
      expect(t.sourceUrl).toBeTruthy();
    }
  });

  it("every threshold carries a provenance state", () => {
    const valid = new Set([VERIFIED, CORROBORATED, UNRESOLVED]);
    for (const t of allThresholds()) {
      expect(valid.has(t.state)).toBe(true);
    }
  });

  it("the Act's limbs are keyed as floor/ceiling, never as the operative amount", () => {
    const actBounds = allThresholds().filter(
      (t) => t.instrument.startsWith("Companies Act"),
    );
    for (const t of actBounds) {
      expect(t.key.includes("floor") || t.key.includes("ceiling")).toBe(true);
    }
  });

  it("one prescribed capital amount covers a 2024 date", () => {
    const rec = held("small_company.paid_up_capital.prescribed", "2024-06-01");
    expect(rec.length).toBe(1);
    expect(rec[0].amount.rupees).toBe(Money.crore(4).rupees);
    expect(rec[0].note.length).toBeGreaterThan(0);
  });

  it("by default, prescribed amounts are UNRESOLVED (not servable)", () => {
    const rec = held("small_company.paid_up_capital.prescribed", "2024-06-01");
    expect(rec[0].state).toBe(UNRESOLVED);
    expect(() => operativeSmallCompanyLimits("2024-06-01")).toThrow(ThresholdUnavailable);
  });

  it("stubbed as CORROBORATED, the 2022-window limits serve", () => {
    restore = _stubPrescribedState(CORROBORATED, "test stub");
    const [cap, turn] = operativeSmallCompanyLimits("2024-06-01");
    expect(cap.rupees).toBe(Money.crore(4).rupees);
    expect(turn.rupees).toBe(Money.crore(40).rupees);
  });

  // ── supersession boundary ──
  it("the day before 880(E), ₹4 crore is the only record", () => {
    const before = held("small_company.paid_up_capital.prescribed", "2025-11-30");
    expect(before.map((t) => t.amount.rupees)).toEqual([Money.crore(4).rupees]);
  });

  it("from 01-12-2025 only G.S.R. 880(E) covers the date", () => {
    const after = held("small_company.paid_up_capital.prescribed", "2025-12-01");
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((t) => t.instrument.includes("880(E)"))).toBe(true);
  });

  it("stubbed CORROBORATED: 880(E) commencement serves ₹10 crore", () => {
    restore = _stubPrescribedState(CORROBORATED, "test stub");
    const [cap] = operativeSmallCompanyLimits("2025-12-01");
    expect(cap.rupees).toBe(Money.crore(10).rupees);
  });

  it("stubbed CORROBORATED: a 2024 date still gets the 2022 figure", () => {
    restore = _stubPrescribedState(CORROBORATED, "test stub");
    const [cap] = operativeSmallCompanyLimits("2024-06-01");
    expect(cap.rupees).toBe(Money.crore(4).rupees);
  });

  it("the superseded ₹4 crore figure is never servable on a 2026 date", () => {
    restore = _stubPrescribedState(CORROBORATED, "test stub");
    const recs = held("small_company.paid_up_capital.prescribed", "2026-09-09");
    const servable4cr = recs.filter(
      (t) => t.amount.rupees === Money.crore(4).rupees && (t.state === CORROBORATED || t.state === VERIFIED),
    );
    expect(servable4cr.length).toBe(0);
  });

  it("the 2022 prescription does not reach a date before it was made", () => {
    expect(held("small_company.turnover.prescribed", "2022-09-14").length).toBe(0);
    expect(held("small_company.turnover.prescribed", "2022-09-15").length).toBeGreaterThan(0);
  });

  it("an unknown key raises ThresholdUnavailable", () => {
    expect(() => lookup("small_company.net_worth.prescribed", "2026-08-31"))
      .toThrow(ThresholdUnavailable);
  });

  it("ThresholdUnavailable carries key and held", () => {
    try {
      lookup("small_company.net_worth.prescribed", "2026-08-31");
    } catch (e) {
      expect(e).toBeInstanceOf(ThresholdUnavailable);
      expect((e as ThresholdUnavailable).key).toBe("small_company.net_worth.prescribed");
      expect((e as ThresholdUnavailable).held).toEqual([]);
      expect(String(e)).toContain("no instrument on record");
    }
  });

  it("does not fall back to the statutory floor in operativeSmallCompanyLimits", () => {
    expect(() => operativeSmallCompanyLimits("2026-08-31")).toThrow(ThresholdUnavailable);
  });
});
