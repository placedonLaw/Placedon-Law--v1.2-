import { describe, it, expect } from "vitest";
import {
  BODIES,
  OBLIGATION_BODY,
  PRACTICE_AREA_BODIES,
  body,
  inCorpus,
  currentOnly,
  declaredUnheld,
  bodiesForPracticeArea,
  scopeForPracticeArea,
  refusalFor,
  coverage,
  reportText,
  IN_CORPUS,
  CURRENT_ONLY,
  DECLARED,
  OUT_OF_SCOPE,
} from "../scope.js";

describe("scope", () => {
  // ── THE INVARIANT ─────────────────────────────────────────────────────
  it("every obligation declares which body of law it belongs to", () => {
    for (const id of Object.keys(OBLIGATION_BODY)) {
      expect(OBLIGATION_BODY[id]).toBeTruthy();
    }
  });

  it("no obligation is decided against a body we do not hold", () => {
    for (const [id, bodyKey] of Object.entries(OBLIGATION_BODY)) {
      const b = body(bodyKey);
      expect(b.status).toBe(IN_CORPUS);
    }
  });

  // ── declared areas refuse, naming the body and the gap ────────────────
  it("declared-but-unheld bodies refuse with a clear message", () => {
    for (const b of declaredUnheld()) {
      const r = refusalFor(b.key);
      expect(r).toContain("no instrument has been acquired");
      expect(r).toContain("not a finding that no obligation applies");
    }
  });

  // ── an in-corpus body is answered, not refused ────────────────────────
  it("asking for a refusal on a held body throws", () => {
    expect(() => refusalFor("CA2013")).toThrow("answered, not refused");
  });

  // ── out of scope is distinct from declared ────────────────────────────
  it("an out-of-scope body says so", () => {
    const r = refusalFor("POSH");
    expect(r).toContain("outside this product's scope");
    expect(r).toContain("Retired product direction");
  });

  // ── exactly one body decides obligations ──────────────────────────────
  it("exactly one body is IN_CORPUS", () => {
    const held = inCorpus();
    expect(held).toHaveLength(1);
    expect(held[0].key).toBe("CA2013");
  });

  // ── CURRENT_ONLY: text held, history not ──────────────────────────────
  it("SEBI LODR is held as a consolidation", () => {
    const co = currentOnly();
    expect(co.map((b) => b.key)).toEqual(["SEBI_LODR"]);
  });

  it("a consolidation's refusal says why", () => {
    const r = refusalFor("SEBI_LODR");
    expect(r).toContain("snapshot, not a history");
  });

  // ── practice area mapping ─────────────────────────────────────────────
  it("every practice area key maps to declared bodies", () => {
    for (const [area, keys] of Object.entries(PRACTICE_AREA_BODIES)) {
      for (const k of keys) {
        expect(() => body(k)).not.toThrow();
      }
      const got = bodiesForPracticeArea(area);
      expect(got).toHaveLength(keys.length);
    }
  });

  it("null practice area returns all non-excluded bodies", () => {
    const all = bodiesForPracticeArea(null);
    expect(all.every((b) => b.status !== OUT_OF_SCOPE)).toBe(true);
    expect(all.length).toBe(
      BODIES.filter((b) => b.status !== OUT_OF_SCOPE).length,
    );
  });

  it("scopeForPracticeArea groups correctly", () => {
    const grouped = scopeForPracticeArea("corporate");
    expect(grouped.answerable.some((b) => b.key === "CA2013")).toBe(true);
    expect(grouped.declared.some((b) => b.key === "LLP2008")).toBe(true);
  });

  // ── widening declares substantially more than it holds ────────────────
  it("the widening declares substantially more than it holds", () => {
    expect(declaredUnheld().length).toBeGreaterThanOrEqual(7);
  });

  it("every body carries a note and covers text", () => {
    for (const b of BODIES) {
      expect(b.note.trim().length).toBeGreaterThan(0);
      expect(b.covers.trim().length).toBeGreaterThan(0);
    }
  });

  // ── an unknown key raises ─────────────────────────────────────────────
  it("an undeclared body throws, listing what is declared", () => {
    expect(() => body("GST")).toThrow("Declared:");
  });

  it("the report states DECLARED is a refusal", () => {
    expect(reportText()).toContain("active refusal");
  });

  it("coverage reports held vs in-scope count", () => {
    expect(coverage()).toMatch(/\d+ of \d+ in-scope bodies/);
  });
});
