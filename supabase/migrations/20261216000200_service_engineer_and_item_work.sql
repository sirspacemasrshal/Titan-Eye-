-- 1. assignments.service_engineer_id: the engineer responsible for the job,
--    kept separate from created_by. Other engineers may still join as helpers
--    (assignment_technicians). The responsible engineer is always added to
--    that team by a trigger, so RLS (private.is_assigned) and the phone sync
--    rules keep working unchanged.
-- 2. created_by is set by the database on insert and never changes.
-- 3. assignment_items: origin (multiple pickup locations), dismantled_at /
--    installed_at for Optical Items (actual work, for the receiving slips),
--    and slip_no (stable serial number on the slips) on items and Chair Units.
-- 4. Handling rules use the item's origin; Lab Fittings are never installed
--    or dismantled.

-- ---------------------------------------------------------------------------
-- 1. Responsible service engineer
-- ---------------------------------------------------------------------------
alter table public.assignments
  add column service_engineer_id uuid references public.profiles (id);
comment on column public.assignments.service_engineer_id is
  'Service engineer responsible for executing the job. created_by is who created it (may be an admin).';
create index assignments_service_engineer_idx on public.assignments (service_engineer_id);

-- Existing jobs: the first engineer assigned becomes the responsible engineer.
update public.assignments a
set service_engineer_id = (
  select t.profile_id from public.assignment_technicians t
  join public.profiles p on p.id = t.profile_id and p.role = 'service_engineer'
  where t.assignment_id = a.id and t.deleted_at is null
  order by t.created_at, t.id
  limit 1)
where a.service_engineer_id is null;

create function public.assignments_people()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Creator: whoever is signed in; it never changes afterwards.
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  else
    new.created_by := old.created_by;
  end if;

  if new.service_engineer_id is not null
     and (tg_op = 'INSERT' or new.service_engineer_id is distinct from old.service_engineer_id)
     and not exists (select 1 from public.profiles p
                     where p.id = new.service_engineer_id and p.role = 'service_engineer' and p.deleted_at is null) then
    raise exception 'The responsible engineer must be an active service engineer' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger assignments_people before insert or update on public.assignments
  for each row execute function public.assignments_people();

