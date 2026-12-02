# Placedon research-to-implementation register

**Status:** initial evidence register; no paper-derived model or dataset has been adopted into production.
**Updated:** 30 November 2026
**Product boundary:** one Placedon application, backend, identity plane, tenant/matter model, durable store, job system, audit trail, and conversation UI. Internal modules and same-codebase workers are allowed; a second Bumblebee/Mike product backend or remote API bridge is not the target.

## Decisions from the supplied directives

The four supplied documents consistently recommend retrieval-first legal intelligence, versioned source evidence, reproducible evaluation, controlled OCR/extraction, conservative entity linking, human legal review, and incremental development. The master directive is useful as a research agenda, but its long list of agents and algorithms must be treated as hypotheses, not a production specification. The evidence supports these immediate refinements:

1. **Do not train a foundation/orchestration model on a bulk legal corpus first.** First make source permissions, retrieval, traceability, evaluation, and the deterministic workflow reliable. Fine-tune only after a rights-cleared, reviewed dataset and a measured gap exist.
2. **Use BM25 as the legal retrieval baseline.** Evaluate dense and hybrid approaches against a held-out Indian legal set; do not assume embeddings, query expansion, or generic reranking improve results.
3. **Treat citation matching, semantic support, legal validity, and lawyer approval as different checks.** Exact quote presence is not proof that the cited authority supports the proposition.
4. **No data source is approved merely because it is public or appears on Hugging Face.** Record acquisition, commercial use, model processing, display, caching, attribution, refresh, and deletion rights separately for every source.
5. **Keep legal agent work bounded and code-enforced.** An LLM may propose a task/plan; application code owns authorization, source selection, budgets, tool schemas, status transitions, retries, evidence validation, and approval gates.
6. **Large matters are resumable background pipelines.** Never put 30,000–40,000 pages into one request or one model context. Persist page coverage and stage outcomes; incomplete means incomplete.

## Research-to-code table

