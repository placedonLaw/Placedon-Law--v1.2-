# Placedon Indian legal sources and Deep Research design

**Reviewed:** 4 December 2026  
**Scope:** India-first corporate law and litigation research, source acquisition, retrieval, and user-visible provenance.

## Product direction from public product material

Harvey describes Deep Research as planning a research strategy, searching multiple internal and external sources, producing a citation-backed report, and allowing the user to intervene or rerun steps. Its help guidance recommends grounding work in vetted sources and documents. Legora describes jurisdiction-organized findings, source authority ranking, primary-law verification, and a visible account of what is and is not covered. These are useful product principles; they do not establish that Placedon has equivalent connectors or retrieval coverage.

Placedon should apply those principles with explicit Indian jurisdiction and source boundaries:

1. Ask remains the default conversation mode. Deep Research is a compact, separate mode for multi-source investigation.
2. The source picker shows selectable sources separately from disconnected ones. Selecting a source must leave a visible source label in the composer and in the submitted question.
3. A source detail view reports its jurisdiction, scope, current connection state, rights state, and whether it was actually queried. A disconnected source is inspectable but never selectable.
4. Research progress is rendered from backend trace events only. Never show planned, retrieved, verified, or generated stages unless the backend reports that stage.
5. Evidence is grouped by source and instrument, with passage-level citations, source version/date, and a link to the publisher. An answer is not complete unless the cited support can be inspected.

## Current implementation evidence

The 102-Act SQLite entry (`in.indian_law`) is marked not connected in the current code; a clean checkout does not include its generated database artifact. The bundled five-Act corporate-law corpus (`in.central_corporate_law`) is available as data, but its catalog state remains `LICENSE_REQUIRED` until commercial use, AI processing, and display have each been approved in the server environment. Its deterministic adapter searches the bundled corpus using BM25 and an exact-section-number boost. It does not search the live web or case-law databases, and it does not perform multi-source agentic research. Evidence-only responses are labelled as such; this route does not create generated legal explanations. Generation remains blocked until the deployment owner verifies and explicitly approves a direct Bedrock model in Hyderabad.

The five-Act corpus rights flags are `PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_COMMERCIAL_USE_APPROVED`, `PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_AI_PROCESSING_APPROVED`, `PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_DISPLAY_APPROVED`, and `PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_CACHE_EVIDENCE_APPROVED`. These are independent operator decisions and must stay false unless supported by current source-specific rights evidence. The model route requires `PLACEDON_LEGAL_MODEL_APPROVED=true`, `PLACEDON_LEGAL_MODEL_PROVIDER=bedrock`, `PLACEDON_LEGAL_MODEL_REGION=ap-south-2`, `PLACEDON_LEGAL_BEDROCK_MODEL=<direct regional model id>`, and a Bedrock runtime region of `ap-south-2`; credentials or a model ID alone do not approve residency. Do not use inference profiles with cross-region or global routing.

## How the research reference informs the implementation

