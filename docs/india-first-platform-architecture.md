# Placedon: India-first data and platform architecture

**Status:** implementation blueprint for the prototype. This document does not
claim that a data agreement, production deployment, OCR pipeline, India-law
corpus, payment provider, or production-scale service is already connected.

## Product context

Placedon is an India-first legal research and document-work platform. Its
first domain is corporate law and corporate litigation: help legal teams find
authoritative company-law material, trace tribunal/court decisions and current
case events, inspect the exact passages behind an answer, review matter
documents, and prepare drafts for a lawyer's approval. A human lawyer remains
accountable for legal advice and filing decisions.

The target is **one Placedon platform and one application architecture**. The
Mike-derived Next.js and Express code is the product foundation; Bumblebee's
Indian-law reasoning, evidence, source, review, and workflow capabilities are
to become native domain modules in that same backend. The browser will have
one identity, one conversation experience, and one matter context. Legal
requests will call internal application services and persist through the
platform's normal data and job layers. There will be no second Placedon login,
remote Placedon gateway URL, or cross-product API hop in the target runtime.

In the current integration checkout, the per-user remote connector, separate
login, and remote history fetch have been removed from the active runtime.
Native legal-research and Draft routes are mounted in the same Express app and
use its authenticated user and shared database boundary. This is still an
incomplete integration: the legal-run migration has not been applied, every
Indian source is unavailable, and the approved Hyderabad model route is not
configured. Persisting an honest blocked run is implemented; producing a live
legal answer is not. **Bumblebee** names the orchestration and verification
layer inside Placedon, not a separately trained foundation model. Keep domain
modules internally separated for code ownership and tests, while shipping them
as one product with shared identity, authorization, storage, audit, queue, and
deployment boundaries.

### Unified runtime and data ownership

