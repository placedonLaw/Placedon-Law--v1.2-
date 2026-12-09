# Open-Source Indian Legal Dataset Audit

Audited: 2026-12-09

## Summary

| Dataset | Size | License | Commercial OK | Quality | Priority |
|---------|------|---------|--------------|---------|----------|
| overthelex/indian-court-decisions | 14.6M decisions | CC-BY-4.0 | YES | High | **P0** |
| Sumitedu/indian-case-laws | ~100K+ cases | Apache-2.0 | YES | Medium | **P1** |
| Exploration-Lab/IL-TUR | 34K SC docs, 8 tasks | CC-BY-4.0 | YES | High (benchmark) | P2 |
| opennyaiorg/InLegalNER | 46,545 entities | CC-BY-4.0 | YES | High | P2 |
| opennyaiorg/aalap_instruction_dataset | Instruction tuning | Unknown | VERIFY | Medium | P3 |
| evolawyer/inlegalbert-sc-ner-silver | 33K SC judgments NER | Apache-2.0 | YES | Silver (model-generated) | P3 |
| trishitasaha/InLegalLaySum | Summarization | Unknown | VERIFY | Unknown | P4 |
| Viverun/jits-legal-dataset | Unknown | Unknown | VERIFY | Unknown | P4 |

## Detailed Audit

### 1. overthelex/indian-court-decisions (P0)

- **URL**: https://huggingface.co/datasets/overthelex/indian-court-decisions
- **Size**: 14.6 million court decisions
- **Format**: Parquet (HF Datasets native)
- **Schema**: Includes `cnr` (case number record), full text, court, date fields (full schema pending viewer availability)
- **Coverage**: Supreme Court of India + 25 High Courts, 1950–2026
- **Source provenance**: Extracted from Indian judiciary public records
- **Annotation method**: Structural extraction (rule-based), not human-annotated
- **License**: CC-BY-4.0 — commercial use permitted with attribution
- **Quality**: High volume, broad coverage. Dataset viewer was unavailable at audit time; sample validation required before production use.
- **Limitations**: Text-only (no source PDFs). Schema details need verification via streaming sample.
- **PlacedOn relevance**: Primary corpus for case search, citation graphs, company-related litigation, entity extraction.

### 2. Sumitedu/indian-case-laws (P1)

- **URL**: https://huggingface.co/datasets/Sumitedu/indian-case-laws
- **Also known as**: KanoonGPT/indian-case-laws
- **Size**: ~100K+ cases (exact count to verify via streaming)
- **Format**: Parquet/JSONL
- **License**: Apache-2.0 — commercial use permitted
- **Intended uses**: Legal search and retrieval, citation-aware RAG, Indian legal NLP benchmarks, case-law analytics
- **Source provenance**: Indian court records (likely Kanoon-derived)
- **Annotation method**: Structural extraction
- **Quality**: Medium — community dataset, needs independent validation
- **PlacedOn relevance**: Smaller, cleaner alternative for RAG prototyping. Good for initial pipeline testing before scaling to 14.6M.

### 3. Exploration-Lab/IL-TUR (P2)

- **URL**: https://huggingface.co/datasets/Exploration-Lab/IL-TUR
- **Paper**: "IL-TUR: Benchmark for Indian Legal Text Understanding and Reasoning" (ACL 2024, arXiv:2407.05399)
- **Size**: 34K Supreme Court documents, 56 expert-annotated for salience
- **Format**: HF Datasets
- **Tasks**: 8 foundational tasks including statute identification, summarization, machine translation
- **License**: CC-BY-4.0
- **Annotation method**: 5 legal experts for salient sentence annotation; task-specific labels vary
- **Quality**: High — peer-reviewed benchmark with public leaderboard
- **PlacedOn relevance**: Evaluation benchmark. Use to measure our pipeline's statute identification and summarization quality.

### 4. opennyaiorg/InLegalNER (P2)

- **URL**: https://huggingface.co/datasets/opennyaiorg/InLegalNER
- **Size**: 46,545 annotated legal named entities across 14 entity types
- **Format**: HF Datasets (spaCy-compatible)
- **Entity types**: Judge names, petitioner, respondent, court, statute, section, date, case number, organization, GPE, etc.
- **License**: CC-BY-4.0
- **Annotation method**: Hybrid (rule-based + human review per NLLP 2022 paper)
- **Quality**: High — published at NLLP workshop, used by OpenNyAI library
- **PlacedOn relevance**: Training/evaluation data for our NER pipeline. Critical for entity and citation extraction.

### 5. opennyaiorg/aalap_instruction_dataset (P3)

- **URL**: https://huggingface.co/datasets/opennyaiorg/aalap_instruction_dataset
- **Size**: Unknown (instruction-tuning scale)
- **Format**: HF Datasets
- **License**: Not confirmed — VERIFY before commercial use
- **Quality**: Medium — instruction dataset for legal QA fine-tuning
- **PlacedOn relevance**: Low priority. Useful only if we fine-tune a legal QA model, which is not in current scope.

### 6. evolawyer/inlegalbert-sc-ner-silver (P3)

