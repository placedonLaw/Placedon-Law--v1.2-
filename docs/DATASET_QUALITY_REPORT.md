# Dataset Quality Report

## Pilot Results: Sumitedu/indian-case-laws

**Date:** 2026-12-10 (correction pass 3 — crash-recovery durability: fsync, dir fsync, atomic checkpoint)
**Method:** Direct Parquet acquisition via .part file download with strict size validation + PyArrow metadata validation
**Text kind:** `index_summary` — structured case summary, NOT full judgment text
**Schema:** Unified — supports index-only, full-text-only, and both; at least one required
**Resume:** Shard-identifier-based with per-shard checkpoint; union of manifest + checkpoint shards; Silver JSONL is ground truth for accepted count; truncated JSONL lines skipped safely; Silver writes durable (flush → fsync → dir fsync → atomic checkpoint → dir fsync)
**Dedup:** Source record ID (hard discard) + text hash (discard for full_judgment, flag for index_summary) + CNR normalization (flag as reconciliation candidate, never auto-discard) + similarity counter (placeholder, not operational)
**Full-text dedup:** NOT operational — Sumitedu has no full_text field; counter exists but no logic populates it until full-text sources are ingested

### Acquisition Metrics

| Metric | Value |
|--------|-------|
| Rows processed | 1000 |
| Rows accepted | 1000 |
| Rows duplicate | 0 (within shard 0) |
| Rows validation error | 0 |
| Checksum failures | 0 |
| Processing throughput | 407.4 rows/sec |
| Bronze storage | 2.8 MB (1 shard) |
| Index text volume | 0.41 MB |
| Has full text | 0 / 1000 |
| Has normalized record | 1000 / 1000 |
| Schema columns found | 12 / 12 expected |
| Schema columns missing | 0 |

### Field Completeness (1500 records, shards 0-4)

| Field | Present | Rate |
|-------|---------|------|
| title | 1500 | 100.0% |
| court | 1500 | 100.0% |
| date_decided | 1500 | 100.0% |
| cnr_number | 1500 | 100.0% |
| source_url | 1500 | 100.0% |
| case_number | 1499 | 99.9% |
| judges | 1269 | 84.6% |

### Text Quality

| Metric | Value |
|--------|-------|
| Min text length | 289 chars |
| Max text length | 708 chars |
| Avg text length | 428 chars |
| Unique text hashes | 1500/1500 |

**Critical finding:** `indexable_text` contains structured summaries (~428 chars),
NOT full judgment text. `normalized_record_json` is structured case metadata
(~1.9 KB), also NOT judgment text. Full judgment text exists ONLY in PDFs at
`source_pdf_s3_url`. Every Silver record is marked `text_kind: "index_summary"`.
The pipeline does NOT claim to produce a full-text corpus from this dataset.

### Court Distribution (top 10 of 15)

| Court | Count |
|-------|-------|
| Supreme Court of India | 300 |
| High Court of Uttarakhand | 229 |
| High Court of Punjab and Haryana | 52 |
| Bombay High Court | 47 |
| High Court of Kerala | 46 |
| Calcutta High Court | 44 |
| High Court of Jammu and Kashmir | 42 |
| Patna High Court | 40 |
| High Court of Sikkim | 40 |
| High Court of Manipur | 40 |

### Resume Test (shard-identifier-based)

| Metric | Value |
|--------|-------|
| Initial run | 1000 records from shard 0 |
| Resume run | 500 new records from shards 1-4 |
| Skipped (resume) | shard 0 (by completed_shards manifest, not count) |
| Cross-shard duplicates found | 64 (text hash dedup) |
| Source ID duplicates found | 0 (source_record_id dedup) |
| Total after resume | 1500 unique records |
| completed_shards in manifest | ["0000.parquet","0001.parquet","0002.parquet","0003.parquet","0004.parquet"] |
| .part file cleanup | Verified (atomic rename or delete on failure) |
| Parquet validation | PyArrow metadata + footer validation before Bronze promotion |
| Per-shard checkpoint | Written after each shard; resume reads checkpoint if manifest stale |
| Silver-rebuild | Resume counts accepted from Silver JSONL, not manifest alone |
| Crash durability | flush → fsync → dir fsync on Silver; atomic checkpoint with dir fsync |
| JSONL recovery | Truncated lines quarantined; file rewritten atomically with dir fsync |
| Crash-resume verified | 200 records survived simulated crash, 100 added on resume, 0 lost, 0 duped |

