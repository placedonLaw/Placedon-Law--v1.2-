import { describe, it, expect } from "vitest";
import {
  EntityGraph, KIND_INDIVIDUAL, KIND_COMPANY,
  REL_PARTNER_IN, REL_MEMBER_OF, REL_HOLDS_SHARES_IN,
} from "../entityGraph.js";
import { assess, INTERESTED, NOT_INTERESTED, UNKNOWN } from "../s184.js";

function baseGraph() {
  return new EntityGraph()
    .withEntity({ id: "dir1", kind: KIND_INDIVIDUAL })
    .withEntity({ id: "counterparty", kind: KIND_COMPANY });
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

  it(">= 2% shareholding triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 3.5 })
      .declareComplete("dir1", REL_HOLDS_SHARES_IN);
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
    expect(r.triggers[0]).toContain("3.5%");
  });

  it("exactly 2% triggers interest", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 2.0 })
      .declareComplete("dir1", REL_HOLDS_SHARES_IN);
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(INTERESTED);
  });

  it("< 2% shareholding does NOT trigger", () => {
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: REL_HOLDS_SHARES_IN, dst: "counterparty", percent: 1.9 })
      .declareComplete("dir1", REL_HOLDS_SHARES_IN)
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_MEMBER_OF);
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(NOT_INTERESTED);
  });

  it("NOT_INTERESTED requires completeness", () => {
    const g = baseGraph()
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_MEMBER_OF);
    // shareholding not complete → UNKNOWN
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(UNKNOWN);
  });

  it("fully complete with no edges → NOT_INTERESTED", () => {
    const g = baseGraph()
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_MEMBER_OF)
      .declareComplete("dir1", REL_HOLDS_SHARES_IN);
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
    // dir1 is a director of counterparty — but that's not an s.184(2) trigger
    const g = baseGraph()
      .withRelationship({ src: "dir1", rel: "DIRECTOR_OF" as any, dst: "counterparty" })
      .declareComplete("dir1", REL_PARTNER_IN)
      .declareComplete("dir1", REL_MEMBER_OF)
      .declareComplete("dir1", REL_HOLDS_SHARES_IN);
    const r = assess(g, "dir1", "counterparty");
    expect(r.result).toBe(NOT_INTERESTED);
  });
});
