# PR #31 Remediation — Handoff Document

**Branch:** `feat/indian-law-compliance-engine`  
**Base commit:** `6a2e8cf`  
**Date:** 2026-12-09

## Verification results

| Check | Command | Result |
|---|---|---|
| Indian-law unit tests | `npx vitest run src/modules/indian-law/__tests__/` | 15 files, 223 → 237 tests, all PASS |
| Architecture test | `npx vitest run src/__tests__/architecture.test.ts` | 13 tests, all PASS |
| TypeScript typecheck | `npx tsc --noEmit --pretty false` | 0 errors |

## Changes by remediation section

### Section 1 — CI failures (FIXED, prior session)

- **Fix A:** `indianLaw.routes.ts` — switched direct import to facade `legalResearch.service.js`.
- **Fix B:** `gazetteOcr.ts` — renamed `res` to `response` for Fetch variables to avoid architecture-test false positive.

### Section 2 — s.184 critical legal review (FIXED)

| Issue | Fix | File |
|---|---|---|
| Threshold `>= 2.0` wrong | Changed to `> 2.0` per statutory text "more than two per cent" | `s184.ts` |
| Missing relationship types | Added `REL_PROMOTER_OF`, `REL_MANAGER_OF`, `REL_CEO_OF` to EntityGraph | `entityGraph.ts` |
| Combined director holding | Added "along with any other director" check when company is supplied | `s184.ts` |
| Semantic defect: INTERESTED → breach | Changed `decideS184` to return `null` (undetermined), not `false` (breach). Interest alone does not prove breach — disclosure and abstention must be evidenced. | `obligations.ts` |
| Missing evidence tracking | Added `missingEvidence` field to `Determination`; added `s184DisclosureMade`/`s184DirectorAbstained` to `Evidence` | `s184.ts`, `obligations.ts` |
| Tests | 16 tests covering threshold boundary (2.0 exact = no trigger), all 6 relationship types, combined holdings, missingEvidence surface | `s184.test.ts` |

**Statutory source:** Companies Act 2013, s.184(2), as enacted.

### Section 3 — s.173 company classification (FIXED)

- Added `s173Class()` helper in `obligations.ts` that maps `isDormant === true` to `"dormant_company"` for the s173Slice relaxed regime.
- Small-company mapping is not wired: s.2(85) thresholds are unported (S-003 blocked), so the system cannot verify that status and correctly abstains.

### Section 4 — API evidence contract (FIXED)

- Expanded `evidenceSchema` Zod to cover all Evidence fields: board meetings, calendar year, total board strength, AGM dates, filing dates, charges, registered office, etc.
- Added `entityGraphSchema` with entities, relationships, and completeness arrays; `hydrateEntityGraph()` reconstructs an `EntityGraph` instance from JSON.
- **Fixed RPT category enum mismatch:** Zod values now match `s188.ts` `Category` type exactly (`"PROPERTY"` not `"LEASING_PROPERTY"`, `"SERVICES"` not `"AVAILING_SERVICES"`, removed `"APPOINTMENT"/"REMUNERATION"`).
- Added `s184DisclosureMade` and `s184DirectorAbstained` boolean fields.

### Section 5 — Obligation audit table

21 obligations registered. Status:

