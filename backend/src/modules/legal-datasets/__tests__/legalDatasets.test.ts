import { describe, it, expect } from "vitest";
import {
  AWS_SC_DATASET_ID,
  evaluateDatasetRightsGate,
  listDatasets,
  listProductionDatasets,
  getDatasetEntry,
} from "../registry.js";
import { legalDocumentSchema, annotationSchema, LABEL_METHODS, VERIFICATION_STATUSES, LICENSE_REVIEW_STATES } from "../schema.js";
import { randomUUID } from "node:crypto";

describe("registry", () => {
  it("lists all registered datasets", () => {
    const all = listDatasets();
    expect(all.length).toBeGreaterThanOrEqual(5);
    for (const entry of all) {
      expect(entry.id).toBeTruthy();
      expect(entry.repoUrl).toMatch(/^https:\/\//);
      expect(entry.license).toBeTruthy();
      expect(LICENSE_REVIEW_STATES).toContain(entry.licenseReviewState);
      expect(LABEL_METHODS).toContain(entry.labelMethod);
    }
  });

  it("filters to production-ready datasets", () => {
    const prod = listProductionDatasets();
    for (const entry of prod) {
      expect(entry.licenseReviewState).toBe("VERIFIED_PERMITTED");
    }
    // No datasets are VERIFIED_PERMITTED until provenance is independently confirmed
    expect(prod.length).toBe(0);
  });

  it("looks up a dataset by id", () => {
    const entry = getDatasetEntry("overthelex/indian-court-decisions");
    expect(entry).toBeDefined();
    expect(entry!.license).toBe("CC-BY-4.0");
    expect(entry!.licenseReviewState).toBe("UNVERIFIED");
  });

  it("returns undefined for unknown dataset", () => {
    expect(getDatasetEntry("nonexistent/dataset")).toBeUndefined();
  });

  it("every entry has schema mapping with at least indexText or fullText", () => {
    for (const entry of listDatasets()) {
      const hasText = entry.schemaMapping.indexText || entry.schemaMapping.fullText;
      expect(hasText).toBeTruthy();
    }
  });

  it("no UNVERIFIED dataset appears in production list", () => {
    const prod = listProductionDatasets();
    for (const entry of prod) {
      expect(entry.licenseReviewState).not.toBe("UNVERIFIED");
      expect(entry.licenseReviewState).not.toBe("RESTRICTED_NONCOMMERCIAL");
    }
  });

  it("IL-TUR is RESTRICTED_NONCOMMERCIAL (CC-BY-NC-SA-4.0)", () => {
    const entry = getDatasetEntry("Exploration-Lab/IL-TUR");
    expect(entry).toBeDefined();
    expect(entry!.license).toBe("CC-BY-NC-SA-4.0");
    expect(entry!.licenseReviewState).toBe("RESTRICTED_NONCOMMERCIAL");
  });

  it("Sumitedu mapping uses real Parquet fields", () => {
    const entry = getDatasetEntry("Sumitedu/indian-case-laws");
    expect(entry).toBeDefined();
    expect(entry!.schemaMapping.indexText).toBe("indexable_text");
    expect(entry!.schemaMapping.normalizedRecord).toBe("normalized_record_json");
    expect(entry!.schemaMapping.sourcePdfUrl).toBe("source_pdf_s3_url");
    expect(entry!.schemaMapping.cnrNumber).toBe("cnr_number");
    expect(entry!.schemaMapping.sourceUrl).toBe("source_json_s3_url");
    expect(entry!.schemaMapping.sourceRecordId).toBe("case_metadata_id");
    expect(entry!.schemaMapping.court).toBe("court_name");
  });

  it("registers AWS Open Data Supreme Court judgments as UNVERIFIED and blocks ingestion by default", () => {
    const entry = getDatasetEntry(AWS_SC_DATASET_ID);
    expect(entry).toBeDefined();
    expect(entry!.licenseReviewState).toBe("UNVERIFIED");
    expect(entry!.attributionRequired).toBe(true);
    expect(entry!.schemaMapping.fullText).toBeUndefined();
    const evalRes = evaluateDatasetRightsGate(entry, { operatorApproved: true });
    expect(evalRes.permitted).toBe(false);
    expect(evalRes.reason).toBe("RIGHTS_UNVERIFIED_INGESTION_BLOCKED");
  });
});

describe("schema", () => {
  const validDoc = {
    id: randomUUID(),
    sourceDataset: "Sumitedu/indian-case-laws",
    sourceRevision: "abc123",
    sourceRecordId: "case_meta:hc:2020",
    title: "Test v. State",
    indexText: "Case title: Test v. State. Court: Patna HC. CNR: BRHC010015742020.",
    fullText: null,
    normalizedRecord: { case: { title: "Test v. State" } },
    textHash: "a".repeat(64),
    textKind: "index_summary" as const,
    court: "Patna High Court",
    jurisdiction: "India",
    dateDecided: "2024-01-15",
    dateIngested: new Date().toISOString(),
    caseNumber: "CWJC/2413/2020",
    judges: ["Justice A", "Justice B"],
    cnrNumber: "BRHC010015742020",
    sourceUrl: "https://indian-high-court-judgments.s3.ap-south-1.amazonaws.com/metadata/json/test.json",
    sourcePdfUrl: "https://indian-high-court-judgments.s3.ap-south-1.amazonaws.com/data/pdf/test.pdf",
    labelMethod: "rule_based" as const,
    verificationStatus: "unverified" as const,
    licenseReviewState: "UNVERIFIED" as const,
    license: "Apache-2.0",
  };

  it("accepts a valid legal document", () => {
    const result = legalDocumentSchema.safeParse(validDoc);
    expect(result.success).toBe(true);
  });

  it("accepts full-text-only document (indexText null)", () => {
    const result = legalDocumentSchema.safeParse({
      ...validDoc,
      indexText: null,
      fullText: "Full judgment text of the case...",
      textKind: "full_judgment",
    });
    expect(result.success).toBe(true);
  });

  it("accepts index-and-full document", () => {
    const result = legalDocumentSchema.safeParse({
      ...validDoc,
      indexText: "Case summary here.",
      fullText: "Full judgment text of the case...",
      textKind: "index_and_full",
    });
    expect(result.success).toBe(true);
  });

  it("rejects document with both indexText and fullText null", () => {
    const result = legalDocumentSchema.safeParse({
      ...validDoc,
      indexText: null,
      fullText: null,
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty indexText when fullText also absent", () => {
    const result = legalDocumentSchema.safeParse({ ...validDoc, indexText: "", fullText: null });
    expect(result.success).toBe(false);
  });

  it("rejects invalid textHash length", () => {
    const result = legalDocumentSchema.safeParse({ ...validDoc, textHash: "short" });
    expect(result.success).toBe(false);
  });

  it("allows null court, judges, cnrNumber, sourceUrl, sourcePdfUrl, fullText", () => {
    const result = legalDocumentSchema.safeParse({
      ...validDoc,
      court: null,
      judges: null,
      cnrNumber: null,
      sourceUrl: null,
      sourcePdfUrl: null,
      fullText: null,
      normalizedRecord: null,
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid labelMethod", () => {
    const result = legalDocumentSchema.safeParse({ ...validDoc, labelMethod: "invalid" });
    expect(result.success).toBe(false);
  });

  it("rejects invalid licenseReviewState", () => {
    const result = legalDocumentSchema.safeParse({ ...validDoc, licenseReviewState: "APPROVED" });
    expect(result.success).toBe(false);
  });

  it("validates an annotation", () => {
    const annotation = {
      id: randomUUID(),
      documentId: randomUUID(),
      annotationType: "ner" as const,
      sourceDataset: "opennyaiorg/InLegalNER",
      sourceRevision: "v1",
      labelMethod: "human" as const,
      verificationStatus: "sample_checked" as const,
      payload: { entities: [{ text: "Supreme Court", type: "COURT" }] },
      createdAt: new Date().toISOString(),
    };
    const result = annotationSchema.safeParse(annotation);
    expect(result.success).toBe(true);
  });

  it("all LABEL_METHODS are accepted by schema", () => {
    for (const method of LABEL_METHODS) {
      const result = legalDocumentSchema.safeParse({ ...validDoc, labelMethod: method });
      expect(result.success).toBe(true);
    }
  });

  it("all VERIFICATION_STATUSES are accepted by schema", () => {
    for (const status of VERIFICATION_STATUSES) {
      const result = legalDocumentSchema.safeParse({ ...validDoc, verificationStatus: status });
      expect(result.success).toBe(true);
    }
  });

  it("all LICENSE_REVIEW_STATES are accepted by schema", () => {
    for (const state of LICENSE_REVIEW_STATES) {
      const result = legalDocumentSchema.safeParse({ ...validDoc, licenseReviewState: state });
      expect(result.success).toBe(true);
    }
  });
});
