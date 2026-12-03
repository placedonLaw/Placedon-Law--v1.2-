# Phase 5 — Hyderabad hosting and rollout plan

Date: 2026-12-04  
Status: **design approved by the owner; storage adapter implemented locally; staging not provisioned**  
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

No staging database, application, secret, DNS record, or migration has been
created. No production settings or database contents have been read.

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

- [ ] Create a dedicated `placedon-staging` resource group; leave
  `placedon-prod` untouched.
- [ ] Validate App Service, PostgreSQL Flexible Server, Blob Storage, Key Vault,
  private endpoint/DNS, TLS, and quota support in India South Central.
- [ ] Deploy staging-only web/API/worker plus Auth/PostgREST compatibility
  services using placeholder/synthetic data.
- [ ] Store secrets through Key Vault and assign managed identities narrowly.

### Gate 3 — Identity, database and worker

- [ ] Apply the complete schema on an empty Hyderabad staging database.
- [ ] Verify signup, email confirmation, sign-in, refresh, logout, RLS,
  organization/matter authorization, and request identity propagation.
- [ ] Run backend SQL/integration suites against staging; run worker retry,
  duplicate-delivery, restart, and drain checks.
- [ ] Keep database network access private; verify backups and restore.

### Gate 4 — Synthetic browser flow

- [ ] Exercise login → create matter → upload → inspect → draft/version history
  → download → delete using synthetic documents.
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

- The Hyderabad staging resource group and services are not provisioned.
- Current managed Supabase connection contracts still need an in-region
  implementation/compatibility proof.
- Azure Blob adapter is implemented locally, but not pushed or exercised against
  the actual Hyderabad storage account; identity roles, private networking,
  container configuration, and live synthetic transfer checks remain pending.
- Existing Azure App Service ownership/settings were intentionally not
  inspected; don't overwrite either running app.
- The adapter has not yet been deployed with the actual storage account's
  managed identity roles or tested against Azure using synthetic files.
- No approved Indian legal source or Hyderabad generative inference route is
  configured, so hosting alone will not make live legal answers available.
- Bluehost/Vercel/Supabase project ownership and billing details have not been
  verified. They are not prerequisites for the Azure Hyderabad staging path.
