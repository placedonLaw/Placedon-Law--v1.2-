export {
  AWS_SC_DATASET_ID,
  evaluateDatasetRightsGate,
  getDatasetEntry,
  listDatasets,
  listProductionDatasets,
} from "./registry.js";
export type { DatasetEntry, DatasetRightsEvaluation } from "./registry.js";

export { discoverDataset, fetchDatasetInfo } from "./adapters.js";
export type { DatasetDiscovery, ParquetFileInfo } from "./adapters.js";

export {
  acquireAwsSupremeCourtSample,
  AWS_SC_BUCKET_ARN,
  AWS_SC_BUCKET_HOST,
  AWS_SC_REGION,
  AWS_SC_REGISTRY_URL,
  buildAllowedAwsScUrl,
  DEFAULT_SAMPLE_RECORDS,
  MAX_AWS_SC_YEAR,
  MAX_SAMPLE_RECORDS,
  MIN_AWS_SC_YEAR,
  normalizeAwsScRecord,
  normalizeCnr,
  probeAwsSupremeCourtConnectivity,
  recoverJsonlDocuments,
  SCI_PORTAL_URL,
  SCI_WEBSITE_POLICY_URL,
  validateAwsScYear,
  validateMaxRecords,
  validateMetadataS3Key,
} from "./awsSupremeCourt.js";
export type {
  AwsScAcquisitionResult,
  AwsScConnectivityProbe,
  AwsScConnectorStatus,
  HttpResponseLike,
  HttpTransport,
} from "./awsSupremeCourt.js";

export {
  FUTURE_CONNECTOR_SPECS,
  getFutureConnectorSpec,
  listFutureConnectorSpecs,
} from "./futureConnectors.js";
export type {
  CompanyIdentityCandidate,
  CompanyRegistry,
  CorporateEventRecord,
  CorporateEventService,
  EvidenceRecord,
  LegalEvidenceService,
  LegalSourceRegistry,
  LegalSourceStatus,
  ProceedingService,
  TribunalProceedingRecord,
} from "./futureConnectors.js";

export type {
  AcquisitionCheckpoint,
  AcquisitionError,
  AiRagPermission,
  Annotation,
  AnnotationType,
  AwsScMetadataRecord,
  FutureConnectorSpec,
  LabelMethod,
  LegalDocument,
  LicenseReviewState,
  RightsStatus,
  SourceCategory,
  TechnicalAccessStatus,
  VerificationStatus,
} from "./schema.js";
export {
  acquisitionCheckpointSchema,
  acquisitionErrorSchema,
  AI_RAG_PERMISSIONS,
  ANNOTATION_TYPES,
  annotationSchema,
  awsScMetadataRecordSchema,
  futureConnectorSpecSchema,
  LABEL_METHODS,
  legalDocumentSchema,
  LICENSE_REVIEW_STATES,
  RIGHTS_STATUSES,
  SOURCE_CATEGORIES,
  TECHNICAL_ACCESS_STATUSES,
  VERIFICATION_STATUSES,
} from "./schema.js";
