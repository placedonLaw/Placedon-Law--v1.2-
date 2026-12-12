# Phase 0 Architecture Audit — Placedon Company Intelligence Baseline

**Date:** 2026-12-12  
**Auditor:** Antigravity  
**Status:** Baseline complete (`BLOCKED` items recorded explicitly; no production code modified in Phase 0)

---

## 1. Repository & Git Safety Baseline

| Repository | Local Root | Branch | HEAD SHA | Working Tree | Stashes |
|---|---|---|---|---|---|
| `placedonLaw/Placedon-Law--v1.2-` | `/Users/nishantsingh/.gemini/antigravity/scratch/placedon-law/Placedon-Law--v1.2-` | `feat/company-intelligence-foundation` (branched from clean `main`) | `78775cf35d06b24453616d32f8f09f80671a334d` | Clean prior to audit file creation | None |
| `placedonLaw/placedon-law-backend` | `/Users/nishantsingh/.gemini/antigravity/scratch/placedon-law/placedon-law-backend` | `main` (untouched) | `f3b8c44ab0abbefede71c4e8f80c0acdd408d98c` | Clean | None |

**Ancestry verified in `Placedon-Law--v1.2-`:**
- `1eac28c51aed713ed1f3638a7ad19fd93c54b574` (`feat/legal-dataset-pipeline`, PR #32 `6020a6d6`) is an ancestor of `main` (`78775cf3`).
- `6a2e8cf8` / `462dbb5e` (`feat/indian-law-compliance-engine`, PR #31 `78775cf3`) is an ancestor of `main` (`78775cf3`).
- Pre-existing developer directories under `/Users/nishantsingh/PlacedOn/` (including `codex/placedon-integration` and `feat/13-founder-decisions`) were inspected read-only and left completely untouched.

---

## 2. Existing Components Inventory

### A. `Placedon-Law--v1.2-` (Product Application — Next.js 16 + Express 5 + Supabase)
- **Web App (`frontend/`):** Next.js `16.5.0`, React `19.3.1`, Tailwind CSS v4, TipTap, FortuneSheet, PDF.js, `@docx-editor.dev/*`, OpenNext Cloudflare adapter, Sentry. Same-origin `/api/[...path]` proxy via `frontend/src/app/lib/mikeApi.ts` carrying HttpOnly session cookies.
- **Compliance UI (`frontend/src/app/(pages)/compliance/` & `components/compliance/`):** Pages for `compliance`, `ask`, `currency`, `evidence`, `matrix` (`ComplianceAsk`, `ComplianceIntake`, `ComplianceMatrix`, `DocumentCurrency`, `EvidencePack`).
- **Express Backend (`backend/src/app.ts`):** Mounts 24 routers (`/auth`, `/chat`, `/word-chat`, `/models`, `/projects`, `/orgs`, `/single-documents`, `/library`, `/tabular-review`, `/workflows`, `/quick-actions`, `/workflow-addons`, `/user`, `/download`, `/documents`, `/audit`, `/playbooks`, `/upload-sessions`, `/legal-research`, `/indian-law`, `/drafts`, etc.) behind `helmet`, `cors`, `express-rate-limit`, `requireAuth`, and `handleUnhandledError`.
- **Native Legal Research (`backend/src/modules/legal-research/`):**
  - `legalResearch.policy.ts`: Defines `LegalTask`, `LegalSourceCatalog` (`LEGAL_SOURCE_CATALOG`), `buildResearchPlan()`, `gateRetrievedEvidence()`, `authorizeModelGeneration()`, `validateDraftClaims()`, `validateClaimCitationsAgainstEvidence()`, and `REQUIRED_MODEL_REGION = "ap-south-2"`.
  - `legalResearch.orchestration.ts`: `requiresHistoricalLawSnapshot()`, `classifyLegalTask()`, `buildLegalOrchestrationPlan()`, `buildDeepResearchQueries()`.
  - `legalResearch.runner.ts`: Fail-closed workflow runner (`executeLegalWorkflow`) enforcing retrieval before generation and human review flags.
  - `legalResearch.retrieval.ts`: `retrieveIndianCorporateLaw()` over bundled 5-Act JSONL.GZ (`open-india-law-central-corporate-2026.08.1.jsonl.gz`) using in-memory BM25 + section heading weighting.
  - `legalResearch.indianLaw.ts`: `retrieveIndianLaw()`, `getSection()`, `searchKeyword()`, `resolveAct()` targeting SQLite FTS5 at `backend/data/indian-law.db`.
  - `legalResearch.connectors.ts`: `retrieveECourtsIndia()`, `retrieveOfficialRss()` (SEBI/RBI/NSE), `retrieveMcaCompanyMaster()` (`api.data.gov.in`).
  - `legalResearch.storage.ts`: Lease-protected run persistence (`public.legal_research_runs`, migration `20261130_01_legal_research_runs.sql`).
- **Native Indian Law Compliance (`backend/src/modules/indian-law/`):**
  - TypeScript port of 21 Companies Act, 2013 obligations (`obligations.ts`, `companyProfile.ts`, `entityGraph.ts`, `prescribedThresholds.ts`, `scope.ts`, `s173Slice.ts`, `s180.ts`, `s184.ts`, `s185.ts`, `s186.ts`, `s188.ts`), plus `gazetteOcr.ts`, `budgetGate.ts`, `consequenceGate.ts`, and `indianLaw.routes.ts` (`/compliance-check`, `/ask`, `/obligations`).
- **Legal Datasets (`backend/src/modules/legal-datasets/`):**
  - `registry.ts`: 5 Hugging Face / GitHub datasets (`overthelex/indian-court-decisions`, `Sumitedu/indian-case-laws`, `Exploration-Lab/IL-TUR`, `opennyaiorg/InLegalNER`, `evolawyer/inlegalbert-sc-ner-silver`). Zero entries are `VERIFIED_PERMITTED`.
  - `adapters.ts`: Hugging Face `datasets-server.huggingface.co` `/info` and `/parquet` discovery adapter.
  - `schema.ts`: Zod schemas `legalDocumentSchema` (enforces `textHash` SHA-256, `textKind`, `indexText` vs `fullText`, `licenseReviewState`) and `annotationSchema`.
  - `workers/ingest_pilot.py` + `test_ingest_pilot.py`: Crash-durable Python Parquet-to-Silver-JSONL pilot for `Sumitedu/indian-case-laws` (fsync, dir-fsync, atomic checkpoints, truncated JSONL recovery).
  - `legalDatasets.routes.ts`: Defines `/datasets`, `/datasets/production`, `/datasets/:datasetId/info` (**unmounted** in `app.ts`).
- **Models, Auth & Audit (`backend/src/modules/models/`, `auth/`, `audit/`):**
  - `models/`: Provider catalog endpoints (`/models/ollama`, `/models/configured`, etc.) using BYOK encrypted credentials (`getEffectiveApiKeys`).
  - `auth/`: Supabase Auth + MFA + trusted origin + Word handoff.
  - `audit/`: Authenticated, tenant/org-scoped audit trail (`GET /audit`, `GET /audit/actors`, CSV export jobs).
- **Database (`backend/schema.sql` & `backend/migrations/`):** 214 migration files; `public.legal_research_runs` has RLS enabled (`anon`/`authenticated` revoked; `service_role` only). No tables exist yet for `companies`, `company_snapshots`, `corporate_events`, `tribunal_proceedings`, `legal_sources`, `legal_documents`, or `entity_relationships`.

### B. `placedon-law-backend` (Python Engine & FastAPI Gateway)
- **Legal Core (`checker/`, 209 Python modules):**
  - `checker/rings.py`: AST-checked import firewall keeping Ring 0 deterministic legal core isolated from Ring 2/3 probabilistic and network layers.
  - `checker/scope.py`: Authoritative register of 11 corporate law bodies (`CA2013` = `IN_CORPUS`; `SEBI_LODR` = `CURRENT_ONLY`; 9 others including `IBC2016`, `CONTRACT1872`, `ARBITRATION1996`, `FEMA1999`, `COMP2002`, `LLP2008`, `SEBI_OTHER`, `STAMP`, `DPDP2023` = `DECLARED`; `POSH`, `AI_LAW` = `OUT_OF_SCOPE`).
  - `checker/obligations.py`, `company_profile.py`, `prescribed_thresholds.py`, `events.py`: Deterministic 21-obligation CA 2013 matrix + corporate-event-to-body mapping (`events.assess`).
  - `checker/as_of.py` & `law_versions.py`: Point-in-time Companies Act reconstruction (`EXACT` / `PARTIAL` / `ABSTAIN`) and git-blob-ID corpus hashing over `corpus/companies_act/` (527 sections, 529 JSON files).
- **Source Terms, Feeds & Connectors (`checker/sources/`, `checker/feeds/`):**
  - `checker/sources/terms.py`: Machine-checked verbatim Terms & `robots.txt` register (`NoTermsRecord` fails closed).
  - `checker/sources/judgments_open.py` & `judgment_index.py`: Anonymous HTTPS GET adapter for AWS Open Data `indian-supreme-court-judgments` & `indian-high-court-judgments` (`%PDF` magic-byte check, SHA-256, byte-matched `quote()`, tier `LICENSED`).
  - `checker/sources/data_gov_in.py` & `mca_master_data.py`: OGD API skeleton (`PLACEDON_DATA_GOV_IN_KEY`, required `resource_id`) + user-uploaded MCA Master Data PDF/page parser (cuts Director/DIN PII, requires confirmation).
  - `checker/feeds/ibbi.py`: IBBI Public Announcements parser (`https://ibbi.gov.in/public-announcement`, `LICENCE = ATTRIBUTION`, `BLINDNESS = FLOOR`, positional header validation, `ATTRIBUTION_TEXT`).
- **Gateway (`gateway/`, 36 SQL migrations):** FastAPI `/v1` byte-for-byte engine passthrough + `/v2` 77-verb registry (REST + MCP + CLI), `FORCE ROW LEVEL SECURITY` on Postgres tables, `SKIP LOCKED` worker, Azure Blob vault storage, and `TaskProfile` deterministic model router (`checker/router.py`).

---

## 3. Required Investigations (A–H)

### A. Which Legal Sources Are Actually Retrievable
1. **Available locally in `Placedon-Law--v1.2-`:** Only `in.central_corporate_law` (`backend/data/indian-corporate-law/open-india-law-central-corporate-2026.08.1.jsonl.gz`) is present and retrievable (`retrieveIndianCorporateLaw`), and it is **not** a default source (`defaultFor: []`) and lacks amendment/commencement history.
2. **Declared `AVAILABLE` in TS policy but broken on disk:** `in.indian_law` is marked `availability: "AVAILABLE"` and `defaultFor: ["held_law", "public_research"]` in `legalResearch.policy.ts`, yet `backend/data/indian-law.db` does not exist.
3. **Credential-gated in `Placedon-Law--v1.2-`:** `in.mca_company_master` (`DATA_GOV_IN_API_KEY` + `DATA_GOV_IN_COMPANY_MASTER_RESOURCE_ID`), `in.ecourtsindia` (`ECOURTSINDIA_API_TOKEN` + `ECOURTSINDIA_API_ENABLED=true` + rights flag), and `in.sebi_rss` / `in.rbi_rss` / `in.nse_rss` (rights flags).
4. **Portal links / `UNVERIFIED` / blocked in `Placedon-Law--v1.2-`:** `in.supreme_court`, `in.high_courts`, `in.public_web`, `in.cbic`, `in.bse`, `in.india_code`, `in.egazette`, `in.tribunal_portals` are `NOT_CONNECTED`. All 5 datasets in `legal-datasets/registry.ts` are `UNVERIFIED` or `RESTRICTED_NONCOMMERCIAL`.
5. **Retrievable in `placedon-law-backend`:** Held corpus `CA2013` (527 sections); `checker/feeds/ibbi.py` (`LICENCE = ATTRIBUTION`, `robots.txt` 404 = RFC 9309 allowed); `aws_sc_judgments` / `aws_hc_judgments` (`terms.py` marks fetchable/cacheable under Dattam Labs CC-BY-4.0 claim — though upstream eCourts/e-SCR legal review remains OPEN for commercial product ingestion in `v1.2`); `indiankanoon` (keyed, non-cacheable); `sebi` (fetchable, `PERMISSION_REQUIRED` for commercial use, non-cacheable). `data_gov_in` (`www` 403 / apex `Disallow: /`), `rbi` (418 + caching prohibited), `bse` (403), `nse` (unread terms), and `egazette` (unread terms) are blocked/refused.

### B. Is `backend/data/indian-law.db` Provisioned and Usable?
**No — ABSENT.** `Placedon-Law--v1.2-/backend/data/` contains only `indian-corporate-law/`. Because `legalResearch.policy.ts` still sets `in.indian_law` as `AVAILABLE` and `defaultFor: ["held_law", "public_research"]`, any default `POST /legal-research/runs` call invokes `retrieveIndianLaw()`, throws `Indian law database not found`, and fails the source step (`SOURCE_CONNECTOR_FAILED`). Similarly, `POST /indian-law/ask` catches the missing-DB exception and silently returns empty citations.

### C. Tracked Five-Act Corporate-Law Snapshot & Attribution
**Verified present** at `Placedon-Law--v1.2-/backend/data/indian-corporate-law/open-india-law-central-corporate-2026.08.1.jsonl.gz` (745,854 bytes) with `ATTRIBUTION.md`:
- Derived from `in_central_legislation.parquet` (`Open India Law`, release `v2026.08.1`, retrieved `2026-12-04`).
- Contains **2,240** English section records across 5 central Acts (Companies Act 2013, Indian Contract Act 1872, IBC 2016, Arbitration and Conciliation Act 1996, SCRA 1956), each retaining its `https://www.indiacode.nic.in/` URL and `source_publisher`.
- `ATTRIBUTION.md` explicitly states it is a snapshot (not a live consolidation or verification of amendments/commencement) and records Vaquill-AI's CC-BY-4.0 declaration without certifying upstream rights.

### D. Is `legalDatasetsRouter` Intentionally Unmounted?
**Yes — unmounted and unsafe to mount as-is.** `backend/src/app.ts` does not import or mount `legalDatasetsRouter`. Inspecting `backend/src/modules/legal-datasets/legalDatasets.routes.ts` shows:
1. **No `requireAuth` middleware** on any route (`/datasets`, `/datasets/production`, `/datasets/:datasetId/info`).
2. **No admin/operator RBAC check.**
3. **Unauthenticated outbound fetch:** `GET /datasets/:datasetId/info` triggers two live HTTP requests to `https://datasets-server.huggingface.co` via `discoverDataset()`.

### E. Reconciliation of Contradictory Dataset Licensing Documentation
Three documents in `Placedon-Law--v1.2-/docs/` conflict directly:
1. **`docs/OPEN_DATASET_AUDIT.md` (2026-12-09)** marks `overthelex/indian-court-decisions` (`CC-BY-4.0`), `Sumitedu/indian-case-laws` (`Apache-2.0`), `Exploration-Lab/IL-TUR` (`CC-BY-4.0`), `opennyaiorg/InLegalNER` (`CC-BY-4.0`), and `evolawyer/inlegalbert-sc-ner-silver` (`Apache-2.0`) as **`Commercial OK: YES`** and recommends immediate streaming ingestion of OverTheLex and Sumitedu.
2. **`docs/DATASET_LICENSE_REGISTER.md` (2026-12-09)** overrides and refutes `OPEN_DATASET_AUDIT.md`:
   - **`VERIFIED_PERMITTED`: None (0 datasets).**
   - `Exploration-Lab/IL-TUR` is `CC-BY-NC-SA-4.0` (`RESTRICTED_NONCOMMERCIAL`), not CC-BY-4.0.
   - `opennyaiorg/InLegalNER` is `MIT` (not CC-BY-4.0) and `UNVERIFIED` on upstream SC judgment provenance.
   - `overthelex/indian-court-decisions`, `Sumitedu/indian-case-laws`, and `evolawyer/inlegalbert-sc-ner-silver` are all **`UNVERIFIED` (evaluation only)** pending eCourts redistribution terms, S3 bucket ownership (`indian-high-court-judgments.s3.ap-south-1.amazonaws.com`), and `InLegalBERT` model license resolution.
3. **`docs/DATASET_INTEGRATION_ARCHITECTURE.md`** describes modules (`ingest.ts`, `search.ts`, Postgres persistence, `/v1/datasets/*`) that **do not exist**; the only ingestion code is the Python offline JSONL pilot (`workers/ingest_pilot.py`).
- **Resolution:** Treat `DATASET_LICENSE_REGISTER.md` + `legal-datasets/registry.ts` as authoritative for license states (`0` datasets cleared for production).

### F. TypeScript Legal Core (`indian-law/`) vs Python Engine (`checker/`)

| Capability | `placedon-law-backend` (`checker/`) | `Placedon-Law--v1.2-` (`backend/src/modules/indian-law/`) | Gap / Divergence |
|---|---|---|---|
| CA 2013 Obligation Register | 21 obligations (`obligations.py`) | 21 obligations (`obligations.ts`) | Matched IDs; TS lacks `s.184` disclosure/abstention consumption (documented in `CODEX_CLAUDE_HANDOFF.md`) |
| `CompanyProfile` schema | `company_profile.py` (`Money`, `Figure`, FY validation) | `companyProfile.ts` (adds `freeReserves`, `securitiesPremium`) | Minor field-location divergence; both forbid `None -> 0` |
| Prescribed Thresholds | `prescribed_thresholds.py` + `register_gsr700e/880e.py` | `prescribedThresholds.ts` (stubbed `UNRESOLVED`) | TS `CA13-S2-85-SMALL` always returns `CANNOT_DETERMINE` (`S-003`) |
| Scope Register | `scope.py` (`CA2013` `IN_CORPUS`, 9 `DECLARED`, 2 `OUT_OF_SCOPE`) | `scope.ts` ported | Ported in TS, **not wired** into `indianLaw.routes.ts` `/ask` |
| Temporal Reconstruction (`as_of`) | `as_of.py`, `amendment.py`, `law_versions.py`, 527-section corpus | **Missing** (only `requiresHistoricalLawSnapshot()` regex guard in `legal-research`) | TS cannot reconstruct historical wording; correctly blocks date queries in `legal-research`, not in `/indian-law/ask` |
| Corporate Events & Feeds | `events.py`, `feeds/ibbi.py`, `sources/mca_master_data.py`, `sources/judgments_open.py`, `sources/terms.py` | **Missing** (only `legalResearch.connectors.ts` `data.gov.in` + RSS + eCourtsIndia) | No IBBI feed, no MCA PDF fallback, no AWS Open Data adapter, no `terms.py` gate in TS |

### G. Hyderabad Model Routing (`ap-south-2`) Verification
**Enforced in gate, misconfigured/inconsistent in resolver:**
- `legalResearch.policy.ts:330` defines `REQUIRED_MODEL_REGION = "ap-south-2"`, and `authorizeModelGeneration()` blocks if `route.region !== "ap-south-2"`.
- However, `legalResearch.model.ts` `resolveLegalResearchModelRoute()`:
  1. Accepts `BEDROCK_AWS_REGION` / `AWS_REGION` in `["ap-south-2", "ap-south-1"]` — if `ap-south-1` is set, it returns `approved: true, region: "ap-south-1"`, which then fails `authorizeModelGeneration()`.
  2. **Security/compliance bug:** Priorities 3 (`GEMINI_API_KEY`) and 4 (`MISTRAL_API_KEY`) **hardcode** `region: REQUIRED_MODEL_REGION` (`"ap-south-2"`) without verifying residency or an explicit operator residency approval, allowing non-Hyderabad direct API calls to pass `authorizeModelGeneration()` whenever `GEMINI_API_KEY` or `MISTRAL_API_KEY` is set.
  3. By contrast, general workspace chat (`backend/src/modules/models/` + `lib/llm/`) uses user/org BYOK keys without Hyderabad restriction.

### H. Baseline Build & Test Gate Results

| Repo | Command | Exit / Result | Notes |
|---|---|---|---|
| `Placedon-Law--v1.2-` | `PYTHONPATH=backend/src/modules/legal-datasets/workers python3 -m pytest backend/src/modules/legal-datasets/workers/test_ingest_pilot.py -v` | **Exit 0 — 45 passed in 1.12s** | Covers `ingest_pilot.py` schema, checksums, dedup, crash recovery |
| `Placedon-Law--v1.2-` | `cd backend && npm ci` (before `vitest` / `tsc`) | **BLOCKED (`ENOSPC`)** | `/System/Volumes/Data` has only ~1.4 GiB free; `backend/node_modules` failed mid-extract (cleaned up; tree kept clean). `vitest` / `tsc` / `frontend` build unmeasured until disk space is freed |
| `placedon-law-backend` | `python3 scripts/check_deps.py` | **Exit 0** | Runtime & dev deps present |
| `placedon-law-backend` | `bash scripts/run_tests.sh` | **RED — `HARNESS_RESULT suites=355 failed=1 nocount=0 floor_breach=1 status=RED`** | 4 retrieval suites breached floors (`chunk_fusion.py` 16/31, `fusion.py` 12/19, `reranker.py` 3/23, `dense_index.py` 1/8) because `sentence-transformers/all-MiniLM-L6-v2` is absent from local offline Hugging Face cache; 1 suite failed (`failed=1`) |

---

## 4. Security & Architecture Concerns Found in Phase 0

1. **Unauthenticated Dataset Routes:** `legalDatasets.routes.ts` has no `requireAuth`, no admin role check, and outbound HF fetch on `:datasetId/info` (keep unmounted until hardened).
2. **Broken Default Legal Research Path:** `in.indian_law` is default-`AVAILABLE` despite missing `indian-law.db`, causing default `held_law` runs to fail and `POST /indian-law/ask` to silently swallow errors.
3. **Model Residency Bypass in `legalResearch.model.ts`:** Direct `GEMINI_API_KEY` / `MISTRAL_API_KEY` branches spoof `region: "ap-south-2"` without residency verification.
4. **Unverified Republisher Rights:** Neither `Sumitedu`, `OverTheLex`, `Open India Law`, nor AWS Open Data `indian-supreme-court-judgments` (republisher CC-BY-4.0 vs eCourts/e-SCR website policy) has cleared upstream commercial-RAG rights in `Placedon-Law--v1.2-`.
5. **Duplicate Logic Risk:** TS `indian-law/` duplicates Python `checker/obligations.py` without sharing `as_of.py`, `scope.py` enforcement, or cross-language parity tests.
6. **Disk Space Constraint:** Only ~1.4 GiB free on `/System/Volumes/Data`, blocking `npm ci` for `backend/` and `frontend/` until freed.

---

## 5. Summary Matrix: Working vs Unconnected vs Declared-Without-Data vs Duplicated

| Category | Items |
|---|---|
| **Working today** | Express auth/orgs/projects/docs/audit; `indian-law` deterministic 21-obligation matrix (`POST /indian-law/compliance-check`); `in.central_corporate_law` 5-Act BM25 search; `legal-datasets` Python `ingest_pilot.py` (45/45 tests); Python `checker/` CA 2013 corpus (`527` sections), `as_of.py`, `ibbi.py` parser, `mca_master_data.py` parser, `judgments_open.py` AWS PDF verifier |
| **Implemented but unconnected** | `legalDatasetsRouter` (unmounted); `POST /legal-research/runs` <-> `in.central_corporate_law` (not default); `POST /indian-law/ask` <-> `scope.ts` & `retrieveIndianCorporateLaw`; Python `ibbi.py`, `events.py`, `mca_master_data.py`, `judgments_open.py` <-> Express runtime |
| **Declared without verified data / blocked** | `in.indian_law` (`indian-law.db` missing); `in.mca_company_master` (`data.gov.in` keys missing / robots blocked on web); `in.ecourtsindia` (partner token + rights required); `SEBI_LODR` (`CURRENT_ONLY`, pending review); `IBC2016`, `LLP2008`, `CONTRACT1872`, `ARBITRATION1996`, `FEMA1999`, `COMP2002`, `STAMP`, `DPDP2023` (`DECLARED` in `scope.py`); all 5 HF datasets (`0` `VERIFIED_PERMITTED`); `aws_sc_judgments` bulk retention in `v1.2` (`UNVERIFIED` upstream rights) |
| **Duplicate / conflicting** | `indian-law/*.ts` vs `checker/*.py` (dual implementations without parity harness); `OPEN_DATASET_AUDIT.md` vs `DATASET_LICENSE_REGISTER.md`; `legalResearch.connectors.ts` `data.gov.in` vs `checker/sources/mca_master_data.py`; `in.indian_law` vs `in.central_corporate_law` |