```text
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

Use the authenticated account ID as the principal key and the existing
organization/matter membership as the authorization boundary. Add tenant and
matter scope to legal records; do not trust IDs from the browser. The legal
module must authorize access before it reads a source, file, draft, or run.
Persist one legal conversation/run record, with the ordinary chat UI showing
its view; do not dual-write competing legal answers. Provider/source adapters
are implementation details called inside Bumblebee's service layer, not
separately logged-in products or UI destinations.

The native legal-research backend provides an authenticated
`GET /legal-research/sources` endpoint, saved user-bound runs, run history and
detail routes, deterministic task classification, orchestration plans, and a
source-planning/evidence policy. The conversation calls it through the
same-origin frontend API; Express mounts it beside Mike's existing modules.
The catalog reports Companies Act, Supreme Court, High Court, and public web
as `NOT_CONNECTED` and does not preselect unavailable sources. This is a native
API and persistence contract, not a connected retriever or working legal-answer
path. The
policy requires server-resolved source grants, authorized versioned passages,
and explicit consent for public web. It checks citation integrity only and
always requires human legal review.

### Native legal-answer algorithm

1. Resolve the authenticated user, organization, matter, applicable role and
   source/data-region policy from server-side records.
2. Classify the requested task into a bounded type (held law, case discovery,
   live docket status, document review, drafting, or public-web lead). A model
   may suggest a class; deterministic policy decides which tools may run.
3. Build an evidence plan from the native source registry. Default to the
   entitled Indian held-law collection for legal questions. Add public web only
   with the user's explicit consent; keep licensed sources unavailable until
   both credentials and usage rights are verified.
4. Retrieve only authorized, versioned passages. Record source version, exact
   passage/page/section, source URL, retrieval time, and content hash. No result
   means no supported legal answer.
5. Draft claims against retrieved passages. Verify that each citation resolves,
   its quote matches the passage, the source date/jurisdiction fits the
   question, and the passage supports its attached claim. Exact-quote checking
   alone does not establish legal entailment. Detect conflicting or stale
   authority and preserve the conflict for lawyer review.
6. Return one typed legal outcome (`VERIFIED`, `PARTIAL`, `NEEDS_LAWYER`,
   `ABSTAINED`, `UNANSWERED`, or operational failure). Operational failures
   never become legal conclusions. Require human approval before an outward
   draft, filing, or consequential action.
7. Save the request, evidence IDs, model/provider metadata, validation checks,
   result, and review decision to the same tenant-scoped run/audit system used
   by the rest of Placedon. Retries are idempotent and bounded.

### Migration from the connector prototype

1. The temporary connector, second Placedon login, and remote history fetch
   have been removed from the active runtime. Keep historical records intact
   until migration and retention behavior are reviewed.
2. Native legal-research policy, orchestration, persistence and Draft-list
   modules are present in this checkout and mounted in the application
   backend. Verify/apply their migrations in a disposable local database and
   complete the missing Draft lifecycle and matter-scoped authorization before
   claiming parity.
3. Connect a rights-cleared, versioned Indian source through an internal typed
   retrieval service, starting with Companies Act passages. Port deterministic
   checks and tests; do not claim source parity until those tests prove it.
4. Add rights-cleared, versioned Indian source ingestion. The corpus in the
   Bumblebee repo is evidence that a source is held there, not automatic proof
   that copying its bytes into this derivative is permitted. Until that gate is
   resolved, the native registry must report the corpus as unavailable.
5. The conversation now calls the native legal-research API through the Mike
   app's same-origin authenticated proxy. Verify source selection, citation
   validation, persistence/reload, matter isolation, and failure states
   end to end after the database migration, source adapter and model route are
   configured.
6. Review bridge-only historical rows and retention behavior. Do not delete
   them as part of runtime consolidation; preserve a reviewed migration or
   export path if the product needs them.

"Single platform" means one cohesive product/runtime and identity boundary;
internal modules and provider adapters remain isolated behind native service
interfaces so each has a testable security boundary.

## What the prototype does and does not establish

| Area | Current evidence | Not established yet |
|---|---|---|
| Application | Mike-derived Next.js/Express product shell, Supabase Auth/Postgres, and S3-compatible object storage | Production deployment, hardening, availability objectives |
| Native legal research boundary | Same-origin conversation route; authenticated, chat-scoped run create/list/detail; saved blocked status and trace; deterministic orchestration; fail-closed evidence/model gates | Applied database migration, connected rights-cleared retriever, approved Hyderabad model route, and end-to-end legal answer |
| Legacy migration connector | Removed from active routes, UI, configuration, and history loading in this integration checkout | Historical remote-only conversation data has not been migrated; old database records remain untouched pending a retention decision |
| Legal sources | Mike includes an optional CourtListener integration for US case law | An India-law corpus or licensed Indian publisher connection in this repository |
| Documents | The shell has document and review workflows | 30,000–40,000-page ingestion throughput, handwriting OCR accuracy, and production retention controls |
| AI | Pluggable model providers and local Ollama support exist in the shell | A trained Indian-law model, agentic autonomy, or a validated India-specific legal benchmark score |
| Partners | Cubictree, Nyayanidhi, and Melento are potential discovery/partnership leads | Any signed agreement, API credential, right to store, or right to use their data for AI |

Keep this distinction in product copy and demos. An enabled toggle is not proof
that the source was searched; a search result is not proof that it supports the
answer.

## Indian legal-data strategy

### Initial corporate-law scope

Ship a narrow corpus and task set before broadening to all Indian law:

- **Legislation and rules:** Companies Act, 2013 and notified amendments/rules;
  then Insolvency and Bankruptcy Code and IBBI regulations for insolvency
  matters. Preserve commencement dates and section-level amendment history.
- **Corporate adjudication:** NCLT orders and judgments, NCLAT judgments and
  daily orders, then Supreme Court and High Court decisions that review or
  interpret those matters. Preserve tribunal bench, appeal chain, case number,
  date, operative order, and source links.
- **First tasks:** explain a Companies Act section with exact text; find
  decisions on a defined corporate issue; compare NCLT/NCLAT/Supreme Court
  treatment; summarize a supplied corporate agreement with cited page/clauses;
  and identify issues for lawyer review.
- **Separate high-risk work:** MCA company filings and live tribunal/court
  status require a distinct official-source connector and timestamp. Do not
  infer filing/status from a judgment search, news story, or stale cached record.

Initial authoritative locations include the [Ministry of Corporate Affairs'
Companies Act portal](https://www.mca.gov.in/content/mca/global/en/acts-rules/companies-act.html),
the [NCLT order and judgment search](https://nclt.gov.in/order), the [NCLAT
judgment search](https://nclat.nic.in/display-board/judgement_details), and the
[IBBI legal framework](https://ibbi.gov.in/legal-framework/act). These sites
provide official material/search routes; they do not by themselves grant a
bulk-download or automated reuse right. The NCLT case search may require a
CAPTCHA, so do not bypass it; negotiate an authorized feed or keep a permitted
user-directed workflow.

### Source registry and evidence hierarchy

The source registry should be owned by the Placedon backend and expose, for
each source, a stable ID, jurisdiction, court or publisher, source tier,
coverage dates, entitlement state, fetch method, terms/retention constraints,
last successful retrieval, and an explicit status (`available`, `not connected`,
`license required`, `temporarily unavailable`). The chat source picker should
show only selectable sources; unavailable vendors can appear in a separate
admin setup view.

Prioritize source classes in this order:

1. **Official legislation:** India Code and the e-Gazette, capturing Act/rule,
   section, amendment and effective dates, publication metadata, and the
   official URL. Treat a portal's searchable website as a source; do not assume
   it offers an API or bulk reuse right.
2. **Official judgments and case records:** Supreme Court/eSCR, High Court
   websites and eCourts services. Record court, case number, parties, decision
   date, neutral/reporter citation where available, document hash, and fetch
   time. A status query must be grounded in an official docket/status source;
   news reports are leads, not a live court-status authority.
3. **Licensed legal publishers:** e.g. SCC Online, LexisNexis India, and other
   providers only after written confirmation of India coverage, API scope,
   redistribution, AI/RAG use, citation display, caching, derived embeddings,
   retention/deletion, and audit rights.
4. **Public web/news:** an explicitly consented research channel. Keep it
   visibly separate from held or licensed legal material and label its outputs
   as public research leads.
5. **Potential partners:** Cubictree, Nyayanidhi and Melento are leads for
   discussions, not configured data feeds. Validate source lineage, authority,
   terms, API support and permitted processing before relying on them.

India Code's official site has migrated to `indiancode.gov.in` and exposes
search/browse for legislation. The Supreme Court provides official judgment,
case-status, daily-order and cause-list routes. These are starting points for
source agreements and connector design, not evidence of an unrestricted bulk
API.

### Retrieval, not corpus training by default

Store source documents as versioned retrieval evidence, not as training examples
by default. A rights-cleared corpus can support retrieval-augmented generation
(RAG) and evaluation without copying its text into model weights. Fine-tuning
requires separate rights review, provenance, removal strategy, and a measurable
need. Never train on user/client matter documents unless a separately approved
consent and contract explicitly permit it.

For each source snapshot:

1. Check the source registry's licence/terms and fetch allowlist before access.
2. Save original bytes only when permitted; compute SHA-256 and retain source
   URL, retrieval time, version/date, and parser version.
3. Extract text and structure into immutable source passages; preserve page,
   paragraph, section and judgment-rhetorical-role coordinates when available.
4. Build lexical and vector indexes from the same versioned passage IDs.
5. On a new official amendment/judgment, create a new version and mark prior
   material superseded; never silently rewrite historical evidence.
6. At answer time, filter by user entitlement, jurisdiction, source status,
   court, date/as-of, and matter authorization before ranking.
7. Generate an answer only from retrieved passages and show passage-level
   citations. Check every substantive claim against cited evidence; abstain or
   ask a clarification when coverage is insufficient or sources conflict.

Start the Indian case-law retriever with a measured BM25 baseline. Compare it
against dense and hybrid retrieval on an Indian gold-label benchmark using the
same corpus, passage boundaries, and query set. Add query expansion, fusion, or
reranking only when a held-out evaluation demonstrates better relevant-case
recall/precision without worsening citation support or abstention. The recent
LegalAssist evaluation on IL-PCR reports BM25 ahead of its dense, multi-query,
and general cross-encoder variants; that is evidence against assuming a more
complex stack is automatically better, not a guarantee about Placedon's corpus.
For statutory and contract work, evaluate separate task-specific sets rather
than extrapolating prior-case retrieval results.

The core measurable quality check is claim support, not fluent prose. A source
counts as `searched` only after a successful provider response; as `used` only
when one or more passages were supplied to the model; and as `cited` only when a
passage is attached to an answer claim.

## Data domains, tenancy, and secret handling

Use explicit tenant boundaries. Every matter, conversation, document, draft,
review, run, and audit event carries `tenant_id`; user-owned resources also
carry `owner_user_id`. Enforce tenant and matter membership at the API boundary
and in database row-level security (RLS). Do not use user-provided tenant IDs
as authorization. Add compound indexes beginning with the tenant key to the
highest-volume tenant-scoped queries. Use time-based table partitioning only
after measured growth justifies it; avoid creating one Postgres partition per
customer as the default.

| Data | System of record | Required handling |
|---|---|---|
| Email and identity | Auth provider | Store identity IDs and needed profile fields; verify email; never use email alone as an authorization boundary |
| Password | Auth provider only | Never store plaintext or application-readable password copies; use provider password hashing, reset and session controls |
| Client files and drafts | Tenant-scoped object storage plus metadata DB | Encrypt in transit/at rest; opaque object keys; tenant-scoped signed URLs; version/hash; retention and deletion workflow; malware and file-type checks |
| Legal corpus | Separate source-ingestion store/index | Track source licences and versions; keep public, held and licensed sources distinguishable; enforce entitlement filters before retrieval |
| API credentials | Server secret manager / encrypted integration store | No browser exposure, logs, prompts or source control; scope per provider and rotate; bind user connectors to authenticated user identity |
| Payments | Payment processor | Use hosted checkout/tokenized provider references; do not store PAN/CVV; persist only customer/subscription IDs, status, amount/currency, invoice reference and idempotency key as required |
| Audit trail | Append-only tenant-scoped events | Record actor, action, resource, timestamp, and outcome; avoid copying document bodies or secrets into logs |

India hosting is a product/data-residency decision, not a blanket claim that all
personal data must always remain in India under every law. The Digital Personal
Data Protection Act and 2025 Rules require a current applicability and
commencement review; certain provisions have phased commencement. The system
should nevertheless support an India-region deployment and prevent accidental
cross-region movement of client data by policy. Confirm all subprocessors,
backup regions, model endpoints, email services, observability services, and
support access in the data-flow register before beta.

For this prototype's AWS project, all regional infrastructure must be in
Hyderabad (`ap-south-2`), subject to service availability and user approval.
Do not silently route prompts to another region. Azure AI resources found in
other regions are not acceptable for client text under the current
Hyderabad-only requirement. Use synthetic/sample data for development until an
approved India model route is configured.

## Scalable ingestion and query architecture

```text
Browser / Word add-in
  -> authenticated API (identity, tenant, matter, consent, quotas)
  -> durable job/run record + idempotency key
  -> queue (priority, tenant fairness, bounded retry)
  -> workers: scan -> extract/OCR -> normalize -> segment -> classify -> index
  -> versioned object store + Postgres metadata + lexical/vector retrieval
  -> bounded research workflow -> claim/citation validation -> human review
