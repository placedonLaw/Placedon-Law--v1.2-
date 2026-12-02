# Placedon master build plan

**Created:** 30 November 2026
**Status:** research-backed execution plan; only the current local checkpoint is verified.
**Scope:** integrate Mike-derived product capabilities and Placedon/Bumblebee legal domain behavior into one Placedon application and backend. Internal modules and workers may be separated by responsibility, but they use the same application identity, authorization, database, jobs, storage and audit contracts. No separate Bumblebee API service is the target.

## What the supplied papers and directives change

The supplied master directive correctly prioritizes repository audit, source provenance, measured algorithms, reproducible tests and controlled rollout. I retain those principles and narrow the first delivery:

- Build retrieval and evaluation before fine-tuning a model or “training the harness.” A corpus is first a permissioned evidence store, not automatic training data.
- Start legal retrieval with BM25. The recent Indian IL-PCR study reports BM25 outperforming the dense and generic reranker combinations it tested. Treat that as a benchmark-specific finding, and reproduce it on Placedon's corporate-litigation set before selecting a production retriever.
- Use agents for bounded steps, not a swarm with shared write access. One deterministic orchestrator and independently validated work products are safer and easier to debug.
- Do not call a citation “verified” merely because its quote exists. Separate citation existence, pinpoint accuracy, temporal validity, proposition support, and lawyer approval.
- A 30,000–40,000-page upload is a queue of resumable page/document tasks. It is never one prompt/context window and never one synchronous API request.
- Defer predictive outcomes. Start with descriptive, time-aware analytics only after case identity and outcome labels are validated; no legal outcome prediction in the first build.

## Product and target system

```text
Placedon web / Word add-in
             │ one Placedon principal
             ▼
      One Placedon application backend (modular monolith initially)
      ├── conversation, task orchestration and model routing
      ├── legal sources, retrieval, evidence and answer verification
      ├── matters, documents, drafts, redlines and review tables
      ├── organization/matter authorization, audit and retention
      └── canonical Postgres + object storage + transactional job/outbox records
             │
       same-codebase worker pool for slow/retryable work
       (OCR, extraction, indexing, table analysis, ingestion)
```

Mike's existing capabilities (conversation shell, document review, Word, drafts, playbooks and tables) remain product capabilities if they pass the audit and are integrated into the same Placedon authorization and evidence contracts. Bumblebee/Placedon legal behavior becomes native domain modules called inside the same backend process/service boundary. External source/model vendors may be called through adapters; they are not alternate Placedon backends, logins, or persistence authorities.

## Verified starting point

Read-only review of `work/mike-placedon-integration` at `eeebb00` found:

- Native `/legal-research` routes are mounted in the existing Express app; a remote Placedon connector has been removed from active routes/UI.
- Legal run persistence is user/chat scoped, idempotent, lease-based and server-only behind RLS.
- The current source catalog is not connected and rights are unknown. The route has no authorized source/matter context, model approval is false, and no retrieval/generation adapters are installed. Ask safely records a blocked/unanswered outcome; it cannot produce a legal answer.
- The UI still has `mike` and `placedon` assistant modes, so the backend boundary is closer to unified than the conversational product flow. Consolidate one conversation surface after preserving all existing Mike capabilities and tests.
- Existing changes in the worktree are substantial and uncommitted. Preserve them. Do not edit the original Mike checkout or dirty `/Users/nishantsingh/PlacedOn/placedon-law-backend`.

This is not an end-to-end legal assistant. A missing/invalid login session correctly returns 401. Do not weaken authentication to make a demo pass.

## One highest-priority acceptance gate at a time

### Gate 0 — Preserve and baseline

**Goal:** establish a stable isolated implementation baseline.
**Work:** record branch/status, identify project instructions, map app entrypoints and run existing focused tests without resetting files.
**Pass:** all pre-existing uncommitted changes remain; baseline failures are recorded; no secrets are read or printed.
**Current:** worktree inspected; focused backend/frontend checks and frontend typecheck pass (evidence below). No full-suite or browser end-to-end run was performed.

### Gate 0.5 — Local database migration and authenticated persistence

**Goal:** prove the new legal-run migration and request lifecycle against a real disposable local database before describing the feature as integrated.
**Work:** apply `backend/migrations/20261130_01_legal_research_runs.sql` to a fresh local Postgres/Supabase-compatible test database; verify grants/RLS, unique request replay, list/get, cross-user denial, cascade/retention behavior, and data cleanup. Exercise authenticated HTTP create/list/get through the native Express app using a test session. Keep test fixtures synthetic.
**Pass:** migration reproducibly applies from an empty DB; authenticated records persist/reload for their owner only; unauthorized requests return 401/403; idempotent replay returns one run; tests confirm service-role-only table access and declared retention behavior.
**Current:** not verified. Unit tests passed but are not evidence of database migration or authenticated HTTP E2E behavior.

**Migration-only checkpoint:** applied the migration twice to a disposable local PostgreSQL database with minimal referenced base tables/roles. RLS and service-role grants passed explicit SQL assertions; the migration ledger stayed at one row after replay. The temporary database was dropped. This verifies migration syntax/idempotency/grants against the fixture only, not full-schema migration, authenticated HTTP persistence, or real Supabase behavior.

