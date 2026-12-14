# Matter Workspace Security — V2: Database Integrity and AI Confidentiality

> Assignment: Database Integrity and AI Confidentiality Controls  
> Date: 2026-12-14  
> Branch: `fix/matter-security-v2-db-and-ai-controls`

## Changes

### 1. Database-Level Organisation Isolation

**Migration:** `20261214_02_matter_org_isolation.sql`

Two triggers on `public.projects` enforce org-scoping at the database level,
independent of application logic:

| Trigger | Columns | Rule |
|---------|---------|------|
| `trg_project_client_org` | `client_id`, `org_id` | `client.org_id` must match `project.org_id`. Personal projects (`org_id IS NULL`) cannot have a client. |
| `trg_project_person_org` | `responsible_attorney_id`, `supervising_partner_id`, `org_id` | Each person must exist in `org_members` for the project's org. Personal projects cannot have either. |

Both use `SECURITY DEFINER` with an explicit `search_path = public` to prevent
search-path injection.

Error codes:
- `23514` (check_violation) for personal-project assignments
- `23503` (foreign_key_violation) for cross-org mismatches

These are a second line of defence behind the application-layer checks in
`updateProject` (PR #38). A direct SQL update that bypasses the API still
cannot create a cross-org assignment.

### 2. AI Provider Confidentiality Gate

**File:** `backend/src/modules/chat/chat.prepare.ts`

A fail-closed gate between `buildMatterContext()` and the message assembly:

```
buildMatterContext() → provider check → fullExtraPrompt → buildMessages()
```

**Approved providers:** `claude`, `openai`, `gemini`, `azure`, `bedrock`, `vertex`.

When matter context is non-empty and the selected model's provider is not in
`MATTER_APPROVED_PROVIDERS`:

1. The matter context is stripped (set to empty string)
2. A warning is logged
3. An audit event `matter.confidentiality_gate` is recorded with the provider,
   model, and outcome

The user's chat still proceeds — only the matter context is removed. This
prevents confidential client names, matter details, and attorney assignments
from flowing to self-hosted (ollama), third-party routing (openrouter, vercel),
or unreviewed providers (xai, mistral).

To approve a new provider, add it to `MATTER_APPROVED_PROVIDERS` after a
data-processing review.

### 3. Behavioural Tests

**File:** `backend/src/__tests__/matterWorkspaceSecurity.test.ts`

Replaced 21 structural (source-string-matching) tests with 17 behavioural
tests that call real service functions with stubbed Supabase:

| Suite | Tests | What it exercises |
|-------|-------|------------------|
| updateProject validation | 7 | Cross-org client, non-existent client, non-member attorney/partner, personal-project restrictions |
| deleteClient integrity | 1 | Conflict when matters reference the client |
| Provider confidentiality | 3 | providerForModel mapping, approved/unapproved classification |
| Zod schemas | 6 | Input validation, injection rejection, boundary values |

### 4. Audit Trail

| Event | Source | Fields |
|-------|--------|--------|
| `client.created` | clients.service | userId, orgId, title, detail |
| `client.updated` | clients.service | userId, orgId, title, detail |
| `client.deleted` | clients.service | userId, orgId, title, detail |
| `matter.updated` | projects.crud | userId, orgId, projectId, detail.changedMatter |
| `matter.confidentiality_gate` | chat.prepare | userId, orgId, projectId, chatId, detail.provider, detail.model, detail.outcome |

All events use `recordAudit` (fire-and-forget, never throws).

## What Was Not Changed

- No existing provider, source, residency, or tenant controls were weakened
- No migrations were run against production
- No frontend changes
- The IBC scope exclusion remains in place
- Existing RLS policies are unchanged
