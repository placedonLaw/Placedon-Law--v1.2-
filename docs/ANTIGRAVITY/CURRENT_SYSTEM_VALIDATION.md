# Current System Validation Report

**Date:** 2026-12-14
**Commits audited:**
- Product application: `ef60a53` (Placedon-Law--v1.2-)
- Python legal engine: `e6aa5be` (placedon-law-backend)

---

## 1. Repository Baseline

| Item | Status |
|------|--------|
| Backend `tsc` build | PASS — zero errors |
| Frontend 4863 tests (Vitest) | PASS — 100%/99.19%/100%/100% coverage |
| Backend test suite | PASS |
| `indian-law.db` | ABSENT — expected; legal text corpus not yet acquired |

---

## 2. Merged System Verification

### 2A. Company Identity Workflow (M2)

**Route:** `POST /companies/lookup`, `POST /companies/:id/confirm`
**Mounted at:** `backend/src/app.ts:357`

| Gate | Status | Detail |
|------|--------|--------|
| CIN parser (21-char deterministic) | PRESENT | Regex `^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$` in migration + service |
| Identity confirmation 3-state | PRESENT | `UNCONFIRMED → CANDIDATE_MATCH → CONFIRMED_BY_USER` |
| Provenance snapshots (W3C PROV-O) | PRESENT | `company_snapshots` table, `content_hash` SHA-256, append-only |
| Source attribution | PRESENT | `source_id`, `source_version`, `source_url` on every record |
| User/org scope | PRESENT | Service-side gating via `user_id` / `organization_id` FK |

**Finding (CORRECTED — previously P1-RLS, now OK):** RLS IS enabled on all 4 tables. The migrations use a service-role-only pattern: `REVOKE ALL FROM anon, authenticated` + `GRANT ... TO service_role`. Since service_role bypasses RLS by default in Supabase, the enabled-without-policies pattern acts as a deny-all for non-service roles. Query-level user/org scoping is enforced in the storage layer (`loadAuthorizedCompanyRow`, `ensureOrganizationAccess`). This is a valid defense-in-depth pattern.

**Finding (P2-PROVENANCE-SPOOF):** `createCompanySchema` in `companyRegistry.routes.ts:44-56` accepts client-supplied `sourceId`, `sourceVersion`, and `verificationStatus`. The storage layer at `companyRegistry.storage.ts:297-305` uses them with fallback defaults. A client could claim `sourceId: "in.mca_company_master"` and `verificationStatus: "DETERMINISTIC"` for user-uploaded data, spoofing the provenance trail. Impact is limited: identity_status lifecycle is deterministic (not client-controllable), and no compliance gate reads verificationStatus. **Fix:** Strip `sourceId`, `sourceVersion`, `verificationStatus` from the Zod schema; derive them server-side only.

### 2B. IBBI Insolvency Workflow (M3)

**Route:** `GET /insolvency/announcements`, `POST /insolvency/announcements/fetch`
**Mounted at:** `backend/src/app.ts:358`

| Gate | Status | Detail |
|------|--------|--------|
| FLOOR-blindness principle | PRESENT | Service marks absence as "no data retrieved", never "company is solvent" |
| Public announcement parsing | PRESENT | HTML scraper for IBBI public announcements |
| IBC outside verified scope | CORRECT | IBC legal text, amendments, commencement not independently established; insolvency module retrieves public data only, never issues legal determinations |

**RLS:** Same service-role-only pattern as 2A — all 3 insolvency tables have RLS enabled with `REVOKE ALL FROM anon, authenticated`. Correctly locked down.

### 2C. Legal-Source and Model Gates

**File:** `backend/src/modules/legal-research/legalResearch.policy.ts`

