# Placedon mathematical methods and contracts

**Status:** definitions for candidate baselines, not claims of implemented behavior. Implement only after input/output contracts, edge cases and benchmark pass.

## Lexical retrieval: BM25

For query terms (q_i) and document (D), a common BM25 form is:

\[
\operatorname{BM25}(D,Q)=\sum_i \operatorname{IDF}(q_i)\,
\frac{f(q_i,D)(k_1+1)}{f(q_i,D)+k_1(1-b+b|D|/\operatorname{avgdl})}
\]

where (f(q_i,D)) is term frequency, (|D|) is document length, and (k_1,b) are configured corpus parameters. Tokenization, language normalization, legal citations, section identifiers, and stopword behavior must be recorded. Scores rank candidates; they are not probabilities of legal relevance.

## Reciprocal Rank Fusion

For ranked lists (L_j), candidate (d), and configured constant (k>0):

\[
\operatorname{RRF}(d)=\sum_j \frac{w_j}{k+\operatorname{rank}_{L_j}(d)}
\]

Missing candidates contribute zero. Record list identities, weights, rank conventions, and (k). RRF output is a ranking score, not confidence or answer support.

## Dense similarity

For non-zero vectors (x,y):

\[
\operatorname{cos}(x,y)=\frac{x\cdot y}{\lVert x\rVert_2\lVert y\rVert_2}
\]

Record exact embedding model revision, tokenizer, preprocessing, vector normalization and index version. Never compare vectors across model revisions unless explicitly re-embedded and evaluated. Similarity is not legal relevance probability.

## Jaccard and MinHash

For token-shingle sets (A,B):

\[
J(A,B)=\frac{|A\cap B|}{|A\cup B|}
\]

For (m) independent MinHash permutations, the estimator is:

\[
\widehat{J}(A,B)=\frac{1}{m}\sum_{r=1}^{m}\mathbf{1}[h_r(A)=h_r(B)]
\]

Under the independent idealization, estimator variance is (J(1-J)/m). Actual hash-family/banding choices affect candidate recall and must be measured. Near matches are review candidates; they never automatically merge legal orders.

## Pairwise entity matching

Model outputs (p(y=1\mid x)) for a labelled record pair with features (x). A decision threshold (t) is selected on a held-out, representative calibration set to meet a stated precision/recall requirement. Store candidate evidence and model/version. Deterministic CIN/case identifiers take precedence; conflicts remain conflicts. An uncalibrated model score must not be called “confidence.”

## Evaluation and calibration

- Retrieval: Recall@k, Precision@k, MRR, nDCG@k, query-level latency, and source/date-stratified slices.
- Extraction: exact match and field precision/recall; OCR CER = edit distance over characters / reference characters; WER analogously over words; always report denominator and language/source slices.
- Probabilities: Brier score (N^{-1}\sum_i(p_i-y_i)^2), calibration plots and expected calibration error with fixed, published bins. These metrics do not make a legal conclusion safe by themselves.
- Abstention: coverage and error/support among answered cases across a held-out threshold sweep. Select a threshold against lawyer-labelled data and target risk; never copy a paper's threshold without calibration.
- Statistical reporting: use matter/case and time-based separation to avoid leakage; publish sample counts and uncertainty intervals. Do not treat synthetic fixture performance as real-corpus accuracy.

All implementation must define null/empty inputs, duplicate identifiers, malformed text, Unicode normalization, numerical stability, deterministic seeds, runtime bounds and tests before adoption.
