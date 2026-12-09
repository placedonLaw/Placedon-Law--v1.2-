import type { LabelMethod, LicenseReviewState } from "./schema.js";

export interface DatasetEntry {
  id: string;
  repoUrl: string;
  revision: string | null;
  license: string;
  licenseReviewState: LicenseReviewState;
  upstreamLicense: string | null;
  attributionRequired: boolean;
  labelMethod: LabelMethod;
  provenance: string;
  schemaMapping: Record<string, string>;
  lastValidated: string | null;
}

const REGISTRY: readonly DatasetEntry[] = [
  {
    id: "overthelex/indian-court-decisions",
    repoUrl: "https://huggingface.co/datasets/overthelex/indian-court-decisions",
    revision: null,
    license: "CC-BY-4.0",
    licenseReviewState: "UNVERIFIED",
    upstreamLicense: null,
    attributionRequired: true,
    labelMethod: "rule_based",
    provenance: "Indian judiciary public records, 14.6M decisions, SC + 25 HCs, 1950-2026",
    schemaMapping: {
      sourceRecordId: "cnr",
      fullText: "full_text",
      court: "court_name",
      dateDecided: "decision_date",
      caseNumber: "case_number",
      title: "title",
    },
    lastValidated: null,
  },
  {
    id: "Sumitedu/indian-case-laws",
    repoUrl: "https://huggingface.co/datasets/Sumitedu/indian-case-laws",
    revision: null,
    license: "Apache-2.0",
    licenseReviewState: "UNVERIFIED",
    upstreamLicense: "Public court records (Indian judiciary eCourts)",
    attributionRequired: false,
    labelMethod: "rule_based",
    provenance: "Indian case law via KanoonGPT pipeline, HC+SC, structured metadata",
    schemaMapping: {
      sourceRecordId: "case_metadata_id",
      indexText: "indexable_text",
      normalizedRecord: "normalized_record_json",
      court: "court_name",
      dateDecided: "decision_date",
      caseNumber: "docket_number",
      title: "case_title",
      cnrNumber: "cnr_number",
      sourceUrl: "source_json_s3_url",
      sourcePdfUrl: "source_pdf_s3_url",
      judges: "presiding_judge",
      jurisdiction: "_static:India",
    },
    lastValidated: null,
  },
  {
    id: "Exploration-Lab/IL-TUR",
    repoUrl: "https://huggingface.co/datasets/Exploration-Lab/IL-TUR",
    revision: null,
    license: "CC-BY-NC-SA-4.0",
    licenseReviewState: "RESTRICTED_NONCOMMERCIAL",
    upstreamLicense: "Public Supreme Court judgments",
    attributionRequired: true,
    labelMethod: "human",
    provenance: "ACL 2024 benchmark, 34K SC docs, 56 expert-annotated, 8 tasks",
    schemaMapping: {
      sourceRecordId: "id",
      fullText: "text",
      court: "_static:Supreme Court of India",
      dateDecided: "date",
      caseNumber: "case_id",
      title: "title",
    },
    lastValidated: null,
  },
  {
    id: "opennyaiorg/InLegalNER",
    repoUrl: "https://huggingface.co/datasets/opennyaiorg/InLegalNER",
    revision: null,
    license: "MIT",
    licenseReviewState: "UNVERIFIED",
    upstreamLicense: "Public Supreme Court judgments (provenance chain unverified)",
    attributionRequired: true,
    labelMethod: "human",
    provenance: "46,545 entities, 14 types, NLLP 2022, hybrid rule+human annotation",
    schemaMapping: {
      sourceRecordId: "id",
      fullText: "text",
    },
    lastValidated: null,
  },
  {
    id: "evolawyer/inlegalbert-sc-ner-silver",
    repoUrl: "https://github.com/evolawyer/inlegalbert-sc-ner-silver",
    revision: null,
    license: "Apache-2.0",
    licenseReviewState: "UNVERIFIED",
    upstreamLicense: null,
    attributionRequired: false,
    labelMethod: "silver",
    provenance: "33K SC judgments 1950-2024, 13 entity types, model-generated labels (78.67% F1)",
    schemaMapping: {
      sourceRecordId: "id",
      fullText: "text",
    },
    lastValidated: null,
  },
] as const;

export function getDatasetEntry(id: string): DatasetEntry | undefined {
  return REGISTRY.find((e) => e.id === id);
}

export function listDatasets(): readonly DatasetEntry[] {
  return REGISTRY;
}

export function listProductionDatasets(): readonly DatasetEntry[] {
  return REGISTRY.filter((e) => e.licenseReviewState === "VERIFIED_PERMITTED");
}