- **URL**: https://github.com/evolawyer/inlegalbert-sc-ner-silver
- **Size**: 33,000 Supreme Court judgments (1950–2024), 13 entity types
- **Format**: GitHub release
- **License**: Apache-2.0
- **Annotation method**: Silver — model-generated labels (InLegalBERT fine-tuned), NOT human-verified
- **Quality**: 78.67% F1 reported. Silver labels = not ground truth.
- **PlacedOn relevance**: Large-scale NER training data, but silver quality. Use for pre-training, validate against InLegalNER gold set.

### 7. trishitasaha/InLegalLaySum (P4)

- **URL**: Not confirmed on HuggingFace (derivative exists: mohitskaushal/InLegalLaySum-Phi4-Train-16K)
- **License**: Unknown — VERIFY
- **Quality**: Unknown
- **PlacedOn relevance**: Deferred until dataset existence and license confirmed.

### 8. Viverun/jits-legal-dataset (P4)

- **URL**: Not found on HuggingFace
- **Status**: May not exist as a public dataset
- **PlacedOn relevance**: Deferred.

## Additional Datasets Discovered

| Dataset | URL | License | Notes |
|---------|-----|---------|-------|
| sinhal/Indian_Supreme_Court_Judgments | HuggingFace | Unknown | SC judgment text |
| santoshtyss/indian_courts_cases | HuggingFace | Unknown | Indian court cases |
| varma007ut/Indian_Law_Dataset_JSONL | HuggingFace | Unknown | JSONL format |
| sujantkumarkv/indian_legal_corpus | HuggingFace | Unknown | Legal corpus |
| schematise/ICAT-version1 | HuggingFace | CC-BY-SA-4.0 | Indian case annotations |
| OpenNyAI BUILD | GitHub | CC-BY-4.0 | Rhetorical role annotations |

## Pretrained Models

| Model | HuggingFace ID | Type | License | Commercial |
|-------|---------------|------|---------|------------|
| InLegalBERT | law-ai/InLegalBERT | Base LM | Unknown (verify) | VERIFY |
| InLegal-SBERT | bhavyagiri/InLegal-Sbert | Sentence embeddings | Unknown | VERIFY |
| InLegalBERT-LSI-IPC | sohamdas01/inlegalbert-lsi-ipc | IPC section classifier | CC-BY-NC-SA-4.0 | NO (NC) |
| OpenNyAI NER | opennyaiorg/en_legal_ner_trf | spaCy NER | MIT (via OpenNyAI) | YES |
| OpenNyAI Rhetorical | opennyaiorg/InRhetoricalRoles | Rhetorical roles | MIT (via OpenNyAI) | YES |

## Key Research Papers

1. Paul et al. "Pre-trained Language Models for the Legal Domain: A Case Study on Indian Law" (ICAIL 2023, arXiv:2209.06049)
2. Joshi et al. "IL-TUR: Benchmark for Indian Legal Text Understanding and Reasoning" (ACL 2024, arXiv:2407.05399)
3. "LegalSeg: Unlocking the Structure of Indian Legal Judgments Through Rhetorical Role Classification" (NAACL 2025, arXiv:2502.05836)
4. "MARRO: Multi-headed Attention for Rhetorical Role Labeling in Legal Documents" (arXiv:2503.10659)
5. "IL-PCSR: Legal Corpus for Prior Case and Statute Retrieval" (EMNLP 2025, arXiv:2511.00268)
6. "Domain-Partitioned Hybrid RAG for Legal Reasoning" (arXiv:2602.23371)
7. "Falkor-IRAC: Graph-Constrained Generation for Verified Legal Reasoning" (arXiv:2605.14665)

## Retrieval Architecture Findings

- BM25 remains competitive for Indian legal text (Micro-F1@10: 0.195 vs InLegalBERT reranker: 0.177)
- Best results: hybrid BM25 (0.55) + InLegalBERT reranker (0.45) → Micro-F1@10: 0.209
- No dedicated Indian legal sentence-transformer for dense retrieval found; general multilingual models or fine-tuning InLegalBERT with contrastive loss needed
- Statutes are short/abstract, precedents are long/contextual — retrieval strategy should differ per document type

## Recommendations

### Phase 1 (This Sprint)
1. Ingest **overthelex/indian-court-decisions** via streaming (P0)
2. Ingest **Sumitedu/indian-case-laws** as smaller RAG prototype corpus (P1)
3. Integrate **OpenNyAI** NER + rhetorical roles via pip package
4. Use **BM25** for initial search; benchmark before adding dense retrieval

### Phase 2 (Next Sprint)
5. Evaluate against **IL-TUR** benchmark tasks
6. Build citation extraction using InLegalNER gold data
7. Add InLegalBERT reranker for hybrid search
8. Validate silver NER labels from evolawyer against gold InLegalNER

### Deferred
- Fine-tuning models (scope restriction)
- Datasets with unclear licenses (aalap, InLegalLaySum, jits-legal)
- Non-commercial models (InLegalBERT-LSI-IPC)
