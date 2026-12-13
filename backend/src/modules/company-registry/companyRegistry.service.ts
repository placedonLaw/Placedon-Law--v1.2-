/**
 * Company Registry & Identity Intelligence — service facade.
 *
 * Re-exports the public surface for route handlers and sibling modules.
 * External modules must import from this file only.
 */

export {
  validateAndDecodeCin,
  normalizeCin,
  isCinLike,
  normalizeCompanyName,
  scoreCompanyNameSimilarity,
  MCA_STATE_CODES,
  type CinValidationResult,
  type DecodedCin,
  type InferredCompanyClass,
  type ListingStatus,
} from "./companyRegistry.cin";

export {
  parseMcaMasterText,
  splitDirectorSection,
  extractStateFromAddress,
  mcaUploadSourceLabel,
  CannotReadMcaDocumentError,
  McaPersonalDataLeakError,
  type ExtractedCompanyFact,
  type McaFactField,
  type ParsedMcaMasterData,
} from "./companyRegistry.mcaParser";

export {
  createDataGovCompanyRegistry,
  resolveCompanyIdentity,
  isMcaApiConfigured,
  buildComplianceProfileFromFacts,
  OFFICIAL_MCA_PORTAL_URLS,
  type CompanyRegistryLookupOptions,
  type CompanyResolutionResult,
  type CompanyResolutionStatus,
  type EnrichedCompanyCandidate,
  type HydratedProfileOutcome,
  type RetrieveMcaFn,
} from "./companyRegistry.lookup";

export {
  createOrUpsertCompanyWorkspace,
  listCompanyWorkspaces,
  getCompanyWorkspace,
  recordMcaUploadSnapshot,
  confirmCompanyIdentity,
  assessCompanyCompliance,
  type CompanyComplianceAssessmentInput,
  type CompanyComplianceAssessmentResult,
  type CompanyConfirmationRow,
  type CompanyIdentityStatus,
  type CompanyRow,
  type CompanySnapshotRow,
  type CompanySnapshotVerificationStatus,
  type CompanyWorkspaceDetail,
  type ConfirmCompanyIdentityInput,
  type CreateCompanyWorkspaceInput,
} from "./companyRegistry.storage";