-- The responsible engineer is always on the job's team.
create function private.add_service_engineer_to_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.service_engineer_id is not null
     and (tg_op = 'INSERT' or new.service_engineer_id is distinct from old.service_engineer_id) then
    insert into public.assignment_technicians (assignment_id, profile_id)
    values (new.id, new.service_engineer_id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger assignments_team after insert or update of service_engineer_id on public.assignments
  for each row execute function private.add_service_engineer_to_team();

-- An engineer creating a job must be its creator and responsible engineer.
-- (Admins create on anyone's behalf through "management can do everything".)
drop policy "technician can create own assignment" on public.assignments;
create policy "engineer can create own assignment" on public.assignments
  for insert to authenticated
  with check ((select private.is_staff())
              and created_by = (select auth.uid())
              and service_engineer_id = (select auth.uid())
              and status in ('draft', 'in_progress') and deleted_at is null);

-- ---------------------------------------------------------------------------
-- 3. Item origin, actual work, slip numbers
-- ---------------------------------------------------------------------------
alter table public.assignment_items
  add column origin_location_id uuid references public.locations (id),
  add column dismantled_at timestamptz,
  add column installed_at  timestamptz,
  add column slip_no integer check (slip_no > 0);
comment on column public.assignment_items.origin_location_id is
  'Where the item is picked up (its location when selected). Older rows: null = the assignment store.';
comment on column public.assignment_items.dismantled_at is 'Optical Items only: actually dismantled (receiving slip wording).';
comment on column public.assignment_items.installed_at  is 'Optical Items only: actually installed at the destination.';
comment on column public.assignment_items.slip_no is
  'Serial number on the receiving slips. Given once, at first slip generation; never renumbered.';

alter table public.assignment_chair_units
  add column slip_no integer check (slip_no > 0);
comment on column public.assignment_chair_units.slip_no is 'Serial number on the receiving slips (see assignment_items.slip_no).';

update public.assignment_items ai
set origin_location_id = e.registered_location_id
from public.equipment e
where e.id = ai.equipment_id and ai.origin_location_id is null;

-- ---------------------------------------------------------------------------
-- 4. Handling rules with origin
-- ---------------------------------------------------------------------------
create function public.check_handling_destination(
  p_handling       public.handling_option,
  p_destination_id uuid,
  p_assignment_id  uuid,
  p_origin_id      uuid
)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  dest_type  public.location_type;
  store_id   uuid;
  origin_id  uuid;
begin
  select type into dest_type from public.locations where id = p_destination_id;
  select store_location_id into store_id from public.assignments where id = p_assignment_id;
  origin_id := coalesce(p_origin_id, store_id);

  if p_handling = 'company_storage' and dest_type <> 'company_office' then
    raise exception 'company_storage needs a company office destination' using errcode = 'check_violation';
  elsif p_handling::text in ('packed_at_store', 'leave_with_store_staff') and p_destination_id <> origin_id then
    raise exception '% means the item stays where it is', p_handling using errcode = 'check_violation';
  elsif p_handling::text = 'install' and p_destination_id <> store_id then
    raise exception 'install means the item is installed at the assignment store' using errcode = 'check_violation';
  elsif p_handling = 'transport' and p_destination_id = origin_id then
    raise exception 'transport needs a destination other than where the item is' using errcode = 'check_violation';
  end if;
end;
$$;

-- Old 3-argument form: origin = the assignment store (unchanged behaviour).
create or replace function public.check_handling_destination(
  p_handling       public.handling_option,
  p_destination_id uuid,
  p_assignment_id  uuid
)
returns void
language sql
stable
set search_path = ''
as $$
  select public.check_handling_destination(p_handling, p_destination_id, p_assignment_id, null::uuid)
$$;

create or replace function public.assignment_chair_units_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.handling is not null then
    perform public.check_handling_destination(new.handling, new.destination_location_id, new.assignment_id,
                                              new.origin_location_id);
  elsif exists (select 1 from public.locations
                where id = new.destination_location_id and type in ('company_office', 'company_vehicle')) then
    raise exception 'A Chair Unit is installed at a store or other site, not at the company office or vehicle'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create or replace function public.assignment_items_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cat public.equipment_category;
begin
  perform public.check_handling_destination(new.handling, new.destination_location_id, new.assignment_id,
                                            new.origin_location_id);

  select ec.category into cat
  from public.equipment e join public.equipment_catalog ec on ec.id = e.catalog_id
  where e.id = new.equipment_id;

  if cat = 'lab_fitting' and (new.handling::text = 'install' or new.dismantled_at is not null or new.installed_at is not null) then
    raise exception 'Lab Fittings are collected and delivered, never dismantled or installed'
      using errcode = 'check_violation';
  end if;
  if new.dismantled_at is not null and new.handling::text = 'install' then
    raise exception 'An item being installed here was not dismantled here' using errcode = 'check_violation';
  end if;
  if new.installed_at is not null and new.handling::text not in ('install', 'transport') then
    raise exception 'Only an item installed here or delivered elsewhere can be marked installed'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Engineers may record the new actual-work columns and slip numbers.
drop trigger assignment_items_guard_technician on public.assignment_items;
create trigger assignment_items_guard_technician before update on public.assignment_items
  for each row execute function private.guard_technician_columns(
    'condition', 'condition_note', 'dismantled_at', 'installed_at', 'slip_no');

drop trigger assignment_chair_units_guard_technician on public.assignment_chair_units;
create trigger assignment_chair_units_guard_technician before update on public.assignment_chair_units
  for each row execute function private.guard_technician_columns('dismantled_at', 'installed_at', 'slip_no');

-- Slip numbers are unique within an assignment (checked across both tables).
create function public.slip_no_unique()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.slip_no is null or new.deleted_at is not null then
    return new;
  end if;
  if exists (select 1 from public.assignment_items
             where assignment_id = new.assignment_id and slip_no = new.slip_no
               and deleted_at is null and id <> new.id)
     or exists (select 1 from public.assignment_chair_units
                where assignment_id = new.assignment_id and slip_no = new.slip_no
                  and deleted_at is null and id <> new.id) then
    raise exception 'Slip number % is already used in this assignment', new.slip_no using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

create trigger assignment_items_slip_no before insert or update of slip_no on public.assignment_items
  for each row execute function public.slip_no_unique();
create trigger assignment_chair_units_slip_no before insert or update of slip_no on public.assignment_chair_units
  for each row execute function public.slip_no_unique();