| Method / evidence | Relevant result and limitation | Placedon use and code boundary | Required evaluation / adoption gate |
|---|---|---|---|
| **IL-TUR**, Joshi et al., ACL 2024. [Paper](https://aclanthology.org/2024.acl-long.618/) · [PDF](https://aclanthology.org/2024.acl-long.618.pdf) | Eight Indian legal NLP tasks spanning NER, rhetorical roles, statute identification, prior-case retrieval, summarization, translation and prediction; English/Hindi and multilingual tasks. It is an evaluation taxonomy, not proof of production performance. Dataset terms are task-specific; the associated benchmark is not blanket commercial training permission. | `research/evals/indian-legal/`; define NCLT/NCLAT corporate-law subsets and separate task metrics. No model or benchmark dependency adopted yet. | Reproduce only permitted splits; add a rights-cleared, lawyer-reviewed corporate-litigation test set. Report task-level metrics and failure examples; no generalization claim from IL-TUR alone.
| **LegalAssist**, Kanumuri et al., *Engineering Proceedings* 2026. [Article / DOI](https://doi.org/10.3390/engproc2026143086) | Its IL-PCR experiment (234 queries, 1,727 candidates) reports BM25 strongest among tested retrieval configurations; tested generic dense and reranker additions did not consistently help. The generation study is only 50 queries; the proposed reliability score/0.45 threshold is explicitly uncalibrated and its statutory mapping is curated/incomplete. | Start with existing Placedon corpus search if verified; otherwise implement BM25 in the native legal-research module. Add dense/hybrid/RRF/reranking behind interfaces only as experiments. | Reproduce BM25 first; compare nDCG@k, Recall@k, MRR and latency per legal task; evaluate on temporally held-out corporate matters. Do not copy its threshold or call its NLI check proof.
| **RAG**, Lewis et al., 2020. [Paper](https://arxiv.org/abs/2005.11401) | Combines parametric generation with a non-parametric retrieved index; retrieval offers updateable evidence but does not itself ensure source permission, retrieval completeness, or legal correctness. | Keep statutes/judgments as versioned evidence records; generation only after source, identity, matter, region and retrieval gates. Native Placedon modules, not an external Bumblebee API. | Exact source/version/page lineage; answer-level support review; abstention and missing-evidence tests; compare generation to extractive baseline.
| **ARES**, Saad-Falcon et al., NAACL 2024. [Paper](https://aclanthology.org/2024.naacl-long.20/) | Evaluates context relevance, answer faithfulness, and answer relevance with lightweight judges and prediction-powered inference; judges still need a domain-specific human-labelled calibration set. | Use these as evaluation dimensions in `research/evals/`; automated judge is a triage/evaluation aid, never final legal sign-off. | Lawyer-labelled calibration sample, inter-reviewer agreement, confidence intervals, domain-shift tests; separately report automated and human scores.
| **ReAct**, Yao et al., ICLR 2023. [Paper](https://arxiv.org/abs/2210.03629) | Interleaves reasoning and actions, demonstrated on bounded benchmarks with simple tools. It does not establish that unconstrained multi-agent autonomy is reliable for legal work. | Adopt only the high-level tool-use pattern inside a deterministic state machine. Typed DAG/state, server-enforced allowlist, capability checks, bounded attempts/time/cost, trace, explicit human approval. | Compare deterministic workflow vs model-assisted routing; task completion, unsupported tool calls, cost, latency, safe abstentions and recovery rate. Never let agents grant access or directly publish legal output.
| **MinHash / LSH**, Broder 1997. [DOI](https://doi.org/10.1109/SEQUEN.1997.666900) | Approximate resemblance supports scalable candidate generation but can produce false positives and says nothing about legal identity. | SHA-256 exact duplicate key first; MinHash/LSH only create near-duplicate candidates in document quality service. Preserve originals and separate orders. | Precision/recall by document class; false-merge rate must be zero in reviewed consequential cases; threshold calibrated per corpus.
| **Ditto**, Li et al. [Paper](https://arxiv.org/abs/2004.00584) | Transformer-based entity matching can use structured serialization and domain knowledge, but needs labelled examples and careful thresholding; not a safe replacement for identifiers. | Deterministic CIN/case identifiers first; probabilistic match suggestion second; conflicted/ambiguous matches go to human review. Avoid copying implementation before license/dependency review. | Pairwise precision/recall, calibration and subgroup error; conservative auto-link only after high precision is demonstrated on Placedon labels.
| **PaddleOCR / PP-OCR**. [Official repository](https://github.com/PaddlePaddle/PaddleOCR) · [technical reports](https://github.com/PaddlePaddle/PaddleOCR/tree/main/docs/papers) | Strong candidate OCR toolkit; benchmark results on general datasets do not prove accuracy on scans, stamps, tables, handwriting, or Indian tribunal-specific layouts. | Extract embedded PDF text first; OCR only scanned/poor pages. Keep page-level output, language, engine/model version, bounding boxes and confidence. Verify exact artifact/model license before packaging. | CER/WER by language/source, page coverage, critical-field exact match, table structure, missing-page detection, handwriting separately marked experimental; human review when thresholds fail.
| **LayoutLMv3**. [Paper](https://arxiv.org/abs/2204.08387) · [Microsoft UniLM repo](https://github.com/microsoft/unilm) · [HF model card](https://huggingface.co/microsoft/layoutlmv3-base) | Useful document-layout research; the current `microsoft/layoutlmv3-base` artifact card identifies CC BY-NC-SA 4.0. General benchmark accuracy is not Indian-law validation. | Non-commercial research comparator only under the current card; do not ship in commercial production without separately licensed weights or counsel-approved permission. | Same page- and field-level tests as OCR baseline; include CPU/GPU cost, model memory and failure modes.
| **Donut**. [Paper](https://arxiv.org/abs/2111.15664) · [official repo](https://github.com/clovaai/donut) | OCR-free document understanding may reduce a separate OCR step for some forms; does not guarantee faithful legal extraction and requires exact model/license checks. | Experimental comparator for structured document types, not current production choice. | Field exact-match, omission/hallucination, table geometry, language coverage and legal reviewer adjudication; never replace original evidence.
| **SQS delivery semantics** (official AWS documentation). [Visibility and DLQ](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html) | Standard queues are at-least-once; duplicate delivery is possible. Visibility timeout, heartbeat, DLQ and retry limits must be explicit. | Queue/worker may be a deployment role of the same Placedon codebase using the same schema. Idempotency key: tenant + document hash/version + pipeline version + stage + page range. Use transactional outbox if database commit and enqueue must be atomic. | Crash after each stage, duplicate delivery, visibility timeout, poison-file DLQ, operator retry, no double output, complete page accounting, tenant fairness.

## Indian legal data: permissions and source order

### Initial candidate set

1. **India Code** for legislation and versioned sections. Validate the particular content, effective dates, amendment history, attribution and reuse terms before ingestion.
2. **Official tribunal/court sources** (initially NCLT/NCLAT and Supreme Court/High Courts only where source policies permit the planned acquisition and use); capture source URL, court/tribunal, docket/case number, order date, version/hash, collection time and attribution.
3. **IBBI and MCA** official publications/data, each with separate connector review and terms/permissions record.
4. **Open India Law / Hugging Face** as an audit/evaluation candidate, not an automatic production corpus. Dataset card currently identifies a CC BY compilation and Apache-2.0 scraper code but also describes source-specific conditions/unknown terms, a point-in-time snapshot and stale-data risk. Review the exact snapshot and every upstream source before any commercial use, cache, display or model processing.
5. **Licensed databases** (e.g. SCC Online, LexisNexis, Manupatra) only after an executed agreement explicitly allows the intended indexing, AI processing, display, caching and retention. A user subscription is not assumed to authorize service-wide ingestion.

The eCourts High Court portal's copyright policy requires prominent source acknowledgement and excludes third-party copyrighted material; its terms must be reviewed before automated acquisition. Public visibility is not a blanket commercial scraping/training grant. Do not bypass CAPTCHA, authentication, rate limits or anti-bot controls. For every connector maintain `permission_status`, `permitted_operations`, `attribution`, `retention`, `refresh`, `robots/technical restrictions`, `source owner`, `reviewer`, and review date. Unknown means blocked.

## User, payment and secret data

- **Identity/password:** keep credentials with the existing authentication provider. Placedon should not store plaintext or reversibly encrypted passwords. Review its provider configuration, MFA/recovery, session expiry/revocation and tenant mapping. If Placedon ever owns password verification, use a reviewed password-hashing scheme (e.g. Argon2id with unique salts) rather than generic fast hashes.
- **Personal/work-product data:** keep user profile, tenant, matter, documents, drafts, questions and audit records in canonical tenant-scoped tables/object paths. Resolve tenant/matter from the authenticated server session. Encrypt transport and stored data; apply least privilege, key rotation, tested deletion/export and retention schedules, and prevent document text, tokens, or secrets from entering logs and model traces.
- **Payment:** delegate card entry and payment processing to a compliant payment provider. Store provider customer/subscription/transaction references and necessary billing status only; do not store PAN/CVV in Placedon. Minimize billing PII and apply separate retention/access controls.
- **API/vendor secrets:** keep in deployment secret manager, never source code, browser bundles, prompt context, analytics, or test fixtures. Rotate and audit access. A user's secret should not become a shared service credential.
- **Compliance evidence:** use [OWASP ASVS 5.0](https://asvs.owasp.org/) as a testable security-control checklist and [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html) guidance. Review the [Digital Personal Data Protection Act, 2023](https://www.indiacode.nic.in/bitstream/123456789/22037/1/a2023-22.pdf) and [DPDP Rules, 2025 Gazette](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf) with qualified counsel; the Gazette specifies staggered commencement, so implementation obligations must be checked provision-by-provision and against current notifications. This register does not establish legal compliance or ISO certification.

## Retrieval and answer pipeline (target)

```text
authenticated principal + authorized org/matter
  -> classify task (code-validated enum)
  -> resolve only entitled, approved, available source IDs
  -> retrieve versioned passages (BM25 baseline; optional measured hybrid)
  -> validate source scope, date/version, page/paragraph and quote integrity
  -> draft typed claims, each linked to one or more evidence IDs
  -> independent support/temporal/citation checks
  -> VERIFIED / PARTIAL / NEEDS_LAWYER / ABSTAINED / BLOCKED / FAILED
  -> persist one idempotent run and render provenance in the same chat
```

Exact quote presence is only citation integrity. Semantic support, precedential status, temporal statute validity, and legal approval remain separate. Public web search is an optional, explicitly consented discovery mode, not held law, and its leads must not be presented as verified legal authority. No source/model call should occur when preflight blocks.

## Corpus ingestion and 40,000-page work model

Use a resumable job graph in the Placedon backend and its same-codebase worker pool; do not send an entire matter to a model. Recommended per-document pipeline:

```text
authorize -> upload/immutable original -> size/type/malware validation
-> embedded text extraction -> page quality check -> selective OCR
-> page coverage + metadata extraction -> normalization
-> duplicate candidates -> entity/case links -> human exception review
-> index by tenant/source/version -> ready-for-research
```

For an illustrative 40,000-page packet, 50-page chunks would create 800 work units. This is arithmetic for a test fixture, not a throughput promise or a final chunk size; tune chunk boundaries based on document layout, memory, OCR quality and retry cost. Persist per-page state and lineage; state transitions should distinguish `QUEUED`, `RUNNING`, `RETRYING`, `NEEDS_REVIEW`, `READY`, `FAILED`, `CANCELLED`. Do not mark a matter ready unless all required pages are accounted for or explicitly excluded with reason. Document contents are untrusted input: strip active content, isolate conversion, constrain decompression, and treat prompt-injection text as data, never instructions.

### Simulation matrix

Run local deterministic metadata/fixture simulation first, then a staging test with only synthetic or approved documents and approved model routes.

| Dimension | Scenarios |
|---|---|
| Users/tenants | 1, 10, 100 synthetic users; unequal tenant volumes; one noisy tenant; role changes mid-run |
| Work | 1/20/50 files; 30k–40k page matter; many small matters; concurrent chat, document review and table extraction |
| Files | text PDFs, scanned PDFs, mixed languages, rotated/missing pages, corrupt/password-protected, oversized, duplicate/revised orders, table-heavy agreements |
| Failures | worker dies mid-page range; duplicate queue delivery; database/enqueue split failure; OCR/model timeout; rate limit; quota exhaustion; storage interruption; operator retry |
| Security | tenant/matter ID spoof, unauthorized object URL, cross-tenant cache collision, malicious PDF, embedded prompt injection, log/trace PII leakage, reviewer identity spoof |
| Collaboration | simultaneous edits, stale versions, optimistic-lock conflict, approval by unauthorized actor, unresolved comments |

Report p50/p95/p99 upload acknowledgement, queue wait and stage latency; pages/minute by file/language class; CPU/RAM; DB pool; storage bytes; retry/DLQ rate; cost/page where provider billing is measurable; tenant fairness; extraction quality; page coverage; citation and reviewer correction rates. These simulations do not establish cloud capacity or legal quality. Set SLO numbers after a measured baseline and target use case.

## Agent harness contract

Runtime legal agents are capabilities inside one product, not separate products or principals. Use one orchestrator with bounded substeps and isolated tools:

1. **Planner/router:** emits a typed task plan; no direct external side effects.
2. **Source/data worker:** reads only server-authorized source IDs and returns evidence IDs/metadata.
3. **Document worker:** processes authorized documents/page ranges only; writes versioned extraction artifacts.
4. **Analyst/drafter:** creates typed claims and citations from supplied evidence only.
5. **Independent verifier:** checks schema, citation existence, page lineage, temporal metadata and support signals; cannot rewrite evidence.
6. **Human legal reviewer:** required for configured consequential, conflicting or low-evidence outcomes and final approval.

Every step gets `task_id`, tenant/matter scope, allowed tools, input/output schema, deadline, token/cost budget, max attempts, idempotency key and audit record. The server enforces all of them. A failed gate quarantines the output with a reason and retry/review path; do not “punish” agents or reward fluent guesses. Optimize acceptance on evidence correctness, safe abstention, authorized behavior, cost and latency—not answer volume.

## Research reproduction record requirements

For every experiment record: paper/version, exact method/formula, reference code commit and license, model artifact/revision/license, dataset snapshot and permission, split and leakage controls, labels/reviewer protocol, code revision, config, seed, hardware, runtime, metrics with confidence intervals, error analysis, negative results and adoption decision. Do not copy data or model weights until rights review is complete.

## Current code checkpoint (30 November 2026)

The isolated checkout is `work/mike-placedon-integration`, branch `codex/placedon-integration`, HEAD `eeebb00`. It already has significant uncommitted changes; preserve them. The native `/legal-research` route is mounted in the existing Express API and its run store scopes runs to signed-in user/chat with idempotency and a lease. The current source catalog is unavailable/rights-unknown, the route passes no authorized sources or matter context, the model route is unapproved, and retrieval/generation adapters are absent. Therefore it can persist a blocked state but cannot answer. This is a verified capability boundary, not an issue that can be fixed by changing UI copy or bypassing the 401.

**Next acceptance gate:** establish a single-backend identity/org/matter/source-grant preflight; approve one rights-cleared Indian Companies Act source package and a model route in the user's Hyderabad-only policy; then implement one native BM25 retrieval vertical slice with versioned exact passages, persisted evidence, safe abstention and browser-to-backend integration coverage. No legal answer is ready until that slice passes end to end.
