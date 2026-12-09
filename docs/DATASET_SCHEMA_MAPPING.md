# Dataset Schema Mapping

Maps each registered dataset's native schema to the PlacedOn unified `LegalDocument` schema.

## Unified Schema Target

| Field | Type | Required | Source |
|-------|------|----------|--------|
| id | UUID | yes | Generated |
| sourceDataset | string | yes | Registry ID |
| sourceRevision | string | yes | HF commit hash |
| sourceRecordId | string | yes | Dataset-specific primary key |
| title | string | nullable | Mapped |
| fullText | string | yes | Mapped |
| textHash | string(64) | yes | SHA-256 of fullText |
| court | string | nullable | Mapped |
| jurisdiction | string | nullable | Mapped or static |
| dateDecided | ISO date | nullable | Mapped |
| dateIngested | ISO timestamp | yes | Generated |
| caseNumber | string | nullable | Mapped |
| judges | string[] | nullable | Mapped or null |
| labelMethod | enum | yes | Registry config |
| verificationStatus | enum | yes | Default "unverified" |
| licenseReviewState | enum | yes | Registry config (authoritative production gate) |
| license | string | yes | Registry config |

## Per-Dataset Mappings

### overthelex/indian-court-decisions

| Unified Field | Source Field | Transform |
|---------------|-------------|-----------|
| sourceRecordId | cnr | Direct |
| fullText | text | Direct |
| title | case_title | Direct |
| court | court_name | Direct |
| dateDecided | date_of_decision | ISO parse |
| caseNumber | case_number | Direct |
| judges | — | Not available |

Schema verification status: **Pending** (dataset viewer unavailable at audit time).
Field names are best-effort from dataset card and need sample validation.

### Sumitedu/indian-case-laws

| Unified Field | Source Field | Transform |
|---------------|-------------|-----------|
| sourceRecordId | id | Direct |
| fullText | text | Direct |
| title | title | Direct |
| court | court | Direct |
| dateDecided | date | ISO parse |
| caseNumber | case_no | Direct |
| judges | — | Extract from text (future NER) |

### Exploration-Lab/IL-TUR

| Unified Field | Source Field | Transform |
|---------------|-------------|-----------|
| sourceRecordId | id | Direct |
| fullText | text | Direct |
| title | title | Direct |
| court | — | Static: "Supreme Court of India" |
| dateDecided | date | Direct |
| caseNumber | case_id | Direct |
| judges | — | Not available |

Note: IL-TUR has 8 task-specific sub-datasets. Ingestion should target the base document split.

### opennyaiorg/InLegalNER

| Unified Field | Source Field | Transform |
|---------------|-------------|-----------|
| sourceRecordId | id | Direct |
| fullText | text | Direct |
| title | — | null |
| court | — | Extract from NER annotations |
| dateDecided | — | Extract from NER annotations |

Primary use: NER annotation data, not full document ingestion.

### evolawyer/inlegalbert-sc-ner-silver

| Unified Field | Source Field | Transform |
|---------------|-------------|-----------|
| sourceRecordId | id | Direct |
| fullText | text | Direct |

Primary use: Silver NER labels for training/evaluation. Not document search.

## Field Validation Rules

- `fullText` must be non-empty after trimming
- `textHash` is SHA-256 hex of the UTF-8 encoded fullText
- `dateDecided` must be valid ISO date or null
- `sourceRecordId` falls back to a generated UUID if the source field is missing
- Static fields (prefixed `_static:` in registry) are injected at mapping time
