# Placedon

Placedon is an India-first legal research and workflow platform. It is
distributed under AGPL-3.0-only; see [LICENSE](LICENSE), [CREDITS](CREDITS.md),
and [NOTICE](NOTICE.md) for license and attribution details.

It combines a Next.js frontend, an Express backend, Supabase Auth/Postgres,
and Cloudflare R2-compatible object storage.

## Product direction and prototype status

Placedon is being developed as one India-first corporate-law and corporate-
litigation platform. The target architecture combines the existing product
experience and backend with Bumblebee's legal research, evidence, review, and
workflow capabilities as native modules in the same application. It will use
one identity, one authorization boundary, shared persistence, and internal
service calls; the conversation will not require a second Placedon login or a
remote Placedon API hop.

In this checkout, the separate Placedon login, remote gateway connector, and
remote conversation-history dependency have been removed from the active
runtime. The Express application mounts native legal-research and Draft routes
under the existing Mike-derived authentication and database boundary. Legal
research requests can be saved as user-bound runs, but no Indian source is
currently approved and connected, and no Hyderabad model route is enabled.
The source catalog therefore reports those sources unavailable and Ask cannot
produce a legal answer yet. This prototype status is not proof of a data
license, production deployment, or operational Indian-law research.

Legal inference also remains disabled by default: deployment configuration
that names a region or private model endpoint is not proof of processing
residency. No model provider may receive legal evidence until a
deployment-owned location control and data-use approval are verified.

## Prototype capabilities

- Chat with legal documents and open matters
- Review documents and apply suggested edits
- Run reusable assistant and tabular-review workflows
- Organize projects, folders, and a document library
- Optional US case-law research through CourtListener (existing prototype
  capability; not the Indian-law source of truth)
- Work from Microsoft Word with the task-pane add-in
- Run supported language models locally through Ollama

The product's intended Indian-law sources are official Indian statutes,
gazettes and court records, plus licensed providers only after their coverage,
API access, retention, citation display and AI-use rights are confirmed. See
[India-first data and platform architecture](docs/india-first-platform-architecture.md)
for the source plan, storage boundaries, scaling design and verification gates.

## Quick start

The included Docker Compose stack runs Placedon, Supabase, RustFS object storage,
and local email capture without requiring managed infrastructure.

1. Copy the local environment templates:

   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   ```

2. In `backend/.env`, set `DOWNLOAD_SIGNING_SECRET` and
   `USER_API_KEYS_ENCRYPTION_SECRET` to separate values generated with:

   ```bash
   openssl rand -hex 32
   ```

3. Add an Anthropic, Gemini, or OpenAI API key to `backend/.env`, unless you
   plan to use Ollama exclusively.

4. Build and start the stack:

   ```bash
   docker compose up --build
   ```

5. Open [http://localhost:3000](http://localhost:3000) and create an account.

To stop, run `npm run stack:down` rather than `docker compose stop`: stopped
containers are never removed on their own and keep images and volumes in use.
See "Stop and clean up" in `docs/local-development.md`.

The bundled credentials and infrastructure are intended for local development
only. See [Local development](docs/local-development.md) for service endpoints,
authentication behavior, Ollama setup, and first-run guidance.

### Deploy on Vercel

To run Placedon without Docker or servers of your own, deploy it to Vercel with a
Marketplace Supabase project for the database, sign-in and files. See
[Deploy on Vercel](docs/vercel.md) for the one-click button and its limits.
Open your new deployment as soon as it is ready: its first visitor creates
the first account.

### Telemetry

Placedon sends no error reports by default. Configure SENTRY_DSN and
FRONTEND_SENTRY_DSN with a Sentry project you control to enable reporting. Development builds (`next dev`,
the backend run from source, the add-in's dev server) send nothing unless you
set a DSN yourself. Set `SENTRY_DISABLED=true` to keep reporting off. The
backend's structured logs and counters are sent only if you set
`SENTRY_LOGS=on`. Both
take effect at runtime for the published images as well, because browser
reports travel through the Next server. See the
[observability guide](docs/observability.md) for the exact policy, per-runtime
variables, and the [Sentry data audit](docs/sentry-data-audit.md).

## Repository

| Path | Purpose |
| --- | --- |
| `frontend/` | Next.js web application |
| `backend/` | Express API, document processing, and database access |
| `word-addin/` | Microsoft Word task-pane add-in |
| `backend/schema.sql` | Complete schema for fresh databases |
| `backend/migrations/` | Dated migrations for existing deployments |
| `docker-compose.yml` | Local application and infrastructure stack |
| `docs/` | Development, deployment, testing, and feature guides |

## Documentation

- [Documentation index](docs/README.md)
- [Local development](docs/local-development.md)
- [Co-founder staging testing](docs/integration/STAGING_COFOUNDER_TESTING.md)
- [Manual and production deployment](docs/deployment.md)
- [Troubleshooting](docs/troubleshooting.md)
- [MCP connectors](docs/connectors.md)
- [Google Workspace: Drive, Gmail, and Calendar](docs/google-workspace.md)
- [CourtListener integration](docs/courtlistener.md)
- [India-first data and platform architecture](docs/india-first-platform-architecture.md)
- [Microsoft Word add-in](word-addin/README.md)
- [Tamper-evident exports](docs/tamper-evident-exports.md)
- [Safe local testing](docs/safe-local-testing.md)
- [Preset contract templates and publisher credits](docs/preset-templates.md)
- [End-to-end testing and CI](docs/e2e-ci.md)
- [Contributing](CONTRIBUTING.md)
- [Open-source credits](CREDITS.md)
- [Security policy](SECURITY.md)

## System workflows

The upstream system assistant and tabular-review workflows are maintained in the
[`Open-Legal-Products/mike-workflows`](https://github.com/Open-Legal-Products/mike-workflows)
repository. See [Contributing](CONTRIBUTING.md#mike-workflows) for how they are
packaged and synchronized with this application.

## License

Placedon is available under the [GNU Affero General Public License v3.0](LICENSE).
Bundled [public contract templates](docs/preset-templates.md#maintaining-the-catalog)
retain their publishers' separate licenses and notices.
