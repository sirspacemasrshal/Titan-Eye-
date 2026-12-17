-- Review changes, 2026-12-12 (decisions R4-R6): service engineers create
-- their own assignments on the phone, with a Service Category.

-- R4: what kind of job it is. Nullable: older jobs and jobs created on the
-- web before this change have none.
create type public.service_category as enum (
  'installation',                      -- 1.1 install at the store
  'dismantle',                         -- 1.2 dismantle, stays at the store
  'installation_and_dismantle',        -- 1.3 dismantle and re-install at the same store
  'dismantle_and_transport',           -- 1.4 dismantle, take to the office or another site
  'dismantle_transport_installation',  -- 1.5 dismantle, move and install at another site
  'transport_and_installation'         -- 1.6 bring from elsewhere and install at the store
);

alter table public.assignments add column service_category public.service_category;

-- R5: items can be installed at the assignment store.
alter type public.handling_option add value if not exists 'install';

create or replace function public.check_handling_destination(
  p_handling       public.handling_option,
  p_destination_id uuid,
  p_assignment_id  uuid
)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  dest_type  public.location_type;
  store_id   uuid;
begin
  select type into dest_type from public.locations where id = p_destination_id;
  select store_location_id into store_id from public.assignments where id = p_assignment_id;

  if p_handling = 'company_storage' and dest_type <> 'company_office' then
    raise exception 'company_storage needs a company office destination' using errcode = 'check_violation';
  elsif p_handling::text in ('packed_at_store', 'leave_with_store_staff', 'install') and p_destination_id <> store_id then
    raise exception '% means the item stays at the assignment store', p_handling using errcode = 'check_violation';
  elsif p_handling = 'transport' and p_destination_id = store_id then
    raise exception 'transport needs a destination other than the assignment store' using errcode = 'check_violation';
  end if;
end;
$$;

-- A Chair Unit's install is expressed by work = install/both, never by handling.
alter table public.assignment_chair_units
  add constraint acu_handling_not_install check (handling is null or handling::text <> 'install');

-- R6: technicians may create a job for themselves and set it up. Setup rows
-- are insert-only for them (column guards still limit their updates), and
-- only on jobs they created that are in progress.
create function private.tech_owns_job(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.tech_can_write(p_assignment_id)
     and exists (select 1 from public.assignments
                 where id = p_assignment_id and created_by = auth.uid())
$$;
grant execute on function private.tech_owns_job(uuid) to authenticated;

create policy "technician can create own assignment" on public.assignments
  for insert to authenticated
  with check ((select private.is_staff()) and created_by = (select auth.uid())
              and status in ('draft', 'in_progress') and deleted_at is null);

create policy "technician can assign self to own new assignment" on public.assignment_technicians
  for insert to authenticated
  with check (profile_id = (select auth.uid())
              and exists (select 1 from public.assignments a
                          where a.id = assignment_id and a.created_by = (select auth.uid())));

create policy "technician can add chair units to own assignment" on public.assignment_chair_units
  for insert to authenticated
  with check (private.tech_owns_job(assignment_id));

create policy "technician can add items to own assignment" on public.assignment_items
  for insert to authenticated
  with check (private.tech_owns_job(assignment_id));

-- Registering what is found on site (no serial numbers, decision D1).
create policy "staff can register chair units" on public.chair_units
  for insert to authenticated
  with check ((select private.is_staff()) and deleted_at is null);

create policy "staff can register equipment" on public.equipment
  for insert to authenticated
  with check ((select private.is_staff()) and deleted_at is null);
