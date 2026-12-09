import { describe, it, expect } from "vitest";
import { Budget, BudgetExhausted, COST_PAISE } from "../budgetGate.js";

describe("budgetGate", () => {
  it("tracks spend in paise", () => {
    const b = new Budget(10); // ₹10
    b.charge("ocr", 500);
    expect(b.spentPaise).toBe(500);
    expect(b.remainingPaise).toBe(500);
    expect(b.spentInr).toBe(5);
  });

  it("throws BudgetExhausted when call would exceed cap", () => {
    const b = new Budget(1); // ₹1 = 100 paise
    b.charge("a", 80);
    expect(() => b.charge("b", 30)).toThrow(BudgetExhausted);
    expect(b.spentPaise).toBe(80); // second charge not recorded
  });

  it("gate alone does not record", () => {
    const b = new Budget(1);
    b.gate("check", 50);
    expect(b.spentPaise).toBe(0);
  });

  it("record alone does not gate", () => {
    const b = new Budget(1);
    b.record("forced", 200);
    expect(b.spentPaise).toBe(200); // over cap but allowed
  });

  it("log tracks entries", () => {
    const b = new Budget(100);
    b.charge("ocr", 85);
    b.charge("llm", 170);
    expect(b.log).toHaveLength(2);
    expect(b.log[0].task).toBe("ocr");
    expect(b.log[1].costPaise).toBe(170);
  });

  it("remaining never goes negative", () => {
    const b = new Budget(0);
    expect(b.remainingPaise).toBe(0);
  });

  it("COST_PAISE has known entries", () => {
    expect(COST_PAISE["azure-di-layout-page"]).toBe(85);
    expect(COST_PAISE["llm-high-1k-tokens"]).toBe(170);
  });

  it("BudgetExhausted message includes INR amounts", () => {
    const e = new BudgetExhausted(900, 1000, 200);
    expect(e.message).toContain("₹9.00");
    expect(e.message).toContain("₹10.00");
    expect(e.message).toContain("₹2.00");
  });
});
