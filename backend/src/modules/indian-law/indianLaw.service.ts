/**
 * Indian-law compliance engine — service facade.
 *
 * Re-exports the public surface for route handlers and other modules.
 * This is the ONLY import path from outside indian-law/.
 */

export { type CompanyProfile, type CompanyClass, type Figure, type FinancialYear, Money } from "./companyProfile.js";
export { type Evidence, build, render, REGISTER } from "./obligations.js";
export {
  APPLIES_SATISFIED,
  APPLIES_NOT_SATISFIED,
  APPLIES_UNDETERMINED,
  DOES_NOT_APPLY,
  type Row as ObligationRow,
} from "./obligations.js";
export { type OcrConfig, type OcrResult, type DocumentClass, type OcrPipelineOptions, ocrGazettePdf } from "./gazetteOcr.js";
export { Budget, BudgetExhausted, COST_PAISE } from "./budgetGate.js";
export { consequenceOf, assertCapable } from "./consequenceGate.js";
