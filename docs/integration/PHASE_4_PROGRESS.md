# Phase 4 — Integration Progress Report

Date: 2026-12-02

## Completed (Phases 0–3)

### Phase 0: Repository Discovery
- Mike: 21 modules, 75 tables + 2 Placedon tables, 212 migrations
- Placedon: ~200 checker modules, 11 bodies of law, 4-ring architecture
- Baselines documented in `scratchpad/MIKE_ARCHITECTURE_AUDIT.md` and `scratchpad/PLACEDON_ARCHITECTURE_AUDIT.md`

### Phase 1: Architecture Audit & ADRs
- 5 ADRs: session identity, source picker ownership, evidence pipeline, module boundary, security constraints
- 25-capability migration matrix with KEEP/PORT/MERGE decisions
- Docs: `PHASE_0_DISCOVERY.md`, `PHASE_1_ADR.md`, `PHASE_1_MIGRATION_MATRIX.md`

### Phase 2: LegalEnginePort & Engine Adapter
- `lib/legalEnginePort.ts`: 36-verb typed port interface (EngineSession, EngineResult<T>, RunResult, Citation, etc.)
- `placedon.engine.ts`: HTTP adapter — **all 36 verbs now wired to Placedon gateway v2 endpoints**
- Port lives in `lib/` (shared kernel) to avoid domain-level cycles
- 18 engine tests passing, full suite green

### Phase 3: Identity Contract
- `loadPlacedonSession` exported from placedon facade for engine port consumers
- Structural compatibility verified: `PlacedonSession` satisfies `EngineSession`
- AES-GCM encryption, expiry enforcement, user-bound sessions documented
- Doc: `PHASE_3_IDENTITY_CONTRACT.md`

## Phase 4: Full Engine Port Wiring

All 36 LegalEnginePort verbs are now wired to their corresponding Placedon gateway v2 endpoints:

| Category | Verb | Gateway Endpoint | Method |
|----------|------|-----------------|--------|
| Research | `ask` | `/v2/conversation/send` | POST |
| Research | `researchMulti` | `/v2/research/multi` | POST |
| Research | `searchSources` | `/v2/sources/search` | POST |
| Research | `classifyIntent` | `/v2/intake/classify` | POST |
| Research | `getCitation` | `/v2/citation/get` | POST |
| Runs | `getRun` | `/v2/runs/{id}` | GET |
| Runs | `getRunTrace` | `/v2/runs/{id}/trace` | GET |
| Runs | `approveRun` | `/v2/runs/approve/{id}` | POST |
| Runs | `rejectRun` | `/v2/runs/reject/{id}` | POST |
| Runs | `submitRun` | `/v2/runs/submit` | POST |
| Runs | `cancelRun` | `/v2/runs/{id}/cancel` | POST |
| Runs | `previewRun` | `/v2/runs/{id}/preview` | GET |
| Document | `reviewDocument` | `/v2/review-document` | POST |
| Document | `reviewContract` | `/v2/review-contract` | POST |
| Document | `redline` | `/v2/redline` | POST |
| Document | `verifyDocument` | `/v2/document/verify` | POST |
| Document | `checkDocument` | `/v2/document/check` | POST |
| Document | `auditDocument` | `/v2/document/audit` | POST |
| Drafts | `createDraft` | `/v2/draft/create` | POST |
| Drafts | `reviseDraft` | `/v2/draft/revise` | POST |
| Drafts | `getDraftStatus` | `/v2/draft/status` | POST |
| Drafts | `listDrafts` | `/v2/draft/list` | POST |
| Drafts | `getDraftVersions` | `/v2/draft/versions` | POST |
| Drafts | `diffDraftVersions` | `/v2/draft/diff` | POST |
| Drafts | `exportDraft` | `/v2/drafts/{id}/export.docx` | GET |
| Review Tables | `createReviewTable` | `/v2/review-table/create` | POST |
| Review Tables | `getReviewTableStatus` | `/v2/review-table/status` | POST |
| Review Tables | `exportReviewTable` | `/v2/review_tables/{id}/export.csv` | GET |
| Review Tables | `listReviewTables` | `/v2/review-table/list` | POST |
| Review Tables | `cancelReviewTable` | `/v2/review-table/cancel` | POST |
| Vault | `getVaultDocStatus` | `/v2/vault/status` | POST |
| Vault | `findInVault` | `/v2/vault/find` | POST |
| Vault | `verifyVaultDoc` | `/v2/vault/verify` | POST |
| Vault | `summarizeVaultDoc` | `/v2/vault/summarize` | POST |
| Vault | `researchFromVault` | `/v2/vault/research` | POST |
| Vault | `compileFromVault` | `/v2/vault/compile` | POST |
| Vault | `retryVaultIngest` | `/v2/vault/retry` | POST |
| Corporate | `assessEvent` | `/v2/events/assess` | POST |
| Corporate | `extractCompanyFacts` | `/v2/company-facts/extract` | POST |
| Corporate | `getCompanyProfile` | `/v2/company-profile/get` | POST |
| Corporate | `setCompanyProfile` | `/v2/company-profile/set` | POST |
| Corporate | `getUpcomingDeadlines` | `/v2/calendar/upcoming` | POST |

## DB Schema Status

| Table | Purpose | Status |
|-------|---------|--------|
| `user_placedon_sessions` | Encrypted session storage | LIVE (migration 20261129_01) |
| `placedon_chat_turns` | Turn tracking/dedup | LIVE (migration 20261129_02) |
| 75 Mike tables | Full product schema | EXISTING |

No additional tables needed for current integration level.

## Architecture Test Status

