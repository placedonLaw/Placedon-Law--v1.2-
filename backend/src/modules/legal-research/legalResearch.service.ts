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
  UpstreamSourceGrant,
} from "./legalResearch.policy";
export type {
  LegalEnginePort,
  EngineSession,
  EngineResult,
  RunResult,
  RunTrace,
  RunStatus,
  Citation,
  ReviewFinding,
  DraftSlot,
  DraftVersion,
  ReviewTableStatus,
  CompanyFact,
  CalendarEvent,
  VaultDocStatus,
} from "../../lib/legalEnginePort";
