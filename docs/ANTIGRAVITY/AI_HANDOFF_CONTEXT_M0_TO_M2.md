# Placedon — Complete AI Engineering Handoff & Context (M0 → M2)

**Purpose:** This document gives any subsequent AI model (ChatGPT, Claude, Grok, Gemini, Codex) or engineer the complete verified state, codebase architecture, security/licensing guardrails, and step-by-step continuation roadmap after **Milestone 2** on `placedonLaw/Placedon-Law--v1.2-`.

---

## 1. Repository State & Git Topology

| Item | Verified Value |
|---|---|
| Product Repository (`Placedon-Law--v1.2-`) | `https://github.com/placedonLaw/Placedon-Law--v1.2-` |
| Python Legal Engine Reference (`placedon-law-backend`) | `https://github.com/placedonLaw/placedon-law-backend` (kept clean on `main` @ `f3b8c44ab0abbefede71c4e8f80c0acdd408d98c`) |
| Primary Base Branch (`main`) | `78775cf35d06b24453616d32f8f09f80671a334d` (untouched; already includes PR #31 `feat/indian-law-compliance-engine` and PR #32 `feat/legal-dataset-pipeline` `1eac28c5`) |
| Active Feature Branch | `feat/company-intelligence-foundation` |
| Milestone 1 Commit (pushed to `origin`) | `fc794e839e51c99ebe1e7940a10ca3043d023f4f` — `feat(legal-datasets): add bounded AWS SC metadata adapter and future connector specs (M1)` |
| Milestone 2 Commit | Created immediately after this document on `feat/company-intelligence-foundation` and pushed to `origin` |
| Local Review Bundle | `/Users/nishantsingh/.gemini/antigravity/scratch/placedon-law/placedon-grok-review.zip` |

> **Repo Discipline Rules Enforced Throughout:**
> - Never modify `main` directly or force-push.
> - Do not touch `.github/workflows/*.yml` unless working with a token having `workflow` scope.
> - Preserve all pre-existing developer work outside this clone cleanly untouched.

---

## 2. Core Engineering Principles & Architectural Invariants

1. **Product Positioning:** *"AI can explain. The system must verify."* Deterministic legal/identity computation runs separately from probabilistic LLM summarization. Human lawyers retain final legal sign-off (`requiresHumanReview: true` / `requiresHumanLegalReview: true`).
2. **Rights Status ≠ Network Connectivity:** An openly listable S3 bucket, GitHub mirror, or Hugging Face repo (`CC-BY` asserted by a republisher) never counts as cleared upstream commercial/RAG rights from Indian courts or regulators.
3. **"Unknown is a value, not a zero":** Missing company fields (e.g., exact `incorporationDate`, `paidUpCapital`, `turnover`, `memberCount`) stay `null` — never defaulted to `0`, `false`, or fabricated `-01-01` dates.
4. **No Scraping or CAPTCHA Bypass:** Never scrape `mca.gov.in`, `nclt.gov.in`, `nclat.nic.in`, or `ecourts.gov.in`. Use documented public APIs (`data.gov.in`, IBBI public announcements feed with attribution), licensed partner APIs (`in.ecourtsindia`), official portal URLs, or user-uploaded PDFs/documents.
5. **Module Boundary Enforcement (`backend/src/__tests__/architecture.test.ts` & `dependencyCycles.test.ts`):**
   - Every backend module under `backend/src/modules/<domain>/` with `*.routes.ts` or `*.service.ts` must expose **one** `*.service.ts` facade using explicit named re-exports (`export *` is forbidden) and at least one `*.routes.ts`.
   - Cross-module imports must go **only** through `../<other-module>/<name>.service`.
   - Route handlers are thin (`requireAuth`, Zod validation, `asyncRoute`, `sendServiceFailure`, `routerErrorHandler`), never import Postgres queries directly via `.from()`/`.rpc()`, and never import `express` inside service/storage files.
   - Zero dependency cycles across backend, frontend, Word add-in, desktop, and `@mike/contracts` (including type-only imports).
6. **Migration Ledger Invariants (`backend/src/__tests__/migrationLedger.test.ts` & `schemaOrder.test.ts`):**
   - Every SQL migration in `backend/migrations/` must run cleanly inside a transaction (no `CONCURRENTLY`), begin with `-- Migration date: YYYY-MM-DD`, insert itself into `public.schema_migrations`, and mirror its DDL + filename entry at the end of `backend/schema.sql`.
   - RLS is enabled on application tables with `REVOKE ALL ... FROM anon, authenticated` and `GRANT ... TO service_role`.

---

## 3. Complete Summary of Completed Work (M0 → M2)

### M0 — Phase 0 Audit & Execution Plan
- Audited both `Placedon-Law--v1.2-` and `placedon-law-backend` in `docs/ANTIGRAVITY/PHASE_0_ARCHITECTURE_AUDIT.md`.
- Documented the end-to-end roadmap in `docs/ANTIGRAVITY/EXECUTION_PLAN.md` mapping research foundations (`Ditto`, `W3C PROV-O`, `NIST AI RMF 1.0`, `BM25`, `DPR`, `ColBERT`, `RAG`, `BEIR`, `ALCE`, `FActScore`, `ARES`, `RAGAS`, `Self-RAG`, `LegalBench`, `LexGLUE`, `Legal-BERT`, `CUAD`) into Milestones **M1–M9**.
- Reconciled conflicting dataset license docs: `docs/DATASET_LICENSE_REGISTER.md` + `legal-datasets/registry.ts` are authoritative (`0` HF datasets cleared as `VERIFIED_PERMITTED`).
- Fixed Phase 0 environment blocker by freeing disk space and running `npm ci --prefer-offline` inside `backend/`.

### M1 — Bounded AWS Open Data SC Connector & Future Connector Contracts (`fc794e83`)
- **Provenance Investigation (`docs/ANTIGRAVITY/M1_AWS_SC_PROVENANCE_AND_ARCHITECTURE.md`):**
  - Verified `arn:aws:s3:::indian-supreme-court-judgments` (`ap-south-1`, Dattam Labs, ~35K judgments, 1950–2025).
  - Kept rights status as `UNVERIFIED` (ingestion blocked by default) because Dattam Labs' `CC-BY-4.0` tag does not override Supreme Court of India Website Policy / eCourts upstream reproduction constraints.
- **Files Created/Updated in `backend/src/modules/legal-datasets/`:**
  - `schema.ts`: Added `RightsStatus`, `TechnicalAccessStatus`, `AiRagPermission`, `SourceCategory`, `awsScMetadataRecordSchema`, `acquisitionErrorSchema`, `acquisitionCheckpointSchema`, `futureConnectorSpecSchema`.
  - `registry.ts`: Added `aws-open-data/indian-supreme-court-judgments` (`UNVERIFIED`) + `evaluateDatasetRightsGate()` decoupling legal rights from connectivity.
  - `awsSupremeCourt.ts`: Bounded metadata-only connector (`MAX_SAMPLE_RECORDS = 50`, `MAX_RESPONSE_BYTES = 2 MiB`, strict S3 host allowlist, `metadata/json/year=YYYY/` key allowlist, `redirect: "error"`, bounded retries, SHA-256 on raw bytes + `indexText`, `textKind: "index_summary"` with `fullText: null`, atomic temp+fsync+rename checkpoints, duplicate detection, and explicit error recording).
  - `futureConnectors.ts`: Declarative specs (`FUTURE_CONNECTOR_SPECS`, all `operational: false`) + typed interfaces (`CompanyRegistry`, `LegalSourceRegistry`, `CorporateEventService`, `LegalEvidenceService`, `ProceedingService`).
  - `legalDatasets.service.ts`: Updated named facade re-exports.
  - `legalDatasets.routes.ts`: Hardened with `requireAuth` and `routerErrorHandler`, intentionally kept unmounted in `app.ts` until operator RBAC & URL allowlisting review is explicitly requested.
  - Tests: `__tests__/legalDatasets.test.ts`, `__tests__/awsSupremeCourt.test.ts`, `__tests__/futureConnectors.test.ts`, `__tests__/legalDatasets.routes.test.ts`.

### Phase 0 Integrity Fixes (Included with M2)
1. **Honest Statutory DB Availability (`backend/src/modules/legal-research/legalResearch.policy.ts`):**
   - `listLegalSources(options?: { indianLawDbExists?: boolean })` checks `existsSync(join(process.cwd(), "data", "indian-law.db"))`.
   - When `indian-law.db` is absent, `in.indian_law` reports `availability: "NOT_CONNECTED"` and `defaultFor: []`, while `in.central_corporate_law` (the bundled 5-Act Open India Law `v2026.08.1` snapshot with 2,240 sections and India Code URLs) serves as default `["held_law", "public_research"]` rather than failing default requests.
2. **Strict Hyderabad Model Residency Enforcement (`backend/src/modules/legal-research/legalResearch.model.ts`):**
   - Removed silent `ap-south-2` spoofing for bare `GEMINI_API_KEY` and `MISTRAL_API_KEY` routes and stopped marking Bedrock `ap-south-1` (Mumbai) as `approved: true`.
   - Only AWS Bedrock `ap-south-2` (Hyderabad) or explicit operator override (`PLACEDON_LEGAL_MODEL_REGION === "ap-south-2"` with `PLACEDON_LEGAL_MODEL_APPROVED === "true"`) resolves `approved: true, region: "ap-south-2"`.
   - Updated `__tests__/legalResearch.policy.test.ts` and `__tests__/legalResearch.model.test.ts`.

### M2 — CIN & Company Identity Intelligence (`backend/src/modules/company-registry/` + DB Migration)
1. **Postgres Migration & Schema (`backend/migrations/20261213_01_company_intelligence.sql` & `backend/schema.sql`):**
   - `public.companies`: Stores tenant-scoped (`user_id` or `organization_id`) company workspaces with CIN regex check (`^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$`), partial unique deduplication indexes (`(organization_id, cin)` and `(user_id, cin)`), `identity_status` (`UNCONFIRMED`, `CANDIDATE_MATCH`, `CONFIRMED_BY_USER`), `source_id`, `source_version`, `source_updated_at`, `source_url`, `content_hash`.
   - `public.company_snapshots`: Append-only `PROV-O` snapshot lineage table (`DETERMINISTIC`, `OFFICIAL_LEAD_UNCONFIRMED`, `USER_UPLOAD_UNCONFIRMED`, `USER_CONFIRMED`), keeping uploaded facts (`facts`, `unmatched_fields`, `raw_metadata`) immutable.
   - `public.company_identity_confirmations`: Immutable human-lawyer confirmation audit trail (`CONFIRMED`, `REJECTED`, `AMBIGUOUS_NEEDS_REVIEW`, `confirmed_by`, `confirmed_fields`, `notes`).
   - All 3 tables have RLS enabled (`anon`/`authenticated` revoked; `service_role` granted).
2. **Deterministic CIN Decoder & Ditto-Style Similarity (`companyRegistry.cin.ts`):**
   - `validateAndDecodeCin(raw, maxYear?)`: Validates 21-char format, official MCA state/UT codes (`MCA_STATE_CODES`), incorporation year bounds, listing status (`L`/`U`), 5-digit NIC, 3-letter category (`PTC`/`PLC`/`OPC`/`SGC`/`GOI`/`NPL`/etc. — ambiguous classes leave `inferredClass: null`), and 6-digit ROC serial.
   - `normalizeCin`, `isCinLike`, `normalizeCompanyName`, `scoreCompanyNameSimilarity` (token Jaccard + Dice similarity separating legal suffixes vs distinguishing tokens).
3. **PII-Safe User-Uploaded MCA Master Data Parser (`companyRegistry.mcaParser.ts`):**
   - TypeScript port of `placedon-law-backend/checker/sources/mca_master_data.py`.
   - `parseMcaMasterText({ text, uploadedOn })`: Validates ISO date and non-empty text (refuses raw `%PDF-` without extracted text layer), cuts Directors/Signatory & `DIN/PAN` sections before extraction, extracts 8 fields with byte-exact `quotedSpan`, derives `state` longest-first from `registered_address`, sets every fact `confirmed: false, canVerify: false, basis: "COMPANY_FACT"`, and throws `McaPersonalDataLeakError` if any 8-digit DIN or dropped director line reaches output.
4. **Registry Lookup & `indian-law` Compliance Hydration (`companyRegistry.lookup.ts`):**
   - `createDataGovCompanyRegistry` implements M1's `CompanyRegistry` contract (`findByCin`, `searchByName`), reusing `retrieveMcaCompanyMaster` from `legalResearch.service.ts` (zero duplicated API code).
   - `resolveCompanyIdentity`: Classifies results into `RESOLVED_SINGLE`, `AMBIGUOUS` (`requiresHumanReview: true`), `DETERMINISTIC_CIN_ONLY`, `NOT_FOUND`, or `INVALID_CIN`, carrying `sourceUpdatedAt` lag warnings and SHA-256 `contentHash`.
   - `buildComplianceProfileFromFacts`: Builds `CompanyProfile` (`indianLaw.service.ts`) keeping unknown thresholds `null` and refusing missing `companyClass` or `incorporationDate`.
5. **Service Storage, Facade & Express Router (`companyRegistry.storage.ts`, `companyRegistry.service.ts`, `companyRegistry.routes.ts`, mounted at `/companies` in `backend/src/app.ts`):**
   - Endpoints behind `requireAuth`:
     - `POST /companies/resolve`
     - `POST /companies` (idempotent per tenant + CIN; protects `CONFIRMED_BY_USER` from stale overwrite)
     - `GET /companies`
     - `GET /companies/:companyId`
     - `POST /companies/:companyId/confirm`
     - `POST /companies/:companyId/mca-upload`
     - `POST /companies/:companyId/compliance` (executes `build`/`render`/`REGISTER` from `indianLaw.service.ts`)
   - Enforces tenant isolation (`getOrgRoleOrThrow` from `lib/access.ts`, returning `404` `not_found` for unauthorized workspaces).
6. **Tests Created for M2 (`backend/src/modules/company-registry/__tests__/`):**
   - `companyRegistry.cin.test.ts` (4 tests)
   - `companyRegistry.mcaParser.test.ts` (4 tests)
   - `companyRegistry.lookup.test.ts` (6 tests)
   - `companyRegistry.storage.test.ts` (4 tests)
   - `companyRegistry.routes.test.ts` (2 tests)

---

## 4. Known Gaps, Limitations & Environment Caveats

1. **MCA Upload Input Format:** `recordMcaUploadSnapshot` currently expects extracted UTF-8 text (`text`) and explicitly rejects raw `%PDF-` bytes (`CannotReadMcaDocumentError`). If uploading raw MCA PDFs directly from browser UI in M7, extract text via the existing document pipeline or client/server PDF text layer first.
2. **Pre-existing Test Type Errors Outside M1–M3:** `npx tsc -p tsconfig.test.json --pretty false` reports 0 errors in `company-registry/`, `insolvency/`, `legal-research/`, and `legal-datasets/`, while 7 pre-existing errors remain in untouched `src/modules/indian-law/__tests__/*.test.ts`.
3. **Live Postgres Integration Tests Skipped Locally:** 15 `.postgres.test.ts` / `.supabase.test.ts` files require live Supabase/Postgres credentials and were skipped by default (`npm test` runs structural SQL ordering + migration ledger checks via `schemaOrder.test.ts` and `migrationLedger.test.ts`).
4. **Frontend Build Not Run Yet:** `frontend/node_modules` has not been installed in this sandbox (`M0`–`M3` scoped strictly to backend domain logic, DB schema, provenance, and policy fixes).

---

### M3 — IBBI Public Announcements, CIRP & Liquidation (`backend/src/modules/insolvency/` + DB Migration) *(Completed)*
- **Details:** See `docs/ANTIGRAVITY/M3_IBBI_INSOLVENCY.md`.
- **Database (`backend/migrations/20261213_02_insolvency_announcements.sql` & `backend/schema.sql`):** Added RLS-protected tables `public.insolvency_announcement_batches`, `public.insolvency_announcements`, and `public.company_insolvency_links`.
- **IBBI Parser & Safe Fetcher (`insolvency.ibbi.ts`):** TypeScript port of `placedon-law-backend/checker/feeds/ibbi.py` enforcing `IBBI_LICENCE = "ATTRIBUTION"`, `IBBI_BLINDNESS = "FLOOR"`, positional 9-column header validation (`IBBI_EXPECTED_HEADER`), strict `ibbi.gov.in` HTTPS allowlist + manual redirect guard + 2 MiB size cap, `//uploads` PDF normalization, SHA-256 checksums, and explicit `absenceMeans` disclaimers.
- **Storage, Facade & Routes (`insolvency.storage.ts`, `insolvency.service.ts`, `insolvency.routes.ts`, mounted at `/insolvency` in `backend/src/app.ts`):** Tenant-scoped sync deduplicated on `dedup_key`, CIN + Ditto auto-matching (`CANDIDATE_UNCONFIRMED`), human-lawyer confirmation (`CONFIRMED_BY_USER` / `REJECTED_BY_USER`), and M1 `CorporateEventService` bridge (`createCompanyCorporateEventService`). Updated `gov.ibbi` in `legal-datasets/futureConnectors.ts` to `API_AVAILABLE` / `operational: true`.
- **Tests Created (`backend/src/modules/insolvency/__tests__/`):** `insolvency.ibbi.test.ts` (4 tests), `insolvency.storage.test.ts` (2 tests), `insolvency.routes.test.ts` (2 tests).

---

## 5. Next Execution Roadmap for Subsequent AI Agents (M4 → M9)

The next AI model taking over from `feat/company-intelligence-foundation` should execute sequentially without bypassing provenance or human-confirmation gates:

### Next Step 1 — M4: Authoritative IBC Text Acquisition, Temporal `as_of`, & Hybrid Retrieval
- Do **not** promote `IBC2016` out of `DECLARED` in `indian-law/scope.ts` until authoritative official India Code + e-Gazette commencement notifications are acquired with verifiable `effective_from` / `effective_to` dates.
- Expose temporal statutory evaluation from `placedon-law-backend/checker/as_of.py` & `law_versions.py` via typed internal service bridge or cross-language golden parity suite (never silently diverge in TS).
- Add BM25 + dense vector + RRF hybrid retrieval preserving Act/Chapter/Section/Proviso/Explanation/Schedule hierarchy, evaluated against a labeled India-specific BEIR benchmark (`precision@k` / `MRR@k` on exact section + plain-language corporate queries).

### Next Step 2 — M5: NCLT / NCLAT Proceeding Intelligence (No Scraping)
- Connect bounded CIN/name/CNR queries via licensed partner `in.ecourtsindia` (`legalResearch.connectors.ts` -> requires token + enable flag + rights approval env gate) PLUS user-uploaded NCLT/NCLAT PDF order ingestion with SHA-256 provenance, CUAD-inspired order metadata extraction (`case_number`, `bench`, `order_date`, `section_invoked`, `quotedSpan`), and mandatory human review.

### Next Step 3 — M6 to M9: Corporate Relationship/Event Graph, Workspace UI (`/companies/[companyId]`), & Evaluation
- **M6:** Persist evidence-backed `corporate_events` and `entity_relationships` linked to `companies`, `insolvency_announcements`, and `company_snapshots`.
- **M7:** Build Next.js App Router workspace (`/companies/[companyId]`) via `frontend/src/app/lib/mikeApi.ts` reusing existing compliance UI components, surfacing source badges, lag dates (`source_updated_at`), coverage floors (`FLOOR`), and confirmation controls.
- **M8 & M9:** Integrate ALCE/FActScore atomic claim-citation verification in `legalResearch.runner.ts`, run ARES/RAGAS/LegalBench-India regression harnesses, execute cross-tenant Postgres RLS tests against live Supabase, and complete NIST AI RMF lawyer sign-off.

---

## 6. Verification Command Playbook

Run from `Placedon-Law--v1.2-/backend`:
```bash
# 1. Production TypeScript build & shared contract check
npm run build
npm run typecheck:contracts

# 2. Architecture, cycle, migration ledger, and schema order invariants
npx vitest run \
  src/__tests__/architecture.test.ts \
  src/__tests__/dependencyCycles.test.ts \
  src/__tests__/migrationLedger.test.ts \
  src/__tests__/schemaOrder.test.ts

# 3. M1 + Phase 0 + M2 + M3 targeted unit & route integration suites
npx vitest run \
  src/modules/insolvency/__tests__/insolvency.ibbi.test.ts \
  src/modules/insolvency/__tests__/insolvency.storage.test.ts \
  src/modules/insolvency/__tests__/insolvency.routes.test.ts \
  src/modules/company-registry/__tests__/companyRegistry.cin.test.ts \
  src/modules/company-registry/__tests__/companyRegistry.mcaParser.test.ts \
  src/modules/company-registry/__tests__/companyRegistry.lookup.test.ts \
  src/modules/company-registry/__tests__/companyRegistry.storage.test.ts \
  src/modules/company-registry/__tests__/companyRegistry.routes.test.ts \
  src/modules/legal-research/__tests__/legalResearch.policy.test.ts \
  src/modules/legal-research/__tests__/legalResearch.model.test.ts \
  src/modules/legal-research/__tests__/legalResearch.routes.test.ts \
  src/modules/legal-datasets/__tests__/legalDatasets.test.ts \
  src/modules/legal-datasets/__tests__/legalDatasets.routes.test.ts \
  src/modules/legal-datasets/__tests__/awsSupremeCourt.test.ts \
  src/modules/legal-datasets/__tests__/futureConnectors.test.ts

# 4. Full backend suite
npm test
```
