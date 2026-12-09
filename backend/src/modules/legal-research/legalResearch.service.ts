// Public facade for Placedon's native legal-research module.
export {
  authorizeModelGeneration,
  buildResearchPlan,
  gateRetrievedEvidence,
  listLegalSources,
  REQUIRED_MODEL_REGION,
  validateClaimCitationsAgainstEvidence,
  validateDraftClaims,
} from "./legalResearch.policy";
export { buildDeepResearchQueries, buildLegalOrchestrationPlan, classifyLegalTask, requiresHistoricalLawSnapshot } from "./legalResearch.orchestration";
export type { LegalOrchestrationPlan, LegalResearchMode, LegalResearchQuery, LegalTaskClassification, LegalWorkflowStep } from "./legalResearch.orchestration";
export { executeLegalWorkflow } from "./legalResearch.runner";
export type { LegalResearchIssueCoverage, LegalWorkflowAdapters, LegalWorkflowExecutionInput, LegalWorkflowResult, LegalWorkflowTraceEntry } from "./legalResearch.runner";
export { createLegalResearchGenerator, resolveLegalResearchModelRoute } from "./legalResearch.model";
export { INDIAN_CORPORATE_CORPUS_VERSION, retrieveIndianCorporateLaw } from "./legalResearch.retrieval";
export { retrieveIndianLaw, getSection as getIndianLawSection, searchKeyword as searchIndianLaw, resolveAct as resolveIndianAct, closeIndianLawDb } from "./legalResearch.indianLaw";
export type { RetrievedStatutoryPassage } from "./legalResearch.indianLaw";
export { retrieveECourtsIndia, retrieveOfficialRss, retrieveMcaCompanyMaster } from "./legalResearch.connectors";
export type { LegalModelEnvironment } from "./legalResearch.model";
export { createLegalResearchRun, expireStaleLegalResearchRun, finalizeLegalResearchRun, getLegalResearchRun, listLegalResearchRuns, renewLegalResearchRunLease } from "./legalResearch.storage";
export type { LegalResearchRun, LegalResearchRunStatus } from "./legalResearch.storage";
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
  ModelGenerationGate,
  ModelRouteAuthorization,
  ResearchPlan,
  ResearchPlanInput,
  RetrievedLegalPassage,
  RetrievalGate,
} from "./legalResearch.policy";
