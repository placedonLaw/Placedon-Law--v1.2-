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
