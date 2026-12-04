# Indian legal evidence retrieval: first usable slice

## Status

The backend now retrieves attributed legislative evidence for Ask and Deep Research from a versioned local corpus. The retrieval path is deterministic BM25; it does not call an LLM. It can show source passages and official India Code links. It does **not** synthesize a legal answer, search case law, or search the open web. Those capabilities remain disabled unless their own source and Hyderabad model routes are approved.

## Data source and rights record

- **Corpus publisher:** [Open India Law](https://github.com/Vaquill-AI/open-india-law).
- **Selected input:** `in_central_legislation.parquet`, release `v2026.08.1`, downloaded from [the release mirror](https://oss-data-in.vaquill.ai/v2026.08.1/in_central_legislation.parquet).
- **Publisher's license statement:** [dataset card](https://github.com/Vaquill-AI/open-india-law/blob/main/data/DATASET_CARD.md) declares CC BY 4.0. The bundle keeps publisher attribution and a source URL per section in [ATTRIBUTION.md](../../backend/data/indian-corporate-law/ATTRIBUTION.md).
- **Subset:** 2,240 English, central, in-force rows with text, from the Companies Act, 2013; Indian Contract Act, 1872; Insolvency and Bankruptcy Code, 2016; Arbitration and Conciliation Act, 1996; and Securities Contracts (Regulation) Act, 1956.
- **On-disk artifact:** `backend/data/indian-corporate-law/open-india-law-central-corporate-2026.08.1.jsonl.gz` (about 728 KB).
- **Per-record provenance:** upstream Act ID and section chunk ID, title, section number/title, snapshot status, Act year, publisher, exact source URL, and corpus version.

The dataset's in-force flag is publisher snapshot metadata, not live amendment or commencement verification. Each result asks the lawyer to open the official source. The subset is not a substitute for an authenticated current consolidation. The [source notice](../../backend/data/indian-corporate-law/ATTRIBUTION.md) records the publisher's license assertion; it is not an independent legal opinion about every underlying work.

The corpus contains one snapshot and no historical amendment/commencement
timeline. Dated questions about what law applied on a past date are therefore
saved as blocked with `HISTORICAL_LAW_VERSION_NOT_AVAILABLE`; retrieval and
model generation are skipped. Do not describe this as historical-law support.

## Retrieval and answer flow

```text
signed-in user + writable chat
        ↓
server source catalog + source/task rights gate
        ↓
BM25 over the five-Act, versioned corpus
        ↓
deduplicate/rank provisions, retain corpus ID and India Code URL
        ↓
save bounded evidence and trace in the authenticated legal run
        ↓
render passages and “Open official source” links
        ↓
generation gate → BLOCKED until approved ap-south-2 model identity exists
```

The BM25 implementation NFKC-normalizes and lowercases English text, applies a small deterministic plural normalizer, removes a fixed stop-word set, and scores term frequency with `k1=1.2`, `b=0.75`, inverse document frequency `log(1 + (N - df + 0.5)/(df + 0.5))`, and a length normalization based on the corpus average. Exact section-number matches and query terms in an Act title receive small fixed boosts. Ask returns up to six provisions; Deep Research returns up to twelve. The result cap is enforced on the server.

No vectors, embeddings, training, external model, web scraping at request time, or client document are involved in this first slice. The database stores each run in the existing user/chat-scoped `legal_research_runs` table. Only the fixed public-source corpus is globally bundled. The route checks authenticated chat access before service-role operations; no browser caller can supply its own source grant or actor identity.

## Product behavior

- The source picker marks this bundled corpus available and keeps case-law, live docket, and broad public-web connectors disconnected.
- Ask and Deep Research retrieve passages through the Express Placedon Harness. Deep Research retrieves a wider evidence set, not a generated report.
- If evidence exists but no Hyderabad model route is approved, the run saves the passages, displays them with provenance, and states why synthesis did not run.
- If no passage matches, it returns an explicit no-match status. It does not invent a summary.
- A future model may receive only bounded, authorized passages after the regional identity check and citation validation pass. Any generated claim remains a draft for lawyer review.

## Research grounding

1. **[IL-PCSR: Legal Corpus for Prior Case and Statute Retrieval (EMNLP 2025)](https://aclanthology.org/2025.emnlp-main.738/).** Its Indian legal retrieval tasks evaluate statutes and prior cases together. Use the paper to shape future retrieval evaluation and statute/case linkage. Its downloadable benchmark is not bundled into Placedon; verify the exact dataset terms before copying data into a commercial product.
2. **[LegalBench-RAG: A Benchmark for Retrieval-Augmented Generation in the Legal Domain (2024)](https://arxiv.org/abs/2408.10343).** It measures legal retrieval at relevant text-span granularity, supporting provision-level recall and quote/source checks rather than judging only fluent generated answers.
3. **[Open India Law dataset card](https://github.com/Vaquill-AI/open-india-law/blob/main/data/DATASET_CARD.md).** It identifies the legislation source and fields used here, explains coverage, and declares the data compilation's CC BY 4.0 terms. Its own stated coverage excludes district and trial court decisions.

These papers motivate evaluation; they do not establish that Placedon's retriever is accurate. The current tests are a six-query, hand-labeled smoke set over five statutes, not a representative legal benchmark and not a model evaluation. The labels assert only the target Act/section metadata. The observed target-section recall@6 is 6/6 on that tiny set; do not generalize that number to practice queries.

## Next data and evaluation gates

1. Add signed, versioned import jobs and attribution manifests for additional central Acts and MCA/SEBI regulations. Preserve jurisdiction, instrument type, status/date, amendment provenance, and official URL.
2. Obtain a rights-reviewed Indian case-law connector. Do not enable Open Data Registry judgment archives in Hyderabad staging merely because data is downloadable; existing archives are in Mumbai.
3. Create an advocate-reviewed evaluation set with held-out queries and labeled provisions/cases. Report recall@k, MRR/nDCG, exact provision accuracy, citation URL validity, stale-law rate, no-match abstention, p50/p95 latency, and cost per verified task.
4. Compare BM25 with hybrid BM25+dense retrieval, reranking, and citation-aware chunking against identical labels. Keep deterministic filters and source freshness checks authoritative; use a language model only after the Hyderabad route is attested.
5. Track amendments and commencement notifications, re-ingest immutable versions, diff changed sections, and visibly mark superseded snapshots. Do not silently overwrite the existing corpus version.
6. Keep live public-web discovery a separate connector with explicit query consent, host allowlists, rate limits, crawl policy, rights metadata, source capture time, and SSRF protections. This implementation does not scrape sites at request time.

## Verification boundary

Unit/integration tests prove the sample retrieval cases, source-link rendering, user-scoped route authorization, and the no-model block. On 2026-12-04, commit `c640de2` was deployed to the isolated Hyderabad staging API/worker and web app. An authenticated synthetic `.invalid` user created a chat through the same-origin API; Ask saved six passages for Companies Act section 135 and Deep Research saved twelve. Both runs retained source IDs/section metadata and returned zero generated claims with `MODEL_ROUTE_NOT_APPROVED`; no model call occurred. Staging `/login` and the proxied `/api/health` returned HTTP 200. A staging QA login and its authenticated source-catalog/history APIs also returned HTTP 200; the corpus was available while `research_ready` and `answer_generation` stayed false. The visible browser interaction itself and broad public-web search were not exercised. Live generated legal answers remain unavailable until a Hyderabad model deployment passes its exact region/identity verification.
