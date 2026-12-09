-- Row Level Security.
--   * Management: full access.
--   * Technicians: read everything; write checklists, photos, item conditions
--     and handovers only on assignments that are in_progress and assigned to
--     them; may mark such an assignment completed (decision D2).
--   * anon: nothing.
-- Helpers live in schema "private", which PostgREST does not expose.

create schema if not exists private;
grant usage on schema private to authenticated;

create function private.staff_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = auth.uid() and deleted_at is null
$$;

create function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.staff_role() is not null
$$;

create function private.is_management()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.staff_role() = 'management', false)
$$;

create function private.is_assigned(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.assignment_technicians
    where assignment_id = p_assignment_id and profile_id = auth.uid() and deleted_at is null
  )
$$;

-- Technician may write to this assignment right now.
create function private.tech_can_write(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_assigned(p_assignment_id)
     and exists (select 1 from public.assignments
                 where id = p_assignment_id and status = 'in_progress' and deleted_at is null)
$$;

grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Column guard: technicians may only change the listed columns.
-- Callers without a technician profile (management, service role, seed) pass.
-- ---------------------------------------------------------------------------
create function private.guard_technician_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  allowed text[] := tg_argv || array['updated_at'];
begin
  if private.staff_role() = 'technician'
     and (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'Technicians may only change % on %', array_to_string(tg_argv, ', '), tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger assignments_guard_technician before update on public.assignments
  for each row execute function private.guard_technician_columns('status', 'completed_at', 'completed_by');

create trigger assignment_chair_units_guard_technician before update on public.assignment_chair_units
  for each row execute function private.guard_technician_columns('dismantled_at', 'installed_at');

create trigger assignment_items_guard_technician before update on public.assignment_items
  for each row execute function private.guard_technician_columns('condition', 'condition_note');

-- ---------------------------------------------------------------------------
-- Enable RLS + baseline policies on every table:
--   staff read, management write everything.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'locations', 'component_catalog', 'equipment_catalog', 'catalog_accessories',
    'chair_units', 'equipment', 'assignments', 'assignment_technicians', 'assignment_chair_units',
    'component_checks', 'assignment_items', 'item_accessory_checks', 'handovers', 'handover_lines', 'photos'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "staff can read" on public.%I for select to authenticated
         using ((select private.is_staff()))', t);
    execute format(
      'create policy "management can do everything" on public.%I for all to authenticated
         using ((select private.is_management())) with check ((select private.is_management()))', t);
  end loop;
end;
$$;

alter table public.audit_log enable row level security;
create policy "management can read audit log" on public.audit_log for select to authenticated
  using ((select private.is_management()));

-- ---------------------------------------------------------------------------
-- Technician write policies
-- ---------------------------------------------------------------------------

-- Mark own in_progress assignment completed (column guard limits it to status).
create policy "technician can complete assigned assignment" on public.assignments
  for update to authenticated
  using (private.tech_can_write(id))
  with check (private.is_assigned(id) and status in ('in_progress', 'completed'));

-- Record dismantled_at / installed_at (column guard).
create policy "technician can record chair unit progress" on public.assignment_chair_units
  for update to authenticated
  using (private.tech_can_write(assignment_id))
  with check (private.tech_can_write(assignment_id));

-- Component checklist.
create policy "technician can insert component checks" on public.component_checks
  for insert to authenticated
  with check (exists (select 1 from public.assignment_chair_units acu
                      where acu.id = assignment_chair_unit_id and private.tech_can_write(acu.assignment_id)));
create policy "technician can update component checks" on public.component_checks
  for update to authenticated
  using (exists (select 1 from public.assignment_chair_units acu
                 where acu.id = assignment_chair_unit_id and private.tech_can_write(acu.assignment_id)))
  with check (exists (select 1 from public.assignment_chair_units acu
                      where acu.id = assignment_chair_unit_id and private.tech_can_write(acu.assignment_id)));

-- Item condition (column guard: condition, condition_note only).
create policy "technician can record item condition" on public.assignment_items
  for update to authenticated
  using (private.tech_can_write(assignment_id))
  with check (private.tech_can_write(assignment_id));

-- Accessory checks.
create policy "technician can insert accessory checks" on public.item_accessory_checks
  for insert to authenticated
  with check (exists (select 1 from public.assignment_items ai
                      where ai.id = assignment_item_id and private.tech_can_write(ai.assignment_id)));
create policy "technician can update accessory checks" on public.item_accessory_checks
  for update to authenticated
  using (exists (select 1 from public.assignment_items ai
                 where ai.id = assignment_item_id and private.tech_can_write(ai.assignment_id)))
  with check (exists (select 1 from public.assignment_items ai
                      where ai.id = assignment_item_id and private.tech_can_write(ai.assignment_id)));

-- Handovers and their lines.
create policy "technician can insert handovers" on public.handovers
  for insert to authenticated
  with check (private.tech_can_write(assignment_id));
create policy "technician can update handovers" on public.handovers
  for update to authenticated
  using (private.tech_can_write(assignment_id))
  with check (private.tech_can_write(assignment_id));

create policy "technician can insert handover lines" on public.handover_lines
  for insert to authenticated
  with check (exists (select 1 from public.handovers h
                      where h.id = handover_id and private.tech_can_write(h.assignment_id)));
create policy "technician can update handover lines" on public.handover_lines
  for update to authenticated
  using (exists (select 1 from public.handovers h
                 where h.id = handover_id and private.tech_can_write(h.assignment_id)))
  with check (exists (select 1 from public.handovers h
                      where h.id = handover_id and private.tech_can_write(h.assignment_id)));

-- Photos: allowed when the parent belongs to a writable assignment.
create function private.photo_assignment_id(
  p_component_check_id uuid, p_assignment_item_id uuid, p_handover_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select acu.assignment_id from public.component_checks cc
       join public.assignment_chair_units acu on acu.id = cc.assignment_chair_unit_id
      where cc.id = p_component_check_id),
    (select assignment_id from public.assignment_items where id = p_assignment_item_id),
    (select assignment_id from public.handovers where id = p_handover_id)
  )
$$;
grant execute on function private.photo_assignment_id(uuid, uuid, uuid) to authenticated;

create policy "technician can insert photos" on public.photos
  for insert to authenticated
  with check (private.tech_can_write(private.photo_assignment_id(component_check_id, assignment_item_id, handover_id)));
create policy "technician can update photos" on public.photos
  for update to authenticated
  using (private.tech_can_write(private.photo_assignment_id(component_check_id, assignment_item_id, handover_id)))
  with check (private.tech_can_write(private.photo_assignment_id(component_check_id, assignment_item_id, handover_id)));
