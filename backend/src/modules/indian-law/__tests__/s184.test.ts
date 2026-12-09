import { describe, it, expect } from "vitest";
import {
  EntityGraph, KIND_INDIVIDUAL, KIND_COMPANY,
  REL_PARTNER_IN, REL_MEMBER_OF, REL_HOLDS_SHARES_IN,
  REL_PROMOTER_OF, REL_MANAGER_OF, REL_CEO_OF,
  REL_DIRECTOR_OF,
} from "../entityGraph.js";
import { assess, INTERESTED, NOT_INTERESTED, UNKNOWN } from "../s184.js";

function baseGraph() {
  return new EntityGraph()
    .withEntity({ id: "dir1", kind: KIND_INDIVIDUAL })
    .withEntity({ id: "counterparty", kind: KIND_COMPANY });
}

function declareAllComplete(g: EntityGraph, entity: string): EntityGraph {
  return g
    .declareComplete(entity, REL_PARTNER_IN)
    .declareComplete(entity, REL_MEMBER_OF)
    .declareComplete(entity, REL_HOLDS_SHARES_IN)
    .declareComplete(entity, REL_PROMOTER_OF)
    .declareComplete(entity, REL_MANAGER_OF)
    .declareComplete(entity, REL_CEO_OF);
}

describe("s184 — director interest", () => {
  it("partner triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_PARTNER_IN, dst: "counterparty" })
      .declareComplete("dir1", REL_PARTNER_IN);
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers).toContain("partner in the counterparty firm");
  });

  it("member triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_MEMBER_OF, dst: "counterparty" })
      .declareComplete("dir1", REL_MEMBER_OF);
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers).toContain("member of the counterparty body");
  });

  // s.184(2): "more than two per cent" = strictly > 2%, not >= 2%
  it("> 2% shareholding triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 3.5 })
      .declareComplete("dir1", REL_HOLDS_SHARES_IN);
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers[0]).toContain("3.5%");
  });

  it("exactly 2% does NOT trigger (statutory: 'more than two per cent')", () => {
    const g = declareAllComplete(
      baseGraph()
        .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 2.0 }),
      "dir1",
    );
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(NOT_INTERESTED);
  });

  it("< 2% shareholding does NOT trigger", () => {
    const g = declareAllComplete(
      baseGraph()
        .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 1.9 }),
      "dir1",
    );
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(NOT_INTERESTED);
  });

  it("NOT_INTERESTED requires completeness", () => {
    const g = baseGraph()
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_MEMBER_OF);
    // shareholding/promoter/manager/CEO not complete → UNKNOWN
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(UNKNOWN);
  });

  it("fully complete with no edges → NOT_INTERESTED", () => {
    const g = declareAllComplete(baseGraph(), "dir1");
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(NOT_INTERESTED);
  });

  it("multiple triggers accumulate", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_PARTNER_IN, dst: "counterparty" })
      .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 5 });
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers.length).toBe(2);
  });

  it("bare directorship is NOT a trigger", () => {
    const g = declareAllComplete(
      baseGraph()
        .withRelationship({ src: "dir1", rel: REL_DIRECTOR_OF, dst: "counterparty" }),
      "dir1",
    );
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(NOT_INTERESTED);
  });

  // ── s.184(2)(a) new relationship types ────────────────────────────────

  it("promoter triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_PROMOTER_OF, dst: "counterparty" });
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers).toContain("promoter of the counterparty body corporate");
  });

  it("manager triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_MANAGER_OF, dst: "counterparty" });
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers).toContain("manager of the counterparty body corporate");
  });

  it("CEO triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_CEO_OF, dst: "counterparty" });
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers).toContain("CEO of the counterparty body corporate");
  });

  // ── s.184(2)(a) combined holding with another director ────────────────

  it("combined holding > 2% triggers interest when company is supplied", () => {
    const g = new EntityGraph()
      .withEntity({ id: "dir1", kind: KIND_INDIVIDUAL })
      .withEntity({ id: "dir2", kind: KIND_INDIVIDUAL })
      .withEntity({ id: "company", kind: KIND_COMPANY })
      .withEntity({ id: "counterparty", kind: KIND_COMPANY })
      .withRelationship({ src: "dir1", rel: REL_DIRECTOR_OF, dst: "company" })
      .withRelationship({ src: "dir2", rel: REL_DIRECTOR_OF, dst: "company" })
      .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 1.5 })
      .withRelationship({ src: "dir2", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 1.0 })
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_MEMBER_OF)
      .declareComplete("dir1", REL_PROMOTER_OF)
      .declareComplete("dir1", REL_MANAGER_OF)
      .declareComplete("dir1", REL_CEO_OF);
    const r = assess(g, "dir1", "counterparty", "company");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers[0]).toContain("combined");
    expect(r.triggers[0]).toContain("2.5%");
  });

  it("combined holding exactly 2% does NOT trigger", () => {
    const g = declareAllComplete(
      new EntityGraph()
        .withEntity({ id: "dir1", kind: KIND_INDIVIDUAL })
        .withEntity({ id: "dir2", kind: KIND_INDIVIDUAL })
        .withEntity({ id: "company", kind: KIND_COMPANY })
        .withEntity({ id: "counterparty", kind: KIND_COMPANY })
        .withRelationship({ src: "dir1", rel: REL_DIRECTOR_OF, dst: "company" })
        .withRelationship({ src: "dir2", rel: REL_DIRECTOR_OF, dst: "company" })
        .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 1.0 })
        .withRelationship({ src: "dir2", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 1.0 }),
      "dir1",
    );
    const r = assess(g, "dir1", "counterparty", "company");
    expect(r.result).toBe(NOT_INTERESTED);
  });

  // ── missingEvidence surface ───────────────────────────────────────────

  it("INTERESTED result lists disclosure and abstention as missing evidence", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_PARTNER_IN, dst: "counterparty" });
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.missingEvidence.length).toBe(2);
    expect(r.missingEvidence[0]).toContain("disclosed");
    expect(r.missingEvidence[1]).toContain("abstained");
  });

  it("NOT_INTERESTED result has empty missingEvidence", () => {
    const g = declareAllComplete(baseGraph(), "dir1");
    const r = assess(g, "dir1", "counterparty");
    expect(r.missingEvidence).toEqual([]);
  });
});
