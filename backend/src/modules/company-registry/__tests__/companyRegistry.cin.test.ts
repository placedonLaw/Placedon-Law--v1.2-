import { describe, expect, it } from "vitest";
import {
  isCinLike,
  normalizeCin,
  normalizeCompanyName,
  scoreCompanyNameSimilarity,
  validateAndDecodeCin,
} from "../companyRegistry.cin";

describe("companyRegistry CIN validation and deterministic decoding", () => {
  it("normalizes whitespace and casing and decodes a valid unlisted private CIN", () => {
    const res = validateAndDecodeCin(" u72900 mh 2015 ptc 261234 ", 2027);
    expect(res).toEqual({
      valid: true,
      decoded: {
        cin: "U72900MH2015PTC261234",
        listingCode: "U",
        listingStatus: "unlisted",
        nicCode: "72900",
        stateCode: "MH",
        stateName: "Maharashtra",
        incorporationYear: 2015,
        categoryCode: "PTC",
        categoryLabel: "Private Limited Company",
        inferredClass: "private",
        rocRegistrationNumber: "261234",
      },
    });
    expect(normalizeCin(" u72900mh2015ptc261234 ")).toBe("U72900MH2015PTC261234");
    expect(isCinLike("U72900MH2015PTC261234")).toBe(true);
  });

  it("decodes listed public, OPC, and Section 8 / NPL categories without guessing ambiguous classes", () => {
    const listedPublic = validateAndDecodeCin("L65190MH1994PLC080618", 2027);
    expect(listedPublic.valid).toBe(true);
    if (listedPublic.valid) {
      expect(listedPublic.decoded.listingStatus).toBe("listed");
      expect(listedPublic.decoded.inferredClass).toBe("public");
    }

    const opc = validateAndDecodeCin("U74999DL2021OPC381234", 2027);
    expect(opc.valid).toBe(true);
    if (opc.valid) {
      expect(opc.decoded.inferredClass).toBe("opc");
      expect(opc.decoded.stateName).toBe("Delhi");
    }

    const npl = validateAndDecodeCin("U85100KA2019NPL123456", 2027);
    expect(npl.valid).toBe(true);
    if (npl.valid) {
      expect(npl.decoded.inferredClass).toBeNull();
      expect(npl.decoded.categoryLabel).toContain("Section 8");
    }
  });

  it("rejects malformed CINs, unknown MCA state codes, and out-of-range years", () => {
    expect(validateAndDecodeCin("")).toMatchObject({ valid: false });
    expect(validateAndDecodeCin("SHORT123")).toMatchObject({ valid: false });
    expect(validateAndDecodeCin("U72900XX2015PTC261234")).toMatchObject({
      valid: false,
      reason: expect.stringContaining("Unknown MCA jurisdiction state code 'XX'"),
    });
    expect(validateAndDecodeCin("U72900MH1790PTC261234", 2026)).toMatchObject({
      valid: false,
      reason: expect.stringContaining("out of valid range"),
    });
    expect(validateAndDecodeCin("U72900MH2099PTC261234", 2026)).toMatchObject({
      valid: false,
    });
  });

  it("scores Ditto-style company name variants cleanly while separating distinct entities", () => {
    expect(normalizeCompanyName("  Acme & Co. Pvt. Ltd. ")).toBe("acme and co pvt ltd");
    expect(
      scoreCompanyNameSimilarity("Acme Widgets Pvt Ltd", "ACME WIDGETS PRIVATE LIMITED"),
    ).toBeGreaterThanOrEqual(0.95);
    expect(
      scoreCompanyNameSimilarity("Acme Steel Private Limited", "Acme Textiles Private Limited"),
    ).toBeLessThan(0.75);
    expect(
      scoreCompanyNameSimilarity("Reliance Industries Limited", "Tata Consultancy Services Limited"),
    ).toBeLessThan(0.35);
  });
});
