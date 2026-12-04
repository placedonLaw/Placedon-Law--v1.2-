# Phase 5 — Hyderabad hosting and rollout plan

Date: 2026-12-04  
Status: **Hyderabad staging provisioned; synthetic upload path verified; production readiness not established**
Data boundary: **Hyderabad only** for confidential document contents, auth data,
database records, inference requests, and derived artifacts.

## Decision

Run Placedon's authenticated application and data plane in Azure India South
Central (`indiasouthcentral`, Hyderabad). Use Bluehost only for registrar/DNS
or a static marketing site that receives no account or matter data. Do not use
managed Supabase, Vercel, or the existing UAE PostgreSQL server for any
confidential Placedon request or record: their available execution/data
regions do not meet the owner's Hyderabad-only boundary.

This is one Placedon product and one application backend. The Supabase
Auth/PostgREST protocol is an implementation dependency of the current Mike
derived backend, not a second legal product or a remote Bumblebee gateway. The
protocol services must either run privately in Hyderabad or be replaced behind
the current adapters before they can be removed.

## Current verified inventory

Read-only Azure inventory found the following in resource group
`placedon-prod`:

| Resource | Current region/state | Deployment use |
| --- | --- | --- |
| `placedon-api-hyd` App Service | India South Central / Running | Existing workload; ownership and settings not inspected |
| `placedon-law-api` App Service | India South Central / Running | Existing workload; ownership and settings not inspected |
| `placedon-plan` App Service plan | India South Central / Basic B1 / one worker | Existing plan; not assumed sufficient for production scale |
| `placedonfileshyd` StorageV2 | India South Central | Existing blob account; no keys or file contents inspected |
| `placedon-pg-uae` PostgreSQL Flexible Server | UAE North / Ready | **Do not connect or use for Placedon under this policy** |

Azure's subscription provider and SKU APIs report Azure Database for
PostgreSQL Flexible Server support in India South Central, including
`Standard_B1ms`. Microsoft's public PostgreSQL region table is not fully in
sync with that subscription capability result; actual provisioning and quota
must be verified in the isolated staging resource group before relying on it.
Azure Container Apps did not appear in the subscription's India South Central
provider locations, so the initial design uses App Service for containerized
web/worker/protocol processes rather than assuming Container Apps is
available.

Production settings and database contents have not been read or changed.

## Staging execution update — 4 December 2026

The isolated resource group `placedon-hyd-staging-20261204` is provisioned in
Azure India South Central. It contains a staging web app at
`https://placedon-hyd-stg-web-1204.azurewebsites.net`, a private API/worker VM,
a private PostgreSQL server, and a private Blob account/container. The web app
is VNet-integrated; storage public network access and anonymous Blob access are
disabled. No production resource was modified.

Verified evidence:

- Staging web routes `/` and `/login` returned HTTP 200; `/api/auth/options`
  enabled password signup and disabled unconfigured Google/SSO options.
- A synthetic staging identity signed up and logged in. Its `.invalid` email
  is non-routable and confirmation is staging-only; it is not a customer
  account or a usable mailbox.
- The staging database reports **213 migrations recorded, 0 pending**.
- A synthetic PDF uploaded through the authenticated web API, transferred to
  private Blob storage, completed on its first completion request (HTTP 200),
  and reached `completed` after two worker-status polls.
- That live check exposed an Azure SDK response-shape mismatch: missing blobs
  reported `BlobNotFound` in response details/headers rather than `.code`.
  Commit `cf46dd6` fixes the adapter to recognize those locations while still
  propagating `ContainerNotFound`. Backend and frontend CI jobs for run
  `47292748584` both completed successfully.
- The synthetic login is stored locally at
  `/tmp/placedon-hyd-staging-test-login.json` with mode 0600. Do not commit it
  or paste its password into this report.

