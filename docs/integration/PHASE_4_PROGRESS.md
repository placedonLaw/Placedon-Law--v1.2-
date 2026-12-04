# Native Placedon Integration Status

Date: 2026-12-02

## Current implementation

The earlier HTTP gateway adapter described in the original Phase 4 report is
superseded. The current integration removes the second Placedon login, remote
gateway connector, and remote conversation-history fetch from the active
runtime. Legal research and Draft listing are native modules in Mike's
existing Express app and use its authentication and persistence boundary.

Implemented in this branch:

- Authenticated, same-origin legal-source and legal-research run endpoints.
- User-bound run persistence, bounded history pagination, and run detail.
- Deterministic task classification and workflow planning.
- Separate fail-closed retrieval, model-region, citation, and legal-review
  gates. Unavailable sources are not selectable or presented as connected.
- A native read-only Draft shelf over the Mike document-version store.
- The Placedon conversation UI, source/task controls, answer evidence trace,
  and retry of the same request after an uncertain outcome.
- A legal generation boundary that remains **blocked**: a configured region
  string and private endpoint do not attest model processing geography. The
  Ollama legal route cannot be enabled until a deployment-owned residency
  control is implemented and verified. Ollama is not a production fallback.

The current migration is `backend/migrations/20261130_01_legal_research_runs.sql`.
It must be applied and verified in each deployment database before enabling
run persistence there. Local migration status does not establish production
database status.

## Not complete / not live

- One source is available for deterministic, evidence-only retrieval: the
  locally bundled, versioned Open India Law corporate/statute slice (5 Acts,
  2,240 sections) with CC BY 4.0 attribution. It is not a case-law source and
  does not establish that every cited provision is current; the UI shows the
  retrieved passage, corpus version, and official India Code link.
- Supreme Court and High Court connectors are not connected. Their source
  cards now link to the official e-SCR and eCourts search portals for manual
  lookup only; portal results are not queried, imported, or added to a
  Placedon run. AI processing, excerpt display, bulk retrieval, and caching
  rights still need source-specific confirmation before a connector is enabled.
- Public-web search is connected to the native research route through Mike's
  existing Tavily search adapter, but remains unavailable by default. It is
  exposed as selectable research leads only when an operator has approved the
  provider/query-processing policy and a Tavily API key is available to the
  authenticated user's effective workspace. Search receives the question
  only; document content is never attached. Results are stored as run evidence
  and shown as unverified leads. Public-web results cannot be sent to an LLM
  until source processing rights are explicitly cleared. No live provider
  request has been made in this checkpoint.
- No production-approved Hyderabad generative model route is configured.
  Statute evidence retrieval can run without a model, but generated legal
  answers remain blocked; an evidence-only result is not a completed answer.
- The Draft shelf is not the full Placedon draft lifecycle: reviewer identity,
  matter authorization, version diff, conflict recovery, export, and approval
  workflow still need implementation and verification.
- Production migration, deployment, backups, restore, monitoring, security
  review, concurrency/load evaluation, and operational runbooks are not
  verified by local tests.

## Verification performed for this branch — 2026-12-02 snapshot

- Native legal-research focused suites: 80 tests passed in the reconciled
  checkout.
- Backend TypeScript build: passed after removing the retired gateway adapter
  and connection UI from the reconciliation branch.
- Model policy regression test: arbitrary private IPs/internal DNS names and
  operator-supplied region strings do not authorize legal inference.
- The local browser preview and local API health check were reachable. The
  browser showed zero ready sources and disabled Send. No question or model
  call was made.
- Billing could not be verified in AWS Settings: it requested project signup,
  listed no project, and showed usage/forecast unavailable. No production
  spend limit was established.

These checks demonstrate local implementation and fail-closed behavior only;
they do not establish production readiness or legal-answer quality.

## Source and shared-preview checkpoint — 2026-12-05

- The source catalog returns one selectable statute corpus and marks court
  portals as not connected. Public web is implemented through the native
  Tavily adapter, but remains unavailable until query processing, result
  retention, and an authenticated workspace key are all configured. Source
  selection does not imply a source was searched; a research run records the
  selected IDs and displays only passages actually retrieved.
