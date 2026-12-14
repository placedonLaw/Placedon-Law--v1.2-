-- Migration date: 2026-12-14
-- Matter workspace: clients table + matter metadata on projects

-- ---------------------------------------------------------------------------
-- clients — a law firm's client entities, grouping related matters
-- ---------------------------------------------------------------------------
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(name) between 1 and 500),
  client_number text check (client_number is null or length(client_number) between 1 and 120),
  industry text check (industry is null or length(industry) between 1 and 200),
  jurisdiction text check (jurisdiction is null or length(jurisdiction) between 1 and 200),
  notes text check (notes is null or length(notes) <= 4000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clients_org_number_unique unique(org_id, client_number)
);

create index if not exists idx_clients_org on public.clients(org_id);

alter table public.clients enable row level security;
revoke all on public.clients from anon, authenticated;
grant select, insert, update, delete on public.clients to service_role;

-- ---------------------------------------------------------------------------
-- Matter metadata columns on projects
-- ---------------------------------------------------------------------------
alter table public.projects
  add column if not exists client_id uuid
    references public.clients(id) on delete set null;

alter table public.projects
  add column if not exists matter_type text
    constraint projects_matter_type_check
    check (matter_type is null or matter_type in (
      'litigation', 'transactional', 'advisory', 'regulatory',
      'insolvency', 'compliance', 'ip', 'employment', 'other'
    ));

alter table public.projects
  add column if not exists matter_status text not null default 'active'
    constraint projects_matter_status_check
    check (matter_status in ('intake', 'active', 'on_hold', 'closed', 'archived'));

alter table public.projects
  add column if not exists jurisdiction text
    constraint projects_jurisdiction_check
    check (jurisdiction is null or length(jurisdiction) between 1 and 200);

alter table public.projects
  add column if not exists responsible_attorney_id uuid
    references auth.users(id) on delete set null;

alter table public.projects
  add column if not exists supervising_partner_id uuid
    references auth.users(id) on delete set null;

alter table public.projects
  add column if not exists billing_reference text
    constraint projects_billing_reference_check
    check (billing_reference is null or length(billing_reference) between 1 and 200);

alter table public.projects
  add column if not exists opened_at timestamptz;

alter table public.projects
  add column if not exists closed_at timestamptz;

create index if not exists idx_projects_client on public.projects(client_id);
create index if not exists idx_projects_matter_status on public.projects(matter_status);
