import { describe, it, expect } from "vitest";
import {
  EntityGraph, KIND_COMPANY, KIND_INDIVIDUAL,
  REL_DIRECTOR_OF, REL_RELATIVE_OF, REL_CONTROLS,
  REL_HOLDS_SHARES_IN, REL_PARTNER_IN,
  ANSWER_YES, ANSWER_NO, ANSWER_UNKNOWN,
} from "../entityGraph.js";

describe("EntityGraph", () => {
  const g = new EntityGraph()
    .withEntity({ id: "acme", kind: KIND_COMPANY })
    .withEntity({ id: "alice", kind: KIND_INDIVIDUAL })
    .withEntity({ id: "bob", kind: KIND_INDIVIDUAL })
    .withEntity({ id: "carol", kind: KIND_INDIVIDUAL })
    .withRelationship({ src: "alice", rel: REL_DIRECTOR_OF, dst: "acme" })
    .withRelationship({ src: "bob", rel: REL_HOLDS_SHARES_IN, dst: "acme", percent: 51 })
    .withRelationship({ src: "alice", rel: REL_RELATIVE_OF, dst: "bob" });

  it("knows alice is a director of acme", () => {
    expect(g.isDirector("alice", "acme")).toBe(ANSWER_YES);
  });

  it("does not know whether bob is a director (no completeness)", () => {
    expect(g.isDirector("bob", "acme")).toBe(ANSWER_UNKNOWN);
  });

  it("says NO for bob once completeness is declared on acme's directors", () => {
    const gc = g.declareCompleteInto("acme", REL_DIRECTOR_OF);
    expect(gc.isDirector("bob", "acme")).toBe(ANSWER_NO);
    expect(gc.isDirector("alice", "acme")).toBe(ANSWER_YES);
  });

  it("says NO from the OUT side too", () => {
    const gc = g.declareComplete("bob", REL_DIRECTOR_OF);
    expect(gc.isDirector("bob", "acme")).toBe(ANSWER_NO);
  });

  it("finds directors of acme", () => {
    expect(g.directorsOf("acme")).toEqual(["alice"]);
  });

  it("knows alice and bob are relatives (symmetric)", () => {
    expect(g.areRelatives("alice", "bob")).toBe(ANSWER_YES);
    expect(g.areRelatives("bob", "alice")).toBe(ANSWER_YES);
  });

  it("does not know whether alice and carol are relatives", () => {
    expect(g.areRelatives("alice", "carol")).toBe(ANSWER_UNKNOWN);
  });

  it("says NO for relatives once completeness is declared", () => {
    const gc = g.declareComplete("carol", REL_RELATIVE_OF);
    expect(gc.areRelatives("carol", "alice")).toBe(ANSWER_NO);
  });

  it("reads shareholding percent", () => {
    expect(g.shareholding("bob", "acme")).toBe(51);
    expect(g.shareholding("alice", "acme")).toBeNull();
  });

  it("reads entity kind", () => {
    expect(g.entityKind("acme")).toBe(KIND_COMPANY);
    expect(g.entityKind("alice")).toBe(KIND_INDIVIDUAL);
    expect(g.entityKind("unknown")).toBeNull();
  });

  it("is immutable: withEntity returns a new graph", () => {
    const g2 = g.withEntity({ id: "dave", kind: KIND_INDIVIDUAL });
    expect(g2.entities.length).toBe(g.entities.length + 1);
    expect(g.entities.length).toBe(4);
  });

  it("adding a duplicate entity is a no-op", () => {
    const g2 = g.withEntity({ id: "alice", kind: KIND_INDIVIDUAL });
    expect(g2).toBe(g);
  });

  it("rejects self-relationships", () => {
    expect(() => g.withRelationship({ src: "alice", rel: REL_PARTNER_IN, dst: "alice" }))
      .toThrow("to itself");
  });

  it("rejects relationships to unknown entities", () => {
    expect(() => g.withRelationship({ src: "alice", rel: REL_CONTROLS, dst: "unknown" }))
      .toThrow("unknown");
  });

  it("rejects percent outside [0,100]", () => {
    expect(() => g.withRelationship({ src: "alice", rel: REL_HOLDS_SHARES_IN, dst: "acme", percent: 150 }))
      .toThrow("[0,100]");
  });

  it("rejects empty entity id", () => {
    expect(() => g.withEntity({ id: "", kind: KIND_COMPANY })).toThrow("non-empty");
  });

  it("controllers query works", () => {
    const gc = g.withRelationship({ src: "alice", rel: REL_CONTROLS, dst: "acme" });
    expect(gc.controllersOf("acme")).toEqual(["alice"]);
  });

  it("out and into queries", () => {
    expect(g.out("alice", REL_DIRECTOR_OF).length).toBe(1);
    expect(g.into("acme", REL_DIRECTOR_OF).length).toBe(1);
    expect(g.out("carol", REL_DIRECTOR_OF).length).toBe(0);
  });

  it("completeInto accessor", () => {
    expect(g.completeInto("acme", REL_DIRECTOR_OF)).toBe(false);
    const gc = g.declareCompleteInto("acme", REL_DIRECTOR_OF);
    expect(gc.completeInto("acme", REL_DIRECTOR_OF)).toBe(true);
  });

  it("declaring completeness twice is idempotent", () => {
    const gc1 = g.declareComplete("alice", REL_DIRECTOR_OF);
    const gc2 = gc1.declareComplete("alice", REL_DIRECTOR_OF);
    expect(gc2).toBe(gc1);
  });
});