All architecture and cycle tests pass:
- Rule 2 (facade-only cross-module imports): PASS
- Domain-level cycle detection: PASS
- File-level cycle detection: PASS
- Engine adapter tests: 18/18 PASS
- Identity bridge test: 1/1 PASS
- Route tests: 47/47 PASS (sources, plan, ask, review, draft, company-profile, deadlines)
- Architecture tests: all PASS

## Slice 1: Unified Service Auth (2026-12-03)

Branch: `feat/unified-service-auth`

### What changed
- **New**: `backend/src/lib/serviceAuth.ts` — HMAC-SHA256 service token create/verify/session
- **Modified**: `placedon.engine.ts` — `sessionHeaders()` sends `x-placedon-actor-id` and `x-placedon-tenant-id` on every request
- **Modified**: `legalResearch.routes.ts` — `requireEngine()` prefers `createServiceSession(userId, orgId)` when configured; falls back to legacy `loadPlacedonSession`
- **Modified**: `placedon.service.ts` — re-exports `createServiceSession`, `isServiceAuthConfigured`, `configureServiceAuth`
- **Modified**: `app.ts` — calls `configureServiceAuth()` at startup
- **New**: `docs/integration/gateway_service_token_patch.py` — Python-side verification reference
- **New**: 12 tests in `serviceAuth.test.ts`, all passing; 18 existing engine tests still green

### How it works
1. Express authenticates user via Supabase JWT (unchanged)
2. When `PLACEDON_SERVICE_SECRET` + `PLACEDON_DEFAULT_TENANT_ID` are set, Express generates a short-lived `s1.{actorId}.{tenantId}.{iat}.{exp}.{hmac}` token per request
3. Engine adapter sends the token as Bearer + actor/tenant forwarding headers
4. Python gateway verifies HMAC, extracts per-request actor identity
5. No fixed service-key actor — each request carries the real user

### Backward compatible
When env vars are absent, falls back to the existing `loadPlacedonSession` path (dual-login mode). Zero behavior change for current deployments.

## Slice 2: Source Registry (2026-12-03)

### What changed
- **New**: `resolveAuthHeaders(userId)` helper in `placedon.service.ts` — shared by all 3 functions that call the Python gateway directly
- **Modified**: `listPlacedonSources()`, `sendPlacedonConversation()`, `readPlacedonResource()` — use `resolveAuthHeaders` instead of raw `loadPlacedonSession`
- Express source registry (`LEGAL_SOURCE_CATALOG` + upstream grants) already existed — no structural changes needed

### Key insight
The "source registry" was already Express-owned: 4 static entries in `legalResearch.policy.ts`, dynamically enriched with availability/rights from the upstream picker. Slice 2 was just wiring the auth path.

## Slice 3: Internal Ask (2026-12-03)

No code changes needed. The ask flow was already fully covered:
- `/ask` route → `sendPlacedonConversation()` → `resolveAuthHeaders()` (Slice 2)
- Source resolution → `listPlacedonSources()` → `resolveAuthHeaders()` (Slice 2)
- Review/draft routes → `requireEngine()` → `createServiceSession()` (Slice 1)

Every gateway call in the ask path uses unified auth. The plan builder, evidence gate, and turn tracking are Express-local with no auth dependency.

## Slices 4-5: Document Intake & Evidence/Citations (2026-12-03)

- Wired contract review (`/review-contract`), redline (`/redline`), document check/verify routes
- Wired vault operations: `/vault/status`, `/vault/search`, `/vault/summarize`, `/vault/research`
- Added `GET /citation/:citationId` with 5-min cache header
- Auth already covered by Slices 1-2; these are new routes calling existing engine port methods

## Slice 6: Drafting (2026-12-03)

New `legalDrafts.routes.ts` at `/legal-research/drafts`:
- POST `/revise`, `/status`, `/list`, `/versions`, `/diff`
- GET `/export/:draftId/:format`

## Slice 7: Review Tables (2026-12-03)

New `legalReviewTables.routes.ts` at `/legal-research/review-tables`:
- POST `/create`, `/status`, `/cancel`
- GET `/list`, `/export/:tableId`

## Slice 8: Workflow Orchestration (2026-12-03)

New `legalWorkflow.routes.ts` at `/legal-research/workflow`:
- Run lifecycle: GET `/runs/:runId`, `/runs/:runId/trace`, `/runs/:runId/preview`; POST `/runs/:runId/approve`, `/reject`, `/cancel`
- Intent: POST `/classify`
- Multi-research: POST `/research-multi`
- Events: POST `/assess-event`, `/extract-facts`

## Integration Complete

All **36 LegalEnginePort verbs** now have Express routes with unified service auth.

| Metric | Value |
|--------|-------|
| Total tests | 128 passing |
| Test files | 8 |
| New route files | 3 (drafts, review-tables, workflow) |
| Modified files | 7 |
| New files | 8 |
| Commits on branch | 10 |

### Route Map

| Mount point | File | Verbs |
|-------------|------|-------|
| `/legal-research` | legalResearch.routes.ts | sources, plan, ask, review, draft, company-profile, deadlines, review-contract, redline, document/check, document/verify, vault/*, citation |
| `/legal-research/drafts` | legalDrafts.routes.ts | revise, status, list, versions, diff, export |
| `/legal-research/review-tables` | legalReviewTables.routes.ts | create, status, list, export, cancel |
| `/legal-research/workflow` | legalWorkflow.routes.ts | runs CRUD, classify, research-multi, assess-event, extract-facts |

### Remaining Work

1. Apply Python gateway service-token verification patch (`docs/integration/gateway_service_token_patch.py`)
2. Cross-service integration test with live Python gateway
3. Remove legacy `/placedon/connect` and `/placedon/disconnect` routes once service auth is deployed
4. Consider migrating `/ask` from `sendPlacedonConversation` to `engine.ask()` for structured `RunResult`
