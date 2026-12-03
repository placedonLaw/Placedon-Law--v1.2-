# Phase 0 — Repository Discovery & Baseline

Date: 2026-12-02

## Repositories

| Property | Mike (MikeOSS) | Placedon |
|---|---|---|
| Path | `~/PlacedOn/Placedon-Law--v1.2-` | `~/PlacedOn/placedon-law-backend` |
| Branch | `codex/placedon-integration` | `feat/13-founder-decisions` |
| HEAD | `eeebb00e` | `e6aa5be` |
| Dirty | Yes (integration WIP + adapter) | Yes (founder decisions WIP) |
| License | AGPL-3.0 | Apache-2.0 |
| Runtime | Node 22.19+, Express, Next.js | Python 3.12, FastAPI (uvicorn) |
| Database | Supabase (Postgres) | Postgres 16 (FORCE RLS, managed migrations) |
| Auth | Supabase Auth (JWT) | Hashed API keys → (tenant, actor) |

## Mike Backend Architecture

**22 modules** in `backend/src/modules/`:

| Module | Integration relevance |
|---|---|
| `placedon/` | **PRIMARY** — session store (encrypted), turn tracking, upstream proxy |
| `legal-research/` | **PRIMARY** — policy layer, evidence gate, adapter, /ask + /sources + /plan |
| `chat/` | Chat engine, conversation persistence |
| `auth/` | Supabase JWT auth |
| `documents/` | Document upload, versioning, lifecycle |
| `projects/` | Workspace/project management |
| `models/` | LLM provider routing |
| `workflows/` | Workflow orchestration |
| Others | audit, downloads, library, memory, orgs, playbooks, project-chat, quick-actions, source-documents, tabular, uploads, user, word-chat |

**Key dependencies** (41 prod, 16 dev): `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@supabase/supabase-js`, `express`, `zod`.

**Architecture enforcement**: `architecture.test.ts` (layering), `dependencyCycles.test.ts` (import cycles). Cross-module imports must go through `.service.ts` facades.

**Baseline tests**: 429 files, **6304 tests passed**, 15 skipped.

## Placedon Backend Architecture

**413 modules** across 4 rings:

| Ring | Purpose | Key modules |
|---|---|---|
| R0 (legal core) | Law, dates, verification, entailment | `scope.py`, `as_of.py`, `amendment.py`, `obligations.py`, `events.py`, `cascade.py`, `ground_span.py` |
| R1 (bookmark) | Corporate data, entity graph, derivations | `corporate_data.py`, `entity_graph.py`, `ontology.py` |
| R2 (feeds) | Gateway, sources, MCP, feeds | `gateway/app.py`, `sources/`, `feeds/`, `mcp/` |
| R3 (inference) | Agents, plans, runtime | `agents/plans.py`, `agents/runtime.py`, `agents/research_question.py` |

**Ring firewall** (`checker/rings.py`): R0 may never import R2/R3. AST-walked in the test gate.

**Gateway surface**: REST (`/v1`, `/v2`), MCP (stdio), CLI — all generated from one verb table (`gateway/verbs/registry.py`).

**Auth**: Hashed API keys → (tenant, actor), FORCE RLS on every tenant table.

**Baseline tests**: **354 suites, 0 failed, GREEN** (2026-12-02).

## Existing Integration Seam

The Mike→Placedon bridge is already partially built:

1. **`placedon.service.ts`** — upstream proxy:
   - `connectPlacedonUser()` — `/v2/auth/login` + `/v2/auth/me`, stores encrypted session
   - `listPlacedonSources()` — `/v2/sources` via user's session token
   - `sendPlacedonConversation()` — `/v2/ask` via user's session token
   - `disconnectPlacedonUser()` — revokes session

2. **`placedon.store.ts`** — Supabase persistence:
   - `PlacedonSession` (token, actorId, tenantId, email, expiresAt) — AES-encrypted at rest
   - `PlacedonChatTurn` — per-request turn tracking with status lifecycle

3. **`legalResearch.policy.ts`** — native evidence gate:
   - Source catalog (4 entries, all `NOT_CONNECTED` by default)
   - `buildResearchPlan()` — identity, org, matter, source rights checks
   - `gateRetrievedEvidence()` — passage boundary + authorization enforcement
   - `validateDraftClaims()` — citation integrity check

4. **`legalResearch.adapter.ts`** — upstream→native type bridge:
   - `extractPassagesFromUpstream()` — snake_case → camelCase passages
   - `upstreamSourcesToGrants()` — upstream sources → `UpstreamSourceGrant[]`

5. **`legalResearch.routes.ts`** — HTTP surface:
   - `GET /sources` — resolves availability from upstream
   - `POST /plan` — builds plan through policy layer
   - `POST /ask` — full pipeline: plan → reserve turn → upstream → extract → gate → respond

6. **`placedon.routes.ts`** — legacy conversation endpoint:
   - `POST /conversation/send` — returns **410 Gone** (Step 1 of prior reengineer)

## Security Constraints (carry forward)

- Never use the fixed single-actor service key for user Ask/document/draft actions
- Do not inspect secrets, touch dirty Placedon backend files, remove license/attribution
- Prioritize user-bound session store and identity flow
- Mike stays the product shell; Placedon remains authoritative for legal status/sources/evidence

## What Phase 1 Needs

1. **Migration matrix**: map every Placedon gateway verb to its Mike equivalent (or gap)
2. **LegalEnginePort contract**: stable TypeScript interface for Mike→Placedon calls
3. **Architecture Decision Records**: session identity flow, source picker ownership, evidence pipeline
4. **Docker Compose**: unified local stack (Mike + Placedon + shared Postgres)
