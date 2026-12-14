# Matter Workspace Design — Law Firm Evolution

**Date:** 2026-12-14
**Status:** Phase 1 — System Audit + Gap Analysis

---

## 1. Current System Capabilities (Audit)

The existing system already implements the core of a matter workspace:

### What exists

| Concept | Implementation | Table/Module |
|---------|---------------|--------------|
| **Law firm** | `organizations` with owner/admin/member roles | `organizations`, `org_members` |
| **Matter** | `projects` with `cm_number`, `practice`, `org_id` | `projects` |
| **Access control** | 3-tier roles (owner/editor/viewer) + deny overrides | `project_access_grants`, `project_org_access_overrides`, `lib/permissions.ts` |
| **Conversations** | `chats` scoped to project + org | `chats` |
| **Documents** | Versioned documents with edits, organized in folders | `documents`, `document_versions`, `project_subfolders` |
| **Legal research** | Research runs tied to chat/project/org with status lifecycle | `legal_research_runs` |
| **Drafts** | Draft documents module | `modules/drafts` |
| **Workflows** | Reusable workflow templates | `workflows`, `mike_workflows` |
| **Playbooks** | Guided legal playbooks | `modules/playbooks` |
| **Tabular review** | Structured document analysis | `modules/tabular` |
| **Audit log** | Organization-scoped event log with CSV export | `modules/audit`, `lib/auditExport` |
| **Visibility** | Private (shared-only) or organization-wide | `projects.visibility` |

### Capability matrix (already enforced)

```
viewer  → project.view (read docs/chats/reviews, download)
editor  → content.edit (upload, chat, run extractions, push versions)
          docs.organize (rename/move documents and folders)
owner   → access.manage (sharing, access grants)
          container.delete (delete the project)
```

### What's missing for law-firm matter workspaces

| Gap | Severity | Description |
|-----|----------|-------------|
| **Client entity** | P1 | No grouping of matters by client. Projects belong directly to orgs. |
| **Matter metadata** | P2 | Only `cm_number` + `practice`. Missing: matter type, status, jurisdiction, responsible attorney, supervising partner, billing reference, open/close dates. |
| **Ethical walls** | P1 | Deny overrides exist per-member but no conflict-screening workflow, no wall group concept, no audit trail of wall decisions. |
| **Approval workflows** | P2 | Drafts module exists but no structured review → approve → finalize chain with sign-off records. |
| **Matter-scoped research** | P3 | Legal research runs are per-chat; no aggregated matter-level research view or precedent library per matter. |
| **Confidentiality labels** | P2 | No document classification (privileged, work product, confidential, public). |
| **Matter lifecycle** | P2 | No explicit open → active → on-hold → closed → archived states with transition rules. |
| **Time/billing integration hooks** | P3 | No integration surface for external billing systems. |

---

## 2. Architecture Decision: Extend, Don't Replace

**Decision:** Evolve the existing `projects` table into a matter workspace by adding columns and sibling tables. Do NOT create a parallel `matters` table or a new backend module.

**Rationale:**
- `projects` already carries `cm_number`, `practice`, `org_id`, and the full access control model
- 463 backend test files depend on the project model
- Frontend routes are built around `/projects/[id]`
- The access control system in `lib/access.ts` and `lib/permissions.ts` is battle-tested
- Adding columns + sibling tables preserves all existing behavior

---

## 3. Data Model Evolution

### 3A. Client entity (new table)

```sql
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  client_number text,  -- firm's internal client ID
  industry text,
  jurisdiction text,   -- primary jurisdiction
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(org_id, client_number)
);
```

Add FK on projects: `client_id uuid references public.clients(id) on delete set null`.

### 3B. Matter metadata (new columns on projects)

```sql
alter table public.projects add column if not exists
  client_id uuid references public.clients(id) on delete set null;
alter table public.projects add column if not exists
  matter_type text;  -- litigation, transactional, advisory, regulatory, insolvency
alter table public.projects add column if not exists
  matter_status text not null default 'active'
    check (matter_status in ('intake', 'active', 'on_hold', 'closed', 'archived'));
alter table public.projects add column if not exists
  jurisdiction text;
alter table public.projects add column if not exists
  responsible_attorney_id uuid references auth.users(id) on delete set null;
alter table public.projects add column if not exists
  supervising_partner_id uuid references auth.users(id) on delete set null;
alter table public.projects add column if not exists
  billing_reference text;
alter table public.projects add column if not exists
  opened_at timestamptz;
alter table public.projects add column if not exists
  closed_at timestamptz;
```

