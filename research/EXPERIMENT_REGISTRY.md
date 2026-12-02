# Placedon experiment registry

**Rule:** add an experiment before running it; preserve failed and negative results. No external model/data/provider calls unless separately approved and recorded.

| ID | Question | Dataset and permission | Baseline / comparison | Metrics | State |
|---|---|---|---|---|---|
| EXP-001 | Does legal BM25 retrieve the right Companies Act/tribunal passages? | Rights-cleared, versioned corpus and lawyer-labelled queries required; not ready. | BM25 lexical baseline. | Recall@5/10, nDCG@10, MRR, latency, source/date slices. | Blocked: source corpus and labels not connected. |
| EXP-002 | Does multilingual dense retrieval improve legal retrieval over BM25? | Same rights-cleared corpus; query language and translation permission recorded. | BM25 vs exact BGE-M3 artifact vs BM25+dense/RRF. | Same metrics plus per-language quality/cost. | Not run. |
| EXP-003 | Does OCR make tribunal documents reviewable at page/field level? | Synthetic fixtures first; then approved representative scans. | Embedded PDF extraction; PaddleOCR candidate; optional document-understanding models. | CER/WER, page coverage, critical field exact match, missing/reordered page rate, runtime. | Not run. |
| EXP-004 | Does entity resolution link corporate records safely? | Human-labelled CIN/company/case record pairs with rights and leakage rules. | Deterministic identifiers, rules/fuzzy candidates, calibrated model suggestion. | Precision/recall, Brier/ECE, false-link count, reviewer correction. | Not run. |
| EXP-005 | Can the pipeline resume a 40k-page batch without loss or duplication? | Synthetic metadata and generated test PDFs; no customer data. | Small worker concurrency baseline vs tuned chunks. | Page accounting, throughput, p95 stage/queue latency, retries, memory, fairness. | Existing metadata simulation is not a real app load test; repeat after worker gate. |
| EXP-006 | Are answers faithful and citations pinpoint to law in force at date? | Lawyer-labelled and rights-cleared queries, source versions and gold passages. | Extractive evidence answer; model generation after approved route. | citation existence/pinpoint/support, temporal error, abstention coverage, reviewer agreement. | Blocked: no approved source/model path. |
| EXP-007 | Does bounded agent routing improve over deterministic workflow? | Synthetic workflow fixtures, then vetted held-out tasks. | Deterministic task state machine vs model-assisted classification/routing. | completion, unsafe tool attempt, unsupported claim, retries, latency, cost. | Not run. |

Each experiment record must add timestamp, code commit, data manifest/hash/license, split, model revision/license, config, random seed, hardware, command, logs/artifact location, metrics/intervals, failures, and decision.
