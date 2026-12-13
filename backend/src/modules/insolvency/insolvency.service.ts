/**
 * Insolvency Intelligence (IBBI CIRP / Liquidation) — service facade.
 *
 * Re-exports the public surface for route handlers and sibling modules.
 * External modules must import from this file only.
 */

export {
  IBBI_SOURCE_ID,
  IBBI_HOST,
  IBBI_ENTRY_URL,
  IBBI_LICENCE,
  IBBI_BLINDNESS,
  IBBI_ATTRIBUTION_TEXT,
  IBBI_EXPECTED_HEADER,
  MAX_IBBI_PAGE,
  MAX_IBBI_HTML_BYTES,
  IbbiFetchError,
  ibbiPageUrl,
  decodeHtmlEntities,
  normalizeIbbiPdfUrl,
  parseIbbiDateToIso,
  classifyAnnouncementType,
  buildIbbiAbsenceDisclaimer,
  parseIbbiListingHtml,
  buildIbbiObservation,
  fetchIbbiListingPage,
  type ProceedingCategory,
  type IbbiAnnouncement,
  type IbbiFetchObservation,
  type IbbiFetchOptions,
} from "./insolvency.ibbi";

export {
  syncIbbiPublicAnnouncements,
  listInsolvencyAnnouncements,
  matchCompanyToInsolvencyAnnouncements,
  confirmCompanyInsolvencyLink,
  listCompanyInsolvencyStatus,
  createCompanyCorporateEventService,
  type InsolvencyBatchRow,
  type InsolvencyAnnouncementRow,
  type CompanyInsolvencyLinkStatus,
  type CompanyInsolvencyMatchMethod,
  type CompanyInsolvencyLinkRow,
  type LinkedInsolvencyAnnouncement,
  type SyncIbbiResult,
  type CompanyInsolvencySummary,
} from "./insolvency.storage";
