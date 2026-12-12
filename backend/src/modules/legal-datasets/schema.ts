import { z } from "zod";

export const LABEL_METHODS = ["human", "rule_based", "silver", "model_generated", "placedon_predicted", "unknown"] as const;
export type LabelMethod = (typeof LABEL_METHODS)[number];

export const VERIFICATION_STATUSES = ["unverified", "sample_checked", "lawyer_reviewed"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const ANNOTATION_TYPES = ["ner", "rhetorical_role", "citation", "classification", "summary"] as const;
export type AnnotationType = (typeof ANNOTATION_TYPES)[number];

export const LICENSE_REVIEW_STATES = [
  "VERIFIED_PERMITTED",
  "RESTRICTED_NONCOMMERCIAL",
  "PERMISSION_REQUIRED",
  "UNVERIFIED",
] as const;
export type LicenseReviewState = (typeof LICENSE_REVIEW_STATES)[number];

export const RIGHTS_STATUSES = [
  "VERIFIED_PERMITTED",
  "RESTRICTED_NONCOMMERCIAL",
  "PERMISSION_REQUIRED",
  "PROHIBITED",
  "UNVERIFIED",
] as const;
export type RightsStatus = (typeof RIGHTS_STATUSES)[number];

export const TECHNICAL_ACCESS_STATUSES = [
  "UNPROBED",
  "PUBLIC_BUCKET_REACHABLE",
  "API_AVAILABLE",
  "CREDENTIAL_REQUIRED",
  "PORTAL_ONLY",
  "BLOCKED",
  "UNREACHABLE",
] as const;
export type TechnicalAccessStatus = (typeof TECHNICAL_ACCESS_STATUSES)[number];

export const AI_RAG_PERMISSIONS = [
  "ALLOWED",
  "EVALUATION_ONLY",
  "PERMISSION_REQUIRED",
  "PROHIBITED",
  "UNVERIFIED",
] as const;
export type AiRagPermission = (typeof AI_RAG_PERMISSIONS)[number];

export const SOURCE_CATEGORIES = [
  "HUGGING_FACE",
  "GOVERNMENT",
  "COURTS_AND_TRIBUNALS",
  "FIRM_SYSTEMS",
  "AWS_OPEN_DATA",
] as const;
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number];

export const legalDocumentSchema = z.object({
  id: z.string().uuid(),
  sourceDataset: z.string().min(1),
  sourceRevision: z.string().min(1),
  sourceRecordId: z.string().min(1),

  title: z.string().nullable(),
  indexText: z.string().min(1).nullable(),
  fullText: z.string().min(1).nullable(),
  normalizedRecord: z.record(z.string(), z.unknown()).nullable(),
  textHash: z.string().length(64),
  textKind: z.enum(["index_summary", "full_judgment", "index_and_full", "unknown"]),

  court: z.string().nullable(),
  jurisdiction: z.string().nullable(),
  dateDecided: z.string().nullable(),
  dateIngested: z.string(),
  caseNumber: z.string().nullable(),
  judges: z.array(z.string()).nullable(),

  cnrNumber: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  sourcePdfUrl: z.string().nullable(),

  labelMethod: z.enum(LABEL_METHODS),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  licenseReviewState: z.enum(LICENSE_REVIEW_STATES),
  license: z.string().min(1),
}).refine((d) => d.indexText != null || d.fullText != null, {
  message: "At least one of indexText or fullText must be present",
});

export type LegalDocument = z.infer<typeof legalDocumentSchema>;

export const annotationSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  annotationType: z.enum(ANNOTATION_TYPES),
  sourceDataset: z.string().min(1),
  sourceRevision: z.string().min(1),
  labelMethod: z.enum(LABEL_METHODS),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

export type Annotation = z.infer<typeof annotationSchema>;

export const awsScMetadataRecordSchema = z.object({
  title: z.string().trim().min(1).max(2_000).optional(),
  petitioner: z.string().max(1_000).nullable().optional(),
  respondent: z.string().max(1_000).nullable().optional(),
  description: z.string().max(20_000).nullable().optional(),
  judge: z.union([z.string(), z.array(z.string())]).nullable().optional(),
  author_judge: z.string().max(500).nullable().optional(),
  citation: z.string().max(500).nullable().optional(),
  case_id: z.string().max(500).nullable().optional(),
  cnr: z.string().max(100).nullable().optional(),
  decision_date: z.string().max(100).nullable().optional(),
  disposal_nature: z.string().max(500).nullable().optional(),
  court: z.string().max(300).nullable().optional(),
  available_languages: z.union([z.string(), z.array(z.string())]).nullable().optional(),
  path: z.string().max(1_000).nullable().optional(),
  nc_display: z.string().max(500).nullable().optional(),
  scraped_at: z.string().max(100).nullable().optional(),
  year: z.union([z.number().int(), z.string()]).nullable().optional(),
  raw_html: z.string().max(50_000).nullable().optional(),
}).passthrough();

export type AwsScMetadataRecord = z.infer<typeof awsScMetadataRecordSchema>;

export const acquisitionErrorSchema = z.object({
  code: z.string().min(1),
  key: z.string().nullable(),
  message: z.string().min(1),
  retryable: z.boolean(),
  occurredAt: z.string(),
});

export type AcquisitionError = z.infer<typeof acquisitionErrorSchema>;

export const acquisitionCheckpointSchema = z.object({
  datasetId: z.string().min(1),
  year: z.number().int().min(1950).max(2100),
  completedKeys: z.array(z.string()),
  acceptedCount: z.number().int().min(0),
  duplicateSourceIdCount: z.number().int().min(0),
  duplicateTextHashCount: z.number().int().min(0),
  duplicateCnrCandidateCount: z.number().int().min(0),
  errorCount: z.number().int().min(0),
  updatedAt: z.string(),
});

export type AcquisitionCheckpoint = z.infer<typeof acquisitionCheckpointSchema>;

export const futureConnectorSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(SOURCE_CATEGORIES),
  rightsStatus: z.enum(RIGHTS_STATUSES),
  technicalAccessStatus: z.enum(TECHNICAL_ACCESS_STATUSES),
  coverage: z.string().min(1),
  authenticationMethod: z.string().min(1),
  retentionPolicy: z.string().min(1),
  aiRagPermission: z.enum(AI_RAG_PERMISSIONS),
  lastSynchronization: z.string().nullable(),
  attributionRequirements: z.string().min(1),
  officialPortalUrl: z.string().url().optional(),
  operational: z.boolean(),
  notes: z.string().min(1),
});

export type FutureConnectorSpec = z.infer<typeof futureConnectorSpecSchema>;