### Gate 1 — Identity, tenancy and unified conversation contract

**Goal:** all chat, sources, documents, drafts and research resolve the same signed-in Placedon principal and organization/matter authorization.
**Work:** remove split `mike`/`placedon` user modes while preserving feature surfaces; derive user/org/matter from server session and existing access checks; prohibit caller-supplied actor IDs; define one typed conversation/run contract; stable persistence/reload/ordering.
**Tests:** unauthenticated 401; valid user read/write; unauthorized org/matter denied; user A cannot view user B's runs/files; same request retry creates one run; switching chats cannot attach late results to the wrong chat.
**Pass:** zero cross-tenant/matter access in integration tests; one conversation UI submits to one native backend route.

**Current:** `AssistantChatPane.tsx` initializes existing chats in `mike` mode and new chats in `placedon` mode, and still carries `assistantMode: "mike" | "placedon"`. The routes are both native to the same Express application, so this is an existing-chat/new-chat routing and UI split, not a separate backend service. Resolve it through a single conversation request contract without bypassing the legal preflight or dropping Mike-derived document/workflow features.

### Gate 2 — Data and source permission registry

**Goal:** make “source available” and “source permitted” separate, auditable facts.
**Work:** source records include owner, jurisdiction, source class, official URL, acquisition method, terms/permission state, allowed commercial use, AI processing, excerpt display, caching, attribution, retention, update interval, version/as-of time, responsible reviewer and review date. Unknown permission fails closed.
**Source order:** India Code legislation; then one rights-reviewed official Indian corporate tribunal/statute source (NCLT/IBBI/MCA candidates). Treat Open India Law as a corpus/schema candidate requiring snapshot/upstream rights audit; don't ingest by name alone. Licensed publishers require explicit contractual AI/index/display rights.
**Pass:** one source has documented permissions and reproducible source/version metadata; source visibility does not imply it has been searched or cited.

### Gate 3 — First native legal retrieval vertical slice

**Goal:** answer one narrow Indian Companies Act question from actual permitted passages.
**Work:** create a source snapshot/index and BM25 retriever in the same backend; preserve statute identity, section/subsection, effective date, amendment lineage and exact passage/page; persist search runs and evidence; connect answer rendering to that same chat.
**Tests:** exact passage retrieval, no-result, stale statute, unauthorized source, duplicate request, malformed corpus row, citation points to exact page/version; browser reload shows answer and trace.
**Pass:** source permission approved, an approved model route in selected Hyderabad (`ap-south-2`) configured, response cites real retrieved evidence, and independently reviewed test cases pass. If no generation route is approved, show search results and explicit “no AI answer,” not a fabricated response.

### Gate 4 — Evidence-aware generation and legal review

**Goal:** make unsupported legal claims fail closed.
**Work:** model emits typed claims with evidence IDs; code validates schema, source IDs, quote spans, dates/versions and scope; semantic support is separately scored/labelled; configurable abstention routes weak/conflicted results to `NEEDS_LAWYER`; only authenticated authorized reviewers may approve.
**Pass:** no citation invention on evaluation set; no assertion represented as legally verified solely by NLI or exact string matching; approval identity is derived from authenticated principal; trace persists and reloads.

### Gate 5 — Document intake and 40k-page playroom

**Goal:** process 20–50 files and 30,000–40,000 pages without losing lineage or blocking the web request.
**Work:** size/type/malware validation; immutable original; embedded text before OCR; page-range tasks; selective OCR; extraction validation; dedup candidate; normalized entities; index; review status. Same-codebase workers consume durable jobs/outbox. Use idempotency key `(tenant, matter, document hash/version, pipeline version, stage, page range)`. Support cancellation, resume, max attempts, DLQ, operator retry and cleanup.
**Tests:** text/scanned/mixed-language/table-heavy, malformed/password-protected, duplicate/revised order, missing page, poisoned PDF, worker crash between stages, duplicate delivery, storage/DB/enqueue failures, cross-matter cache and object access.
**Pass:** every input page is ready, explicitly excluded, or failed with a reason; no incomplete document is marked ready. Measure stage latency, memory, throughput, retries, queue age and cost/page before setting SLOs.

### Gate 6 — Drafts, redlines and tabular review

**Goal:** connect the existing product workflows to Placedon's evidence, permissions and reviewer model.
**Work:** immutable draft versions, optimistic concurrency, diff, comments, clause/source links, material conflict flags, structured table cells with source locators, reviewer identity and approval/rejection audit. Model-generated edits remain suggestions until accepted by an authorized human.
**Tests:** stale edit conflict recovery; tabular extraction source locator; row/column completeness; approval spoof; concurrent reviewers; export exact version; deletion/retention behavior.
**Pass:** no silently overwritten drafts; every suggested material fact/cell is inspectable and traceable; release/export gate is clear.

### Gate 7 — Capacity, resilience and security evaluation