### 3C. Ethical walls (new table)

```sql
create table public.ethical_walls (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  reason text not null,  -- conflict description
  created_by uuid references auth.users(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Members who are BLOCKED from seeing the walled matters
create table public.ethical_wall_members (
  id uuid primary key default gen_random_uuid(),
  wall_id uuid not null references public.ethical_walls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(wall_id, user_id)
);

-- Matters protected by this wall
create table public.ethical_wall_matters (
  id uuid primary key default gen_random_uuid(),
  wall_id uuid not null references public.ethical_walls(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(wall_id, project_id)
);
```

The access check in `lib/access.ts` gains one additional gate: before returning a project role, check whether the caller is on any active ethical wall that covers the project. If so, return `null` (no access), regardless of org membership or direct grants.

### 3D. Document confidentiality labels (new column)

```sql
alter table public.documents add column if not exists
  confidentiality text not null default 'internal'
    check (confidentiality in (
      'privileged',       -- attorney-client privilege
      'work_product',     -- attorney work product doctrine
      'confidential',     -- firm-internal confidential
      'internal',         -- standard internal (default)
      'public'            -- cleared for external sharing
    ));
```

### 3E. Approval chain (new tables)

```sql
create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  document_version_id uuid not null references public.document_versions(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.approval_decisions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.approval_requests(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  decision text not null check (decision in ('approve', 'reject', 'request_changes')),
  notes text,
  created_at timestamptz not null default now()
);
```

---

## 4. Implementation Phases

### Phase 2: Matter model (the lazy version)

Add `client_id`, `matter_type`, `matter_status`, `jurisdiction`, `responsible_attorney_id`, `supervising_partner_id`, `billing_reference`, `opened_at`, `closed_at` columns to `projects`. Create `clients` table. One migration, one schema.sql update. Update `createProject` and `updateProject` to accept the new fields. Frontend: add fields to the project create/edit modal.

**Scope:** ~200 lines backend, ~100 lines frontend, ~50 lines migration.

### Phase 3: Conversation context

Chats already carry `project_id`. The gap is surfacing matter context to the LLM. Extend `buildProjectDocContext()` in `chat.prepare.ts` to include matter metadata (client name, practice area, jurisdiction, matter type) in the system prompt when the chat belongs to a project. This gives the assistant context about the matter it's working in.

**Scope:** ~30 lines in `chat.prepare.ts`.

### Phase 4: Ethical walls

New `ethical_walls`, `ethical_wall_members`, `ethical_wall_matters` tables. One new backend module (`modules/ethical-walls/`). One gate added to `lib/access.ts:checkProjectAccess`. Frontend: wall management UI under org settings.

**Scope:** ~400 lines backend, ~300 lines frontend, ~80 lines migration.

### Phase 5: Approval workflows

New `approval_requests` and `approval_decisions` tables. Extend the drafts module to support approval chains. Frontend: approval UI on the document version detail page.

**Scope:** ~300 lines backend, ~200 lines frontend, ~40 lines migration.

### Phase 6: Confidentiality and audit

Add `confidentiality` column to `documents`. Extend the audit module to log ethical-wall decisions and approval actions. Frontend: confidentiality badge on documents, filter by confidentiality level.

**Scope:** ~150 lines backend, ~100 lines frontend, ~20 lines migration.

---

## 5. What NOT to build (YAGNI)

- **Separate matter entity** — projects ARE matters; renaming wastes 463 test files
- **Custom RBAC engine** — the existing owner/editor/viewer + deny model covers law-firm needs
- **Billing/timekeeping** — integration hooks only; actual billing belongs in dedicated systems
- **Conflict-of-interest AI** — ethical walls are manually managed; automated screening is a future product
- **Multi-jurisdiction compliance engine** — jurisdiction is metadata, not a rules engine
- **DMS integration** — document management is already built; external DMS sync is a separate product

---

## 6. Migration path

All changes are additive columns and new sibling tables. No existing column is removed or renamed. No existing API contract changes. The frontend gains new optional fields in the project modal and new pages under org settings for clients and ethical walls. Existing projects continue to work without any client or matter metadata set.

---

*Phase 1 audit complete. Ready for Phase 2 implementation.*
