import { describe, expect, it } from "vitest";
import {
  CannotReadMcaDocumentError,
  McaPersonalDataLeakError,
  extractStateFromAddress,
  parseMcaMasterText,
} from "../companyRegistry.mcaParser";

const SYNTHETIC_MCA_TEXT = [
  "Ministry of Corporate Affairs - Company Master Data",
  "CIN: U72900MH2015PTC261234",
  "Company Name: ACME LEGAL TECH PRIVATE LIMITED",
  "ROC Code: RoC-Mumbai",
  "Date of Incorporation: 14/08/2015",
  "Company Status(for eFiling): Active",
  "Whether Listed or not: Unlisted",
  "Registered Address: Plot 42, Bandra Kurla Complex, Mumbai, Maharashtra 400051",
  "Directors/Signatory Details",
  "DIN/PAN   Name   Begin date",
  "01234567  SYNTHETIC DIRECTOR ONE  14/08/2015",
  "87654321  SYNTHETIC DIRECTOR TWO  01/04/2018",
].join("\n");

describe("companyRegistry MCA Master Data parser", () => {
  it("extracts all eight unconfirmed company facts with verbatim spans and strips director PII", () => {
    const parsed = parseMcaMasterText({
      text: SYNTHETIC_MCA_TEXT,
      uploadedOn: "2026-12-13",
    });

    expect(parsed.sourceId).toBe("user.mca_upload");
    expect(parsed.sourceLabel).toBe("MCA master data, as uploaded by the user on 2026-12-13");
    expect(parsed.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.facts).toHaveLength(8);
    expect(parsed.unmatched).toEqual([]);
    expect(parsed.directorLinesDropped).toBeGreaterThanOrEqual(3);

    expect(parsed.byField.cin?.value).toBe("U72900MH2015PTC261234");
    expect(parsed.byField.name?.value).toBe("ACME LEGAL TECH PRIVATE LIMITED");
    expect(parsed.byField.roc?.value).toBe("RoC-Mumbai");
    expect(parsed.byField.incorporated_on?.value).toBe("14/08/2015");
    expect(parsed.byField.status?.value).toBe("Active");
    expect(parsed.byField.listed?.value).toBe("no");
    expect(parsed.byField.state?.value).toBe("Maharashtra");
    expect(parsed.byField.state?.quotedSpan).toBe(parsed.byField.registered_address?.quotedSpan);

    for (const fact of parsed.facts) {
      expect(fact.confirmed).toBe(false);
      expect(fact.canVerify).toBe(false);
      expect(fact.basis).toBe("COMPANY_FACT");
      expect(SYNTHETIC_MCA_TEXT).toContain(fact.quotedSpan);
    }

    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain("01234567");
    expect(serialized).not.toContain("87654321");
    expect(serialized).not.toContain("SYNTHETIC DIRECTOR");
  });

  it("cuts on DIN/PAN column header even if section title is renamed and refuses disguised DINs", () => {
    const renamed = SYNTHETIC_MCA_TEXT.replace(
      "Directors/Signatory Details",
      "Key Persons Associated",
    );
    const parsed = parseMcaMasterText({ text: renamed, uploadedOn: "2026-12-13" });
    expect(parsed.directorLinesDropped).toBe(3);
    expect(JSON.stringify(parsed)).not.toContain("SYNTHETIC DIRECTOR");

    const disguised = "Company Master Data\nCompany Name: 01234567 SYNTHETIC DIRECTOR ONE\n";
    expect(() =>
      parseMcaMasterText({ text: disguised, uploadedOn: "2026-12-13" }),
    ).toThrow(McaPersonalDataLeakError);
  });

  it("leaves missing or unreadable fields unmatched instead of guessing", () => {
    const thin = [
      "Company Master Data",
      "Whether Listed or not: Somewhat",
      "Registered Address: 5 Nowhere Street, 999999",
    ].join("\n");
    const parsed = parseMcaMasterText({ text: thin, uploadedOn: "2026-12-13" });
    expect(parsed.byField.listed).toBeUndefined();
    expect(parsed.byField.state).toBeUndefined();
    expect(parsed.unmatched.some((u) => u.includes("could not read"))).toBe(true);
    expect(parsed.unmatched.some((u) => u.includes("no known State"))).toBe(true);

    expect(extractStateFromAddress("10 MG Road, Andhra Pradesh")).toBe("Andhra Pradesh");
  });

  it("refuses blank documents, raw binary PDF headers, and non-ISO upload dates", () => {
    expect(() => parseMcaMasterText({ text: "   \n ", uploadedOn: "2026-12-13" })).toThrow(
      CannotReadMcaDocumentError,
    );
    expect(() => parseMcaMasterText({ text: "%PDF-1.7 binary", uploadedOn: "2026-12-13" })).toThrow(
      CannotReadMcaDocumentError,
    );
    expect(() => parseMcaMasterText({ text: SYNTHETIC_MCA_TEXT, uploadedOn: "13-12-2026" })).toThrow(
      CannotReadMcaDocumentError,
    );
  });
});