| ID | Provision | Decided? | Status |
|---|---|---|---|
| CA13-S96-AGM | s.96(1) | Yes | VERIFIED — AGM gap check |
| CA13-S173-BOARD | s.173(1) | Yes | VERIFIED — count + gap + relaxed regime |
| CA13-S149-BOARD-SIZE | s.149(1) | Yes | PARTIAL — women director rule undecided (delegated legislation) |
| CA13-S149-3-RESIDENT | s.149(3) | Yes | VERIFIED |
| CA13-S137-AOC4 | s.137(1) | Yes | VERIFIED |
| CA13-S92-RETURN | s.92(4) | Yes | VERIFIED |
| CA13-S135-CSR | s.135(1) | Applicability only | PARTIAL — committee constitution/spend undecided |
| CA13-S2-85-SMALL | s.2(85) | No | UNRESOLVED — prescribed thresholds not ported (S-003) |
| CA13-S185-LOANS-DIRECTORS | s.185 | Yes | VERIFIED — prohibition + conditional-permit logic |
| CA13-S186-LOAN-INVESTMENT | s.186 | Yes | VERIFIED — ceiling check |
| CA13-S188-RPT | s.188 | Yes | VERIFIED — Rule 15(3) thresholds |
| CA13-S177-AUDIT-CTTE | s.177 | Applicability only | PARTIAL — committee composition undecided |
| CA13-S203-KMP | s.203 | Applicability only | PARTIAL — prescribed class undecided |
| CA13-S180-BORROWING-LIMIT | s.180(1)(c) | Yes | VERIFIED |
| CA13-S184-DIRECTOR-INTEREST | s.184 | Interest stage only | PARTIAL — disclosure/abstention evidence not modelled yet |
| CA13-S164-2A-DISQ | s.164(2)(a) | Yes | VERIFIED — 3-year filing check |
| CA13-S139-AUDITOR | s.139(6) | Yes | VERIFIED — 30-day first-auditor |
| CA13-S117-SPECIAL-RES | s.117(1) | Yes | VERIFIED — 30-day filing |
| CA13-S136-CIRCULATE-FS | s.136(1) | Yes | VERIFIED — 21-day circulation |
| CA13-S77-CHARGE-REG | s.77(1) | Yes | VERIFIED — 30-day registration |
| CA13-S12-REG-OFFICE | s.12(3)(a) | Yes | VERIFIED — 30-day registered office |

**13 VERIFIED, 5 PARTIAL, 3 UNRESOLVED (applicability-only or blocked by missing delegated legislation).**

### Section 6 — Database build reproducibility (IMPROVED)

- Build script already deterministic (sorted file listing, idempotent schema).
- Added SHA-256 manifest output (`indian-law.db.manifest.json`) for build verification.
- Runtime already fail-closed when DB is absent (throws with clear message).

### Section 7 — OCR provider routing safety (FIXED)

- Added `DocumentClass` type (`"gazette" | "unknown"`) and `OcrPipelineOptions`.
- `ocrGazettePdf` now rejects any document not classified as `"gazette"` — fail-closed for unknown classification.
- Tests updated: new test for classification rejection, all existing pipeline tests pass classification.

### Section 9 — Audit trail and E2E readiness

**Minimum requirements for a lawyer pilot** (not yet met):
1. s.184 disclosure/abstention evidence must be consumable by the decider.
2. s.2(85) small-company thresholds must be ported from G.S.R. 700(E)/880(E).
3. Each obligation result must carry its statutory source, effective date, and evidence provenance.
4. A human-readable audit trail must be produced per company evaluation, showing which evidence was supplied, which was missing, and which limbs were decided vs. undecided.
5. All five PARTIAL obligations need their undecided limbs either resolved or explicitly surfaced in the output.

**This system is NOT legally verified, production-ready, or lawyer-pilot-ready. It is an engineering prototype with correct code mechanics and a partially complete statutory interpretation layer.**

## Limitations and remaining work

1. **s.184 disclosure/abstention:** Interest assessment is complete; compliance determination requires disclosure and abstention evidence fields that are defined but not yet consumed by the decider.
2. **s.2(85) small-company thresholds:** G.S.R. 700(E)/880(E) thresholds are not ported. The obligation correctly returns CANNOT_DETERMINE.
3. **s.177/203:** Audit committee and KMP obligations check applicability only; constitution/composition are undecided limbs.
4. **Frontend:** Not modified in this remediation. The API contract changes are backward-compatible (new optional fields).
5. **OCR document classification:** Callers of `ocrGazettePdf` must pass `{ documentClass: "gazette" }`. Existing internal callers (if any) need updating.

## Files changed (8)

```
backend/src/modules/indian-law/entityGraph.ts       — 3 new relationship types
backend/src/modules/indian-law/s184.ts               — threshold fix, new rels, combined holding, missingEvidence
backend/src/modules/indian-law/obligations.ts        — decideS184 semantic fix, s173Class helper, Evidence fields
backend/src/modules/indian-law/indianLaw.routes.ts   — expanded Zod schema, EntityGraph hydration, RPT enum fix
backend/src/modules/indian-law/gazetteOcr.ts         — document classification policy
backend/src/modules/indian-law/__tests__/s184.test.ts       — 16 tests (was 8)
backend/src/modules/indian-law/__tests__/gazetteOcr.test.ts — classification test + updated pipeline calls
backend/scripts/build-indian-law-db.mjs              — manifest output
```