## Quality Problems Found

1. **Text is indexable summary, not full judgment:** The `indexable_text` column
   averages 428 chars — too short for a full court judgment. Full text requires
   either parsing `normalized_record_json` (nested JSON) or downloading the
   source PDF via `source_pdf_s3_url`.

2. **Missing judges (15.4%):** 231 of 1500 records have no coram members.
   This correlates with certain courts/benches.

3. **Cross-shard duplication:** 64 duplicates found across 4 additional shards
   (shards 1-4), suggesting ~4% internal duplication rate. This is handled
   by text hash dedup but indicates the upstream pipeline has some redundancy.

## What This Report Does NOT Measure

- **Model precision or legal accuracy:** No labelled evaluation set was used.
  The completeness metrics above measure field presence, not correctness.
- **OCR quality:** Records come from structured metadata, not OCR. PDF-based
  full text quality is unknown.
- **Temporal coverage:** This sample covers shards 0-4 only. The full dataset
  has 78 shards; temporal distribution across all shards is unmeasured.
- **OverTheLex quality:** The 23 GB OverTheLex dataset was not sampled due to
  2.5 GB shard sizes. Schema inspection confirms `cnr`, `full_text`,
  `court_name`, `decision_date`, `judge` fields are present.

## Cross-Dataset Reconciliation (Sumitedu vs OverTheLex)

### Method
- Compared 1500 Sumitedu CNR numbers against 100 OverTheLex CNR numbers
  (from the first page of the high_courts split)
- Both datasets use standard eCourts CNR format (e.g., `BRHC010015742020`)

### Results

| Metric | Value |
|--------|-------|
| Sumitedu CNRs checked | 1500 |
| OverTheLex CNRs checked | 100 |
| Exact CNR matches | 0 |
| Fuzzy CNR matches | 0 |

### Interpretation

Zero overlap in a 100-vs-1500 sample does not prove the datasets are disjoint.
OverTheLex has 14.6M records across 6 shards (23.1 GB). The 100-row sample
may simply not intersect with our 1500-row Sumitedu sample.

Full reconciliation requires:
1. Extract all CNR numbers from both datasets (column-only Parquet reads)
2. Build set intersection (~200 MB memory for 15M CNRs)
3. For matches: compare text hashes to distinguish exact vs near duplicates
4. For near-duplicates: compare metadata (court, date, title) to build reconciliation links

This is feasible (~30 min on local machine with DuckDB) but requires downloading
all 23.1 GB of OverTheLex data. Deferred to full pipeline phase.

### CNR Format Observations

| Dataset | CNR Example | Format |
|---------|-------------|--------|
| Sumitedu | BRHC010015742020 | Standard eCourts |
| OverTheLex | HCBM020215431999_1_2021-09-01 | eCourts + order suffix |

OverTheLex appends `_<order>_<date>` to CNR numbers. Dedup must normalize
by stripping this suffix before comparison.

## OverTheLex Schema (from API inspection)

| Field | Type | Notes |
|-------|------|-------|
| cnr | string | eCourts CNR + order suffix |
| source | string | "hc" for high courts |
| court_code | string | e.g., "27_1" |
| court_name | string | May be empty |
| bench | string | e.g., "newos" |
| year | int | Filing year |
| full_text | string | Full judgment text (not summary) |
| text_length | int | Character count |
| title | string | Case title with docket number |
| judge | string | Presiding judge name |
| petitioner | string | |
| respondent | string | |
| decision_date | string | |
| disposal_nature | string | |
| disposal_nature_normalized | string | |

**Key difference from Sumitedu:** OverTheLex has `full_text` (actual judgment
text, not a structured summary). This makes it more valuable for retrieval
and NER tasks, but at 23.1 GB it requires careful storage planning.
