# Dataset Storage Strategy

## Three-Layer Architecture

### BRONZE — Raw Acquisition
Original downloaded files preserved exactly as received.

**Contents:**
- Raw Parquet shards from HuggingFace
- SHA-256 checksum files for each shard
- Download metadata (timestamps, source URLs, file sizes)

**Rules:**
- Never modify or overwrite source files
- Checksum verification on every read
- One directory per dataset per revision

**Location:** `{data_root}/bronze/{dataset_slug}/`

**Query pattern:** Direct PyArrow reads for schema inspection; DuckDB for
large-scale queries across shards without loading into memory.

```sql
-- DuckDB: query across all bronze shards without full load
SELECT cnr_number, court_name, decision_date
FROM read_parquet('bronze/sumitedu/*.parquet')
WHERE court_name = 'Supreme Court of India'
LIMIT 100;
```

### SILVER — Normalized Documents
Schema-mapped, deduplicated, validated records in PlacedOn's LegalDocument format.

**Contents:**
- JSONL files: one record per line, one file per dataset
- Dedup groups: mapping of text_hash → source records
- Validation error log
- Ingestion manifest with run metadata

**Rules:**
- Every record traceable to its bronze source (source_record_id)
- Text hash (SHA-256) computed on ingestion, immutable
- Duplicate records linked, not merged
- Third-party labels preserved in separate annotation files, never merged into document records

**Location:** `{data_root}/silver/{dataset_slug}/`

**Files:**
- `documents.jsonl` — normalized LegalDocument records
- `manifest.json` — ingestion run metadata, counts, errors
- `dedup_groups.jsonl` — (future) cross-dataset text hash matches
- `validation_errors.jsonl` — (future) records that failed normalization

**Query pattern:** Line-by-line JSONL streaming for small operations;
convert to Parquet via PyArrow for analytical queries.

```python
# Stream silver records without loading all into memory
import json
with open("silver/sumitedu/documents.jsonl") as f:
    for line in f:
        doc = json.loads(line)
        if doc["court"] == "Supreme Court of India":
            process(doc)
```

### GOLD — Verified & Curated
Independently evaluated records for production retrieval and evaluation.

**Contents:**
- Verified labels (human-reviewed NER, rhetorical roles)
- Curated retrieval corpus with evaluation benchmarks
- Reconciliation links between datasets
- Confidence scores from quality evaluation

**Rules:**
- Only silver records that pass independent quality checks enter gold
- Every gold label carries reviewer ID and review date
- Evaluation benchmarks (precision, recall, F1) stored alongside data
- Never auto-promoted from silver — requires explicit verification step

**Location:** `{data_root}/gold/{dataset_slug}/`

**Status:** Not yet populated. Requires labelled evaluation set and reviewer workflow.

## Memory-Efficient Query Strategies

### For millions of records (OverTheLex: 14.6M, 23 GB Parquet)

1. **DuckDB** — Query Parquet files directly without loading into memory.
   DuckDB reads column ranges from Parquet using HTTP range requests or
   local file access. Memory usage proportional to result set, not source size.

2. **PyArrow dataset API** — `pyarrow.dataset.dataset()` provides lazy
   columnar access across multiple Parquet files with predicate pushdown.

3. **Incremental processing** — Process one shard at a time. The ingestion
   pilot demonstrates this: each shard is read, normalized, and written to
   silver before the next shard is loaded.

### For cross-dataset dedup

CNR-based dedup between Sumitedu (10.4 GB, 78 shards) and OverTheLex
(23.1 GB, 6 shards) requires:

1. Extract CNR columns from all shards (column projection, not full row read)
2. Build hash sets of CNR numbers per dataset
3. Compute intersection

Estimated memory: ~200 MB for 15M CNR strings at ~14 bytes each.
Estimated time: ~30 min to scan all Parquet shards (I/O bound).

## Production Storage Considerations

The pilot stores data on local filesystem. Production deployment options:

1. **Object storage (S3/Azure Blob)** — Bronze layer. Parquet files served
   directly to DuckDB via `httpfs` extension.

2. **PostgreSQL** — Silver layer. Normalized records with `tsvector` for
   BM25 search. CNR and text_hash indexed for dedup.

3. **pgvector** — Gold layer (Phase 2). Dense embeddings for hybrid search
   alongside BM25.

The ingestion worker writes to local disk first, then bulk-copies to
PostgreSQL. This keeps the acquisition step independent of the database.
