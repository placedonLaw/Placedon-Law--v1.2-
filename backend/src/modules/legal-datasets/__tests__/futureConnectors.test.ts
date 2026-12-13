import { describe, expect, it } from "vitest";
import {
  FUTURE_CONNECTOR_SPECS,
  futureConnectorSpecSchema,
  getFutureConnectorSpec,
  listFutureConnectorSpecs,
} from "../legalDatasets.service.js";

describe("futureConnectors architecture & specifications", () => {
  it("registers all required Hugging Face, Government, Courts/Tribunals, and Firm system candidates", () => {
    const specs = listFutureConnectorSpecs();
    const ids = new Set(specs.map((s) => s.id));

    const expectedIds = [
      // Hugging Face
      "hf.open_india_law",
      "hf.overthelex",
      "hf.inlegalner",
      "hf.inlegalbert",
      // Government
      "gov.data_gov_in_mca_master",
      "gov.india_code",
      "gov.egazette",
      "gov.ibbi",
      // Courts & tribunals
      "court.supreme_court_escr",
      "court.high_courts_ecourts",
      "court.nclt",
      "court.nclat",
      "court.ecourtsindia_partner",
      // Firm systems
      "firm.google_drive",
      "firm.sharepoint",
      "firm.onedrive",
      "firm.imanage",
      "firm.netdocuments",
      "firm.outlook",
    ];

    for (const id of expectedIds) {
      expect(ids.has(id)).toBe(true);
      expect(getFutureConnectorSpec(id)).toBeDefined();
    }
  });

  it("marks only implemented connectors operational and validates every required provenance/rights field", () => {
    const implementedConnectorIds = new Set(["gov.ibbi"]);
    for (const spec of FUTURE_CONNECTOR_SPECS) {
      expect(futureConnectorSpecSchema.safeParse(spec).success).toBe(true);
      expect(spec.operational).toBe(implementedConnectorIds.has(spec.id));
      expect(spec.coverage.trim().length).toBeGreaterThan(0);
      expect(spec.authenticationMethod.trim().length).toBeGreaterThan(0);
      expect(spec.retentionPolicy.trim().length).toBeGreaterThan(0);
      expect(spec.attributionRequirements.trim().length).toBeGreaterThan(0);
    }
  });

  it("marks NCLT as BLOCKED without scraping and InLegalBERT as UNVERIFIED", () => {
    const nclt = getFutureConnectorSpec("court.nclt")!;
    expect(nclt.technicalAccessStatus).toBe("BLOCKED");
    expect(nclt.rightsStatus).toBe("PERMISSION_REQUIRED");

    const bert = getFutureConnectorSpec("hf.inlegalbert")!;
    expect(bert.rightsStatus).toBe("UNVERIFIED");
    expect(bert.aiRagPermission).toBe("UNVERIFIED");
  });
});
