# Claude Code handoff: Placedon unified backend and legal workflow

Use this prompt from the `Placedon-Law--v1.2-` repository. The current handoff
branch is `codex/native-placedon-reconciliation-20261202`; inspect its latest
commit before making changes. The intent is a working, testable Placedon system,
not a speculative architecture diagram.

## Copy/paste prompt

```text
Act as the lead staff engineer for Placedon. Inspect this repository and its
instructions first. Then integrate and improve the existing backend, data
pipeline, model orchestration, and conversation/document experience in small,
verified increments.

PRODUCT GOAL

Build one Placedon platform with one authenticated application backend and one
coherent data and audit model. The Mike-derived Express application is the
product shell and feature base. Incorporate Placedon's legal research, sources,
evidence, review, drafting, and workflow behavior as internal modules/services
in that application. Do not leave a second login/session system, a remote
gateway hop, or a second backend that the frontend must call for ordinary user
work. Internal module boundaries are good; separate deployable API passing is
not the target. Keep existing features working while consolidating them.

The user experience is India-first and focused on Indian corporate law,
corporate litigation, contracts, company intelligence, document review, and
drafting. The target document workspace is document-first: approximately 70%
document canvas on the left and 30% Placedon assistant on the right, with active
matter, selected document/version, inline citations, proposed redlines, and
reviewable workflow actions. The current branch has the first layout pass only;
it reuses an existing document viewer and is not a full Word editor. Do not
claim Ask/Edit/Draft modes, Word integration, live legal research, OCR, partner
connectors, or a production model route work until each is proved end to end.

NON-NEGOTIABLE SAFETY AND DATA RULES

1. Authentication and authorization:
   - Use the authenticated request actor and server-side organization/matter
     membership for every chat, document, draft, source, review, and workflow
     operation. Never trust caller-supplied `user_id`, `approved_by`, tenant,
     or matter identifiers as proof of identity or permission.
   - Never use a fixed single-actor service key for user actions. Preserve
     row-level/tenant authorization, audit actor, and least privilege.
   - Passwords belong to the configured authentication provider; never store or
     log raw passwords. Payment data belongs to a payment processor; store only
     provider tokens and necessary transaction metadata. Keep API keys in the
     approved secret store; never print or commit secrets.
2. Residency and inference:
   - Route every model call through a server-owned policy decision using task,
     data classification, tenant, residency, provider approval, cost limit,
     and model capability. The browser must not choose a provider/model for
     ordinary legal work.
   - Use deterministic processing and authorized retrieval first. Never send
     client documents to a global endpoint without explicit approval for that
     exact model, endpoint, data class, and geography. No silent provider
     substitution, cross-region fallback, or production Ollama fallback.
   - If no approved route is available, return retrieved evidence and a clear
     blocked/partial status; do not invent legal conclusions. Keep lawyer
     review explicit and never mark generated legal work approved automatically.
3. Data rights:
   - Treat India Code, eCourts, Supreme Court and High Court material, MCA/NCLT
     material, public web pages, and named vendors (Cubictree, Nyayanidhi,
     Melento/SignDesk) as candidate sources, not permission to ingest or train.
   - For every connector, record owner, authoritative URL/API, jurisdiction,
     license/contract, permitted retrieval, AI processing, display, retention,
     redistribution, update cadence, and attribution. Keep it disconnected
     until rights, credentials, and an end-to-end test are verified.
   - Prefer retrieval-augmented generation over training on legal corpora.
     Do not fine-tune on client material or third-party corpus without explicit
     rights, privacy review, evaluation, and approval. Preserve required
     copyright/license/attribution notices in source code.
4. Infrastructure:
   - Do not expose secrets or modify the original Bumblebee repository. Work in
     this Placedon repository only. Do not create billable cloud resources,
     send real client data to providers, migrate production data, or deploy
     without an explicit budget/data approval. If AWS resources are approved,
     use the confirmed project Region `ap-south-2` and respect its service
     constraints.

START WITH EVIDENCE, NOT ASSUMPTIONS

Before editing:
- Read root and nested `AGENTS.md`, READMEs, migrations, CI, architecture docs,
  integration plans, and current git status. Preserve all user changes.
- Inventory frontend, Express routes/services, database schema/RLS, object
  storage, queue/workers, model registry, auth/session flow, legal-research
  routes, citations/evidence, drafting, review tables, workflows, and current
  source connectors.
- Trace one real request from browser to database/model/provider and back.
  Record route, actor propagation, tenant/matter checks, source/model selection,
  persistence, error states, and frontend rendering.
- Search for `PLACEDON_BACKEND_URL`, gateway/proxy clients, fixed service-role
  keys, duplicate auth/session stores, model selectors, unbounded jobs, unsafe
  upload paths, and unsupported “connected” source labels. Report exact files
  and tests. Never print secret values.
- Reconcile docs with code. Do not declare a feature complete just because a
  mock, route stub, or unit test exists.

TARGET INTERNAL ARCHITECTURE

Keep module boundaries inside the single Express application. Adapt names to
existing repository conventions rather than duplicating modules:

  modules/auth, organizations, matters, documents, chat, drafting, review,
  tabular-review, workflows, company-intelligence, indian-law, legal-sources,
  evidence, verification, compliance, corporate-events, legal-citations
  application/company-research, legal-analysis, contract-review,
  document-intelligence, compliance-assessment
  lib/database, storage, queue, llm, security, audit, provenance
  workers/ingestion, indexing, research, drafting, review

Use typed service results and stable internal interfaces. Route handlers should
authenticate, validate, authorize, call application services, and serialize
responses. Application services own business rules. Workers own resumable,
idempotent long-running work. The database is authoritative for workflow state;
object storage holds encrypted originals and derived artifacts. Use migrations
with reversible/forward-safe rollout steps and tenant-safe indexes.

LEGAL DOCUMENT PIPELINE AND ALGORITHM TO IMPLEMENT/EVALUATE

Treat these as candidate algorithms. Put thresholds in configuration and tune
them on a licensed, Indian-law evaluation set; do not call them proven merely
because code exists.

A. Intake and identity
   1. Authenticate actor; authorize org/matter and destination before upload.
   2. Enforce allowlisted MIME/signature, file/page/size limits, malware scan,
      quarantine, and safe archive handling. Store the original encrypted.
   3. Create a durable job with idempotency key and SHA-256 content hash scoped
      to tenant. Deduplicate only within permitted tenant boundaries. Preserve
      source filename, uploader, matter, document version, timestamp, and rights.

B. Extraction and normalization
   1. Extract native text first. Use OCR only for image/scanned pages and only
      through an approved processor. Detect page rotation, language/script,
      columns, tables, headers, footers, signatures, and extraction confidence.
   2. Keep immutable page/paragraph/table-cell anchors: document ID, version,
      page, character/token offsets, bounding box when available, and original
      text hash. Never cite a reconstructed passage without mapping it back to
      source coordinates.
   3. Split by document structure (heading, clause, paragraph, table row) before
      token limits. Benchmark candidate chunks around 500–1,200 tokens with
      80–160 token overlap; do not split a clause/citation/table row merely to
      hit a fixed size. Keep parent section and child-chunk links.
   4. Validate extraction coverage, duplicate pages, empty OCR, and malformed
      tables. Route low-confidence pages to retry or human correction; do not
      present OCR output as verified text.

C. Index and retrieve
   1. Store canonical document metadata and evidence anchors in Postgres; use
      object storage for originals/derived files; use the repository's existing
      queue and search/vector system after verifying it. Filter every query by
      tenant, matter, ACL, document version, source rights, and retention.
   2. Build lexical and dense retrieval. Candidate fusion:
      `RRF(d) = Σ_r 1 / (k + rank_r(d))` across lexical, vector, and exact
      citation/entity retrieval. Add calibrated features for authority,
      jurisdiction, date/status, and query-term coverage only after evaluation.
      Do not use raw uncalibrated scores from different indexes as if comparable.
   3. For a complex task, decompose into bounded issue queries, retrieve each
      independently, deduplicate by evidence anchor, and rerank under the same
      access and residency policy. Preserve each issue-to-evidence mapping.
   4. Define evidence sufficiency using an evaluated threshold based on relevant
      evidence coverage, source quality, and conflict checks. If insufficient,
      ask a clarifying question or return partial/unanswered; do not lower the
      threshold to force an answer.

D. Grounded generation and verification
   1. Construct an answer only from authorized retrieved evidence and clearly
      label law/source type and effective/as-of date. Keep allegations,
      argument, holding, procedural history, and later treatment distinct.
   2. Represent output as claims plus evidence references. Verify every legal
      claim has an exact source/version/page/paragraph anchor; reject missing,
      inaccessible, mismatched, or quote-not-found citations. Check conflicts,
      negative treatment, amendments, and supersession where connected data
      permits. Keep unsupported claims out of the answer or mark them clearly.
   3. Return a typed result: ANSWERED, PARTIAL, NEEDS_CLARIFICATION, BLOCKED,
      ABSTAINED, FAILED, or OUTCOME_UNKNOWN; include safe retry semantics,
      source checks, trace, model/policy decision, and lawyer-review status.
   4. Do not ask an agent to approve its own output. Human approval is a
      separately authenticated, audited action.

E. Large matters and concurrency
   - Support 20–50 documents and a 30,000–40,000 page matter via bounded,
     resumable page batches, checkpointed extraction/indexing, backpressure,
     per-tenant quotas, cancellation, retry with jitter, dead-letter handling,
     and progress events. Never hold all document text in a web process or one
     model prompt.
   - Use adaptive concurrency based on CPU, OCR/provider quotas, queue age, and
     tenant budgets. Keep work partitioned by tenant/matter; isolate noisy
     neighbors. Stream progress and partial completion while preserving a
     final manifest of succeeded/failed pages.
   - Simulate with generated/synthetic documents only. Report throughput,
     p50/p95 latency, queue delay, retry/duplicate rate, memory, storage, cost
     estimate, citation precision/recall, evidence coverage, unsupported-claim
     rate, and recovery after worker interruption. State load profile and
     limits; do not call a simulation a production-scale proof.

F. Drafting and redlines
   - Segment the source document into stable clause IDs and retain version/hash.
     Compare requested goals against source clauses and evidence, then produce
     proposed operations (insert/replace/delete) with exact ranges, reasons,
     citations, and risk labels. Reject overlapping/stale patches or ask the
     lawyer to resolve a conflict.
   - Render a before/after diff. Applying selected changes must perform an
     authenticated, optimistic-concurrency-checked version write and audit the
     actor, timestamp, accepted/rejected operations, source references, and
     resulting version. Never silently overwrite or auto-finalize a legal draft.
   - For tabular review, every cell carries source document/version/page/range,
     extraction confidence, value, status, and reviewer identity/time. A cell
     without provenance is incomplete, not verified.

MODEL HARNESS / AGENT ORCHESTRATION

- Implement a deterministic policy router on the server: task -> data class ->
  allowed providers/regions -> model capability -> budget/latency -> decision.
  Persist a non-secret routing trace. If no policy-compliant route exists, stop
  with a typed blocked state. Ordinary Ask must use this router only after the
  route and provider are actually configured; do not pretend saved profile
  model selection is a Placedon harness.
- Represent each workflow as a bounded DAG/state machine. Typical stages:
  authorize -> classify -> retrieve/extract -> verify evidence -> generate (if
  permitted) -> verify claims -> lawyer review -> persist/export. Agents may
  plan, retrieve, draft, or check within explicit tool/tenant scopes; no
  recursive/unbounded delegation, cross-tenant tools, or self-approval.
- Use deterministic validation between agent stages, typed schemas, time/token/
  cost budgets, cancellation, idempotency, and captured inputs/outputs. Keep a
  human-readable trace in the conversation. Evaluate a single-agent baseline
  before adding agents; add parallelism only where independent tasks and measured
  quality/latency justify it.

DATA SOURCES AND EVALUATION

- Build a source registry with explicit CONNECTED / NOT_CONNECTED / RIGHTS
  UNCONFIRMED states. India Code, official court portals, MCA/NCLT, and partner
  vendors are candidates only; verify current API/access and terms. Public
  availability is not a bulk-ingestion or AI-processing license.
- Create an Indian corporate-law and litigation benchmark from sources whose
  evaluation use is permitted. Include statutes/amendments, judgments, case
  numbers/dates/parties, procedural status, corporate filings/events, contracts,
  and table extraction. Maintain lawyer-reviewed gold labels, jurisdiction/date
  splits, source version, and leakage controls.
- Evaluate retrieval Recall@k/MRR, citation precision/recall, claim support,
  unsupported-claim rate, source freshness, extraction accuracy, OCR CER/WER,
  table-cell accuracy, structured-output validity, abstention quality, latency,
  and cost per verified task. Report confidence intervals where sample size
  supports them. Do not train on the benchmark test split.
- Compare candidate models on identical tasks and data policy. Do not assume a
  model available via a vendor API is also available through Azure/AWS. Verify
  exact model ID, deployment, region, data handling, pricing, lifecycle, and
  quotas from primary provider documentation before configuration.

UI/UX CONTRACT

- Preserve the document-first layout already started in this branch. Add Ask,
  Edit, and Draft as separate composer tasks only as each maps to a real backend
  operation. Display selected matter/document/version and selected text scope.
- After an answer, show inline citations, source/citation counts separately,
  status (including partial/blocked), a compact evidence card, and the trace.
  Offer Copy immediately; expose Export/Rewrite/Open-in-editor/feedback only
  when authorized backend endpoints are implemented. Follow-up suggestions
  must come from the backend and be editable before sending.
- Keep Files & sources in the composer plus menu. Never mark a source usable
  when connector status or rights are unknown. Keep public-web consent explicit
  per question. Use existing design tokens/Lucide icons and keyboard/screen
  reader support; do not copy vendor branding.

IMPLEMENTATION LOOP — KEEP GOING UNTIL ACCEPTANCE GATES PASS

1. Publish a baseline report: branch/commit/dirty state, system map, known
   blockers, exact failing paths, and first vertical slice. Preserve unrelated
   changes. Do not start with a broad rewrite.
2. Create an endpoint/data-flow matrix for each user feature. Mark every hop as
   internal service, external connector, or UI-only; mark actor, tenant/matter,
   source rights, data region, persistence, failure/retry, and audit fields.
3. Choose the highest-risk implementable slice: single authenticated request
   identity through the unified Express application and one persisted response.
   Remove a remote hop only after equivalent internal service behavior,
   authorization, migration, rollback, and tests exist.
4. Implement one vertical slice at a time. Each slice must include migration if
   needed, service/route, frontend state, errors, audit/provenance, and focused
   tests. Use separate agents only for non-overlapping read-only review or
   clearly owned modules; one coordinator owns integration and final decisions.
5. After every slice run its unit/route/integration tests, typecheck, lint, and
   build as appropriate. Perform an independent security and code review; fix
   findings before proceeding. Update the progress report with commands,
   outcomes, exact commit, and unresolved gates.
6. Then proceed through: unified auth/identity -> source registry/rights ->
   internal Ask/model policy -> document intake/jobs -> evidence/citations ->
   drafting/revision -> tabular review -> workflow orchestration -> scale and
   beta evaluation. Keep independent tasks moving if a provider or rights gate
   is blocked; implement safe deterministic behavior meanwhile.
7. Run end-to-end synthetic scenarios: one statute question, one case-law
   question, one consented public-web query (only if connector is configured),
   document upload/OCR with low-confidence recovery, a multi-document matter,
   citation click-through, draft redline/review/apply, table extraction, retry,
   cross-tenant denial, and worker crash/restart.
8. Finish only when the acceptance table below is evidence-backed. A blocked
   external provider/data-rights dependency must be stated precisely; never
   fake success or leave misleading UI enabled. Commit and push completed work
   to this repository's feature branch when requested; do not push secrets,
   generated client data, or unrelated work.

ACCEPTANCE GATES

[ ] One sign-in/session and authenticated actor across chat, sources, documents,
    drafts, review, and workflows; no fixed service key for user actions.
[ ] No remote gateway/API hop for the integrated legal flow; internal modules
    preserve contracts and authorization, with migrations and rollback documented.
[ ] Tenant/matter authorization tested for allowed and denied operations.
[ ] Every enabled source has verified rights, connection health, provenance,
    retention, and attribution; unknown sources remain disabled.
[ ] Model selection is server-side, region/data-class compliant, budgeted, and
    traceable; unavailable routes return a safe blocked result.
[ ] Ingestion jobs are idempotent, resumable, bounded, observable, and safe under
    retry; source anchors survive indexing and citation rendering.
[ ] Every generated legal claim is citation-checked; partial/abstained/failed
    states are distinct; no silent lawyer approval.
[ ] Draft changes are versioned, conflict-checked, reviewable, and audited.
[ ] Synthetic load/simulation report covers the 30k–40k page scenario without
    claiming unmeasured production capacity.
[ ] Focused UI uses real endpoints, truthful status, keyboard/accessibility
    checks, and end-to-end browser evidence where the environment permits.
[ ] CI, focused tests, typecheck, lint, build, security review, and git diff
    checks pass; docs match the tested code and current deployment limits.

DELIVERABLES

Maintain `docs/integration/` artifacts: architecture decision record, current
endpoint/data-flow matrix, source rights registry template, model policy table,
database/data-retention map, algorithm/evaluation specification, synthetic load
report, test/evidence matrix, and concise progress log. Update them as evidence
changes. End each work session with what now works, exact verification, what is
still blocked and why, and the next independently implementable slice.
```

## Execution order for the first work session

1. Audit current route, auth identity, model selection, source registry, data
   migrations, and frontend conversation path. Record exact evidence.
2. Resolve the Ask split: remove the user-facing model picker (already done in
   this branch), confirm the existing chat route behavior, and design a server-
   owned policy-router contract without enabling unapproved inference.
3. Choose one safe, end-to-end vertical slice that does not require an unapproved
   source/provider. Prefer document upload -> authorized extraction metadata ->
   persisted provenance -> UI status if those contracts are available.
4. Implement and verify the slice before starting the next one. Keep the 70/30
   document layout, but do not expose fake Edit/Draft actions.

## Important current-state note

This repository's ordinary chat API currently resolves from saved chat/profile
model settings. The focused composer no longer sends a client model choice, but
that does not make ordinary Ask use a Placedon harness. Legal research also
remains blocked until an approved Indian source and policy-compliant model route
are actually configured and verified. The prompt requires Claude Code to close
those gaps honestly rather than label them complete.
