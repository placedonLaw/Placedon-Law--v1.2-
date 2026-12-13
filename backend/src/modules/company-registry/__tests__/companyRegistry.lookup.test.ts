import { describe, expect, it, vi } from "vitest";
import {
  buildComplianceProfileFromFacts,
  createDataGovCompanyRegistry,
  resolveCompanyIdentity,
} from "../companyRegistry.lookup";

describe("companyRegistry lookup & compliance profile hydration", () => {
  it("resolves an exact CIN match from data.gov.in leads and preserves sourceUpdatedAt lag metadata", async () => {
    const retrieveMca = vi.fn(async () => [
      {
        id: "mca-1",
        sourceId: "in.mca_company_master",
        sourceVersion: "data-gov-in-v1",
        title: "ACME LEGAL TECH PRIVATE LIMITED",
        url: "https://data.gov.in/catalog/company-master-data",
        text: [
          "CompanyName: ACME LEGAL TECH PRIVATE LIMITED",
          "CIN: U72900MH2015PTC261234",
          "CompanyStatus: Active",
          "ROC: RoC-Mumbai",
          "DateofIncorporation: 14/08/2015",
          "RegisteredAddress: Mumbai, Maharashtra",
          "Updated: 2026-11-30",
        ].join(" | "),
        authorizedForRequest: true,
      },
    ]);

    const result = await resolveCompanyIdentity(
      { cin: "u72900mh2015ptc261234" },
      { retrieveMca, now: () => new Date("2026-12-13T00:00:00.000Z") },
    );

    expect(result.status).toBe("RESOLVED_SINGLE");
    expect(result.normalizedCin).toBe("U72900MH2015PTC261234");
    expect(result.requiresHumanReview).toBe(true);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      cin: "U72900MH2015PTC261234",
      companyName: "ACME LEGAL TECH PRIVATE LIMITED",
      companyClass: "private",
      incorporationDate: "2015-08-14",
      sourceUpdatedAt: "2026-11-30",
      isListed: false,
      requiresHumanConfirmation: true,
    });
    expect(result.candidates[0].contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("flags AMBIGUOUS when multiple name candidates compete without clear margin", async () => {
    const retrieveMca = vi.fn(async () => [
      {
        id: "mca-1",
        sourceId: "in.mca_company_master",
        sourceVersion: "data-gov-in-v1",
        text: "CompanyName: ACME ADVISORS PRIVATE LIMITED | CIN: U74140MH2014PTC250001 | CompanyStatus: Active",
        authorizedForRequest: true,
      },
      {
        id: "mca-2",
        sourceId: "in.mca_company_master",
        sourceVersion: "data-gov-in-v1",
        text: "CompanyName: ACME HOLDINGS PRIVATE LIMITED | CIN: U65990DL2012PTC230002 | CompanyStatus: Active",
        authorizedForRequest: true,
      },
    ]);

    const result = await resolveCompanyIdentity(
      { query: "Acme Private Limited" },
      { retrieveMca },
    );
    expect(result.status).toBe("AMBIGUOUS");
    expect(result.requiresHumanReview).toBe(true);
    expect(result.candidates).toHaveLength(2);
  });

  it("degrades to DETERMINISTIC_CIN_ONLY when data.gov.in is not configured", async () => {
    const result = await resolveCompanyIdentity(
      { cin: "U72900MH2015PTC261234" },
      { env: {} },
    );
    expect(result.status).toBe("DETERMINISTIC_CIN_ONLY");
    expect(result.mcaSourceStatus).toBe("NOT_CONNECTED");
    expect(result.decodedCin?.stateName).toBe("Maharashtra");
    expect(result.requiresHumanReview).toBe(true);
  });

  it("returns INVALID_CIN without making any lookup call on malformed CIN", async () => {
    const retrieveMca = vi.fn();
    const result = await resolveCompanyIdentity({ cin: "INVALID-CIN" }, { retrieveMca });
    expect(result.status).toBe("INVALID_CIN");
    expect(retrieveMca).not.toHaveBeenCalled();
  });

  it("implements CompanyRegistry findByCin and searchByName interface cleanly", async () => {
    const retrieveMca = vi.fn(async () => [
      {
        id: "mca-1",
        sourceId: "in.mca_company_master",
        sourceVersion: "v1",
        text: "CompanyName: BETA STEEL PRIVATE LIMITED | CIN: U27100KA2018PTC111222 | State: Karnataka",
        authorizedForRequest: true,
      },
    ]);
    const registry = createDataGovCompanyRegistry({ retrieveMca });
    const byCin = await registry.findByCin("u27100ka2018ptc111222");
    expect(byCin?.cin).toBe("U27100KA2018PTC111222");
    const byName = await registry.searchByName("Beta Steel", 5);
    expect(byName).toHaveLength(1);
    expect(byName[0].companyName).toBe("BETA STEEL PRIVATE LIMITED");
  });

  it("keeps unknown compliance metrics strictly null and refuses missing incorporationDate", () => {
    const missing = buildComplianceProfileFromFacts({
      cin: "U72900MH2015PTC261234",
      asOf: "2026-12-13",
    });
    expect(missing).toMatchObject({
      ok: false,
      missingRequiredFields: ["incorporationDate"],
    });

    const complete = buildComplianceProfileFromFacts({
      cin: "U72900MH2015PTC261234",
      incorporationDate: "2015-08-14",
      asOf: "2026-12-13",
    });
    expect(complete.ok).toBe(true);
    if (complete.ok) {
      expect(complete.profile.companyClass).toBe("private");
      expect(complete.profile.isListed).toBe(false);
      expect(complete.profile.paidUpCapital).toBeNull();
      expect(complete.profile.turnover).toBeNull();
      expect(complete.profile.memberCount).toBeNull();
    }
  });
});
