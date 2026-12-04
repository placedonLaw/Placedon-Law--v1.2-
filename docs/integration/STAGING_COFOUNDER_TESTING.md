# Placedon co-founder staging test guide

Date: 2026-12-05  
Environment: isolated Hyderabad staging only  
Staged application commit: `7c1465de585a6d183377bca71a6aba3ef4312a6c`

## Open the shared staging app

Use the same HTTPS address from each co-founder laptop:

<https://placedon-hyd-stg-web-1204.azurewebsites.net/login>

Use a separate named account for each person. Do not share a master login: a
shared identity would make actions indistinguishable in the audit trail. The
staging signup flow is enabled for synthetic testing. Do not upload customer
documents or enter real client or matter information. The hosted app and its
backend/database are shared; personal Docker stacks are not.

The latest staged frontend and backend are deployed from merged `main` commit
`7c1465d`. After deployment, `/login` and `/api/health` returned HTTP 200, and
the health response was `{ "ok": true }`. This verifies the site and health
route respond; it does not verify sign-in, organization membership, source
retrieval, generated answers, drafts, or Word editing.

## What can be tested today

- Open the login page and create/use an individual synthetic staging account.
- Inspect the application shell and available pages.
- Use only synthetic fixtures and stop if a page reports that the backend,
  source, or model is unavailable.

Generated legal answers and Deep Research answer generation remain unavailable
until an approved Hyderabad inference route is configured. Public-web search
also remains disabled until its provider key is rotated and the source/cache
approvals are configured. A visible source label or HTTP 200 health response
does not mean that source is connected or usable. Organization invitations and
cross-user matter authorization have not passed end-to-end verification, so do
not place confidential material in staging.

## Run an isolated Docker copy

Docker on each laptop creates a separate local database, object store, and
account set. It is useful for local UI and development checks, but it does not
share conversations or organizations with another laptop or with hosted
staging.

```bash
git clone https://github.com/placedonLaw/Placedon-Law--v1.2-.git
cd Placedon-Law--v1.2-
git switch main
git pull --ff-only origin main
cp .env.example .env
cp backend/.env.example backend/.env
```

Set the local-only secrets in `backend/.env` as described in
[`../local-development.md`](../local-development.md), then start the stack:

```bash
docker compose up --build
```

Open <http://localhost:3000>. Local registration email is captured by Mailpit
at <http://localhost:8025>. Never expose the Docker service ports to the public
internet or commit either `.env` file. To stop the stack, run
`docker compose down` (volumes remain); use the repository's documented cleanup
command when the local data is no longer needed.

## Updating GitHub and hosted staging

Push code to a branch and merge it through a pull request. A GitHub push or
merge does **not** automatically deploy this repository to Azure; no Azure
deployment workflow is configured. Staging releases currently require the
operator steps in [`PHASE_5_HYDERABAD_HOSTING.md`](PHASE_5_HYDERABAD_HOSTING.md).
Do not use the production resource group for a staging test. Do not place API
keys, passwords, local `.env` files, or client data in commits or pull-request
logs. Rotate any provider key that has been pasted into chat or a public
repository before enabling its integration.
