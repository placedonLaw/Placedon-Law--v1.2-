# Model, code, and dataset rights register

**Status:** initial triage only; not legal advice or a substitute for artifact-specific terms review. Rights unknown means do not copy, ingest, cache, train, display or ship that artifact.

| Artifact/source | Current evidence | Separate rights questions | Current decision |
|---|---|---|---|
| IL-TUR paper/benchmark | ACL Anthology paper; arXiv paper states benchmark dataset license CC BY-NC-SA and says authors do not endorse commercial/real-life use. | Per-task data files, annotations, derived labels, benchmark redistribution. | Research/evaluation only until exact task license is confirmed; no commercial training assumption. |
| Open India Law HF dataset | Card states compilation CC BY 4.0, scraper code Apache-2.0, attribution required, point-in-time snapshot, source-specific terms/unknowns. | Upstream source acquisition, each court's policies, bulk reuse, model processing, displayed excerpts, cache, stale/corrected records. | Audit candidate only; no automatic ingest approval. |
| eCourts High Court portal | Copyright policy says prominent source acknowledgement and excludes third-party copyrighted content; portal terms require review. | Automated access method, rehosting, excerpts, storage, AI processing, retention, attribution and third-party material. | Use only after operation-specific source review; never bypass access controls. |
| BGE-M3 | Model/paper/repository are identified in research references. | Exact weights revision license, commercial inference, redistribution, acceptable-use/hosting terms and dependencies. | Not adopted; review exact artifact before download/use. |
| PaddleOCR | Official source repository and paper pages identified. | Code license, every model-weight license, model data, redistribution, transitive dependencies. | Evaluate only after artifact/SBOM review. |
| LayoutLMv3 / Microsoft UniLM | The current Hugging Face `microsoft/layoutlmv3-base` model card identifies the artifact as CC BY-NC-SA 4.0 and links paper 2204.08387: <https://huggingface.co/microsoft/layoutlmv3-base>. | Exact pinned revision, dependencies, any separate code/data terms, attribution/share-alike obligations, and applicability to deployment. | **Do not use this model artifact in commercial production** under the current model-card license. Keep only as a non-commercial research reference unless counsel clears an independently licensed alternative or permission is obtained. |
| Donut | Paper/repo identified. | Exact source, weights, training data and commercial/redistribution terms. | Experimental only; no adoption yet. |
| Ditto / DeepMatcher / datasketch | Reference code/research identified. | Code license, transitive dependencies, model weights, license compatibility with derivative product. | No code copied; inspect exact commit and SBOM before any use. |
| Licensed legal publishers | No agreement provided. | Indexing, AI processing, display, excerpt length, caching, derived embeddings, training, user/subscription scope, deletion and audit. | Not connected; requires executed explicit agreement. |

Before any acquisition, record exact URL/revision/snapshot/hash, rights reviewer, decision date, allowed operations, required notices, and takedown/refresh procedure. Source rights, dataset compilation rights, scraper code, model weights and underlying works are separate records.