The upload check exercised the staging HTTP/API/Blob/worker path. It did not
verify the visible browser workflow, refresh/logout, matter authorization,
draft/version history, deletion, backup/restore, or load capacity. These remain
open acceptance gates. On 2026-12-04, commit `c640de2` deployed the versioned,
attributed five-statute Indian corporate-law corpus and deterministic evidence
retrieval to the isolated staging API/worker and web app. A live authenticated
synthetic API check created a chat, retrieved six Ask passages and twelve Deep
Research passages for Companies Act section 135, and saved both runs with
provenance. Both were blocked before generation with
`MODEL_ROUTE_NOT_APPROVED`; zero claims and no model calls were recorded. The
synthetic QA login, authenticated source catalog, and saved run-history APIs
returned HTTP 200; the catalog exposed the corpus but kept generated-answer
readiness false. The visible browser interaction, broad public-web search, and
lawyer review were not verified. See `INDIAN_LEGAL_RAG.md` for the dataset
license, source provenance, retrieval limits, and test evidence.

### Staging release verification — 5 December 2026

After PR #15 merged, the isolated staging API and worker were redeployed from
`main` commit `7c1465de585a6d183377bca71a6aba3ef4312a6c`. The Next.js
standalone frontend bundle for that same commit was deployed to
`placedon-hyd-stg-web-1204`; Azure reported `RuntimeSuccessful` with one
successful instance and no failed instances. The bundle was checked for the
configured standalone startup path and contained no `.env` files. Public
`/login` and `/api/health` returned HTTP 200 after restart, and the health body
was `{ "ok": true }`.

This confirms the staged release and basic reachability only. It does not
supersede the unanswered acceptance gates below: authenticated multi-user
organization/matter access, generated model answers, public-web search,
document review/redlines, Word editing, backup/restore, and load testing.
Production resources were not changed. See
[`STAGING_COFOUNDER_TESTING.md`](STAGING_COFOUNDER_TESTING.md) for the safe
co-founder test procedure and the distinction between hosted staging and
per-laptop Docker data.

### Browser and feature smoke check

The staging browser smoke test signed in with the synthetic identity, completed
the four onboarding steps without adding a model key, and reached the Assistant
screen. The visible Ask composer accepted a synthetic prompt but the request
returned HTTP 400: “Select a model before sending a message.” No model answer
was generated. This confirms the screen is reachable
and fail-closed; it does **not** demonstrate a working answer-generation path.

The Drafts page loaded and correctly showed no saved drafts. The Library page
listed the synthetic PDFs, including the recent uploaded file. Draft
generation, document analysis/redlines, and document-version workflows cannot
be confirmed without an approved model configuration and appropriate synthetic
fixture documents. The Word add-in server suite passed 4/4 tests, covering its
health/task-pane response and API streaming proxy. Office-hosted Word sign-in,
editing, and redline application were not exercised; the add-in dependencies
are not installed in this checkout.

### Vercel boundary check

The existing Vercel project `placedon-legal` currently serves the public
marketing pages on `https://placedon.com`, but the same production domain also
serves `/login` (a credential form), `/app` (redirects to `/login`), and a
waitlist form. The inspected production deployment config selects Vercel region
`bom1` (Mumbai). Therefore this is not currently a marketing-only host under
the Hyderabad-only policy. The waitlist also collects contact details; its
storage/processor path was not traced. No Vercel deployment or route was
changed during this check.

Separately, this repository's root `vercel.json` describes a full web + API +
worker deployment and pins its daemon to `iad1` (US). Do not use that config to
deploy the authenticated product to Vercel. The marketing project and this
repo's full-stack Vercel configuration are distinct deployment targets and
must not be conflated.

## Target architecture

```mermaid
flowchart LR
  Browser[Lawyer browser] -->|HTTPS, custom domain| Web[Next.js App Service\nHyderabad]
  Web -->|same-origin authenticated requests| API[Placedon Express API\nHyderabad]
  API --> Auth[Private GoTrue/Auth endpoint\nHyderabad]
  API --> Rest[Private PostgREST endpoint\nHyderabad]
  Rest --> DB[(Azure PostgreSQL Flexible Server\nprivate networking, Hyderabad)]
  API --> Blob[(Azure Blob Storage\nprivate access, Hyderabad)]
  API --> Worker[Dedicated Placedon worker\nHyderabad]
  Worker --> DB
  Worker --> Blob
  Vault[Key Vault + managed identities] -. secret references .-> Web
  Vault -. secret references .-> API
  Vault -. secret references .-> Worker
  DNS[Bluehost DNS only] --> Web
```

