-- Migration date: 2026-12-14
-- Enforce organisation isolation at the database level for matter workspace
-- fields: client_id, responsible_attorney_id, supervising_partner_id.

-- 1. Constraint: projects.client_id must reference a client in the same org.
--    A personal project (org_id IS NULL) cannot have a client.
--    Uses a trigger because a composite FK requires org_id NOT NULL on both
--    sides, but projects.org_id is nullable (personal projects).

create or replace function public.check_project_client_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Allow clearing client_id.
  if new.client_id is null then
    return new;
  end if;

  -- Personal projects cannot have a client.
  if new.org_id is null then
    raise exception 'personal projects cannot reference a client'
      using errcode = '23514';  -- check_violation
  end if;

  -- Cross-org assignment: the client must belong to the same org.
  if not exists (
    select 1 from public.clients
    where id = new.client_id and org_id = new.org_id
  ) then
    raise exception 'client does not belong to the project organisation'
      using errcode = '23503';  -- foreign_key_violation
  end if;

  return new;
end;
$$;

drop trigger if exists trg_project_client_org on public.projects;
create trigger trg_project_client_org
  before insert or update of client_id, org_id on public.projects
  for each row
  when (new.client_id is not null)
  execute function public.check_project_client_org();

-- 2. Constraint: responsible_attorney_id and supervising_partner_id must be
--    members of the project's organisation. Personal projects cannot have them.

create or replace function public.check_project_person_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- responsible_attorney_id
  if new.responsible_attorney_id is not null then
    if new.org_id is null then
      raise exception 'personal projects cannot have a responsible attorney'
        using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.org_members
      where org_id = new.org_id and user_id = new.responsible_attorney_id
    ) then
      raise exception 'responsible attorney is not a member of the project organisation'
        using errcode = '23503';
    end if;
  end if;

  -- supervising_partner_id
  if new.supervising_partner_id is not null then
    if new.org_id is null then
      raise exception 'personal projects cannot have a supervising partner'
        using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.org_members
      where org_id = new.org_id and user_id = new.supervising_partner_id
    ) then
      raise exception 'supervising partner is not a member of the project organisation'
        using errcode = '23503';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_project_person_org on public.projects;
create trigger trg_project_person_org
  before insert or update of responsible_attorney_id, supervising_partner_id, org_id
  on public.projects
  for each row
  when (new.responsible_attorney_id is not null or new.supervising_partner_id is not null)
  execute function public.check_project_person_org();
