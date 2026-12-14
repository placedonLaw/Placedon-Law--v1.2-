# Placedon Company Intelligence — Research-Backed Execution Plan

**Branch:** `feat/company-intelligence-foundation`  
**Audit Baseline:** [PHASE_0_ARCHITECTURE_AUDIT.md](PHASE_0_ARCHITECTURE_AUDIT.md)  
**Integration Validation:** [CURRENT_SYSTEM_VALIDATION.md](CURRENT_SYSTEM_VALIDATION.md) (2026-12-14)

---

## 1. Milestone Dependency Graph

```mermaid
flowchart TD
    M0["M0: Phase 0 Audit & Baseline Gates (DONE - Node CI blocked by ENOSPC)"]
    M1["M1: Unified Internal Service Contracts + Bounded AWS SC Metadata Connector (UNVERIFIED/Disabled Gate) + Fix in.indian_law & Residency Gate"]
    M2["M2: CIN & Company Identity Resolution (Ditto CIN-first + data.gov.in + MCA Upload Fallback + Postgres Migrations)"]
    M3["M3: IBBI Public Announcements Connector (Reuse checker/feeds/ibbi.py + FLOOR Blindness + Attribution)"]
    M4["M4: IBC Acquisition, Temporal Verification (PROV-O Time Split) & Hybrid Retrieval (BM25 + DPR + BEIR)"]
    M5["M5: NCLT / NCLAT Proceeding Intelligence (Licensed Partner / User-Uploaded Orders Only — No Scraping)"]
    M6["M6: Company Relationship & Corporate Event Graph (Evidence-Backed Edges)"]
    M7["M7: Company Intelligence Workspace UI (/companies/[companyId])"]
    M8["M8: AI Explanation, Claim-Citation Verification (ALCE / FActScore) & RAG Evals (ARES / RAGAS / LegalBench-IN)"]
    M9["M9: Independent Lawyer Benchmark & Pilot Readiness (NIST AI RMF 1.0)"]

    M0 --> M1
    M1 --> M2
    M1 --> M3
    M1 --> M4
    M2 --> M3
    M2 --> M5
    M2 --> M6
    M3 --> M6
    M4 --> M6
    M5 --> M6
    M3 --> M7
    M5 --> M7
    M6 --> M7
    M4 --> M8
    M6 --> M8
    M7 --> M8
    M8 --> M9
```

---

## 2. Mapping Research Papers & Standards to Milestones

| Milestone | Placedon Component | Research / Standard Reference | Concrete Engineering Rule |
|---|---|---|---|
| **M1** | Source Registry, Provenance Schema & AWS SC Connector | **W3C PROV-O** | Separate `connectivityStatus` from `rightsStatus`; immutable raw artifacts (`sha256`, `retrieved_at`, `official_source_url`, `parser_version`, `review_status`). Keep AWS Open Data SC judgments in `UNVERIFIED` / ingestion-blocked state until upstream e-SCR rights are cleared; use metadata-only bounded sample + synthetic fixtures. |
| **M2** | CIN / Company Identity Resolution | **Ditto** (Li et al., 2020) | CIN is primary key (`^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$`); name matching is fallback only with match score, evidence span, and mandatory human confirmation before workspace creation. |
| **M3** | IBBI Insolvency Announcements | **W3C PROV-O** + `checker/feeds/ibbi.py` | Bounded page fetch, positional header validation, `ATTRIBUTION_TEXT` required, `BLINDNESS = FLOOR` preserved (absence never implies solvency or CIRP completion). |
| **M4** | Temporal IBC & Hybrid Statutory Retrieval | **BM25** (Robertson & Zaragoza 2009), **DPR** (Karpukhin et al. 2020), **ColBERT** (2020), **BEIR** (Thakur et al. 2021) | Separate legal validity (`effective_from`/`effective_to`) from ingestion time (`recorded_at`). Preserve Act/Chapter/Section/Proviso/Explanation/Schedule hierarchy. Benchmark BM25 -> DPR -> hybrid RRF -> optional reranker on an India-specific BEIR-style split before promoting. |
| **M5** | NCLT / NCLAT Proceedings | **CUAD** (Hendrycks et al. 2021) + **Legal-BERT** (2020) | Authorized partner API (`in.ecourtsindia`) or user-uploaded tribunal orders only; never scrape NCLT/NCLAT or bypass CAPTCHA. Extract structured order events without inferring lifecycle transitions not stated in the order. |
| **M6** | Company Relationship & Event Graph | `entityGraph.ts` / `entity_graph.py` + **PROV-O** | Every edge (`SUBSIDIARY_OF`, `SUBJECT_OF_CIRP`, `REFERENCED_IN_IBBI`) carries `effectiveDate`, `sourceId`, `evidenceId`, `confidence`, and `humanConfirmed`. |
| **M7** | `/companies/[companyId]` UI | **NIST AI RMF 1.0** | Surface source badge (`Official`, `Licensed`, `User-Uploaded`, `Unverified`), retrieval vs publication date, coverage gaps (`FLOOR`), and lawyer review/annotation controls. |
| **M8** | Evidence-Controlled AI Explanation & Eval | **RAG** (Lewis et al. 2020), **ALCE** (Gao et al. 2023), **FActScore** (Min et al. 2023), **Self-RAG** (2024), **ARES** / **RAGAS** (2024), **LegalBench** / **LexGLUE** | Atomic claim decomposition + exact span/passage citation validation + scope refusal + operational failure vs legal abstention split. Automated ARES/RAGAS/LegalBench-style metrics are diagnostic only—never proof of legal accuracy. |
| **M9** | Pilot Readiness & Sign-off | **NIST AI RMF 1.0** | Human-reviewed Indian corporate-law gold benchmark (practising CS / corporate lawyers), cross-tenant RLS/auth proofs, and end-to-end CIN -> IBBI -> evidence -> review test. |

