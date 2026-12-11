# Independent engineering audit: PR #31

**Repository:** `placedonLaw/Placedon-Law--v1.2-`  
**PR:** [#31 — Indian corporate law compliance engine](https://github.com/placedonLaw/Placedon-Law--v1.2-/pull/31)  
**Audited main commit:** `78775cf35d06b24453616d32f8f09f80671a334d`  
**PR head:** `462dbb5e183c83cedbbda4e31e17fe2f447bd577`  
**Merge time:** 2026-12-09 20:56 UTC  
**Audit branch:** `codex/pr31-independent-audit`

## 1. Executive assessment

**Not ready for a supervised lawyer pilot or for claims of live legal research.** PR #31 is merged, but the merge's main CI run failed. More importantly, the default Indian-law source advertises a ready 102-Act SQLite corpus that is not present or built by the checked-in release path, and the model resolver can label direct Gemini/Mistral credentials as a Hyderabad route without verifying the provider's processing location. A separate `/indian-law/ask` endpoint labels deterministic source snippets as `ANSWERED` without calling a model and drops the source URL/version from its citations.

The PR adds useful deterministic rules, unknown-aware outcomes, a source adapter seam, and a persisted legal-research run model. The legal-research routes require authentication and check chat access. This audit did **not** prove a cross-tenant data read. The current compliance checker is stateless and accepts company facts supplied by the authenticated caller, so its result is not an organization-authoritative assessment and cannot currently be reproduced from durable evidence.

This report does not validate statutory interpretations. It identifies engineering behavior and legal-source questions for qualified review.

## 2. Repository and architecture findings

PR #31 changed 54 files (+6,968/-111 against its pre-merge base). Its new paths include:

- `/indian-law/compliance-check`, `/indian-law/ask`, and `/indian-law/obligations`.
- A deterministic Companies Act obligation engine with five distinct outcome states and explicit unknown/partial paths.
- `/legal-research` routes, a source catalog, retrieval and generation gates, a research-run table, and a versioned compressed five-Act Open India Law corpus.
- A separate SQLite FTS5 retrieval adapter advertised as 102 Acts.
- Compliance UI pages that keep the intake profile in browser `sessionStorage`.

The new architecture has two statutory corpora and two Ask paths. The source catalog defaults to the SQLite-backed `in.indian_law`, while the bundled and attributed corpus is served by a separate gzip/JSONL adapter with source ID `in.central_corporate_law`. The ordinary `/indian-law/ask` route is also separate from the gated `/legal-research/runs` route. This split explains why “source selected”, “source retrieved”, and “model answered” can appear to mean the same thing to the UI when they are different operations.

## 3. Authentication and tenant isolation

### Confirmed protections

- All four `/legal-research` route groups use `requireAuth`: [legalResearch.routes.ts:96](backend/src/modules/legal-research/legalResearch.routes.ts#L96), [legalResearch.routes.ts:140](backend/src/modules/legal-research/legalResearch.routes.ts#L140), [legalResearch.routes.ts:454](backend/src/modules/legal-research/legalResearch.routes.ts#L454), and [legalResearch.routes.ts:476](backend/src/modules/legal-research/legalResearch.routes.ts#L476).
- Run creation resolves `chat_id` through `getAccessibleChat` and enforces write permission for non-creators at [legalResearch.routes.ts:144-151](backend/src/modules/legal-research/legalResearch.routes.ts#L144).
- Run listing/loading is constrained by both authenticated `userId` and accessible chat at [legalResearch.routes.ts:459-466](backend/src/modules/legal-research/legalResearch.routes.ts#L459) and [legalResearch.routes.ts:479-486](backend/src/modules/legal-research/legalResearch.routes.ts#L479).
- The compliance endpoints also attach `requireAuth`: [indianLaw.routes.ts:183-186](backend/src/modules/indian-law/indianLaw.routes.ts#L183), [indianLaw.routes.ts:222-225](backend/src/modules/indian-law/indianLaw.routes.ts#L222), and [indianLaw.routes.ts:307-310](backend/src/modules/indian-law/indianLaw.routes.ts#L307).
- The `legal_research_runs` migration enables RLS, revokes direct access from `anon` and `authenticated`, and grants service-role access at [20261130_01_legal_research_runs.sql:43-45](backend/migrations/20261130_01_legal_research_runs.sql#L43).

### Gaps and limits

- **No cross-tenant exploit was confirmed in the reviewed paths.** The stored research-run reads are user/chat scoped. The compliance endpoints do not load another tenant's company record; they compute over profile/evidence submitted in that request.
- The compliance API does not bind that submitted profile to a server-owned organization/company record. A caller can submit arbitrary facts, so its output must be presented as a user-provided scenario, not as an approved firm/company assessment. See [indianLaw.routes.ts:187-213](backend/src/modules/indian-law/indianLaw.routes.ts#L187).
- Existing route tests replace `requireAuth` with a middleware that immediately calls `next()` and do not test an unauthenticated request: [indianLaw.routes.test.ts:3-6](backend/src/modules/indian-law/__tests__/indianLaw.routes.test.ts#L3). They demonstrate handler behavior, not authentication enforcement.
- The compliance Zod schema has a 4,000-character question cap on `/ask`, but multiple evidence/entity arrays and strings do not have explicit item or total-count limits. The app relies on the general JSON body cap; add smaller endpoint-specific bounds before accepting large firm-supplied graphs or evidence batches.

## 4. Evidence provenance and assessment reproducibility

### Positive controls

- Legal-research run storage records authenticated user, chat, organization/project IDs, requested sources, question, result, and execution trace: [legalResearch.storage.ts:20-41](backend/src/modules/legal-research/legalResearch.storage.ts#L20).
- Retrieved passages have fields for source ID/version, evidence text, URL, publisher, status, and date: [legalResearch.policy.ts:277-299](backend/src/modules/legal-research/legalResearch.policy.ts#L277).
- The bundled corporate-law passages include a corpus version, source URL, publisher, status, and year: [legalResearch.retrieval.ts:175-189](backend/src/modules/legal-research/legalResearch.retrieval.ts#L175).
- `ATTRIBUTION.md` accurately calls the bundled material a publisher snapshot and says its “in force” metadata is not Placedon's live amendment verification.

### Confirmed reproducibility gap

`POST /indian-law/compliance-check` hydrates caller-supplied profile/evidence, computes `build(...)`, and returns rows immediately; it does not persist an assessment or attach a rule-engine version, statutory-source snapshot/effective date, evidence IDs/hashes, or reviewer decision: [indianLaw.routes.ts:183-213](backend/src/modules/indian-law/indianLaw.routes.ts#L183). `ComplianceIntake` keeps the profile only in `sessionStorage`, so a different browser/device does not load the same profile from an authenticated server record: [ComplianceIntake.tsx:84-85](frontend/src/app/components/compliance/ComplianceIntake.tsx#L84).

**Why it matters:** another reviewer cannot reproduce why a row was marked satisfied, unresolved, or not applicable, or distinguish verified documents from facts typed into the browser.  
**Correction:** create a small append-only assessment record with actor, organization/company ID resolved server-side, as-of date, canonical input hash, evidence references/hashes and provenance state, rule-set version, source/corpus version, result, and later reviewer decisions. Keep original documents in their existing document store; do not duplicate document contents in this audit record.

## 5. Deterministic engine integrity

### Sound mechanics found

- Money is integer rupees; figure amounts are tied to a financial year and mismatched years throw instead of silently comparing: [companyProfile.ts:20-54](backend/src/modules/indian-law/companyProfile.ts#L20) and [companyProfile.ts:149-167](backend/src/modules/indian-law/companyProfile.ts#L149).
- Null facts remain unknown, and the engine represents `APPLIES_UNDETERMINED` and `CANNOT_DETERMINE` separately from satisfied/non-satisfied: [obligations.ts:9-15](backend/src/modules/indian-law/obligations.ts#L9).
- Several obligations are explicitly marked partial/unresolved in the handoff. The handoff also says the implementation is not legally verified or pilot-ready.

### Remaining engineering risks

- The route validates date *shape* with a regex, not calendar validity, and many evidence date fields are unbounded plain strings: [indianLaw.routes.ts:20-47](backend/src/modules/indian-law/indianLaw.routes.ts#L20) and [indianLaw.routes.ts:67-114](backend/src/modules/indian-law/indianLaw.routes.ts#L67). Invalid dates can reach date arithmetic in the rule engine.
- The return value is not persisted or tied to the deployed rule-register version, as described above. Passing unit tests cannot establish the governing legal text or legal correctness.
- Existing route tests do not cover the missing source database, cross-user authorization through the real auth middleware, invalid calendar dates, or reproducibility of an assessment after a rule/source version changes.

No statutory threshold or interpretation was changed in this audit.

## 6. Legal research and retrieval integrity

### Finding A — Default source catalog and installed corpus do not match (High)

- The catalog marks `in.indian_law` **AVAILABLE** and defaults it for held-law/public research, while labeling it “Indian legislation (102 Acts)” and “GSMS-B/indian-legal-mcp”: [legalResearch.policy.ts:68-79](backend/src/modules/legal-research/legalResearch.policy.ts#L68).
- Its retriever opens `data/indian-law.db` and throws when the file is missing: [legalResearch.indianLaw.ts:6-8](backend/src/modules/legal-research/legalResearch.indianLaw.ts#L6) and [legalResearch.indianLaw.ts:23-31](backend/src/modules/legal-research/legalResearch.indianLaw.ts#L23).
- `git ls-files backend/data/indian-law.db` returns no tracked database. The checked-in data is instead the five-Act `open-india-law-central-corporate-2026.08.1.jsonl.gz` corpus and its attribution notice.
- That installed corpus is retrieved under `in.central_corporate_law`, which is marked “legacy” and has no task defaults: [legalResearch.policy.ts:81-90](backend/src/modules/legal-research/legalResearch.policy.ts#L81). The workflow routes the two IDs to different adapters: [legalResearch.routes.ts:333-339](backend/src/modules/legal-research/legalResearch.routes.ts#L333).
- The build script requires an external raw-data directory, but resolves a missing argument as the current working directory before checking it: [build-indian-law-db.mjs:10-14](backend/scripts/build-indian-law-db.mjs#L10). The package script supplies no corpus path: [package.json:8-14](backend/package.json#L8).
- Source readiness only checks catalog availability/rights; it does not verify that the database exists or has rows: [legalResearch.routes.ts:110-120](backend/src/modules/legal-research/legalResearch.routes.ts#L110).

**Reproduction:** with the committed tree and no locally generated SQLite file, the `/sources` handler can report the default source as available; selecting it invokes `retrieveIndianLaw`, which throws “Indian law database not found”. The connector wrapper saves a failed-source event. Running the nominal DB build command without an external corpus directory can scan the current directory and create an empty DB because `resolve("")` is non-empty.  
**Why it matters:** source selection/readiness is disconnected from executable corpus availability, so a user can select a source that returns no evidence or fails.  
**Correction:** make the five-Act bundled corpus the truthful default adapter now, with accurate count/provenance/rights labels, or make the 102-Act source unavailable until its reproducible build artifact and manifest are supplied. Fail the build if the input path is absent or the resulting corpus has zero/implausible counts; add a clean-checkout CI test that builds and queries the exact source shown in the picker.

### Finding B — Direct model keys can self-assert Hyderabad residency (High security/data-residency risk)

- `resolveLegalResearchModelRoute` accepts an explicit `ap-south-2` override if either an AWS credential **or a Mistral key** exists: [legalResearch.model.ts:42-49](backend/src/modules/legal-research/legalResearch.model.ts#L42).
- It treats Bedrock `ap-south-1` as approved (though later generation gate rejects its region) and labels the route with the configured region: [legalResearch.model.ts:51-60](backend/src/modules/legal-research/legalResearch.model.ts#L51).
- A `GEMINI_API_KEY` alone returns `approved: true, region: ap-south-2`; a `MISTRAL_API_KEY` alone does the same: [legalResearch.model.ts:63-80](backend/src/modules/legal-research/legalResearch.model.ts#L63).
- `completeText` dispatches to provider adapters from the model ID; its Gemini/Mistral direct adapters are not given a regional endpoint attestation here: [llm/index.ts](backend/src/lib/llm/index.ts) and [providers.ts:695-739](backend/src/lib/llm/providers.ts#L695).
- The downstream gate trusts the returned region string and compares it with `REQUIRED_MODEL_REGION`: [legalResearch.policy.ts:413-435](backend/src/modules/legal-research/legalResearch.policy.ts#L413).
- Existing tests positively assert that an API key alone resolves as approved and that generation can proceed for Mistral: [legalResearch.model.test.ts:86-91](backend/src/modules/legal-research/__tests__/legalResearch.model.test.ts#L86) and [legalResearch.model.test.ts:156-175](backend/src/modules/legal-research/__tests__/legalResearch.model.test.ts#L156).

**Reproduction:** call the resolver with `{ GEMINI_API_KEY: "test" }` or `{ MISTRAL_API_KEY: "test" }`; it returns `approved: true` with `region: "ap-south-2"`. No provider call is needed to reproduce the false approval.  
**Why it matters:** the legal workflow authorizes generation based on that label. A direct API credential does not prove the endpoint processes data in Hyderabad; confidential questions could be sent to a global provider endpoint while the application records the request as Hyderabad-approved.  
**Correction:** make residency approval an operator-controlled, deployment-attested capability bound to the exact provider, model, endpoint/deployment, region, and data class. Key presence must never set approval. Under the current Hyderabad-only rule, keep direct Gemini/Mistral routes disabled unless their exact endpoint and processing geography are independently verified. Add negative tests proving keys and client/model IDs cannot approve a region.

### Finding C — The separate `/indian-law/ask` path reports `ANSWERED` without model generation (High correctness/provenance risk)

- The handler initializes `status = "ANSWERED"`, performs local retrieval and deterministic profile filtering, and contains no model-generator call: [indianLaw.routes.ts:222-275](backend/src/modules/indian-law/indianLaw.routes.ts#L222).
- If it finds passages, it returns only a generic “Found N relevant statutory provisions” text plus citation snippets: [indianLaw.routes.ts:278-303](backend/src/modules/indian-law/indianLaw.routes.ts#L278).
- Its citations contain `provision` and `text` only, not the source URL, corpus version, original source class, or retrieval timestamp: [indianLaw.routes.ts:278-285](backend/src/modules/indian-law/indianLaw.routes.ts#L278).
- It catches database failures and suppresses them at [indianLaw.routes.ts:237-252](backend/src/modules/indian-law/indianLaw.routes.ts#L237).

**Why it matters:** the API can label source discovery or a deterministic obligation result as a completed answer. The user cannot open the cited original or tell which corpus version was consulted.  
**Correction:** route Ask through the single legal-research workflow, or rename this endpoint/status to `EVIDENCE_ONLY`; include the full citation provenance fields and surface an unavailable-corpus state instead of swallowing the database error.

### Finding D — Retrieval relevance verification can pass without testing the question (High correctness risk)

- `gateRetrievedEvidence` treats a missing `relevanceScore` as good (`true`), and when no question is supplied sets overlap to `1`: [legalResearch.policy.ts:388-405](backend/src/modules/legal-research/legalResearch.policy.ts#L388).
- Workflow callers validate query results without passing the query at [legalResearch.runner.ts:231-233](backend/src/modules/legal-research/legalResearch.runner.ts#L231) and validate candidate passages again without the question at [legalResearch.runner.ts:302-306](backend/src/modules/legal-research/legalResearch.runner.ts#L302).

**Reproduction:** pass an authorized passage with a non-empty source version, no `relevanceScore`, and text unrelated to the question; invoke the gate without its optional `question`. It returns `EVIDENCE_READY`. The current tests primarily cover invalid source/duplicate cases and do not prove this relevance path rejects an irrelevant passage.

**Why it matters:** the generator can receive passages that were authenticated and came from an allowed source but were never verified as relevant to the user’s question. Citation quote matching does not establish that the quote supports the claim.

**Correction:** make the query mandatory for evidence gating, pass each expanded research query through to validation, and reject missing/invalid relevance scores unless a deterministic relevance calculation succeeds. Keep an explicit “citation integrity is not semantic support” label and lawyer review requirement.

### Finding E — Dataset-rights documentation conflicts (High legal/commercial release risk)

- `DATASET_LICENSE_REGISTER.md` says no dataset is independently verified and records IL-TUR as CC-BY-NC-SA/noncommercial: [DATASET_LICENSE_REGISTER.md:16-24](docs/DATASET_LICENSE_REGISTER.md#L16).
- `OPEN_DATASET_AUDIT.md` claims IL-TUR is CC-BY-4.0/commercially permitted and makes similarly different license claims for InLegalNER: [OPEN_DATASET_AUDIT.md:14-33](docs/OPEN_DATASET_AUDIT.md#L14).
- The runtime catalog also assigns `ALLOWED` to the 102-Act SQLite source without a per-source license manifest or build provenance: [legalResearch.policy.ts:70-78](backend/src/modules/legal-research/legalResearch.policy.ts#L70).
- The bundled five-Act corpus has a specific publisher license assertion and explicit caveat, but that source ID is not the default source.

**Why it matters:** engineering, product, and legal operators do not have one consistent answer about which datasets may be commercially used, processed by AI, displayed, or cached. This report does not decide the underlying rights.  
**Correction:** reconcile the documents against the actual corpus files and signed-off license/provenance evidence; drive runtime rights from one server-side, versioned source manifest, and keep every unverified corpus unavailable for production use.

## 7. Frontend/backend integration

- The compliance UI stores a company profile only in `sessionStorage` and sends it back to a stateless endpoint. It will not follow a co-founder to another laptop and is not a durable company workspace: [ComplianceIntake.tsx:84-85](frontend/src/app/components/compliance/ComplianceIntake.tsx#L84), [ComplianceAsk.tsx:92-96](frontend/src/app/components/compliance/ComplianceAsk.tsx#L92), and [ComplianceMatrix.tsx:93-106](frontend/src/app/components/compliance/ComplianceMatrix.tsx#L93).
- The frontend ask result type exposes citations as only `{ provision, text }`, matching the provenance-poor endpoint: [mikeApi.ts:4818-4822](frontend/src/app/lib/mikeApi.ts#L4818).
- Compliance screens label row states distinctly, but the UI has no persistent assessment ID, corpus/rule version, or source document link to show a lawyer why a row changed.
- The API route check uses a separate old endpoint from the `/legal-research/runs` pipeline. The product must choose one path and ensure both Ask and source-only mode share the same retrieval/provenance model.

## 8. Confirmed bugs and severity

| Severity | Finding | Evidence |
|---|---|---|
| **High — residency/security** | Direct Gemini/Mistral keys (and an explicit region string) can mark a route Hyderabad-approved without regional endpoint attestation. | [model.ts:42-80](backend/src/modules/legal-research/legalResearch.model.ts#L42) |
| **High — source availability** | Default source says 102 Acts and `AVAILABLE`, but no database is tracked and the build command has no required corpus input; bundled data is a different five-Act source ID. | [policy.ts:68-90](backend/src/modules/legal-research/legalResearch.policy.ts#L68), [indianLaw.ts:23-31](backend/src/modules/legal-research/legalResearch.indianLaw.ts#L23), [build script:10-14](backend/scripts/build-indian-law-db.mjs#L10) |
| **High — unsupported relevance** | Missing score or omitted question can make retrieval pass without a query relevance check. | [policy.ts:388-405](backend/src/modules/legal-research/legalResearch.policy.ts#L388), [runner.ts:231-233](backend/src/modules/legal-research/legalResearch.runner.ts#L231) |
| **High — misleading answer/provenance** | Legacy `/indian-law/ask` returns `ANSWERED` from deterministic retrieval/profile logic, suppresses DB errors, and emits no URL/version citation fields. | [indianLaw.routes.ts:222-303](backend/src/modules/indian-law/indianLaw.routes.ts#L222) |
| **High — rights governance** | License register and dataset audit disagree on commercial permissions; runtime source rights are not consistently linked to this evidence. | [license register](docs/DATASET_LICENSE_REGISTER.md), [dataset audit](docs/OPEN_DATASET_AUDIT.md) |
| **Medium — reproducibility** | Compliance calculations are not persisted or versioned and accept caller-supplied facts. | [indianLaw.routes.ts:183-213](backend/src/modules/indian-law/indianLaw.routes.ts#L183) |
| **Medium — input validation** | Date shape checks and evidence graph/string collections lack strict calendar and total-item limits. | [indianLaw.routes.ts:20-114](backend/src/modules/indian-law/indianLaw.routes.ts#L20) |
| **Medium — test coverage** | The compliance route tests bypass auth middleware; they do not prove unauthenticated denial or tenant authorization. | [indianLaw.routes.test.ts:3-6](backend/src/modules/indian-law/__tests__/indianLaw.routes.test.ts#L3) |

## 9. Independent tests and verification

No application tests or source files were changed in this audit pass. The audit checkout has no `backend/node_modules`, root `node_modules`, or `frontend/node_modules`, so local Vitest/typecheck was not run. Static reproduction evidence is described above; it is not represented as a passing runtime test.

### GitHub Actions on merged main

- [Main CI run 48403311715](https://github.com/placedonLaw/Placedon-Law--v1.2-/actions/runs/48403311715) on merge commit `78775cf35d06b24453616d32f8f09f80671a334d`: **failed**.
  - Backend: `test:coverage` passed **6,629 tests**, **105 skipped** across **452 passed** and **15 skipped** files; `npm run build` passed; `npm run typecheck:test` failed with 7 TypeScript diagnostics. `typecheck:contracts` and later DB guarantees were skipped.
  - The seven diagnostics are unused imports/variables in `companyProfile.test.ts`, `indianLaw.routes.test.ts`, `obligations.test.ts`, `scope.test.ts`, plus a `ProvenanceState` type mismatch in `prescribedThresholds.test.ts`.
  - Frontend: **4,859 passed / 1 failed** across **462 passed / 1 failed** files. Failure: `packages/client/src/sentryEvent.sync.test.ts:81` expected `"/indian-law"`, received `"/:id"`. Lint, typecheck, build, and catalog build were skipped after the test failure.
- [PR #31 check run 48242943653](https://github.com/placedonLaw/Placedon-Law--v1.2-/actions/runs/48242943653) on PR head `462dbb5e...` had the same backend/frontend failures.
- Main's [E2E run 48479698760](https://github.com/placedonLaw/Placedon-Law--v1.2-/actions/runs/48479698760) and [Word add-in run 48483136025](https://github.com/placedonLaw/Placedon-Law--v1.2-/actions/runs/48483136025) were **skipped**, not passed. Security/audit, secret scan, Docker image, database stack, and schema drift workflows were also skipped on the merge event.

## 10. Changes committed and PR link

This audit deliverable is the only new file; no production application code, schema, credentials, cloud resources, or source datasets were changed. It is intended for branch `codex/pr31-independent-audit` as a documentation-only PR. Main's required CI is currently red, so this report does not claim the branch is merge-ready.

## 11. Issues for Claude/current implementation owner

1. Remove key-presence and client/configured-string residency approval. Bind approval to a verified endpoint deployment and exact processing region.
2. Fix the corpus mismatch and default source availability. Make clean-install source readiness prove that the selected source can return records.
3. Unify the legacy `/indian-law/ask` response contract with the run pipeline; use explicit `EVIDENCE_ONLY` status until a model actually generated claims, and return source URL/version.
4. Pass each research query to relevance validation and fail closed when relevance cannot be established.
5. Resolve source-license contradictions and attach evidence to the source-rights manifest before any commercial/AI/caching claim.
6. Persist versioned compliance assessments with tenant-bound profile references and evidence provenance; keep user-entered facts visibly unverified.
7. Add real-middleware auth/authorization tests, invalid-date tests, oversized graph tests, and source-database build/query tests.
8. Fix the seven backend typecheck errors and the frontend route-normalization expectation, then rerun the full matrix including database stack, E2E, security/audit, and schema drift.

## 12. Remaining blockers before supervised lawyer pilot

- Required CI is failing after merge.
- The advertised default corpus is not installed by the repository's normal build path.
- Hyderabad model residency is not established by the current resolver.
- No court judgments connector was verified by this audit as production-ready; eCourtsIndia remains credential/rights gated, while official portal entries remain links rather than connected feeds.
- A deterministic compliance result is not saved as a versioned assessment with evidence lineage.
- Several obligations are explicitly partial or unresolved; statutory rule coverage and dated amendments need qualified review.
- Dataset licensing/provenance records conflict and need one approved state per corpus and use type.
- No end-to-end lawyer workflow or multi-device persistence was demonstrated in this audit.

**Pilot recommendation:** keep legal answer generation blocked until the model route is region-attested; allow source-only work only after the actual source is installed, provenance is surfaced, and clean-install source tests pass. Treat compliance results as illustrative and lawyer-reviewed until assessments are durable and their rule/source versions are reproducible.
