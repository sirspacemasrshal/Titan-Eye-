-- Roles are now exactly `admin` and `service_engineer` (implementation prompt §2).
-- Renaming enum values keeps every existing profile row; only the labels change.
-- Function bodies that compare against the old labels are recreated below.
-- Helper names (private.is_management, private.guard_technician_columns, ...)
-- are kept so the existing policies and triggers stay untouched.

alter type public.user_role rename value 'management' to 'admin';
alter type public.user_role rename value 'technician' to 'service_engineer';

comment on table public.profiles is
  'Our staff (admins and service engineers). Role defaults to service_engineer; only an admin can promote.';

create or replace function private.is_management()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.staff_role() = 'admin', false)
$$;
comment on function private.is_management() is 'True for the admin role (name kept from Phase 1).';

create or replace function private.guard_technician_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  allowed text[] := tg_argv || array['updated_at'];
begin
  if private.staff_role() = 'service_engineer'
     and (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'Service engineers may only change % on %', array_to_string(tg_argv, ', '), tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create or replace function public.assignments_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.locations l
                 where l.id = new.store_location_id and l.type = 'titan_store') then
    raise exception 'Assignment store must be a Titan Eye+ store' using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' and private.staff_role() = 'service_engineer'
     and not ((old.status = 'draft'       and new.status in ('draft', 'in_progress'))
           or (old.status = 'in_progress' and new.status in ('in_progress', 'completed'))) then
    raise exception 'Service engineers can only start (draft -> in_progress) or complete (in_progress -> completed) a job'
      using errcode = 'insufficient_privilege';
  end if;

  if new.status in ('in_progress', 'completed') and new.started_at is null then
    new.started_at := now();
    new.started_by := coalesce(new.started_by, auth.uid());
  end if;

  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.completed_at := coalesce(new.completed_at, now());
    new.completed_by := coalesce(new.completed_by, auth.uid());
  elsif new.status <> 'completed' then
    new.completed_at := null;
    new.completed_by := null;
  end if;
  return new;
end;
$$;