---

## 3. Milestone Execution Details

### M0 — Phase 0 Audit & Baseline Stabilization *(Current Step — Complete)*
- **Outputs:** `docs/ANTIGRAVITY/PHASE_0_ARCHITECTURE_AUDIT.md`, `docs/ANTIGRAVITY/EXECUTION_PLAN.md` on `feat/company-intelligence-foundation`.
- **Pre-M1 operational prerequisite:** Free disk space on `/System/Volumes/Data` (currently ~1.4 GiB free) so `npm ci`, `vitest`, `tsc`, and `next build` can execute in `Placedon-Law--v1.2-`.

### M1 — Unified Internal Service Contracts + First Bounded Data Connector Vertical Slice *(P0 — Next)*
1. **Fix Phase 0 integrity defects in `legal-research` & `indian-law`:**
   - Check `existsSync(DB_PATH)` dynamically in `legalResearch.policy.ts` so `in.indian_law` is reported `NOT_CONNECTED` when `backend/data/indian-law.db` is absent, and make `in.central_corporate_law` the explicit `AVAILABLE` snapshot (while keeping its snapshot caveat).
   - Fix `legalResearch.model.ts` so `GEMINI_API_KEY` / `MISTRAL_API_KEY` never spoof `region: "ap-south-2"` without explicit residency verification; enforce `ap-south-2` strictly.
   - Keep `legalDatasetsRouter` unmounted until `requireAuth` + org/admin RBAC + strict URL/dataset allowlist validation are added.
2. **Define unified internal service contracts (`backend/src/modules/`):**
   - `legal-sources/` (wrapping `legalResearch.policy.ts` + `legal-datasets/registry.ts` with separate `rightsStatus`, `connectivityStatus`, `coverage`, `authMethod`, `retentionPolicy`, `aiRagPermission`, `lastSyncAt`, `attributionText` for all future candidate classes: HF, Gov, Courts/Tribunals, Firm DMS).
   - `legal-evidence/` (PROV-O provenance records, SHA-256 checksums, retrieval timestamps, immutable raw-object metadata).
   - Interface stubs (`CompanyRegistry`, `CorporateEventService`, `ProceedingService`) backed by typed contracts in `@mike/contracts` without duplicating auth, DB, storage, or queues.
