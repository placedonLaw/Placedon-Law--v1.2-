// Public facade for the native Bumblebee legal-research module.
export {
  buildResearchPlan,
  gateRetrievedEvidence,
  listLegalSources,
  validateDraftClaims,
} from "./legalResearch.policy";
export type {
  ClaimValidation,
  DraftedLegalClaim,
  LegalSourceAvailability,
  LegalSourceDescriptor,
  LegalSourceListing,
  LegalSourceRightStatus,
  LegalSourceRights,
  LegalSourceTier,
  LegalTask,
  ResearchPlan,
  ResearchPlanInput,
  RetrievedLegalPassage,
  RetrievalGate,
} from "./legalResearch.policy";
