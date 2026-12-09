-- Decision D7: the assigned technician starts the job (draft -> in_progress)
-- with "Start job" in the app. Record when and by whom.

alter table public.assignments
  add column started_at timestamptz,
  add column started_by uuid references public.profiles (id);

-- Stamp started_at/by on the first move to in_progress; technicians may not
-- skip a step (draft -> completed) or touch cancelled jobs.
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

  if tg_op = 'UPDATE' and private.staff_role() = 'technician'
     and not ((old.status = 'draft'       and new.status in ('draft', 'in_progress'))
           or (old.status = 'in_progress' and new.status in ('in_progress', 'completed'))) then
    raise exception 'Technicians can only start (draft -> in_progress) or complete (in_progress -> completed) a job'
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

drop trigger assignments_guard_technician on public.assignments;
create trigger assignments_guard_technician before update on public.assignments
  for each row execute function private.guard_technician_columns(
    'status', 'started_at', 'started_by', 'completed_at', 'completed_by');

drop policy "technician can complete assigned assignment" on public.assignments;
create policy "technician can start or complete assigned assignment" on public.assignments
  for update to authenticated
  using (private.is_assigned(id) and status in ('draft', 'in_progress') and deleted_at is null)
  with check (private.is_assigned(id) and status in ('in_progress', 'completed'));
