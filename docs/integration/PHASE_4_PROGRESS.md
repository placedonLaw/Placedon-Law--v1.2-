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

- No Indian legal-law or court source is connected or approved for the intended
  retrieval, AI processing, excerpt display, caching, and retention uses.
- No production-approved Hyderabad generative model route is configured.
- No end-to-end legal answer has been verified. Until both source and model
  policy gates pass, the UI must remain unavailable for research submission.
- The Draft shelf is not the full Placedon draft lifecycle: reviewer identity,
  matter authorization, version diff, conflict recovery, export, and approval
  workflow still need implementation and verification.
- Production migration, deployment, backups, restore, monitoring, security
  review, concurrency/load evaluation, and operational runbooks are not
  verified by local tests.

## Verification performed for this branch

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
