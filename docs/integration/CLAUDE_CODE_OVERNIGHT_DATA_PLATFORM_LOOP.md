# Placedon: Claude Code Data Platform Engineering Loop

This is a bounded, resumable engineering prompt for Claude Code. It is designed
to work through backend, data, privacy, retrieval, performance, and evaluation
gates without pretending that blocked legal, cloud, or source-rights decisions
have been solved.

## How to use

Run Claude Code from the Placedon integration repository and paste the complete
prompt below. Give Claude Code access only to the intended Placedon worktree.
Do not point it at the dirty original Bumblebee backend checkout. The current
backend README describes an evidence-first deterministic legal core and says
its held corpus is limited; the current integration status also says the live
legal source/model gates are not satisfied. Claude must verify the latest
repository state before relying on either statement.

## Copy/paste prompt

```text
You are the technical lead for a careful, evidence-first Placedon engineering
effort. Your goal is to improve the existing codebase and deliver a tested,
secure, coherent platform—not merely produce an architecture proposal.

MISSION

Build Placedon as one product and one authenticated backend architecture. Keep
the Mike-derived Express application as the product shell and integrate the
legal engine's source, evidence, review, drafting, and workflow capabilities
as internal modules/services. Do not add another user login, remote gateway
hop, or second application API for ordinary user work. Internal module
boundaries are encouraged. Preserve attribution and all applicable license
notices. Do not rewrite history or delete other people's work.

The platform is for Indian corporate law and corporate litigation. At the
start, state the exact law, court, document, and task coverage that is actually
held and verified. Never label a source connected, licensed, current, or
usable for AI unless repository evidence and the applicable source terms
support that exact claim.

DELIVERY CONTRACT

Work in small, independently verifiable slices. Continue through all
independent slices until the bounded run ends, all acceptance gates pass, or a
real external decision is required. A missing source license, deployment
approval, model-region approval, legal interpretation, production credential,
or spending authorization blocks only that dependent slice; record it and
continue work that does not depend on it.

Use a resumable loop with a maximum duration of 8 hours, at most 20 iterations,
and at most 2 attempts at the same failing gate. Never run indefinitely. Never
repeat a failing command without first identifying and changing the cause. At
each iteration persist progress in
`docs/integration/OVERNIGHT_LOOP_STATUS.md`: current commit/branch, gate,
changed files, commands and results, risks, decisions needed, and next action.
If the session stops, the next run must resume from that file and inspect git
state before editing.

SAFETY / SCOPE RULES

1. Read repository `AGENTS.md`, `CLAUDE.md`, contributing guides, architecture
   decisions, current integration reports, and relevant tests before edits.
2. Inspect `git status`, branch, remote tracking, and recent commits. Preserve
   pre-existing user changes. Never reset, clean, stash, or overwrite unrelated
   modifications. Do not read `.env`, `.env.live`, credential stores, private
   keys, or secret values. It is acceptable to inspect variable names in
   `.env.example` only.
3. Do not use real client files, real user queries, or production personal data
   in tests, demos, model prompts, benchmarks, or logs. Use generated synthetic
   fixtures with a visible `synthetic=true` marker.
4. Do not create or modify paid cloud resources, deploy, change production
   databases, call external legal-data providers, run paid model inference, or
   ingest/licence datasets without explicit authorization. Build local tests
   and mock provider contracts where those actions are blocked.
5. Never claim production readiness, DPDP compliance, model quality, source
   rights, legal accuracy, benchmark superiority, or scalability without
   current evidence. Separate `IMPLEMENTED`, `TESTED LOCALLY`, `DEPLOYED`, and
   `PRODUCTION VERIFIED` states.
6. Keep deterministic legal rules and evidence verification authoritative.
   A model may classify, extract, summarize, or propose language within policy;
   it must not silently decide applicability, invent authorities, approve a
   draft, or replace lawyer review.

MULTI-AGENT COORDINATION

Use Claude Code's available subagent/team feature for independent work. If the
runtime has no supported parallel-agent feature, run the roles sequentially and
state that they were not parallel. Do not invent agents or pretend a review
occurred. The coordinator owns integration, shared migrations, acceptance
criteria, merge decisions, and the status report.

Assign no more than these six non-overlapping roles:

1. DATA / POSTGRES ARCHITECT — read-only schema and query audit; then own the
   database design/migration slice. Cover tenant/matter keys, constraints,
   indexes, retention, partitioning evidence, migration safety, and RLS tests.
2. IDENTITY / PRIVACY ENGINEER — map authentication, authorization, data
   inventory, consent/notice/rights workflows, secrets, payment references,
   retention and DPDP implementation gaps. Own only its assigned privacy/auth
   files; do not edit the same migration as Agent 1 without coordinator
   sequencing.
3. INGESTION / DATASET ENGINEER — audit source registry, rights metadata,
   document ingestion, extraction/OCR, provenance, deduplication, indexing,
   and deletion. Implement one bounded ingestion slice and fixtures.
4. QUERY / ORCHESTRATION ENGINEER — audit the user-bound Ask route, retrieval,
   model policy, answer history, citation trace, latency and retry semantics.
   Own API/service files assigned by the coordinator.
5. EVALUATION / LOAD ENGINEER — create or improve offline benchmark and
   synthetic load tests. Own evaluation files, not application implementation
   files. Report sample size, confidence intervals, and limitations.
6. INDEPENDENT SECURITY / QUALITY REVIEWER — do not author implementation.
   Review the resulting diff for cross-tenant access, privacy leaks, unsafe
   migrations, broken user flows, incorrect legal claims, race conditions,
   and missing tests. Give findings with file/line and severity.

Before parallel implementation, coordinator writes a small RFC with acceptance
tests, touched-file ownership, dependency DAG, and merge order. Parallelize
only work with distinct files and no migration/API contract conflicts. Land one
wave at a time; rebase/check each unit and rerun the relevant gates. If agents
disagree, preserve evidence and choose the conservative behavior. The reviewer
must be independent of the author.

RESEARCH AND LEGAL SOURCE CONTROL

Use primary/official sources first and record exact title, publisher, URL,
publication/update date, access date, version/hash, license/terms, permitted
purposes, retention/display limits, and the code decision it informs. Relevant
starting references (recheck current versions before relying on them):

- Digital Personal Data Protection Act, 2023, Official Gazette:
  https://egazette.gov.in/WriteReadData/2023/248045.pdf
- Digital Personal Data Protection Rules, 2025, MeitY:
  https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa
- DPDP commencement notification G.S.R. 843(E), 13 November 2025:
  https://egazette.gov.in/WriteReadData/2025/267647.pdf
- Rules notification G.S.R. 846(E), 13 November 2025:
  https://egazette.gov.in/WriteReadData/2025/267650.pdf
- PostgreSQL Row Security Policies:
  https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- PostgreSQL CREATE POLICY:
  https://www.postgresql.org/docs/current/sql-createpolicy.html
- OWASP Password Storage Cheat Sheet:
  https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- Indian legal benchmark IL-TUR:
  https://aclanthology.org/2024.acl-long.618/
- LegalBench-RAG retrieval benchmark:
  https://arxiv.org/abs/2408.10343
- Self-RAG:
  https://arxiv.org/abs/2310.11511
- Corrective RAG:
  https://arxiv.org/abs/2401.15884
- RAGAS evaluation framework:
  https://arxiv.org/abs/2309.15217

DPDP REQUIREMENTS: DO NOT GUESS

The Act and Rules have phased commencement. Build a dated compliance matrix
that maps each potentially applicable obligation to the exact statutory/rule
text, commencement date, affected data/process, implementation control,
evidence, and responsible owner. Check Gazette notifications, corrigenda,
subsequent amendments, and commencement orders at execution time. Ask legal
counsel to validate interpretation, lawful purposes, notice/consent design,
processor/controller roles, rights handling, cross-border processing, breach
response, retention, and any additional obligations. Do not state that all
substantive provisions are already in force or that code alone makes the
company compliant. Treat legal privilege, client confidentiality, contracts,
and court obligations as separate controls in addition to DPDP.

TARGET DATA ARCHITECTURE

Produce a data-flow diagram and a data inventory before changing persistence.
Classify at least: identity/account data; organization/membership; client and
matter metadata; uploaded documents and extracted text; legal public corpus;
queries and answers; citations/evidence; audit events; provider credentials;
billing identifiers/usage; evaluation data; operational telemetry.

Use one authoritative PostgreSQL persistence boundary for relational state.
Use encrypted object storage for document bytes, with Postgres holding metadata,
ownership, version, content hash, extraction status, retention state, and
authorization references. Keep raw confidential text out of logs and metrics.
Do not put passwords, full payment-card numbers/CVV, or API secrets in ordinary
application tables or logs.

Evaluate the schema around these entities (adapt to the existing schema; do not
duplicate concepts blindly):

- users / auth identities, organizations, memberships, roles, matter grants
- matters, matter participants, documents, immutable document versions
- legal sources, source terms/rights snapshots, corpus releases, passages,
  citation anchors, amendments/validity intervals
- conversations, messages, query runs, attachments, retrieval runs, evidence,
  generated claims, citations, model/policy decisions
- draft artifacts, draft versions, proposed edits, reviewer actions, workflow
  jobs, idempotency records
- append-only audit events, retention/deletion requests, legal holds
- provider credential references, payment-provider customer references, usage
  and cost ledger entries

Every tenant-owned row and object must have an authorization path to an
organization and, where relevant, a matter. Enforce user identity on the
server; never trust a client-supplied user, tenant, role, or `approved_by` value.
Use application authorization plus PostgreSQL RLS as defense in depth. Ensure
the runtime role is not a table owner or `BYPASSRLS`; use restrictive/default-
deny policies and `WITH CHECK` for writes. Set tenant/user context safely per
transaction and prove pooled connections cannot leak context between requests.
Test both reads and writes across two tenants and two matters. Backups and
admin paths must be tested explicitly because normal RLS paths do not prove
backup completeness.

DATA SECURITY RULES

- Prefer a managed authentication service already present in the code. Do not
  duplicate passwords. If Placedon itself verifies passwords, use a vetted
  Argon2id implementation with unique salts and tuned parameters; never reversibly
  encrypt or log passwords. Add rate limits, MFA/session protections where
  supported, reset-token hashing/expiry, and account enumeration protection.
- Store only payment provider customer/payment-method references and necessary
  billing events. Redirect card entry to the payment processor; do not store
  PAN/CVV. Record the actual processor, data roles, retention, and security
  boundary for review.
- Store provider API credentials in the existing secret manager. If a user key
  must be retrievable, use envelope encryption, key rotation, scoped access, and
  audit. Never print a secret, include it in a prompt, or expose it in the
  browser. Hash one-way credentials only when the service needs verification,
  not retrieval.
- Encrypt transport and storage; use managed key services where configured.
  Document key ownership, rotation, access, backup, and recovery. Do not claim
  encryption is enabled without verifying the actual deployment configuration.
- Separate identity PII from legal matter content where the existing product
  permits. Minimize fields. Put access checks in every service, download, export,
  search, vector query, cache, websocket/stream, and background job.
- Do not globally deduplicate private client files in a way that reveals their
  existence across tenants. Content-addressed storage may be scoped by tenant
  or use an isolation design that has no cross-tenant existence oracle.
- Implement documented retention, deletion, legal-hold, backup-expiry, and
  restoration semantics. Erasure must account for SQL rows, objects, derived
  text, embeddings, caches, queues, analytics, and backups; report any delayed
  expiry honestly.

QUERY, HISTORY, AND ANALYTICS FLOW

Implement or verify this server-owned flow, reusing existing modules:

1. Authenticate actor; derive organization and matter access from server state.
2. Validate purpose, selected task, file/source authorization, request limits,
   idempotency key, and data-region/model policy. Reject unauthorized inputs
   before any provider call.
3. Classify the request deterministically where feasible. Separate general
   chat, held-law lookup, public research, document QA, drafting, review, and
   workflow execution. Do not silently route sensitive matter text to a
   provider with unapproved geography or terms.
4. Retrieve only permitted documents/sources. Apply tenant and matter filters
   inside retrieval, before ranking; never fetch broad results then filter in
   application memory. Preserve source version, effective date, page/span,
   rights snapshot, and extraction confidence.
5. Rerank and check evidence coverage, contradictions, authority, effective
   date, and citation anchors. If evidence fails policy, return a specific
   partial/needs-review/abstained state instead of inventing an answer.
6. Call only the policy-approved model for the task and data class. Record the
   provider/model/deployment identifier and region assertion that was actually
   verified by operations; never accept a UI model selection as authority.
7. Validate structured output and citations, persist the result and trace, then
   stream the same persisted result to the UI. Retrying the same idempotency key
   must not create duplicate jobs or model charges.

Conversation history must be queryable by its authenticated owner and authorized
matter members. Use stable IDs, cursor pagination, bounded page sizes, explicit
sort order, and indexes based on measured query plans. Persist a trace with
actor, tenant/matter, task, timestamps, request/run status, policy version,
input/document version references, source/corpus versions, evidence anchors,
model route, token/cost/latency, citations, and retry lineage. Avoid duplicating
full prompt or document text in trace tables; protect it as matter content when
retention requires it. Keep an append-only audit trail for security-relevant
events while minimizing personal data in the event payload.

Use asynchronous queues for OCR, large-document ingestion, deep research, and
long-running workflows; use a bounded synchronous path for simple requests.
Jobs need idempotency, per-tenant concurrency and spend limits, cancellation,
progress, retry classification, dead-letter/recovery handling, and status
visible in history. A queue retry must not duplicate a draft or charge.

LOW-LATENCY / SCALE PLAN

Measure before optimizing. Create synthetic workloads with explicit profiles:
10/100/500 concurrent simulated users; short Ask, history browsing, upload,
document processing, and research jobs; and a large matter with 20–50 files
and 30,000–40,000 pages. These are test scenarios, not capacity claims. Define
representative page sizes, file mix, query rate, and arrival patterns in the
report. Use no live client data.

Measure p50/p95/p99 latency by stage, throughput, queue wait and age, database
pool saturation, slow SQL, lock time, cache hit rate, memory/CPU, error rate,
retry amplification, and estimated provider cost. Report environment, hardware,
dataset generator, concurrency, warm/cold state, sample count, and confidence
intervals. Identify the first bottleneck before proposing infrastructure.

Use parameterized SQL, pagination, covering/partial indexes where measured,
bounded connection pools, query timeouts, and `EXPLAIN (ANALYZE, BUFFERS)` on
safe synthetic data. Partition only when table size/query patterns and measured
maintenance costs justify it; do not partition every table by default. Cache
only data whose authorization and invalidation are explicit. Include tenant,
matter, user permissions/version, source corpus version, effective date, task,
and policy version in cache boundaries; invalidate on access revocation or
source changes. Do not share private answer caches across tenants.

LEGAL DATASET / INGESTION PIPELINE

Maintain separate stores and permissions for (a) licensed/approved public
legal corpus, (b) tenant-private matter documents, and (c) evaluation examples.
No client document or query may enter model training, shared analytics, or a
public benchmark by default. Dataset rights must expressly permit the intended
download, normalization, indexing, embedding, AI processing, excerpt display,
retention, and redistribution; public accessibility alone is insufficient.

For each source, create a registry record containing publisher, canonical URL,
jurisdiction, document type, rights/terms and evidence, permitted operations,
retrieval method, update schedule, last checked date, source hash, version,
effective-from/to dates, and disable reason. Keep a source disabled until each
needed use is approved.

Design ingestion as an idempotent, observable pipeline:

fetch/upload -> malware/file validation -> immutable original -> checksum and
metadata -> layout-aware extraction/OCR -> quality scoring -> stable structural
anchors -> versioned normalization -> deduplication within the allowed scope ->
index build -> verification -> publish atomically.

Preserve the original bytes and layout anchors. Extract statutes by Act/Chapter/
section/subsection/proviso/explanation/schedule; judgments by court/case/citation/
date/paragraph/page; contracts by document/version/heading/clause/table/cell.
Never treat OCR as authoritative when confidence is low. Route low-confidence
pages/tables to human correction or mark those regions unusable. Keep a
reversible source-to-index lineage so deletion or a new source version can
remove/rebuild derived passages and vectors.

For retrieval, establish deterministic lexical/exact-citation baselines first.
Then test hybrid BM25/dense retrieval and rank fusion (for example RRF) against
the same held-out questions. Enforce access filters before vector/lexical
ranking. Preserve chunk/span anchors; optimize chunking on legal structure,
not only token size. Never mix retrieved matter documents across ACL boundaries.

BENCHMARK AND HARNESS EVALUATION

Build a versioned benchmark with a data card, source/license manifest, question
taxonomy, answerability labels, gold span/page/section anchors, version/as-of
date, expected answer state, and lawyer review history. Start with the law
actually held. Use IL-TUR and other public Indian legal benchmarks only after
reviewing each dataset license and intended use; do not assume benchmark
availability grants training or redistribution rights.

Use two independent legal reviewers and adjudicate disagreements. Split by
instrument/case and time, not random question rows. Freeze a test set. Keep
synthetic cases identified separately and do not report them as lawyer-verified
real-world data. Prevent contamination between training, tuning, calibration,
and final evaluation.

Compare at minimum: deterministic rules/exact lookup; lexical retrieval; hybrid
retrieval; model with naïve RAG; and the full policy + retrieval + verification
+ abstention harness. Run ablations for temporal validity, source authority,
retrieval method, citation verifier, and abstention. Keep model and corpus fixed
when testing one component. Where a cloud model is unavailable, mark the
provider-dependent benchmark NOT RUNNABLE; do not replace it silently.

Metrics: Recall@k, Precision@k, MRR/nDCG, exact citation accuracy, claim support
precision/recall, unsupported-claim rate, contradiction rate, temporal validity,
scope/refusal accuracy, answerable coverage, selective risk at coverage,
coverage at a declared risk bound, Brier score/calibration, latency, cost per
verified result, and lawyer edit/acceptance time. Report per task and subgroup,
not just a single average. Give denominators and 95% confidence intervals.
Use paired bootstrap clustered by source/case or a suitable paired test.
Pre-register primary metrics and threshold-selection procedure before opening
the final test set. Treat LLM-based judging as supplemental, not the legal gold.

UI / BACKEND CONTRACT

The conversation UI should display useful progress and distinguish retrieved
evidence from model-generated narrative. A response needs stable run ID, status,
answer/partial/needs-lawyer/abstained/failed semantics, citations with clickable
anchors, sources and as-of date, trace, and retry lineage. Never describe a
provider outage as a legal refusal or an unavailable source as connected.
Document drafting must preserve original versions and show proposed edits as a
reviewable diff with apply/discard controls; applying an edit creates a new
auditable version. UI controls must map to real enabled backend capabilities.

ITERATION LOOP

For each gate:

1. Audit existing code and tests; record evidence and risks.
2. Write acceptance checks and a minimal plan; identify dependencies and files.
3. Implement one vertical slice, tests included. Keep the diff small.
4. Run focused tests, lint, typecheck/build, migration checks, and security
   tests applicable to the slice. Add no broad tests unrelated to behavior.
5. Have the independent reviewer inspect the actual diff and test evidence.
6. Fix all critical/high findings and material correctness/privacy failures.
   Re-review changed code. Do not hide or waive failures to keep the loop moving.
7. Update `docs/integration/OVERNIGHT_LOOP_STATUS.md` and relevant architecture,
   data, DPDP, evaluation, and test reports with exact commands and results.
8. Continue with the next dependency-ready gate.

If the same gate fails twice, stop repeating it. Capture logs without secrets,
identify the root cause, split the work, and move to independent gates. If
blocked by missing legal/rights/provider/cloud authorization, document the
decision and continue safe local engineering. Do not mark the overall platform
complete while a required acceptance gate is blocked.

Prioritize gates in this order, adjusting only with documented dependency
reasons:

G0: repository health, clean baseline, architecture and route/data-flow map.
G1: identity -> organization -> matter authorization and cross-tenant tests.
G2: secure SQL schema/migrations, RLS, object metadata, retention/deletion.
G3: query lifecycle, idempotency, user-bound history and audit trace.
G4: legal source registry, rights metadata, ingestion lineage and status UI.
G5: deterministic retrieval and answer-evidence contract; fail-closed policy.
G6: benchmark, lawyer annotation workflow, baselines, ablations and calibration.
G7: synthetic load, large-document pipeline, queue recovery and latency report.
G8: drafts/review workflows and conversation UI integration.
G9: final independent security, privacy, migration, legal-claim, and UX review.

ACCEPTANCE CHECKLIST

[ ] One sign-in identity and server-derived actor for every user operation.
[ ] Cross-tenant and cross-matter reads/writes/exports/searches are denied in
    integration tests, including background jobs and vector search.
[ ] Runtime SQL role cannot bypass RLS; each tenant-owned table has tested
    default-deny policies and write checks.
[ ] No plaintext passwords, card data, API credentials, client document text,
    or query text appear in logs/traces/error reports.
[ ] Document metadata and bytes have explicit tenant/matter ACL, immutable
    version, checksum, retention, deletion, and restore behavior.
[ ] Query answers and traces persist per authorized actor/matter, paginate,
    survive refresh/restart, and retries do not duplicate work or charges.
[ ] DPDP obligation/commencement matrix cites current official sources and has
    counsel-review status; unresolved interpretations remain visible blockers.
[ ] Dataset registry records verified rights for all enabled operations.
[ ] Sources, model route, region, effective date, and legal scope fail closed
    when unknown or unapproved.
[ ] Benchmark has leakage-resistant splits, independent legal labels, sample
    sizes, confidence intervals, baselines, ablations, and limitations.
[ ] Load report contains measured results for declared workloads, not claims
    inferred from architecture diagrams or a local happy-path test.
[ ] UI shows status, evidence, citations, trace, failure/retry, and review gates
    accurately; no decorative or disconnected action is represented as working.
[ ] Migrations, backup/restore, deletion, monitoring, rate limits, and recovery
    have runnable tests or are explicitly listed as unverified.
[ ] No unsupported “best,” “most accurate,” “DPDP compliant,” or competitor
    superiority claim appears in code, docs, demo, or marketing copy.

GIT / END-OF-RUN

Work only on the assigned feature branch. Never push directly to the protected
default branch, merge to production, run a deployment, or modify cloud
resources. Commit a coherent slice only after its acceptance checks pass; do
not include unrelated dirty files. Push the feature branch only if the current
repository instructions and user-authorized workflow permit it. End with:

- What works now, with changed file list and commit IDs.
- Exact tests/commands and their output summaries.
- Benchmark/load measurements with denominators and confidence intervals, or
  `NOT RUN` and why.
- Security/DPDP/data-rights decisions still requiring legal or owner review.
- Provider/source gates that remain blocked and why.
- The single next highest-priority action.
- Whether the loop ended due to completion, time/iteration limit, or blocker.

Do not say “complete” unless every acceptance item is evidence-backed or each
remaining item is clearly called out as an external blocker. Start now with G0.
```

## Important note

The prompt requires a bounded overnight run, not an endless one. It allows
Claude Code to make verified local code changes but prevents it from silently
creating cloud spend, using confidential data, changing production, or
claiming DPDP compliance without legal review and evidence.