| Gate | Status | Detail |
|------|--------|--------|
| 102-Act DB → NOT_CONNECTED | PASS | `policy.ts:88-98` — `in.indian_law` hardcoded NOT_CONNECTED; promotes only when file exists |
| 5-Act snapshot → LICENSE_REQUIRED | PASS | `policy.ts:99-111` — requires all 3 env vars (COMMERCIAL_USE, AI_PROCESSING, DISPLAY) |
| Gemini/Mistral residency spoof | PASS | `model.ts:48-49` — requires `provider === "bedrock"`; PR #34 fix merged |
| Region gate | LOCKED | `model.ts:48-53` — 5 AND conditions: approval, bedrock, ap-south-2 configured AND actual, no inference profiles |
| Question→evidence-relevance gate | PASS | `runner.ts:349-351` — `input.question` passed to `authorizeModelGeneration()` |
| Missing evidence → NO_MATCH | PASS | `policy.ts:439-456` — empty question, no searchable terms, no BM25 match all return NO_MATCH |
| Evidence-only labelling | PASS | `indianLaw.routes.ts:302-328` — status defaults to `EVIDENCE_ONLY` with explicit disclaimer |
| Citation provenance | PASS | `retrieval.ts:175-189` — carries sourceId, sourceVersion, sourceUrl, publisher, actStatus |
| Historical temporal gate | PARTIAL | No active gate for historical-date questions; documented gap (P2-TEMPORAL-GAP) |

**8/9 gates verified. 1 partial (temporal) is a known gap, not a regression.**

---

## 3. Security and Persistence

| Check | Status | Detail |
|-------|--------|--------|
| Auth middleware | PRESENT | JWT verification via Supabase, applied before legal routes |
| Rate limiting | PRESENT | Configured in `app.ts` |
| CSRF | N/A | API-only backend, no cookie-based browser auth |
| company_snapshots append-only | PRESENT | No DELETE/UPDATE in service; `content_hash` immutable |
| Environment secrets | OK | No hardcoded secrets in source |
| RLS on all new tables | OK | All 7 new tables have `ENABLE ROW LEVEL SECURITY` + `REVOKE ALL FROM anon, authenticated` + service-role-only grants |
| Query-level user/org scoping | PRESENT | `loadAuthorizedCompanyRow`, `ensureOrganizationAccess`, `getOrgRoleOrThrow` enforce ownership in every storage function |
| Unconfirmed→confirmed lifecycle | SAFE | Only `confirmCompanyIdentity()` with explicit `decision: "CONFIRMED"` can set `CONFIRMED_BY_USER` |
| Announcement match scoping | PRESENT | `confirmCompanyInsolvencyLink()` checks both `companyId` ownership and `linkId` existence |

---

## 4. Application Integration

| Integration Point | Status | Detail |
|--------------------|--------|--------|
| `app.ts` route mounting | OK | All 4 routers mounted: legal-research, indian-law, companies, insolvency |
| Frontend `/indian-law/*` wrappers | PRESENT | `checkCompliance`, `listObligations`, `askComplianceQuestion` in `mikeApi.ts` |
| Frontend `/companies/*` wrappers | ABSENT | No frontend API wrappers for company identity workflow |
| Frontend `/insolvency/*` wrappers | ABSENT | No frontend API wrappers for insolvency workflow |

**Note:** Missing frontend wrappers are expected — M2/M3 backend APIs were merged first; frontend integration is a later milestone.

---

## 5. Python / TypeScript Legal Engine Parity Report

### Obligation Register

| Metric | Python (`checker/obligations.py`) | TypeScript (`indian-law/obligations.ts`) |
|--------|----------------------------------|------------------------------------------|
| Obligation count | 21 | 21 |
| Obligation IDs | Identical set (CA13-S96-AGM through CA13-S12-REG-OFFICE) | Identical set |
| Row states | 5 (APPLIES_SATISFIED, APPLIES_NOT_SATISFIED, APPLIES_UNDETERMINED, DOES_NOT_APPLY, CANNOT_DETERMINE) + IN_PROGRESS | Same 5 + IN_PROGRESS |
| Applicability model | 3-way (APPLIES, DOES_NOT_APPLY, INSUFFICIENT_DATA) | Same 3-way |
| Total code (obligations + deciders) | ~4,759 lines (8 files) | ~1,600 lines (8 files) |

### Structural Differences

