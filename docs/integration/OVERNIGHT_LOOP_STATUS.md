# Placedon Data Platform Engineering Loop — Status

**Branch:** `feat/unified-service-auth`
**Started:** 2026-12-03T03:35+05:30
**Iteration:** 1 / 20
**Gate:** G0 — Repository health, clean baseline, architecture and route/data-flow map

## G0: Repository Health & Architecture Map

### Repository State

- **Branch:** `feat/unified-service-auth` (11 commits ahead of `codex/placedon-integration`)
- **Working tree:** clean, no uncommitted changes
- **Node.js requirement:** 22.19+
- **Applications:** 3 (frontend/Next.js, backend/Express, word-addin)
- **E2E:** Playwright tests in root `e2e/`

### Schema Baseline

- **schema.sql:** 78 tables, fresh-install canonical schema
- **Migrations:** 212 files in `backend/migrations/`
- **Placedon tables:** 2 (`user_placedon_sessions`, `placedon_chat_turns`)
- **RLS:** Enabled on both Placedon tables + ~30 other core tables
- **Placedon table access:** Locked to `service_role` only (REVOKE ALL FROM anon, authenticated)

### Architecture (from AGENTS.md + docs/india-first-platform-architecture.md)

```
Placedon web / Word surfaces
      │ one authenticated Placedon principal
      ▼
Express application backend (one API and authorization boundary)
  ├─ existing product modules: chat, documents, projects, drafts, tables
  ├─ Bumblebee legal modules: source registry, retrieval, evidence, answer checks
  ├─ shared policy: user → organization → matter → source/model entitlement
  ├─ shared durable run/job framework and audit trail
  └─ provider adapters behind internal interfaces (never browser credentials)
      │
      ├─ shared Postgres/Supabase: users, orgs, matters, chat, runs, evidence
      ├─ private object storage: uploaded originals and permitted snapshots
      └─ approved model and source connectors, called server-side
```

### Module Layering Rules

- `lib/` = shared kernel (no imports from modules/ or application/)
- `modules/<domain>/` = domain logic, one facade per module
- `application/` = cross-domain workflows (routes and jobs may call it; domains must not)
- `middleware/` = request middleware (no imports from modules/)
- Architecture test (`architecture.test.ts`) + cycle detection enforced in CI

### Route Map (Express mounts from app.ts)

| Mount | Router | Domain |
|-------|--------|--------|
| `/legal-research` | legalResearch.routes.ts | Sources, plan, ask, review, draft, company-profile, deadlines, review-contract, redline, vault/*, citation |
| `/legal-research/drafts` | legalDrafts.routes.ts | Draft revise, status, list, versions, diff, export |
| `/legal-research/review-tables` | legalReviewTables.routes.ts | Review table create, status, list, export, cancel |
| `/legal-research/workflow` | legalWorkflow.routes.ts | Runs CRUD, classify, research-multi, assess-event, extract-facts |
| + all existing Mike modules | chat, documents, projects, org, auth, etc. | Product shell |

### Integration State (from PHASE_4_PROGRESS.md)

- All 36 LegalEnginePort verbs wired to Express routes with unified service auth
- 128 tests passing across 8 test files
- HMAC-SHA256 service tokens replace dual-login; backward compatible
- Python gateway patch written but NOT applied to backend repo

### Test Baseline

- **Backend:** `npx vitest run` — 128 tests in 8 files, all passing
- **Architecture tests:** Layering + cycle detection present
- **Migration ledger test:** Checks migration list matches directory

### Key Docs Present

| Doc | Purpose |
|-----|---------|
| `AGENTS.md` | Repo instructions, module layering, migration rules |
| `CONTRIBUTING.md` | Contribution guidelines |
| `docs/india-first-platform-architecture.md` | Target architecture blueprint |
| `docs/backend-architecture.md` | Module layout and layering |
| `docs/integration/PHASE_0_DISCOVERY.md` | Phase 0 audit |
| `docs/integration/PHASE_1_ADR.md` | Architecture decisions |
| `docs/integration/PHASE_1_MIGRATION_MATRIX.md` | 25-capability migration matrix |
| `docs/integration/PHASE_3_IDENTITY_CONTRACT.md` | Identity/session contract |
| `docs/integration/PHASE_4_PROGRESS.md` | 8-slice integration progress |
| `docs/integration/gateway_service_token_patch.py` | Python-side HMAC verifier |

### Law/Source Coverage (from code audit)

- **LEGAL_SOURCE_CATALOG** in `legalResearch.policy.ts`: 4 sources
  - Companies Act 2013 — `NOT_CONNECTED`
  - Supreme Court of India — `NOT_CONNECTED`
  - High Courts — `NOT_CONNECTED`
  - Public Web — `NOT_CONNECTED` (requires explicit user consent)
- **No live source retriever or corpus is connected.** The engine adapter calls the Python gateway which has the held corpus.
- Python backend holds: ~200 checker modules, 11 bodies of Indian corporate law, 4-ring architecture

### Risks Identified

1. **No RLS on most chat/document tables** — `chats`, `chat_messages`, `documents`, `document_versions` have RLS enabled but policies need audit for cross-tenant isolation
2. **Placedon tables are service_role only** — good for now, but means no Supabase client-side access (correct behavior)
3. **Python gateway patch not applied** — cross-service auth not yet functional end-to-end
4. **Source catalog shows all NOT_CONNECTED** — no live legal data retrieval possible without gateway
5. **No matter-level authorization yet** — routes check user auth but not matter membership

### Decisions Needed

- None for G0; moving to G1

### Next Action

**G1: Identity → Organization → Matter authorization and cross-tenant tests**

---

## Loop Metadata

| Field | Value |
|-------|-------|
| Iteration | 1 |
| Gate | G0 |
| Status | COMPLETE |
| Changed files | docs/integration/OVERNIGHT_LOOP_STATUS.md (this file) |
| Commands run | git status, schema.sql audit, migration count, RLS check |
| Duration | ~5 min |
| Blocker | None |
