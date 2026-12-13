# Milestone 2 — CIN & Company Identity Intelligence (`company-registry`)

## Scope Delivered
Milestone 2 implements Placedon's CIN-first Company Identity Intelligence foundation inside `backend/src/modules/company-registry/` plus Phase 0 truth-in-status fixes in `backend/src/modules/legal-research/`:

1. **Phase 0 Fixes:**
   - `legalResearch.policy.ts`: `listLegalSources()` dynamically checks `data/indian-law.db` existence, marking `in.indian_law` as `NOT_CONNECTED` (and falling back default statutory research to the verified 5-Act `in.central_corporate_law` snapshot) when the 102-Act SQLite file is not deployed.
   - `legalResearch.model.ts`: `resolveLegalResearchModelRoute()` enforces strict `ap-south-2` (Hyderabad) policy — `ap-south-1` (Mumbai), `GEMINI_API_KEY`, and `MISTRAL_API_KEY` no longer silently report `approved: true` with spoofed `ap-south-2` residency without explicit operator residency opt-in.

2. **Database Schema & Provenance (`20261213_01_company_intelligence.sql` & `backend/schema.sql`):**
   - `public.companies`: CIN-first company workspace scoped by `user_id` or `organization_id` with partial unique indexes on `(organization_id, cin)` and `(user_id, cin)`.
   - `public.company_snapshots`: Append-only W3C PROV-O snapshot trail storing SHA-256 `content_hash`, `source_id`, `source_version`, `source_updated_at`, and unconfirmed extracted facts.
   - `public.company_identity_confirmations`: Immutable audit trail recording human-lawyer confirmation decisions (`CONFIRMED`, `REJECTED`, `AMBIGUOUS_NEEDS_REVIEW`).
   - RLS enabled on all three tables with `anon`/`authenticated` revoked and `service_role` granted.

3. **Backend Module (`backend/src/modules/company-registry/`):**
   - `companyRegistry.cin.ts`: Deterministic 21-char Indian CIN parser & validator (`[LU][5 NIC][2 State][4 Year][3 Category][6 Serial]`) + Ditto-inspired lexical similarity scorer for entity disambiguation.
   - `companyRegistry.mcaParser.ts`: TypeScript port of `placedon-law-backend/checker/sources/mca_master_data.py` with directors/DIN PII cut, verbatim `quotedSpan` extraction, longest-first State derivation, and unconfirmed-fact invariants.
   - `companyRegistry.lookup.ts`: Implements M1 `CompanyRegistry` contract reusing `retrieveMcaCompanyMaster` (`legalResearch.service.ts`), preserving `data.gov.in` lag timestamps (`sourceUpdatedAt`), ambiguity flags, and null-preserving `CompanyProfile` hydration (`buildComplianceProfileFromFacts`).
   - `companyRegistry.storage.ts` & `companyRegistry.routes.ts`: Mounted at `/companies` in `backend/src/app.ts` with tenant authorization (`getOrgRoleOrThrow`), MCA upload ingestion, lawyer confirmation, and deterministic Companies Act obligation assessment via `indianLaw.service.ts`.
