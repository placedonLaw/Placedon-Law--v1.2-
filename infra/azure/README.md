# Hyderabad staging

This is an isolated staging stack in Azure's India South Central region
(Hyderabad). It is not production. It contains a private PostgreSQL Flexible
Server, private Key Vault and Blob private endpoints, and a VM-hosted Docker
stack for GoTrue Auth, PostgREST, the Express API, and its worker. The browser
frontend is an HTTPS App Service with outbound VNet integration to the VM.

## Guardrails

- Do not point these scripts at production or another resource group.
- Runtime credentials are fetched on the VM from Key Vault through its managed
  identity. Do not put credentials in source control, shell arguments, CI logs,
  or deployment output.
- The staging Auth service enables email auto-confirmation only to support a
  synthetic test identity. Do not use real user accounts or client documents.
- The app now bundles an attributed Open India Law central-statute subset for
  deterministic evidence retrieval. Broad web/case-law connectors remain
  disconnected, and generated legal answers remain unavailable until a
  Hyderabad inference route is explicitly approved.
- Use only synthetic test documents and data.

## Files

- staging.compose.yml: Auth, PostgREST, local Nginx gateway, API, and worker.
- postgres-bootstrap.sql: staging-only PostgreSQL roles and grants.
- prepare-staging-vm.sh: retrieves runtime values from Key Vault, initializes
  the isolated database, starts services, and applies the application schema
  and migrations.

The bootstrap script is intended to run from the staging VM after cloud-init
has installed Docker Compose, psql, jq, curl, and Git. Its frontend URL
and managed-identity client ID are non-secret deployment parameters. Secret
values must stay inside the VM and Key Vault.

## Verification boundary

CI validates the repository changes. A live staging check must separately
verify database migration state, Auth sign-in, API/PostgREST readiness, private
Blob upload and read, and a synthetic document-processing job. A green build
does not establish those runtime checks. No live legal answer should be used
as a staging acceptance criterion while the source and model approval gates
remain closed.