All app, API, worker, identity, database, storage, backups, and telemetry
resources must be region-checked before deployment. Do not add a global CDN,
edge function, third-party auth, or external object store to the confidential
request path. The initial public host should terminate TLS at the Hyderabad
Azure app service/custom-domain endpoint. DNS can remain at Bluehost without
proxying the application.

## Service mapping

| Capability | Hyderabad implementation | Current code boundary / work |
| --- | --- | --- |
| Web app | Azure Linux App Service | Build and deploy frontend image; same-origin API URL |
| HTTP API | Azure Linux App Service | Existing Express image and current native Placedon modules |
| Durable background jobs | Separate App Service worker process (`WORKERS_MODE=none`) | Existing `backend/src/worker.ts`; use Postgres-backed queue first, no Redis requirement |
| SQL | New Azure PostgreSQL Flexible Server in staging | Apply `backend/migrations/` with `backend/scripts/migrate.sh`; do not use `schema.sql` to upgrade existing data |
| Auth + REST data API | Private Hyderabad deployment of the current GoTrue/PostgREST-compatible contracts | Validate service role and user JWT/RLS behavior; don't remove the protocol until all backend callers have a replacement |
| Document storage | Hyderabad StorageV2 with a private container and private endpoint | `STORAGE_DRIVER=azure` uses `StorageAdapter`, managed identity, API-streamed size/type-checked uploads, and short-lived HMAC download capabilities streamed by the private backend; browsers never need a public Blob endpoint or storage SAS |
| Secrets | Azure Key Vault references + managed identity | Secret names and values stay out of source, logs, and reports |
| Logs/metrics | Region-appropriate Azure Monitor / Application Insights | Preserve existing Sentry privacy filtering; do not emit prompt, document, credentials, or user email |
| DNS | Bluehost DNS records to Azure App Service | No Bluehost proxy or app runtime in the confidential path |

The web/API/worker can share an App Service plan in development. Production
must have separately sized plans or an equivalent isolation decision based
on load testing; the current Basic B1 plan with one worker is not accepted as
a production capacity decision.

## Data flow and security invariants

1. The browser authenticates once through the Placedon app. Every API request
   retains the authenticated user's organization/matter authorization. A
   service-role credential may only initialize narrowly scoped infrastructure
   or a request-bound database client; never use a fixed actor for a user's
   Ask, upload, draft, or review action.
2. The API issues short-lived, single-object upload capabilities only after
   access checks. Azure uploads stream through the API and commit the block
   blob only after validating the signed byte count and declared content type.
   Download links are short-lived HMAC capabilities redeemed through the
   private backend; Blob containers and endpoints remain private.
3. API and worker reach the database and Blob service over private endpoints
   where supported. Use TLS, managed identity, least-privilege data roles,
   Key Vault references, and separate staging/production identities.
4. Database migrations run against an empty staging database first. Re-run
   schema drift and RLS/auth integration suites. No production migration runs
   until the exact target is confirmed, backup is verified, and rollback is
   documented.
5. Backup retention and region are set explicitly. Do not enable geo-redundant
   backups if they would place confidential data outside Hyderabad. Run a
   restore exercise into a Hyderabad staging target before launch.
6. App Insights/Sentry receive only allowlisted operational metadata. Prompt
   text, document bodies, API keys, access tokens, and raw auth/JWT claims are
   never telemetry fields.

## Ordered acceptance gates

### Gate 0 — Code and CI baseline

- [x] PR #2 backend CI passes.
- [x] PR #2 frontend coverage, lint, typecheck, build, and catalog build pass.
- [ ] Review/merge the code PR before production deployment.
- [ ] Keep Ask fail-closed until a source and Hyderabad inference route are
  separately approved.

