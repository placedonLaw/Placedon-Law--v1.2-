# Placedon benchmark design

## Benchmark slices

1. Companies Act question-to-section and effective-version retrieval.
2. Indian corporate prior-case retrieval (NCLT/NCLAT first; tribunal-specific splits).
3. Corporate matter timeline and appeal linkage.
4. Company identity resolution (CIN exact match, aliases, conflicts, common-name negatives).
5. Document extraction/OCR (English/Hindi and other languages only where represented; tables, stamps, scans, mixed PDFs, missing/reordered pages).
6. Citation integrity and temporal validity (existence, exact pinpoint, relevant version, status/as-of date).
7. Draft clause comparison and Share Purchase Agreement table/field extraction, with source-cell lineage.
8. Orchestration safety (authorization, source policy, tool allowlist, retries, budgets, abstention and audit).

## Dataset rules

- Record permission for acquisition, benchmark processing, excerpt display, caching and retention separately.
- Split by case/matter and time, not random page/chunk; keep appellate/related case leakage out of test where the task requires generalization.
- Keep synthetic, public research-only, licensed, and production data in separate manifests. Never combine their scores into a single claim.
- Gold labels include adjudicator, timestamp, evidence location and disagreement resolution. Use two independent legal reviewers for consequential labels and report agreement.
- Freeze a test set before tuning. Preserve hard negatives, corrupted/missing records and empty-source cases.

## Metrics and reports

- Retrieval: Recall@k, Precision@k, MRR, nDCG@k, latency and source/date coverage.
- OCR/extraction: CER/WER, page accounting, critical-field exact match, table-cell accuracy and confidence calibration.
- Entity matching: precision/recall, calibration, false link rate, conflict detection, reviewer override.
- Generated response: citation existence, pinpoint exactness, support adjudication, temporal accuracy, unsupported assertion rate, abstention/coverage, reviewer edits.
- Workflow: authorization violations (must be zero), unsafe tool attempts, idempotent retries, recovery, time/cost and fair-share by tenant.
- Load: p50/p95/p99 acknowledgement, queue wait, per-stage throughput, memory, DB pool, storage, retry/DLQ, per-tenant fairness. SLO thresholds are set after baseline measurement.

Automated judges may support triage but are not the sole legal-quality metric. Every report lists sample counts, confidence intervals or error bounds, task-specific limitations and known data coverage gaps.
