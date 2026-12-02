# Phase 1 — Architecture Decision Records

Date: 2026-12-02

## ADR-001: Session Identity Flow

**Context**: Mike authenticates users via Supabase (JWT). Placedon authenticates via its own `/v2/auth/login` (hashed API key → actor + tenant). The unified product needs a single user identity that grants access to both systems.

**Decision**: Mike remains the identity provider. On first legal action, Mike calls `connectPlacedonUser` which exchanges the user's Placedon credentials for a Placedon session token, stored AES-encrypted in Mike's Supabase. All subsequent LegalEnginePort calls pass this `PlacedonSession` — the adapter attaches it as a Bearer header. Mike code never inspects the token contents.

**Consequences**:
- User authenticates once to Mike; Placedon session is transparent
- Session expiry is tracked in `placedon_sessions.expires_at`; adapter refreshes or re-prompts
- Never use the fixed single-actor service key for user actions (security constraint)
- Placedon's RLS (tenant isolation) stays enforced because every call carries the user's own session

**Status**: ACCEPTED (already implemented in `placedon.service.ts`)

---

## ADR-002: Source Picker Ownership

**Context**: Both systems have source catalogs. Mike has `LEGAL_SOURCE_CATALOG` in `legalResearch.policy.ts` (4 entries, all NOT_CONNECTED). Placedon has the live corpus with 11 bodies of law, connectors, and rights metadata.

**Decision**: Placedon owns source truth. Mike's catalog is a local policy overlay that:
1. Merges upstream grants from `sources.list` via `upstreamSourcesToGrants()`
2. Applies local policy (rights gates, task eligibility) in `buildResearchPlan()`
3. Never exposes a source the upstream doesn't confirm available

The `resolveSourcesForUser()` function in `legalResearch.routes.ts` already implements this merge. The LegalEnginePort's `searchSources()` verb provides full-text search over the upstream corpus — a capability Mike lacks natively.

**Consequences**:
- Adding a new body of law to Placedon automatically appears in Mike's picker
- Mike can restrict (but never expand) what Placedon offers
- Source availability depends on the user's Placedon session (tenant-scoped)

**Status**: ACCEPTED (merge logic exists; PORT verbs extend it)

---

## ADR-003: Evidence Pipeline

**Context**: Legal answers must carry provenance. The pipeline is: question → plan → retrieval → evidence gate → answer with citations. Both Mike (TypeScript) and Placedon (Python) participate.

**Decision**: Three-stage pipeline with clear ownership:

| Stage | Owner | Artifact |
|---|---|---|
| **Plan** | Mike (`buildResearchPlan`) | `ResearchPlan` with allowed sources, rights, task |
| **Retrieval + Answer** | Placedon (via LegalEnginePort) | `RunResult` with answer + citations |
| **Evidence Gate** | Mike (`gateRetrievedEvidence`) | Validates passages against plan's allowed sources |

The existing `extractPassagesFromUpstream()` adapter bridges Placedon's snake_case response into Mike's `RetrievedLegalPassage[]`. The gate rejects any passage from a source not in the plan.

For document review and drafting (new PORT verbs), the same pattern applies: Mike builds the plan, Placedon executes via the port, Mike gates the output.

**Consequences**:
- Placedon can never return evidence from sources the user's plan doesn't authorize
- Citation integrity is enforced by `validateDraftClaims()` — quote text must exist in passage
- The gate is the security boundary; Placedon is trusted for retrieval but not for authorization

**Status**: ACCEPTED (ask pipeline implemented; document/draft pipelines use same pattern via LegalEnginePort)

---

## ADR-004: Module Boundary

**Context**: Mike enforces cross-module imports go through `.service.ts` facades (`architecture.test.ts`). The LegalEnginePort is a new interface in `legal-research/`.

**Decision**: The port interface lives in `legal-research/legalEnginePort.ts`. The runtime adapter (HTTP proxy to Placedon) will live in `placedon/placedon.engine.ts` and implement `LegalEnginePort`. The `legal-research` module imports the port type only. The `placedon` module's facade re-exports the adapter instance.

```
legal-research/
  legalEnginePort.ts    ← interface (this file)
  legalResearch.policy.ts
  legalResearch.routes.ts
  legalResearch.adapter.ts

placedon/
  placedon.service.ts   ← facade (re-exports adapter)
  placedon.engine.ts    ← implements LegalEnginePort (Phase 2)
  placedon.store.ts
```

**Consequences**:
- `legal-research` depends on the port type, not on `placedon` internals
- `placedon.engine.ts` can be tested with a mock Placedon server
- Architecture test stays green — imports flow through facades

**Status**: ACCEPTED (port created; adapter planned for Phase 2)
