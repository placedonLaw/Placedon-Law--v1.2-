import { describe, it, expect } from "vitest";
import {
  listLegalSources,
  type UpstreamSourceGrant,
} from "../modules/legal-research/legalResearch.policy";

describe("G4: Legal source registry invariants", () => {
  const sources = listLegalSources();

  it("catalog contains at least the 4 initial Indian sources", () => {
    expect(sources.length).toBeGreaterThanOrEqual(4);
    const ids = sources.map((s) => s.id);
    expect(ids).toContain("in.companies_act_2013");
    expect(ids).toContain("in.supreme_court");
    expect(ids).toContain("in.high_courts");
    expect(ids).toContain("in.public_web");
  });

  it("every source has a valid tier", () => {
    for (const s of sources) {
      expect(["HELD", "LICENSED", "OFFICIAL_LIVE", "PUBLIC"]).toContain(s.tier);
    }
  });

  it("all sources default to NOT_CONNECTED until upstream grants arrive", () => {
    for (const s of sources) {
      expect(s.availability).toBe("NOT_CONNECTED");
    }
  });

  it("all rights default to UNKNOWN until verified", () => {
    for (const s of sources) {
      for (const right of Object.values(s.rights)) {
        expect(right).toBe("UNKNOWN");
      }
    }
  });

  it("defaultFor is empty when source is NOT_CONNECTED", () => {
    for (const s of sources) {
      if (s.availability === "NOT_CONNECTED") {
        expect(s.defaultFor).toHaveLength(0);
      }
    }
  });

  it("upstream grant overrides availability and rights", () => {
    const grants: UpstreamSourceGrant[] = [
      {
        id: "in.companies_act_2013",
        availability: "AVAILABLE",
        rights: {
          commercialUse: "ALLOWED",
          aiProcessing: "ALLOWED",
          display: "ALLOWED",
          cacheEvidenceText: "ALLOWED",
        },
      },
    ];
    const merged = listLegalSources(grants);
    const ca2013 = merged.find((s) => s.id === "in.companies_act_2013")!;
    expect(ca2013.availability).toBe("AVAILABLE");
    expect(ca2013.rights.commercialUse).toBe("ALLOWED");
    expect(ca2013.defaultFor.length).toBeGreaterThan(0);
  });

  it("public_web requires explicit consent", () => {
    const pub = sources.find((s) => s.id === "in.public_web")!;
    expect(pub.requiresPublicConsent).toBe(true);
  });

  it("non-public sources do not require consent by default", () => {
    const nonPublic = sources.filter((s) => s.tier !== "PUBLIC");
    for (const s of nonPublic) {
      expect(s.requiresPublicConsent).toBeFalsy();
    }
  });
});
