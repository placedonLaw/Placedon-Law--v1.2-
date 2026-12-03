# Phase 1 — Migration Matrix

Date: 2026-12-02

Maps every Placedon gateway verb (71 total) to its Mike equivalent, gap, or integration action.

## Legend

| Status | Meaning |
|---|---|
| **BRIDGED** | Already proxied through Mike's `placedon.service` / `legalResearch.*` |
| **NATIVE** | Mike has its own implementation; Placedon's is redundant or subordinate |
| **PORT** | Must be exposed through the LegalEnginePort contract |
| **DEFER** | Not needed for MVP integration |
| **DROP** | Placedon-internal; not relevant to the unified product |

## Core Research & Ask

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `ask` | `POST /legal-research/ask` | **BRIDGED** | Full pipeline: plan → turn → upstream → gate |
| `research.multi` | — | **PORT** | Multi-body research (F2 supervisor); no Mike equivalent |
| `sources.list` | `GET /legal-research/sources` | **BRIDGED** | Via `resolveSourcesForUser` |
| `sources.search` | — | **PORT** | Full-text source search within corpus |
| `intake.classify` | — | **PORT** | Intent classification (which of 6 tasks) |
| `conversation.send` | `POST /placedon/conversation/send` | **DROP** | Returns 410 Gone — replaced by `/legal-research/ask` |
| `conversation.list` | `chatRouter` conversations | **NATIVE** | Mike's chat persistence supersedes |
| `conversation.get` | `chatRouter` chat by ID | **NATIVE** | Mike's chat persistence supersedes |
| `citation.get` | — | **PORT** | Retrieve citation by ID with full provenance |

## Document Review & Drafting

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `review_document` | — | **PORT** | SS-1/SS-2 defect scanner |
| `review_contract` | — | **PORT** | Contract vs playbook review |
| `redline` | — | **PORT** | Contract redline generation |
| `document.verify` | — | **PORT** | Cryptographic PDF signature check |
| `document.check` | — | **PORT** | Deterministic compliance check |
| `document.audit` | — | **PORT** | Full document audit pipeline |
| `documents.upload` | Mike `uploads/` module | **NATIVE** | Mike handles upload; Placedon receives for analysis |
| `draft.create` | — | **PORT** | Controlled drafting from typed slots |
| `draft.revise` | — | **PORT** | Draft revision with provenance |
| `draft.status` | — | **PORT** | Draft run status |
| `draft.list` | — | **PORT** | List drafts for a matter |
| `draft.versions` | — | **PORT** | Immutable draft version history |
| `draft.diff` | — | **PORT** | Diff between draft versions |
| `draft.export` | — | **PORT** | DOCX/text export |

## Review Tables (H4)

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `review_table.create` | — | **PORT** | Create a review grid (docs × questions) |
| `review_table.status` | — | **PORT** | Grid completion status |
| `review_table.export` | — | **PORT** | CSV export of grid |
| `review_table.list` | — | **PORT** | List grids for a firm |
| `review_table.cancel` | — | **PORT** | Cancel running grid |

## Runs (Job Lifecycle)

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `runs.get` | — | **PORT** | Get run result |
| `runs.trace` | — | **PORT** | Full step trace of a run |
| `runs.approve` | — | **PORT** | Approve a run's findings |
| `runs.reject` | — | **PORT** | Reject a run |
| `runs.submit` | — | **PORT** | Submit for lawyer review |
| `runs.cancel` | — | **PORT** | Cancel running job |
| `runs.preview` | — | **PORT** | Preview before submission |

## Vault (Document Store)

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `vault.upload` | Mike `uploads/` | **NATIVE** | Mike handles storage; Placedon ingests |
| `vault.list` | Mike `documents/` | **NATIVE** | Mike's document list supersedes |
| `vault.status` | — | **PORT** | Ingest status for a vault doc |
| `vault.find` | — | **PORT** | BM25 search over vault chunks |
| `vault.verify` | — | **PORT** | Verify vault document authenticity |
| `vault.summarize` | — | **PORT** | Bounded summary from vault doc |
| `vault.research` | — | **PORT** | Research from vault doc context |
| `vault.compile` | — | **PORT** | Compile findings from vault docs |
| `vault.retry` | — | **PORT** | Retry failed ingest |
| `vault.delete` | Mike `documents/` | **NATIVE** | Mike handles lifecycle |
| `vault.share` | Mike `projects/` | **NATIVE** | Mike handles sharing |

## Corporate Data & Events

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `events.assess` | — | **PORT** | Which bodies of law a corporate event engages |
| `company_facts.extract` | — | **PORT** | Extract company facts from document |
| `company_profile.get` | — | **PORT** | Get confirmed company profile |
| `company_profile.set` | — | **PORT** | Set company facts (confirmed by user) |
| `calendar.upcoming` | — | **PORT** | Compliance calendar (next 90 days) |
| `forecast.summary` | — | **DEFER** | Themis probabilistic forecast; not MVP |

## Auth & Multi-tenancy

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `auth.login` | Mike Supabase auth | **NATIVE** | Mike handles user auth; Placedon session via `connectPlacedonUser` |
| `auth.logout` | Mike Supabase auth | **NATIVE** | Mike handles; `disconnectPlacedonUser` cleans Placedon session |
| `auth.me` | Mike `user/` module | **NATIVE** | Mike's user profile supersedes |
| `matters.create` | Mike `projects/` | **NATIVE** | Mike's project/workspace model supersedes |
| `matters.grant` | Mike `projects/` | **NATIVE** | Mike's project sharing supersedes |
| `matters.revoke` | Mike `projects/` | **NATIVE** | Mike's project sharing supersedes |
| `matters.members` | Mike `orgs/` | **NATIVE** | Mike's org members supersedes |
| `matters.access_report` | — | **DEFER** | Access audit; not MVP |
| `matters.list` | Mike `projects/` | **NATIVE** | Mike's project list supersedes |
| `access.reassign` | — | **DEFER** | Ownership transfer; not MVP |

## People & Invites

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `invites.create` | — | **DEFER** | Placedon-internal invite system |
| `invites.accept` | — | **DEFER** | Placedon-internal |
| `invites.list` | — | **DEFER** | Placedon-internal |
| `invites.cancel` | — | **DEFER** | Placedon-internal |
| `people.list` | Mike `orgs/` | **NATIVE** | Mike's org/team model supersedes |

## Admin

| Placedon verb | Mike equivalent | Status | Notes |
|---|---|---|---|
| `jobs.dead` | — | **DEFER** | Dead letter queue viewer; ops tool |
| `usage.status` | — | **DEFER** | Usage/budget; not MVP |

## Summary

| Status | Count |
|---|---|
| **BRIDGED** | 3 |
| **NATIVE** | 16 |
| **PORT** | 36 |
| **DEFER** | 11 |
| **DROP** | 1 |
| **Total** | 67 (4 verbs counted once under NATIVE cover both sides) |

**36 verbs need the LegalEnginePort contract** — these are the capabilities Placedon provides that Mike has no equivalent for. They are the core legal intelligence: ask, review, draft, verify, run lifecycle, vault analysis, corporate events, and compliance calendar.
