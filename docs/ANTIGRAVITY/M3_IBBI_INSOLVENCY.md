# Milestone 3 — IBBI Public Announcements, CIRP & Liquidation (`insolvency`)

## Provenance, Licence & Blindness Rules
Ported directly from `placedon-law-backend/checker/feeds/ibbi.py`:
- **Source:** `in.ibbi.public_announcement` (`https://ibbi.gov.in/public-announcement`)
- **Licence (`ATTRIBUTION`):** IBBI's Copyright Policy allows free reproduction subject to accurate, non-misleading context and prominent attribution (`IBBI_ATTRIBUTION_TEXT`), which is persisted per row/batch and returned on every API response.
- **Blindness (`FLOOR`):** Bounded page fetch (`MAX_IBBI_PAGE = 25`) retrieves 20 rows per page out of ~14,835+ announcements. Absence from these listings never proves solvency, nor does an announcement alone establish CIRP completion or case outcome (`IBBI_ABSENCE_DISCLAIMER`).
- **Positional Header Guard:** Before parsing any row, `parseIbbiListingHtml` validates all 9 table columns (`IBBI_EXPECTED_HEADER`). If IBBI reorders columns, parsing refuses cleanly (`headerMatched: false`, `announcements: []`, HTTP `503` `ibbi_header_mismatch`) while recording a diagnostic batch row rather than mis-mapping corporate debtors and applicants.
- **Safety Boundaries:** Strict `ibbi.gov.in` HTTPS allowlist for HTML fetches, manual redirect inspection (`MAX_REDIRECTS = 3`, off-host redirects refused), `MAX_IBBI_HTML_BYTES = 2 MiB`, doubled-slash PDF normalization limited to `ibbi.gov.in`, and SHA-256 checksums (`content_sha256`).

## Schema & Module Files
- Migration: `backend/migrations/20261213_02_insolvency_announcements.sql` + `backend/schema.sql` (`public.insolvency_announcement_batches`, `public.insolvency_announcements`, `public.company_insolvency_links`, all RLS-enabled with `anon`/`authenticated` revoked and `service_role` granted).
- Backend module (`backend/src/modules/insolvency/`):
  - `insolvency.ibbi.ts`: Parser, normalizer, category classifier (`CIRP`, `LIQUIDATION`, `VOLUNTARY_LIQUIDATION`, `PRE_PACK_CIRP`, `OTHER`), bounded safe fetcher.
  - `insolvency.storage.ts`: Tenant-scoped persistence (`user_id` / `organization_id`), deduplicated sync (`dedup_key`), CIN + Ditto candidate matching against `public.companies` (`CANDIDATE_UNCONFIRMED`), human-lawyer confirmation (`CONFIRMED_BY_USER` / `REJECTED_BY_USER`), and `CorporateEventService` implementation (`createCompanyCorporateEventService`).
  - `insolvency.service.ts`: Facade with named exports only.
  - `insolvency.routes.ts`: Mounted at `/insolvency` in `backend/src/app.ts` (`POST /insolvency/ibbi/preview`, `POST /insolvency/ibbi/sync`, `GET /insolvency/announcements`, `GET /insolvency/companies/:companyId`, `POST /insolvency/companies/:companyId/match`, `POST /insolvency/companies/:companyId/links/:linkId/confirm`).
- Registry status: Updated `gov.ibbi` in `backend/src/modules/legal-datasets/futureConnectors.ts` to `technicalAccessStatus: "API_AVAILABLE"` and `operational: true`.