3. **First Bounded Legal Data Connector Vertical Slice (AWS Open Data Supreme Court Judgments):**
   - Investigate & record official AWS Open Data registry metadata (`arn:aws:s3:::indian-supreme-court-judgments`, `ap-south-1`, ManagedBy Dattam Labs, CC-BY-4.0 assertion vs Supreme Court website policy / eCourts upstream provenance).
   - Implement a **disabled/unverified-by-default** bounded metadata-only connector reusing `legal-datasets/schema.ts` (`LegalDocument`, `textHash`, `index_summary` vs `full_judgment`) + `legal-datasets/registry.ts`:
     - Rights gate **blocks ingestion** unless explicit verified rights approval is configured.
     - Bounded sample acquisition (strict row/shard cap, no full-bucket download, no High Court 1.4 TiB bucket).
     - Checkpointing & recovery, duplicate detection (`sourceRecordId` + `textHash`), explicit failure recording, and synthetic-fixture unit/integration tests.
   - Produce `placedon-grok-review.zip` handoff bundle when M1 completes and passes tests/typecheck/build.

### M2 — CIN & Company Identity Intelligence *(P0)*
- DB migration (`YYYYMMDD_NN_company_intelligence.sql`) with org/matter-scoped RLS for `companies`, `company_snapshots`, and `company_identity_confirmations`.
- Strict Indian CIN parser/validator (21-char format -> listing status, NIC, state, incorporation year, company type, ROC).
- Adapter order: (1) `data.gov.in` MCA Master Data API (keyed, shows `updated_date` staleness warning), (2) user-uploaded MCA Master Data PDF/page parser (ported from `checker/sources/mca_master_data.py`, stripping Director/DIN PII), (3) name-search candidate ranking requiring explicit lawyer confirmation.
- Bridge confirmed `CompanyProfile` into existing `indian-law` (`POST /indian-law/compliance-check`) without duplicating obligation logic.

### M3 — IBBI & Insolvency Announcement Integration *(P0)*
- Port/adapt `checker/feeds/ibbi.py` cleanly behind `legal-sources/` and `insolvency/`:
  - Enforce `EXPECTED_HEADER` check, PDF URL normalization, SHA-256 content hashing, `ATTRIBUTION_TEXT`, and `BLINDNESS = FLOOR`.
  - Bounded pagination + deduplication by `(corporate_debtor_norm, announced_date, document_url)` + CIN/name candidate linking requiring confirmation on name-only matches.
  - Explicit UI/API copy forbidding solvency inference from absence or CIRP completion inference from announcement alone.

### M4 — IBC Acquisition, Temporal Verification & Hybrid Retrieval *(P1)*
- Establish authoritative IBC source acquisition (official India Code + e-Gazette notifications) before promoting `IBC2016` out of `DECLARED`.
- Expose Python `checker/as_of.py` + `checker/law_versions.py` temporal engine via typed internal bridge or parity-tested service (do **not** silently re-implement `as_of.py` with divergent semantics).
- Build BM25 + DPR hybrid retrieval + BEIR-style India corporate-law benchmark preserving statutory hierarchy.

### M5 — NCLT & NCLAT Proceeding Intelligence *(P1)*
- Licensed partner integration (`in.ecourtsindia` bounded CNR/name queries with rights ack) + user-uploaded order ingestion (PDF magic-byte + SHA-256 + OCR safety gate).
- Zero scraping or CAPTCHA bypass of NCLT/NCLAT/MCA portals.

### M6 — Company Relationship & Event Graph *(P1)*
- Persist evidence-backed company relationships and dated corporate/insolvency events with `PROV-O` lineage and confirmation status.

### M7 — Company Intelligence Workspace UI (`/companies/[companyId]`) *(P1)*
- Six-section workspace reusing `frontend/src/app/components/shared/`, `ui/`, and `compliance/` primitives: Overview, Compliance Intelligence, Insolvency Intelligence, Tribunal Proceedings, Legal Evidence, Event Timeline.

### M8 — AI Research, Claim-Citation Verification & Evaluation *(P1)*
- Wire company/event context into `legalResearch.runner.ts` with ALCE/FActScore-inspired atomic claim-citation checking and ARES/RAGAS/LegalBench-India evaluation harnesses.

### M9 — Independent Verification & Pilot Readiness *(P0)*
- Practising CS / corporate-lawyer benchmark review, cross-tenant RLS/SSRF/prompt-injection security suite, and end-to-end Playwright + API verification.
