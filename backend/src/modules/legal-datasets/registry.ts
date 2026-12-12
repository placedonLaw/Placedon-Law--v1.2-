import type { AiRagPermission, LabelMethod, LicenseReviewState, RightsStatus } from "./schema.js";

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

export interface DatasetRightsEvaluation {
  permitted: boolean;
  rightsStatus: RightsStatus;
  aiRagPermission: AiRagPermission;
  reason: string;
}

export const AWS_SC_DATASET_ID = "aws-open-data/indian-supreme-court-judgments";

const REGISTRY: readonly DatasetEntry[] = [
  {
    id: AWS_SC_DATASET_ID,
    repoUrl: "https://registry.opendata.aws/indian-supreme-court-judgments/",
    revision: null,
    license: "CC-BY-4.0 (republisher claim by Dattam Labs; upstream eCourts/e-SCR rights unverified)",
    licenseReviewState: "UNVERIFIED",
    upstreamLicense: "Supreme Court of India Website Policy (https://www.sci.gov.in/website-policies/) — prominent acknowledgement required; misleading use prohibited; not CC-BY",
    attributionRequired: true,
    labelMethod: "rule_based",
    provenance: "AWS Open Data (arn:aws:s3:::indian-supreme-court-judgments, ap-south-1), ManagedBy Dattam Labs (contact@dattam.in), ~35K SC judgments 1950-2025, bi-monthly, collected from eCourts/e-SCR",
    schemaMapping: {
      sourceRecordId: "path",
      indexText: "description",
      title: "title",
      court: "court",
      dateDecided: "decision_date",
      caseNumber: "case_id",
      cnrNumber: "cnr",
      judges: "judge",
      sourceUrl: "s3_metadata_url",
      sourcePdfUrl: "s3_pdf_url",
      jurisdiction: "_static:India",
    },
    lastValidated: "2026-12-12",
  },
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

/**
 * Separates legal rights approval from network connectivity.
 * Ingestion requires both a VERIFIED_PERMITTED registry state and an explicit
 * server-side operator approval flag (when specified).
 */
export function evaluateDatasetRightsGate(
  entry: DatasetEntry | undefined,
  options: { operatorApproved?: boolean } = {},
): DatasetRightsEvaluation {
  if (!entry) {
    return {
      permitted: false,
      rightsStatus: "UNVERIFIED",
      aiRagPermission: "UNVERIFIED",
      reason: "DATASET_NOT_IN_REGISTRY",
    };
  }

  if (entry.licenseReviewState === "RESTRICTED_NONCOMMERCIAL") {
    return {
      permitted: false,
      rightsStatus: "RESTRICTED_NONCOMMERCIAL",
      aiRagPermission: "EVALUATION_ONLY",
      reason: "RESTRICTED_NONCOMMERCIAL_EVALUATION_ONLY",
    };
  }

  if (entry.licenseReviewState === "PERMISSION_REQUIRED") {
    return {
      permitted: false,
      rightsStatus: "PERMISSION_REQUIRED",
      aiRagPermission: "PERMISSION_REQUIRED",
      reason: "EXPLICIT_RIGHTS_PERMISSION_REQUIRED",
    };
  }

  if (entry.licenseReviewState !== "VERIFIED_PERMITTED") {
    return {
      permitted: false,
      rightsStatus: "UNVERIFIED",
      aiRagPermission: "UNVERIFIED",
      reason: "RIGHTS_UNVERIFIED_INGESTION_BLOCKED",
    };
  }

  if (options.operatorApproved !== true) {
    return {
      permitted: false,
      rightsStatus: "VERIFIED_PERMITTED",
      aiRagPermission: "PERMISSION_REQUIRED",
      reason: "OPERATOR_INGESTION_APPROVAL_REQUIRED",
    };
  }

  return {
    permitted: true,
    rightsStatus: "VERIFIED_PERMITTED",
    aiRagPermission: "ALLOWED",
    reason: "VERIFIED_PERMITTED_AND_OPERATOR_APPROVED",
  };
}