```

### Large bundles: 20–50 documents and 30,000–40,000 pages

Do not send the whole bundle to a language model in one request. Upload each
file into a quarantine area; validate size, extension, MIME signature, archive
depth, page count and malware status. Create a bundle manifest, stable file IDs,
content hashes and a durable job per file/page-range. Apply tenant quotas and
backpressure before accepting more work. Extract text in bounded chunks, OCR
only pages that need it, retain page-level confidence and mark handwritten or
unreadable material for human review. Normalize and classify sections, then
index page-level passages. Deduplicate by content hash without crossing tenant
access boundaries. A failed page must be retryable independently; do not mark a
whole matter complete when individual files/pages failed.

The first beta should enforce explicit, configurable limits and report queue
state, accepted/processed/failed page counts, and estimated remaining work based
on observed throughput. Avoid promising a fixed 40,000-page SLA before load
testing with representative, rights-cleared samples.

### Query orchestration and bounded agents

Treat the harness as a deterministic workflow engine with optional bounded
specialist steps, not an autonomous agent swarm:

1. Classify the task: statute lookup, case discovery, live case status, public
   web research, document verification, contract review, or drafting.
2. Check identity, tenant/matter access, source entitlements, consent and region.
3. Select only tools allowed for that task; set maximum tool calls, tokens,
   wall-clock deadline, spend budget, concurrency and retry count.
4. Retrieve evidence; return exact source passages and missing coverage.
5. Draft a structured response (short answer, rule/evidence, application or
   comparison, caveats, next action) with citations attached to claims.
6. Validate source existence, passage match, date/jurisdiction and claim support.
7. Persist the run trace and final state; require lawyer approval for outward
   drafts, filing, sending or any consequential action.

Use idempotency keys for user requests and provider operations. Retry only
transient errors with bounded exponential backoff and jitter. Route failed jobs
to a visible retry/dead-letter state. Apply fair scheduling per tenant so one
large matter cannot starve small matters. Concurrency should be set from load
measurements, provider quotas, database pool size and budget; no fixed capacity
number is asserted here.

## Prototype implementation sequence

1. **Source integrity:** source registry and status UI; India Code/eSCR/eCourts
   adapters only after access/terms are verified; no false “available” label.
2. **Safe identity flow:** user-bound sessions, tenant/matter authorization,
   auth-provider password lifecycle, server-side provider secrets.
3. **Document path:** quarantine, extraction/OCR confidence, chunk-level retry,
   page provenance, bundle progress and redaction; synthetic files first.
4. **Research answer:** task classification, licensed/public source separation,
   passage retrieval, claim-citation validation, explicit abstention.
5. **Draft workflow:** jurisdiction-specific templates, source-grounded
   drafting, tracked changes and required lawyer review before export/send.
6. **Scale and cost:** queue fairness, concurrency limits, per-tenant quotas,
   load tests, storage lifecycle policies, model routing and cost accounting.
7. **Beta gate:** security review, data-flow and vendor agreements, recovery
   test, independent legal evaluation set, and a real browser-to-API smoke test
   against the approved India-region deployment.

Each phase ships only when tests cover both its successful path and at least
one failure/permission path. Do not present local simulation, mocked providers,
or open datasets as production readiness.

## Research references and what they inform

These works inform data modeling and evaluation; they do not by themselves
prove that a production algorithm is accurate or patentable.

- [IL-TUR: Benchmark for Indian Legal Text Understanding and Reasoning (ACL
  2024)](https://aclanthology.org/2024.acl-long.618/) — task coverage and
  evaluation design for Indian legal language understanding.
- [LegalSeg: Unlocking the Structure of Indian Legal Judgments Through
  Rhetorical Role Classification (Findings of NAACL 2025)](https://aclanthology.org/2025.findings-naacl.63/)
  — segment judgments into legal rhetorical roles rather than arbitrary token
  windows.
- [LegalAssist: A Temporally Aware Retrieval-Augmented Generation System for
  Searching Indian Court Judgments (2026)](https://www.mdpi.com/2673-4591/143/1/86)
  — an Indian IL-PCR evaluation reports BM25 as its strongest tested retrieval
  baseline; it also describes temporal checks, citation verification, and
  abstention. Reproduce its evaluation before adopting its model thresholds or
  treating its reported results as transferable to Placedon.
- [LegalBench-RAG (ICML)](https://arxiv.org/abs/2408.10343) — evaluate minimal,
  exact legal snippets and character offsets, not just document-level recall.
  Its benchmark documents are not an Indian-law quality benchmark, so use the
  evaluation method and build Placedon's own lawyer-reviewed Indian set.
- [MILDSum: A Novel Benchmark Dataset for Multilingual Summarization of Indian
  Legal Case Judgments (EMNLP 2023)](https://aclanthology.org/2023.emnlp-main.321/)
  — evaluate multilingual summary quality; do not assume benchmark text is
  licensed for training.
- [LeCNet: A Legal Citation Network Benchmark Dataset (JUST-NLP 2025)](https://aclanthology.org/2025.justnlp-main.4/)
  — represent citation relationships and support authority/citation analysis.
- [ILSIC: Corpora for Identifying Indian Legal Statutes from Queries by
  Laypeople (Findings of EACL 2026)](https://aclanthology.org/2026.findings-eacl.354/)
  — evaluate mapping plain-language questions to statutes; verify dataset
  license before use.
- [India Code](https://www.indiacode.gov.in/) and its [search guide](https://www.indiacode.nic.in/indiacode/help/userGuide.pdf)
  — official legislation portal, search and browsing; portal availability does
  not establish a bulk API or reuse license.
- [Supreme Court Reports search](https://scr.sci.gov.in/scrsearch/), [Supreme Court services](https://www.sci.gov.in/)
  and [official information guide](https://www.sci.gov.in/faq-ready-reckoner-tips-for-obtaining-information-relating-to-supreme-court/)
  — official judgments, cause lists, case status, orders and information routes.
- [MCA Companies Act](https://www.mca.gov.in/content/mca/global/en/acts-rules/companies-act.html),
  [NCLT](https://nclt.gov.in/order), [NCLAT](https://nclat.nic.in/display-board/judgement_details),
  and [IBBI legal framework](https://ibbi.gov.in/legal-framework/act) — initial
  corporate-law source targets; access/automation terms still need verification.
- [Digital Personal Data Protection Rules, 2025 (MeitY)](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa?pageTitle=Digital-Personal-Data-Protection-Rules-2025%C3%AF%C2%BF%C2%BC)
  — privacy and phased commencement review for personal data processing.
- [RBI Master Direction on Regulation of Payment Aggregators (RBI)](https://www.rbi.org.in/Scripts/NotificationUser.aspx/upload/notification/docs/Scripts/NotificationUser.aspx?Id=12896)
  and [RBI payment-system data-storage FAQ](https://systemhealth.rbi.org.in/Scripts/FAQDisplay.aspx_Id%3D130%281%29.html)
  — payment-provider boundaries; applicability depends on Placedon's role and
  the exact payment flow and must be confirmed with counsel/provider.
- [AWS RDS regional availability](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.RegionsAndAvailabilityZones.html)
  — confirms RDS is listed in Hyderabad; check each selected service/feature
  separately before deployment.

## Important limitations

This is an engineering plan, not legal advice, a compliance certification, a
data license, a signed partnership, or a patentability opinion. Before any
commercial dataset ingestion, obtain written permissions and have counsel review
the relevant source terms and Indian privacy/payment obligations. Novelty and
patent claims require prior-art search and qualified patent counsel; using
published papers or open-source code does not establish Placedon's ownership of
an invention.
