# Dataset Integration Architecture

## Overview

PlacedOn's legal intelligence pipeline ingests open-source Indian legal datasets,
normalizes them into a unified schema, and exposes search, NER, and classification
through the existing backend module system.

```
HuggingFace Datasets API
        │
        ▼
  ┌─────────────┐     ┌──────────────┐     ┌───────────────┐
  │  Dataset     │────▶│  Unified     │────▶│  Search /     │
  │  Adapters    │     │  Schema      │     │  NER / Class  │
  └─────────────┘     └──────────────┘     └───────────────┘
        │                     │                     │
   HF streaming          Postgres              REST API
   + checksum            + provenance          /v1/datasets/*
```

## Module: `backend/src/modules/legal-datasets/`

### Files

| File | Purpose |
|------|---------|
| `registry.ts` | Dataset registry with versions, licenses, schemas |
| `adapters.ts` | HuggingFace streaming adapters per dataset |
| `schema.ts` | Unified PlacedOn document schema + Zod validation |
| `ingest.ts` | Ingestion orchestrator: stream → validate → store |
| `search.ts` | BM25 + future hybrid search over ingested corpus |
| `legalDatasets.routes.ts` | REST endpoints for dataset operations |
| `legalDatasets.service.ts` | Module facade |

### Design Decisions

1. **Streaming-first**: Never download full multi-GB datasets. Use HF Datasets API
   streaming mode + Parquet row-group reads.

2. **Provenance-preserving**: Every record carries `datasetId`, `revision`, `sourceUrl`,
   `labelMethod`, `verificationStatus`. Original annotations are never overwritten.

3. **BM25 baseline**: pg_trgm + tsvector for initial search. Hybrid reranking is Phase 2.

4. **No fine-tuning this phase**: Use pretrained models (OpenNyAI NER, InLegalBERT)
   as-is. Benchmark first, tune later.

5. **License-gated**: Only commercially-permissible datasets (CC-BY-4.0, Apache-2.0, MIT)
   enter the production pipeline. Others stay in evaluation-only mode.

## Unified Schema

```typescript
interface LegalDocument {
  id: string;                           // PlacedOn internal UUID
  sourceDataset: string;                // e.g. "overthelex/indian-court-decisions"
  sourceRevision: string;               // HF commit hash
  sourceRecordId: string;               // Original dataset record ID (CNR, etc.)

  // Document content
  title: string | null;
  fullText: string;
  textHash: string;                     // SHA-256 of fullText for dedup

  // Metadata
  court: string | null;
  jurisdiction: string | null;
  dateDecided: string | null;           // ISO date
  dateIngested: string;                 // ISO timestamp
  caseNumber: string | null;
  judges: string[] | null;

  // Provenance
  labelMethod: "human" | "rule_based" | "silver" | "model_generated" | "unknown";
  verificationStatus: "unverified" | "sample_checked" | "lawyer_reviewed";
  licenseReviewState: "VERIFIED_PERMITTED" | "RESTRICTED_NONCOMMERCIAL" | "PERMISSION_REQUIRED" | "UNVERIFIED";
  license: string;
}

interface Annotation {
  id: string;
  documentId: string;
  annotationType: "ner" | "rhetorical_role" | "citation" | "classification" | "summary";
  sourceDataset: string;                // Which dataset provided this label
  sourceRevision: string;
  labelMethod: "human" | "rule_based" | "silver" | "model_generated" | "placedon_predicted";
  verificationStatus: "unverified" | "sample_checked" | "lawyer_reviewed";
  payload: Record<string, unknown>;     // Type-specific annotation data
  createdAt: string;
}
```

## Ingestion Flow

1. Registry lookup → get dataset config (URL, revision, schema mapping)
2. HF API streaming → fetch Parquet row groups
3. Adapter → map dataset-specific schema to unified LegalDocument
4. Schema validation (Zod)
5. Dedup check (textHash)
6. Store in Postgres
7. Update ingestion manifest (count, checksums, timestamp)

## Search Architecture

### Phase 1: BM25 (This Sprint)
- `tsvector` on `fullText` column with `english` + custom legal dictionary
- `pg_trgm` for fuzzy matching on case numbers, judge names
- Filter by court, jurisdiction, date range

### Phase 2: Hybrid (Next Sprint)
- InLegalBERT reranker on top of BM25 candidates
- pgvector for dense embeddings (768-dim from InLegalBERT)
- Weighted fusion: BM25 (0.55) + dense (0.45) per literature

## NER Pipeline

Using OpenNyAI's pretrained models:
- `opennyaiorg/en_legal_ner_trf`: 14 entity types (judge, petitioner, respondent, court, statute, section, date, case_number, organization, GPE, etc.)
- Run as batch job over ingested documents
- Store results as Annotation records with `labelMethod: "model_generated"`
- Lawyer review sampling for quality measurement

## Evaluation

Benchmark against IL-TUR tasks:
- Statute identification accuracy
- NER F1 (compare against InLegalNER gold set)
- Retrieval precision@10 (compare against IL-PCSR)
- Summary faithfulness (future)
