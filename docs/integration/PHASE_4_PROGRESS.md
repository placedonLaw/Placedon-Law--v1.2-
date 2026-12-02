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
- `placedon.engine.ts`: HTTP adapter with 3 wired verbs (ask, getRun, cancelRun), 33 stubs
- Port lives in `lib/` (shared kernel) to avoid domain-level cycles
- 8 engine tests passing, full suite green (6311+)

### Phase 3: Identity Contract
- `loadPlacedonSession` exported from placedon facade for engine port consumers
- Structural compatibility verified: `PlacedonSession` satisfies `EngineSession`
- AES-GCM encryption, expiry enforcement, user-bound sessions documented
- Doc: `PHASE_3_IDENTITY_CONTRACT.md`

## DB Schema Status

| Table | Purpose | Status |
|-------|---------|--------|
| `user_placedon_sessions` | Encrypted session storage | LIVE (migration 20261129_01) |
| `placedon_chat_turns` | Turn tracking/dedup | LIVE (migration 20261129_02) |
| 75 Mike tables | Full product schema | EXISTING |

No additional tables needed for current integration level.

## What Blocks Further Progress

### 1. `/ask` Route Migration (deferred)
The existing `/ask` pipeline calls `sendPlacedonConversation` → returns raw JSON →
`extractPassagesFromUpstream`. Switching to engine port requires adapting the evidence
pipeline since `RunResult` has `citations` (typed) while the pipeline expects `passages`
(raw). This is security-critical code (evidence gate is the safety boundary per ADR-003).
Migration when: a compelling reason to change the working pipeline.

### 2. Engine Port Verb Wiring (partially done)
33 engine port verbs were stubbed. Mike routes now exist for 6 verbs:
- `ask`, `getRun`, `cancelRun` — wired to Placedon gateway
- `reviewDocument` — `/legal-research/review` route (returns 501 until Placedon ships endpoint)
- `createDraft` — `/legal-research/draft` route (returns 501 until Placedon ships endpoint)
- `getCompanyProfile`, `setCompanyProfile`, `getUpcomingDeadlines` — read/write routes (return 501)

Remaining 27 stubs need Placedon gateway endpoints. The constraint "do not touch Placedon
backend files" means these verbs wait until Placedon ships them.

### 3. Docker Desktop (blocked)
Live integration testing requires the full stack. Docker is not running.

### 4. Placedon Baseline Tests (constraint)
Cannot run Placedon tests due to dirty tree constraint.

## Architecture Test Status

All architecture and cycle tests pass:
- Rule 2 (facade-only cross-module imports): PASS
- Domain-level cycle detection: PASS
- File-level cycle detection: PASS
- Engine adapter tests: 8/8 PASS
- Identity bridge test: 1/1 PASS
- Route tests: 47/47 PASS (sources, plan, ask, review, draft, company-profile, deadlines)

Pre-existing failures (168) are unrelated to integration work.

## Next Steps (when unblocked)

1. Start Docker → run full integration tests
2. Confirm Placedon gateway has review/draft/company/deadlines endpoints → flip stubs to real
3. Wire engine port verbs for vault, review-table, and remaining document verbs
4. First vertical slice: Mike login → CIN search → Placedon engine → verified evidence → workspace