- **BM25 baseline:** retain lexical retrieval and exact statutory identifiers as the current measurable baseline. The audit remediation makes relevance validation require the actual query and rejects absent/weak evidence instead of treating a missing score as a relevance pass. Dense retrieval, hybrid merging, and reranking remain future experiments to compare on the same lawyer-labelled Indian-law set; a more complex retriever is not assumed to be better. See Robertson and Zaragoza, [The Probabilistic Relevance Framework: BM25 and Beyond](https://doi.org/10.1561/1500000019).
- **Evidence before generation:** retrieval, source rights, and model authorization remain separate gates; the model route is not inferred from available credentials. This follows the retrieval-plus-generation separation in Lewis et al., [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://papers.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html).
- **Citations are not proof of support:** the current exact-quote check verifies citation integrity only. It does not establish that the quote entails the claim. ALCE evaluates citation quality separately from answer correctness and fluency; FActScore motivates evaluating atomic claims. Neither score substitutes for Indian-law review. See [ALCE](https://aclanthology.org/2023.emnlp-main.398/) and [FActScore](https://aclanthology.org/2023.emnlp-main.741/).
- **Temporal limits:** the bundled statutory snapshot lacks a complete amendment/commencement timeline. A source version and URL make the evidence traceable, but do not establish what law was in force on a historical date; such requests continue to abstain until effective-date evidence exists.

These papers guide implementation and evaluation design. No accuracy or legal-correctness claim is made from the papers or from automated checks alone.

The work in this branch makes selected sources visible in the composer and user turn, adds a details view for disconnected sources, and reduces the size of the Deep Research mode control. These changes improve clarity; they do not add a data source or claim broader search coverage.

## Indian data and code candidates

| Candidate | What it can support | Access / licence evidence | Placedon decision |
| --- | --- | --- | --- |
| Bundled Open India Law central corporate legislation slice | Current deterministic held-law retrieval over five Acts and 2,240 sections | Existing repository attribution records CC BY 4.0 for this slice | Continue using only the bundled, attributed snapshot. Show corpus version and official source link. |
| OpenNyAI InJudgements dataset | Judgment structure, retrieval experiments, and legal NLP evaluation | Hugging Face marks it Apache-2.0 but gated; access requires accepting dataset-owner conditions and sharing contact details. The judgment sources still need separate provenance and commercial-use review. | Do not ingest until a named maintainer accepts the gate and reviews underlying-source rights. OpenNyAI NER/structuring code is a candidate for a sandboxed technical evaluation, not proof that its corpora are cleared. |
| IL-PCSR | Indian prior-case and statute retrieval benchmark | Dataset card says CC BY-NC-SA 4.0, gated, non-commercial research only, and no redistribution | Exclude from commercial training, product retrieval, and customer-facing corpus. Consider only for a separately isolated non-commercial research study after access is accepted. |
| IL-TUR | Multilingual Indian legal-text understanding benchmark | ACL paper spans English, Hindi, and nine Indian languages; its dataset listing uses a non-commercial share-alike license | Do not add to commercial product training or serving. Use the paper's task taxonomy to design a Placedon-owned evaluation set. |
| IndicLegalQA (Mendeley Data) | Candidate QA/retrieval evaluation: 10,000 pairs based on 1,256 Supreme Court judgments | Dataset version 2 is marked CC BY 4.0; its judgment provenance and annotation quality still require a sample audit before use | Candidate offline benchmark only after validating upstream document rights, labels, citation fields, and train/test contamination. Do not use as production content. |
| India Code / official court portals | Authoritative links and potential future primary-source adapters | Public availability does not by itself establish bulk collection, model-processing, display, caching, or commercial reuse rights for every record | Link users to official records today. Add a live connector only after an approved access method, terms, rate limits, and permitted processing are recorded. |

The dataset cards and papers are discovery leads, not a blanket authorization to scrape or train. Treat legislation, judgments, publisher annotations, personal information, and vendor metadata as distinct rights-bearing inputs. Do not copy data from commercial databases or bypass access controls.

## Proposed single-backend research pipeline

All stages are internal services in the Placedon Express legal-research module. Source connectors implement a common interface, but each one has server-owned credentials, source-specific permissions, rate limits, geography, freshness, and audit metadata. The user can request source IDs; the server resolves them against organization/matter grants and the source registry before retrieval.

```text
Question + explicit source selections
  -> identity / organization / matter authorization
  -> jurisdiction and task classification (ask, statute, precedent, docket)
  -> rights + residency + consent preflight
  -> query plan and bounded sub-questions
  -> parallel eligible source adapters
  -> normalization, deduplication, and authority/date metadata
  -> lexical retrieval + approved semantic retrieval
  -> rank fusion, authority ordering, and evidence thresholds
  -> citation-span validation
  -> approved Hyderabad generation route, only after evidence passes
  -> claim-to-passage verification and lawyer-review gate
  -> persisted answer, source manifest, trace, and audit event
```

### Retrieval algorithm to evaluate

1. Keep deterministic exact statute/citation matching and BM25 as the baseline. The existing 2,240-section corpus is small enough for exhaustive lexical scoring, but larger case-law corpora need prebuilt indexes rather than per-query tokenization of every record.
2. For an explicitly selected Deep Research task, decompose the question into a bounded set of sub-questions (for example: governing statute, amendments/effective date, controlling decisions, and contrary authority). Store the plan and limits. If generation is unavailable, do not pretend decomposition or web search happened.
3. Search only authorized sources. Combine lexical and semantic rankings with Reciprocal Rank Fusion (RRF); semantic search and reranking run only on data approved for the actual model geography. Apply jurisdiction, court level, date, treatment status, source version, and matter ACL filters before results are exposed.
4. Deduplicate by canonical record/citation and keep multiple versions as history. Prefer official primary material over secondary commentary, but do not infer that a newer document overrules an older one without explicit authority metadata.
5. Return evidence only when minimum source and passage thresholds pass. Verify every answer citation against a retrieved span. If a key sub-question has no evidence or the approved model is unavailable, return the retrieval and blocked stage clearly; do not fabricate a completion.

This is a proposed algorithm, not an evaluated performance claim. RAG's core evidence-grounding idea is established in the NeurIPS 2020 paper; IL-PCSR demonstrates that Indian precedent and statute retrieval are coupled tasks. Its data licence still prohibits commercial use, so borrow the task formulation, not its rows. Any proposed method must beat BM25 on a legally cleared, held-out India-first benchmark before rollout.

## Source acquisition and status contract

Each registry record should include:

- stable source ID, jurisdiction, primary/secondary classification, courts/Acts covered, and source-language coverage;
- publisher and canonical record URL, collection method, source version, effective date, and last successful refresh;
- explicit rights for commercial use, AI processing, display, caching, training, and redistribution;
- allowed processing region, access method, rate limits, source health, and responsible maintainer;
- corpus checksums, deduplication keys, parser/version, quality checks, and takedown/correction process.

The UI state must derive from that registry: `Available`, `Needs authorization`, `Not connected`, `Temporarily unavailable`, or `Not permitted`. “Available” means the backend can query the source for this task under current rights and access grants; listing a source alone never means it was searched.

## Evaluation and release gates

Use a Placedon-owned, lawyer-reviewed corporate-law and litigation benchmark with synthetic fact patterns and licensed authorities. Keep separate splits by matter/topic and time so duplicate judgments or near-duplicate questions cannot leak across train/test. Measure:

- retrieval: Recall@5/10, MRR, nDCG, exact-section accuracy, and recall by court/source/jurisdiction;
- source quality: primary-source rate, effective-date correctness, freshness lag, deduplication rate, and broken-link rate;
- answer grounding: citation precision/recall, claim support rate, unsupported-claim rate, and abstention precision;
- operations: p50/p95 latency, per-success cost, error/timeout rates, and queue depth under concurrent synthetic workloads;
- review: lawyer acceptance/rejection, correction reasons, and whether flagged contrary authority was surfaced.

Gate order: (A) obtain source and data permissions; (B) connector contract and audit; (C) deterministic retrieval benchmark; (D) approved Hyderabad model route; (E) citation/abstention evaluation; (F) lawyer-reviewed staging pilot. Never use synthetic results as proof of legal accuracy.

## Research references

- Harvey, [Introducing Harvey's New Reasoning Capabilities](https://www.harvey.ai/blog/introducing-harvey-deep-research), [Integrating Deep Research into Harvey](https://www.harvey.ai/blog/integrating-deep-research-into-harvey), and [Getting Started with Harvey](https://help.harvey.ai/articles/getting-started-with-harvey).
- Legora, [Legal Research](https://legora.com/product/legal-research) and [Workflows](https://legora.com/product/workflows).
- Lewis et al., [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://papers.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html), NeurIPS 2020.
- Joshi et al., [IL-TUR: Benchmark for Indian Legal Text Understanding and Reasoning](https://aclanthology.org/2024.acl-long.618/), ACL 2024.
- [IL-PCSR: Legal Corpus for Prior Case and Statute Retrieval](https://aclanthology.org/2025.emnlp-main.738/), EMNLP 2025; [dataset card and licence](https://huggingface.co/datasets/Exploration-Lab/IL-PCSR).
- [OpenNyAI Indian judgment datasets](https://huggingface.co/opennyaiorg/datasets) and [OpenNyAI documentation](https://opennyai.readthedocs.io/en/latest/index.html).
- [IndicLegalQA dataset card](https://data.mendeley.com/datasets/gf8n8cnmvc/2), Mendeley Data v2.
- India Code, [Copyright Act, 1957](https://www.indiacode.nic.in/indiacode/handle/123456789/1367?view_type=browse); IP India, [Copyright Policy](https://ipindia.gov.in/copyright-policy).
