# Codex to Claude handoff: build repair and source leads

Date: 2026-12-09 (Asia/Kolkata)

## Scope and repository state

- Repository: `placedonLaw/Placedon-Law--v1.2-`.
- Isolated branch: `codex/build-repair-and-validation`.
- Branch base: `edd24e3bca55e70d868e1e7334a3ffcd22a019b9` (`feat: legal issue decomposition for Deep Research`).
- The separate integration worktree contains a dirty compliance-engine implementation. This isolated branch was created from the committed base and does not include those uncommitted or untracked application files. No source files were copied from or changed in that tree.
- Original PlacedOn repositories, secrets, databases, cloud resources, and deployments were not accessed or changed.

## Claude-reported work (not independently verified)

The supplied engineering report describes a 21-obligation register, tri-state inputs, five obligation outcomes, `limbsNotDecided`, rupee precision, CSR / related-party / board-meeting rules, section modules, entity graph and budget gates, OCR adapters, frontend compliance pages, an API proxy, and 216 passing backend tests. Those are reported capabilities, not proof of legal correctness, production readiness, or a successful browser workflow.

## Independent verification on the committed baseline

| Check | Exact command | Result |
|---|---|---|
| Frontend strict typecheck | `npm run typecheck` (`frontend/`) | **PASS**, exit 0. |
| Legal-research tests | `npm test -- src/modules/legal-research` (`backend/`) | **PASS**, 9 files / 125 tests. |
| Backend build | `npm run build` (`backend/`) | **INCONCLUSIVE / BLOCKED**. TypeScript 7 process emitted no diagnostics and remained idle for over six minutes; it was terminated (137). This is not a pass. |
| Frontend production build, default | `npm run build` (`frontend/`) | **FAILED in this isolated setup** because the worktree used a symlink to dependencies outside the Turbopack filesystem root; Next could not resolve `next/package.json`. |
| Frontend production build, Webpack diagnostic | `npm run build -- --webpack` (`frontend/`) | **INCONCLUSIVE / STOPPED** after more than two minutes without progress as free disk fell from 5.1 GiB to 1.4 GiB. The process stopped; its ignored `.next` output is not staged. Do not interpret this as a successful build. |

Dependency directories were symlinked from the existing integration tree to avoid a fresh multi-gigabyte install; those dependency files were not modified. Frontend typecheck and backend tests completed with those dependencies. The link arrangement is unsuitable for a reproducible Turbopack build; run full build checks with dependencies installed inside the isolated checkout when disk capacity permits.

## Read-only audit of dirty compliance files

The reported compiler blockers are partly stale in the current dirty snapshot:

- `indianLaw.service.ts` already exports `type Row as ObligationRow`.
- `obligations.ts` already exposes `CompanyProfile`, `Figure`, and related types.
- `indianLaw.routes.ts` compiles against those exports today, but imports service behavior and types directly from implementation files instead of its required facade. Minimal architecture-aligned change:

```diff
- import { Money } from "./companyProfile.js";
- import { build, render, REGISTER } from "./obligations.js";
- import type { CompanyProfile, Figure, Evidence } from "./obligations.js";
+ import { Money, build, render, REGISTER } from "./indianLaw.service.js";
+ import type { CompanyProfile, Figure, Evidence } from "./indianLaw.service.js";
```

- `gazetteOcr.ts` currently casts `Buffer` through `unknown` to `BodyInit`. Replace the cast with an explicit byte copy wrapped in a Blob, then add a focused test that the submitted bytes equal the input PDF bytes:

```ts
body: new Blob([Uint8Array.from(pdf)], { type: "application/pdf" }),
```

This patch is a recommendation only. It was not applied because the target files are untracked in the other worktree and absent from this branch. The compile status of those files is therefore **UNVERIFIED**.

## Legal, source, and security gates

