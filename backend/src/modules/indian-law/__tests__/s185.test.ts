import { describe, it, expect } from "vitest";
import {
  EntityGraph, KIND_INDIVIDUAL, KIND_COMPANY,
  REL_DIRECTOR_OF, REL_RELATIVE_OF, REL_PARTNER_IN, REL_CONTROLS,
} from "../entityGraph.js";
import { assess, PROHIBITED, CONDITIONAL, NOT_CAUGHT, UNKNOWN, EXEMPT } from "../s185.js";

function mkGraph() {
  return new EntityGraph()
    .withEntity({ id: "company", kind: KIND_COMPANY })
    .withEntity({ id: "dir1", kind: KIND_INDIVIDUAL })
    .withEntity({ id: "recipient", kind: KIND_INDIVIDUAL })
    .withRelationship({ src: "dir1", rel: REL_DIRECTOR_OF, dst: "company" })
    .declareCompleteInto("company", REL_DIRECTOR_OF);
}

describe("s185 — loans to directors", () => {
  it("loan to a director is PROHIBITED", () => {
    const g = mkGraph();
    const r = assess(g, { company: "company", recipient: "dir1" });
    expect(r.outcome).toBe(PROHIBITED);
    expect(r.basis).toContain("s.185(1)");
  });

  it("loan to a relative of director is PROHIBITED", () => {
    const g = mkGraph()
      .withRelationship({ src: "dir1", rel: REL_RELATIVE_OF, dst: "recipient" })
      .declareComplete("dir1", REL_RELATIVE_OF);
    const r = assess(g, { company: "company", recipient: "recipient" });
    expect(r.outcome).toBe(PROHIBITED);
    expect(r.reasons[0]).toContain("relative");
  });

  it("loan to a firm where director is partner is PROHIBITED", () => {
    const g = mkGraph()
      .withEntity({ id: "firm", kind: KIND_COMPANY })
      .withRelationship({ src: "dir1", rel: REL_PARTNER_IN, dst: "firm" })
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_RELATIVE_OF);
    const r = assess(g, { company: "company", recipient: "firm" });
    expect(r.outcome).toBe(PROHIBITED);
  });

  it("loan to entity controlled by director is CONDITIONAL", () => {
    const g = mkGraph()
      .withEntity({ id: "target", kind: KIND_COMPANY })
      .withRelationship({ src: "dir1", rel: REL_CONTROLS, dst: "target" })
      .declareComplete("dir1", REL_RELATIVE_OF)
      .declareComplete("dir1", REL_PARTNER_IN);
    const r = assess(g, { company: "company", recipient: "target" });
    expect(r.outcome).toBe(CONDITIONAL);
    expect(r.basis).toContain("s.185(2)");
  });

  it("loan to unrelated entity with complete graph is NOT_CAUGHT", () => {
    const g = mkGraph()
      .declareComplete("dir1", REL_RELATIVE_OF)
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_CONTROLS)
      .declareComplete("dir1", REL_DIRECTOR_OF);
    const r = assess(g, { company: "company", recipient: "recipient" });
    expect(r.outcome).toBe(NOT_CAUGHT);
  });

  it("incomplete director list → UNKNOWN", () => {
    const g = new EntityGraph()
      .withEntity({ id: "company", kind: KIND_COMPANY })
      .withEntity({ id: "dir1", kind: KIND_INDIVIDUAL })
      .withEntity({ id: "recipient", kind: KIND_INDIVIDUAL })
      .withRelationship({ src: "dir1", rel: REL_DIRECTOR_OF, dst: "company" })
      // NOT declaring complete
      .declareComplete("dir1", REL_RELATIVE_OF)
      .declareComplete("dir1", REL_PARTNER_IN);
    const r = assess(g, { company: "company", recipient: "recipient" });
    expect(r.outcome).toBe(UNKNOWN);
    expect(r.basis).toContain("full set of directors");
  });

  it("WOS is EXEMPT", () => {
    const g = mkGraph();
    const r = assess(g, { company: "company", recipient: "dir1", isWos: true });
    expect(r.outcome).toBe(EXEMPT);
  });

  it("ordinary business lender is EXEMPT", () => {
    const g = mkGraph();
    const r = assess(g, { company: "company", recipient: "dir1", isOrdinaryBusinessLender: true });
    expect(r.outcome).toBe(EXEMPT);
  });

  it("unknown relative status → UNKNOWN (not NOT_CAUGHT)", () => {
    const g = mkGraph()
      // dir1's relatives NOT declared complete → unknown
      .declareComplete("dir1", REL_PARTNER_IN);
    const r = assess(g, { company: "company", recipient: "recipient" });
    expect(r.outcome).toBe(UNKNOWN);
  });
});
