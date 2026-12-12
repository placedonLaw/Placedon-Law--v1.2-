# Milestone 1 — AWS Open Data Supreme Court Connector & Unified Service Contracts

**Branch:** `feat/company-intelligence-foundation`  
**Base Commit:** `78775cf35d06b24453616d32f8f09f80671a334d` (`main`, containing `feat/legal-dataset-pipeline` `1eac28c5`)

---

## 1. AWS Open Data Supreme Court Investigation

Inspected official AWS Open Data Registry YAML (`awslabs/open-data-registry/datasets/indian-supreme-court-judgments.yaml`), dataset documentation (`vanga/indian-supreme-court-judgments/opendata/docs/dataset.md`), Athena schema tutorial (`ATHENA.md`), and a live `max-keys=10` S3 listing of `indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com`:

- **Registry Metadata:** `arn:aws:s3:::indian-supreme-court-judgments` (`ap-south-1`), ManagedBy **Dattam Labs** (`contact@dattam.in`), UpdateFrequency **Bi-monthly**, declared License **`CC-BY-4.0`**.
- **Upstream Source:** Downloaded from the Indian Supreme Court eCourts / e-SCR website (`https://scr.sci.gov.in`).
- **Coverage & Structure:** ~35K judgments (1950–2025, ~52.24 GB total across English and regional languages).
  - `data/pdf/year=YYYY/{english,regional}/*.pdf`
  - `data/tar/year=YYYY/{english,regional}/*.tar` + `*.index.json`
  - `metadata/json/year=YYYY/*.json`, `metadata/tar/year=YYYY/metadata.tar`, `metadata/parquet/year=YYYY/metadata.parquet`
- **Available Metadata Fields:** `title`, `petitioner`, `respondent`, `description`, `judge`, `author_judge`, `citation`, `case_id`, `cnr`, `decision_date`, `disposal_nature`, `court`, `available_languages`, `raw_html`, `path`, `nc_display`, `scraped_at`, `year`.
- **Rights & Provenance Decision:** The `CC-BY-4.0` tag is the **republisher's** (Dattam Labs) assertion. The Supreme Court of India's website policy allows reproduction with prominent acknowledgement and prohibits misleading use—it is **not** a CC-BY grant and does not clear third-party material. Therefore, in `backend/src/modules/legal-datasets/registry.ts`, `aws-open-data/indian-supreme-court-judgments` is registered as **`licenseReviewState: "UNVERIFIED"`** and ingestion stays **blocked by default**, separate from S3 connectivity (`PUBLIC_BUCKET_REACHABLE`).

---

## 2. Implementation Architecture

1. **Reused Existing Module (`backend/src/modules/legal-datasets/`):**
   - `schema.ts`: Added `RightsStatus`, `TechnicalAccessStatus`, `AiRagPermission`, `SourceCategory`, `awsScMetadataRecordSchema`, `acquisitionErrorSchema`, `acquisitionCheckpointSchema`, and `futureConnectorSpecSchema`.
   - `registry.ts`: Added `aws-open-data/indian-supreme-court-judgments` (`UNVERIFIED`) and `evaluateDatasetRightsGate()` separating rights permission from network connectivity.
   - `awsSupremeCourt.ts`: Bounded metadata-only connector (`MAX_SAMPLE_RECORDS = 50`, `MAX_RESPONSE_BYTES = 2 MiB`, strict `indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com` HTTPS host allowlist, `metadata/json/year=YYYY/` key allowlist, `redirect: "error"`, bounded retries, SHA-256 checksums on raw bytes + normalized `indexText`, `textKind: "index_summary"` with `fullText: null`, atomic temp+fsync+rename checkpoints, durable JSONL recovery, and deduplication).
   - `futureConnectors.ts`: Typed service interfaces (`CompanyRegistry`, `LegalSourceRegistry`, `CorporateEventService`, `LegalEvidenceService`, `ProceedingService`) plus declarative `FUTURE_CONNECTOR_SPECS` for Hugging Face, Government, Courts/Tribunals, and Firm systems (all `operational: false`—no fake adapters).
   - `legalDatasets.service.ts`: Updated facade with explicit named re-exports (satisfies `architecture.test.ts`).
   - `legalDatasets.routes.ts`: Kept unmounted in `app.ts` and hardened with `requireAuth`, `routerErrorHandler`, and generic 502 error message.

---

## 3. Reproducing Tests & Checks

From `Placedon-Law--v1.2-/backend`:
```bash
npm run build
npm run test -- src/modules/legal-datasets/__tests__/legalDatasets.test.ts src/modules/legal-datasets/__tests__/awsSupremeCourt.test.ts src/modules/legal-datasets/__tests__/futureConnectors.test.ts src/__tests__/architecture.test.ts src/__tests__/dependencyCycles.test.ts
```
And Python pilot tests from `Placedon-Law--v1.2-`:
```bash
PYTHONPATH=backend/src/modules/legal-datasets/workers python3 -m pytest backend/src/modules/legal-datasets/workers/test_ingest_pilot.py -v
```