| Area | Python | TypeScript | Risk |
|------|--------|------------|------|
| **Temporal reconstruction** (`as_of.py`) | 333 lines; EXACT/PARTIAL/ABSTAIN fidelity; amendment footnote parser | **NO EQUIVALENT** | HIGH — TS cannot reconstruct past statutory text |
| **Prescribed thresholds** | 812 lines; provenance-gated; refuses when instrument unacquired | 186 lines; same refusal pattern but thinner | MEDIUM — coverage gap on threshold edge cases |
| **S180 limbs_not_decided** | 4 limbs (a, b, c, d + special resolution) | 2 limbs (a + special resolution) | LOW — TS is more conservative (fewer decided limbs) |
| **S188 SEBI/LODR** | Not mentioned | Added as undecided limb | LOW — TS adds a limb Python omits |
| **Inline self-tests** | ~870 lines of `if __name__` self-checks in `obligations.py` | 54 test cases in separate `obligations.test.ts` | Structural only — different test organization |
| **HF datasets** | References 5 datasets | Same references; 0 of 5 cleared for production | BLOCKED — no legal text available |

### Verdict

The two engines are **structurally aligned** on the 21-obligation register, row states, and applicability model. The TS engine is a faithful but **thinner** port: it lacks temporal reconstruction (`as_of.py`), has lighter prescribed-threshold coverage, and differs on 2 obligation limb lists. Neither engine can serve legal answers today because `indian-law.db` is absent and 0/5 HF datasets are cleared.

**Recommendation:** Do NOT auto-port or rewrite. The Python engine is the reference; TS deviations should be addressed obligation-by-obligation when the legal corpus is acquired. Track temporal reconstruction as a P1 gap for the TS engine.

---

## 6. Build and Test Baseline

| Command | Result |
|---------|--------|
| `npm run build --prefix backend` (tsc) | PASS — zero errors |
| `npm test --prefix backend` | PASS — 6,671 tests, 106 skipped, 0 failed |
| `npm run typecheck --prefix frontend` (tsc --noEmit) | PASS |
| `npm run lint --prefix frontend` | PASS |
| `npm test --prefix frontend` | 4,863 tests PASS |
| `npm run test:coverage --prefix frontend` | 100%/99.19%/100%/100% (statements/branches/functions/lines) on `src/app/lib/**` |

---

## 7. Findings Summary

| ID | Severity | Description | Action |
|----|----------|-------------|--------|
| P2-PROVENANCE-SPOOF | P2 | `createCompanySchema` accepts client-supplied `sourceId`, `sourceVersion`, `verificationStatus`; a client could claim `in.mca_company_master` for user-uploaded data | Strip from Zod schema; derive server-side only |
| P2-TEMPORAL-GAP | P2 | TS engine lacks `as_of.py` temporal reconstruction (EXACT/PARTIAL/ABSTAIN); no active gate for historical-date questions | Track; do not auto-port; address when corpus acquired |
| P3-THRESHOLD | P3 | TS prescribed thresholds 186 lines vs Python 812 lines — thinner edge-case coverage | Review obligation-by-obligation when thresholds become servable |
| P3-LIMBS | P3 | S180 has 2 limbs in TS vs 4 in Python; S188 has SEBI/LODR in TS only | Reconcile limb lists during parity review |
| INFO-FE-WRAPPERS | Info | No frontend API wrappers for `/companies` or `/insolvency` endpoints | Expected; build when frontend integration is due |
| INFO-CORPUS | Info | `indian-law.db` absent; 0/5 HF datasets cleared | Blocked on legal text acquisition |
| INFO-PR34-MERGED | Info | PR #34 (model residency + sentry route fixes) merged to main as `ef60a53` | No action needed |

---

## 8. ANTIGRAVITY Milestone Status

| Milestone | Status | Notes |
|-----------|--------|-------|
| M0: Architecture Audit | DONE | `PHASE_0_ARCHITECTURE_AUDIT.md` |
| M1: AWS SC Provenance | DONE | `M1_AWS_SC_PROVENANCE_AND_ARCHITECTURE.md` |
| M2: Company Identity | DONE | CIN parser, 3-state confirmation, provenance snapshots, RLS + service-role-only |
| M3: IBBI Insolvency | DONE | FLOOR-blind, public announcements only, IBC outside scope, RLS + service-role-only |
| M4–M9 | NOT STARTED | Per `EXECUTION_PLAN.md` |

---

*Generated by integration validation audit, 2026-12-14.*