**Goal:** establish a measured operational baseline.
**Simulation:** 1/10/100 synthetic users; many tenants and uneven workload; single 40k-page matter plus concurrent smaller jobs/chat; DB pool saturation, worker restart, rate limiting and dependency outage. Start local and deterministic. Staging only with approved data/provider config.
**Metrics:** p50/p95/p99 acknowledgement, queue wait, stage latency and completion; pages/minute by file class; CPU/RAM; DB pool; storage; retries/DLQ; per-tenant fairness; source freshness; extraction quality; citations; review correction rate; cost per page/query.
**Security pass:** zero cross-tenant reads/writes; secret/PII redaction; object access is authorized; encryption/key rotation and deletion are tested; password storage delegated to established auth and never plaintext/reversible; payment handled by provider tokens and Placedon stores only minimum billing references. Review against OWASP ASVS and applicable Indian privacy law; do not claim ISO certification or legal compliance without independent audit.

### Gate 8 — Corporate intelligence and continuous monitoring

Only after source identity, entity resolution and temporal data pass: connect companies, directors, matters, proceedings, orders, appeals and statutes through provenance-bearing relationships; add change detection and descriptive timelines. Any outcome analytics must have time-aware splits, calibration, subgroup/error review, uncertainty and lawyer-approved product language. Predictive outcome features remain off until separately approved.

## Initial evaluation set

Build a small, rights-cleared, human-reviewed set before scaling: focused Companies Act lookup, corporate/NCLT prior-case retrieval, matter chronology, citation pinpoint, amendment-date conflict, company alias/CIN matching, draft clause comparison and agreement table extraction. Maintain separate train/dev/test by case/matter and time so documents from one proceeding cannot leak across splits. Keep synthetic fixtures separate from real legal-data metrics. Track reviewer agreement and preserve failures/negative results.

## Multi-agent engineering protocol

Use a maximum of 3 read-only research/review agents plus one lead implementation owner at the start; after interfaces stabilize, assign bounded coding owners to non-overlapping modules. Agents do not edit shared migrations or core contracts in parallel. The lead owns schema, interfaces, merges, user-visible claims and release decisions.

Each assignment states: exact files/area, read/write boundary, acceptance evidence, tests, no-go areas, output format, and handoff. Each code change gets an independent code review and scoped tests. “Reward” means an acceptance gate passes with evidence; “failure” means quarantine the result, record the cause, and repair/retest. Do not use punitive agent loops.

## Loop prompt

See [`../../../outputs/placedon-unified-build-loop-prompt-2026-11-30.md`](../../../outputs/placedon-unified-build-loop-prompt-2026-11-30.md). Invoke the prompt from the workspace root so the listed paths resolve. It is designed for one acceptance gate per iteration, no arbitrary 100-step promises, no duplicate loops, and explicit stop conditions for user approval, costs, rights, provider routes or missing credentials.

## Build order after this document

1. Run Gate 0 focused baseline and independently review the current uncommitted changes.
2. Run Gate 0.5 against a disposable local database and authenticated HTTP test harness.
3. Resolve Gate 1 native principal/matter context and single conversation mode.
4. Implement Gate 2 one-source permission record and retrieval-ready status.
5. Request/confirm a rights-cleared source and Hyderabad-only model route before any live model call or data acquisition.
6. Build and evaluate the Companies Act BM25 vertical slice.
7. Add one document intake workflow and synthetic 40k-page simulation before OCR/model scaling.
8. Integrate drafts and tabular review; then expand sources and capacity.

No deployment, cloud resource creation, subscription/publisher integration, data purchase, production-data access, or public repository push is implied by this plan.

## Verification record — 30 November 2026

- `cd backend && npm test -- src/modules/legal-research/__tests__` — **5 files / 73 tests passed**.
- `cd frontend && npm test -- --run src/app/lib/legalResearch.test.ts src/app/components/assistant/PlacedonResearchMessage.test.tsx` — **2 files / 7 tests passed**.
- `cd frontend && npm run typecheck` — passed.
- `git diff --check` — passed.
- Disposable local PostgreSQL migration check — migration applied twice; RLS enabled; direct `anon`/`authenticated` table privileges absent; required `service_role` select/insert/update grants present; migration ledger idempotent; test database dropped. This used minimal fixture tables and is not an authenticated application E2E test.
- `curl http://127.0.0.1:3362/login` — **HTTP 200**; the local frontend is serving the login page.
- `curl http://127.0.0.1:8000/health` and `/legal-research/sources` — connection refused; no local backend was listening on port 8000. The live preview cannot complete a browser-to-backend request at this checkpoint.
- Browser automation inventory reported local browser access unavailable in this chat, so no visual/browser E2E was performed.
- An initial backend test invocation used Jest's `--runInBand` flag against Vitest and failed with an unknown option; rerunning the repository's Vitest-compatible command passed. No code changes were made in response to the command-line mismatch.
- These are local automated checks against the existing uncommitted checkout. They do not test an authenticated browser-to-backend legal answer, a live source, OCR, a model route, cloud capacity, or production readiness. The current model/source preflight is intentionally blocked.