- Added user-directed links from disconnected court-source details to the
  official [e-SCR portal](https://scr.sci.gov.in/scrsearch/) and
  [eCourts judgments portal](https://judgments.ecourts.gov.in/). The UI states
  that portal results are not imported into the conversation.
- Post-change verification: the backend legal-policy suite passed (26 tests),
  the frontend composer/source suite passed (35 tests), backend
  `tsc --noEmit` passed, and frontend `npm run typecheck` passed. A full
  production build and live source/model answer were not run.
- The local preview at `127.0.0.1:3001/assistant` and API health endpoint at
  `127.0.0.1:8000/health` responded during the final check. The running
  backend still returns the legacy source catalog, so the frontend maps only
  the two known court source IDs to fixed official HTTPS links rather than
  trusting URLs from an older or arbitrary API response. A loopback preview is
  not reachable from a co-founder's separate laptop; multi-user testing
  requires a protected shared HTTPS staging deployment with individual
  accounts. No cloud resources, billing, model calls, or database migrations
  were changed in this checkpoint.
- A synthetic browser query for the Companies Act's incorporation provision
  retrieved evidence, but ranked an Insolvency Code amendment reference first.
  The local retrieval code now scopes candidates to a uniquely named Act,
  normalizes the common `companys` typo, and boosts a heading that directly
  answers the requested topic. Unit coverage passes and a direct local query
  now returns Companies Act section 7 first, with only Companies Act results.
  The running backend has not been rebuilt from this local change, so that
  browser result is not yet verified against the corrected implementation.
- The native legal research route calls the existing Tavily adapter when
  Public web is selected with per-question consent. Query processing requires
  `PLACEDON_PUBLIC_WEB_TAVILY_APPROVED=true`; persisting result snippets also
  requires the separate `PLACEDON_PUBLIC_WEB_CACHE_EVIDENCE_APPROVED=true`.
  Both are false by default. The authenticated user/org Tavily key is resolved
  through the existing encrypted provider-key path (or server-side
  `TAVILY_API_KEY`). Public-web results remain research leads, not legal
  authority, and cannot be sent for model synthesis until source processing
  rights are explicitly cleared. Court judgment connectors remain
  disconnected. No API key was inspected, no paid search request was sent,
  and the running preview was not redeployed.
- In the same signed-in local browser session, `/drafts` displayed “The request
  could not be completed” and “Your saved drafts could not be checked”; Retry
  returned the same state. The Workflows screen loaded its seeded Mike-derived
  workflows and opened the “Draft from Template” instructions, but no workflow
  was executed. Draft generation, persistence, and upload-to-draft therefore
  remain unverified in the running stack.
- Latest targeted checks after public-web integration and review fixes:
  backend legal-policy/public-web/routes suites passed (51 tests); frontend
  legal-research/message/composer suites passed (58 tests); backend `tsc
  --noEmit` and frontend `npm run typecheck` passed; `git diff --check` passed.
  The full retrieval suite was not rerun in this checkpoint. Full builds,
  live provider calls, deployment, and external-laptop staging acceptance
  remain outstanding.

## Reconciliation note

This status supersedes the gateway-based verb table and “next steps” in the
previous version of this report. The retired `LegalEnginePort` HTTP adapter,
remote connection panel, and gateway module were removed from active source in
this branch. Historical discovery and architecture decision records remain
for traceability; they describe earlier design stages, not the current runtime.

## Setup checkpoint — 2026-12-03

- The Placedon repository is not a GitHub fork of Mike. The backend and
  frontend CI job conditions therefore skipped both jobs on the Placedon
  repository. The integration branch now includes Placedon in the job
  allowlist, and the Vercel setup note reflects that change.
- GitHub Actions run `47091255916` was a manual dispatch against the
  integration ref, but GitHub evaluated the workflow from the default branch;
  both jobs were skipped. The Placedon `main` branch and integration branch
  have no common commit, so GitHub cannot open a pull request to validate the
  new workflow. The allowlist change is pushed to the integration branch, but
  a green GitHub CI run is **not verified**.
- The frontend development server is reachable at `http://127.0.0.1:3361`
  and `/login` returned HTTP 200. This is a frontend-only preview: the API on
  port 8080 is offline, so login, authenticated routes, data persistence, and
  legal-answer generation are not verified.
- Docker reports that Docker Desktop cannot start. The documented Compose
  stack (Postgres/Auth/API, object storage, mail capture, app API) could not
  be started; no migrations or cloud resources were changed.