- `prescribedThresholds.ts` intentionally labels prescribed small-company limits `UNRESOLVED` and `lookup()` refuses to serve them. Keep the result undetermined until the relevant Gazette instrument, amendment, effective date, and official provenance are verified. The search-result attachment did not itself substantiate G.S.R. 700(E) or 880(E); no threshold value was certified here.
- `gazetteOcr.ts` automatically falls back to Mistral when Azure fails or when Mistral is the only configured provider. Ensure the caller enforces data-classification and region policy before this fallback; never route confidential matter/client documents to a global endpoint without explicit approval.
- Preserve the existing legal-state rule: missing or unresolved evidence must not become a compliant answer. OCR extraction is not legal verification.
- No inference, source scraping, dataset download, cloud change, database migration, or production action was performed.

### Prioritized source leads (not an approved corpus)

The “Researched 113 sources” attachment is a search-results list, not 113 inspected documents or a rights-cleared dataset.

1. **MCA Acts, Rules, notifications and circulars** — preferred primary route for current company-law text and amendments. Preserve each instrument separately with publication/effective dates and provision-level provenance. Review MCA reuse terms before bulk ingestion. [MCA Acts & Rules](https://www.mca.gov.in/content/mca/global/en/acts-rules.html), [Companies Act](https://www.mca.gov.in/content/mca/global/en/acts-rules/companies-act.html), [MCA Rules](https://www.mca.gov.in/content/mca/global/en/acts-rules/ebooks/rules.html), [MCA Circulars](https://www.mca.gov.in/content/mca/global/en/acts-rules/ebooks/circulars.html).
2. **India Code** — useful government-hosted statute record and deep link, but the Companies Act record reports a 2019 last-updated date; do not treat it alone as a current consolidated text. Cross-check later Gazette/MCA amendments. [Companies Act record](https://www.indiacode.nic.in/indiacode/handle/123456789/2114?view_type=browse).
3. **data.gov.in MCA Company Master Data** — viable structured company-data connector. Use only the specific resource carrying the stated license; retain attribution and non-endorsement requirements under GODL-I. A registered API credential is a setup dependency. [Catalog](https://data.gov.in/catalog/company-master-data), [GODL-I](https://data.gov.in/Godl), [API help](https://data.gov.in/help).
4. **eCourtsIndia** — independent provider, not government-authenticated. Obtain and review partner API terms/credential; cite the underlying court record where available and distinguish provider metadata from court text.
5. **SEBI, RBI, NSE, CBIC, BSE, courts and tribunals** — keep source-specific adapters. Use documented RSS/API feeds or publisher-approved downloads; do not scrape access-controlled pages. BSE and paid databases need provider permissions.
6. **ICSI and professional commentary** — guidance/commentary, not primary law. Tax/legal publishers, blogs, study notes, user-upload sites, model/dataset cards, and vendor OCR pages are third-party leads; require an applicable license and label them as such before any use.

## Exact follow-up for Claude

1. Inspect the active dirty worktree and confirm the compliance files have not changed since this audit.
2. Apply the two small patches above in the owning worktree (or cherry-pick a separately reviewed implementation), keeping module imports behind `indianLaw.service.ts` and preserving the threshold `UNRESOLVED` state.
3. Add/adjust focused tests for facade exports and byte-preserving OCR request bodies. Do not add expected legal outcomes without an authoritative source or lawyer-reviewed case.
4. Run backend build/typecheck and Indian-law tests on the full implementation; run frontend typecheck and production build with dependencies physically available to the build workspace. Record exact commands and exit codes.
5. Confirm OCR fallback is gated by source/document classification and approved processing geography before it can receive confidential content.
6. Obtain official source/API terms and credentials separately; do not treat the attachment’s search results as permission to ingest.

## Branch handoff status

- Application code changes: none.
- Handoff document: this file.
- Tests/build: see the table above; the compliance implementation and normal production build remain unverified.
- Commit and GitHub push: completed on `codex/build-repair-and-validation`; the branch is published. This is a documentation-only handoff, not an application-code integration PR.
- Pull request: not opened because the application implementation and full build remain unverified. [Create a pull request](https://github.com/placedonLaw/Placedon-Law--v1.2-/pull/new/codex/build-repair-and-validation) after the code owner reviews the handoff and confirms the integration plan.
- Production deployment: not performed.
