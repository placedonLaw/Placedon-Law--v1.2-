# Placedon negative results and cautions

Preserve these findings so complexity is not adopted by default.

| Finding | Evidence | Placedon implication |
|---|---|---|
| BM25 beat tested dense retrieval and a generic cross-encoder on the reported IL-PCR setup in LegalAssist. | https://doi.org/10.3390/engproc2026143086; 234 queries / 1,727 candidates; authors report BM25 nDCG@10 .307, while generic reranking reaches .132. | BM25 is baseline. This does not prove BM25 universally wins or transfer automatically to corporate litigation. Reproduce on Placedon's labelled set. |
| LegalAssist's reported abstention threshold is not calibrated. | Same paper: threshold table, coverage/support results and limitations. | Do not copy 0.45 or represent a hand-weighted score as calibrated confidence. |
| The paper's generation evaluation is small and its statutory mapping curated/incomplete. | Same paper's methods/limitations. | Treat temporal checks as candidate design; Placedon must maintain a complete versioned statute source and broader evaluation. |
| Public/Hugging Face corpus labels do not settle upstream rights or freshness. | Open India Law dataset card: https://huggingface.co/datasets/vaquill/open-india-law . | Audit source-specific conditions and snapshot; never infer all commercial operations are permitted from one top-level label. |
| Current integration passes blocked states rather than answering legal questions. | Native route/policy audit in current integration worktree; sources NOT_CONNECTED/UNKNOWN, no retrieval adapter, no approved model route. | UI/test scaffolding is not an answer engine. Preserve explicit block; do not route around it to an unapproved model. |

Future experiments append rows even when they fail, with manifest, exact command, commit, metrics and explanation. Do not delete a negative result because a later model or corpus changes the conclusion; supersede it with a linked experiment.