### Gate 1 — Storage adapter

- [x] Implement Azure Blob adapter behind `StorageAdapter` and select it only
  with `STORAGE_DRIVER=azure`.
- [x] Use `DefaultAzureCredential`/managed identity; no long-lived storage
  account key is added to app settings.
- [x] Preserve private objects, TTL-bound transfers, safe content disposition,
  explicit BlobNotFound semantics, streamed reads, and pagination.
- [x] Add mocked adapter and exact-size upload tests; Azure emulator/live
  integration remains pending and must use synthetic files only.

### Gate 2 — Isolated Hyderabad staging

- [x] Create dedicated `placedon-hyd-staging-20261204`; leave
  `placedon-prod` untouched.
- [x] Provision Hyderabad staging web/API/worker, PostgreSQL, private Blob,
  and the Auth/PostgREST-compatible services needed by the current app.
- [x] Keep staging storage private and use managed identities for Blob access.
- [ ] Finish independent review of network rules, Key Vault usage, TLS/custom
  domain, and least-privilege role assignments before calling the environment
  production-ready.

### Gate 3 — Identity, database and worker

- [x] Apply the complete schema on the empty Hyderabad staging database;
  213 migrations are recorded and 0 remain pending.
- [x] Verify staging signup and password sign-in with a synthetic identity.
- [x] Verify a synthetic upload is processed by the staging worker.
- [ ] Verify email confirmation, refresh, logout, RLS, organization/matter
  authorization, and request identity propagation.
- [ ] Run the backend SQL/integration suites against staging; verify retry,
  duplicate delivery, restart, and drain behavior.
- [ ] Verify backup retention and complete a Hyderabad-only restore exercise.

### Gate 4 — Synthetic browser flow

- [ ] Exercise the visible browser flow: login → create matter → upload →
  inspect → draft/version history → download → delete using synthetic data.
- [x] Verify the authenticated HTTP upload path through Blob sealing and
  worker completion with a synthetic PDF.
- [ ] Verify web, API, database, Blob, worker, and telemetry requests stay in
  India South Central for all confidential payloads.
- [ ] Load-test parallel uploads, worker backlog, and query latency; right-size
  capacity from evidence, not guesses.

### Gate 5 — Production cutover readiness

- [ ] Confirm source rights and model processing geography independently.
- [ ] Confirm production capacity, alerting, incident response, key rotation,
  backup retention, tested restore, DPDP/data-retention controls, and support
  runbooks.
- [ ] Inventory and identify any data on `placedon-pg-uae`; do not export or
  delete it without a separately reviewed migration/deletion plan.
- [ ] Require owner approval immediately before the production cutover.

## Rollback and cutover rule

Staging must use separate app names, identities, database, and container from
production. Production cutover is a blue/green deployment: deploy a versioned
image, run migrations with a reviewed rollback plan, verify health and
synthetic checks, then move the Azure App Service/custom-domain routing.
Retain the prior image and database backup. Never use a cross-region replica
or silently fall back to Mumbai, UAE, US, a public model, or a local model.

## Remaining blockers

- Browser-visible end-to-end checks, RLS/matter authorization, full worker
  recovery suites, private-network audit, and backup/restore remain incomplete.
- The authenticated conversation cannot generate answers until a model is
  configured; the current UI returns `model_required`. No legal source or
  Hyderabad inference route is approved/configured.
- Move `/login` and `/app` off the public Vercel site or route them to a
  production Hyderabad app before describing Vercel as marketing-only. Review
  the waitlist data path and privacy notice separately.
- Existing Azure App Service ownership/settings were intentionally not
  inspected; don't overwrite either running app.
- The attributed Indian corporate-law corpus is deployed to isolated staging
  and authenticated Ask/Deep Research evidence retrieval was verified by API.
  No approved Hyderabad generative inference route is configured, so generated
  legal answers remain unavailable.
- Bluehost/Vercel/Supabase project ownership and billing details have not been
  verified. They are not prerequisites for the Azure Hyderabad staging path.
