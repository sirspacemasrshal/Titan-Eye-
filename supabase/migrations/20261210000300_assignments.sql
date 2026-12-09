-- Assignments and what they cover. The seven scenarios are just combinations
-- of these rows: there is no scenario table.

-- ---------------------------------------------------------------------------
-- assignments
-- ---------------------------------------------------------------------------
create table public.assignments (
  id                 uuid primary key default gen_random_uuid(),
  store_location_id  uuid not null references public.locations (id),
  status             public.assignment_status not null default 'draft',
  scheduled_date     date,
  notes              text,
  created_by         uuid references public.profiles (id) default auth.uid(),
  completed_by       uuid references public.profiles (id),
  completed_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  constraint assignments_completion_fields
    check ((status = 'completed') = (completed_at is not null))
);
comment on table public.assignments is 'One service job at a Titan Eye+ store. Completed means the work is done, NOT that equipment is installed or back at a store.';

create index assignments_store_idx on public.assignments (store_location_id);

create trigger assignments_updated_at before update on public.assignments
  for each row execute function public.set_updated_at();

create function public.assignments_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.locations l
                 where l.id = new.store_location_id and l.type = 'titan_store') then
    raise exception 'Assignment store must be a Titan Eye+ store' using errcode = 'check_violation';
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

create trigger assignments_validate before insert or update on public.assignments
  for each row execute function public.assignments_before_write();

-- ---------------------------------------------------------------------------
-- assignment_technicians: who is assigned (drives technician write access)
-- ---------------------------------------------------------------------------
create table public.assignment_technicians (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null references public.assignments (id),
  profile_id     uuid not null references public.profiles (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

create unique index assignment_technicians_key on public.assignment_technicians (assignment_id, profile_id)
  where deleted_at is null;
create index assignment_technicians_profile_idx on public.assignment_technicians (profile_id);

create trigger assignment_technicians_updated_at before update on public.assignment_technicians
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Shared rule: destination must match the handling option
-- ---------------------------------------------------------------------------
create function public.check_handling_destination(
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
  elsif p_handling in ('packed_at_store', 'leave_with_store_staff') and p_destination_id <> store_id then
    raise exception '% means the item stays at the assignment store', p_handling using errcode = 'check_violation';
  elsif p_handling = 'transport' and p_destination_id = store_id then
    raise exception 'transport needs a destination other than the assignment store' using errcode = 'check_violation';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- assignment_chair_units: the dedicated Chair Unit section
-- ---------------------------------------------------------------------------
create table public.assignment_chair_units (
  id                       uuid primary key default gen_random_uuid(),
  assignment_id            uuid not null references public.assignments (id),
  chair_unit_id            uuid not null references public.chair_units (id),
  work                     public.chair_unit_work not null,
  handling                 public.handling_option,
  origin_location_id       uuid not null references public.locations (id),
  destination_location_id  uuid not null references public.locations (id),
  dismantled_at            timestamptz,
  installed_at             timestamptz,
  notes                    text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  deleted_at               timestamptz,
  -- Dismantle-only: management chooses what happens to the unit.
  -- Install / both: the unit ends up installed at the destination.
  constraint acu_handling_matches_work
    check ((work = 'dismantle') = (handling is not null)),
  constraint acu_dismantled_only_if_dismantling
    check (dismantled_at is null or work in ('dismantle', 'both')),
  constraint acu_installed_only_if_installing
    check (installed_at is null or work in ('install', 'both'))
);
comment on column public.assignment_chair_units.handling is 'Only for work = dismantle. For install/both the unit is installed at destination_location_id.';

create unique index assignment_chair_units_key on public.assignment_chair_units (assignment_id, chair_unit_id)
  where deleted_at is null;
create index assignment_chair_units_unit_idx on public.assignment_chair_units (chair_unit_id);

create trigger assignment_chair_units_updated_at before update on public.assignment_chair_units
  for each row execute function public.set_updated_at();

create function public.assignment_chair_units_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.handling is not null then
    perform public.check_handling_destination(new.handling, new.destination_location_id, new.assignment_id);
  elsif exists (select 1 from public.locations
                where id = new.destination_location_id and type in ('company_office', 'company_vehicle')) then
    raise exception 'A Chair Unit is installed at a store or other site, not at the company office or vehicle'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger assignment_chair_units_validate before insert or update on public.assignment_chair_units
  for each row execute function public.assignment_chair_units_validate();

-- ---------------------------------------------------------------------------
-- component_checks: 15 components x phase, always under a Chair Unit
-- ---------------------------------------------------------------------------
create table public.component_checks (
  id                        uuid primary key default gen_random_uuid(),
  assignment_chair_unit_id  uuid not null references public.assignment_chair_units (id),
  component_id              uuid not null references public.component_catalog (id),
  phase                     public.check_phase not null,
  condition                 public.item_condition not null,
  note                      text,
  checked_by                uuid references public.profiles (id) default auth.uid(),
  checked_at                timestamptz not null default now(),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  deleted_at                timestamptz
);

create unique index component_checks_key on public.component_checks (assignment_chair_unit_id, component_id, phase)
  where deleted_at is null;

create trigger component_checks_updated_at before update on public.component_checks
  for each row execute function public.set_updated_at();

create function public.component_checks_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  w public.chair_unit_work;
begin
  select work into w from public.assignment_chair_units where id = new.assignment_chair_unit_id;
  if new.phase = 'after_dismantling' and w = 'install' then
    raise exception 'after_dismantling check on an install-only Chair Unit' using errcode = 'check_violation';
  elsif new.phase = 'before_installation' and w = 'dismantle' then
    raise exception 'before_installation check on a dismantle-only Chair Unit' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger component_checks_validate before insert or update on public.component_checks
  for each row execute function public.component_checks_validate();

-- ---------------------------------------------------------------------------
-- assignment_items: Optical Items / Lab Fittings selected for an assignment
-- ---------------------------------------------------------------------------
create table public.assignment_items (
  id                       uuid primary key default gen_random_uuid(),
  assignment_id            uuid not null references public.assignments (id),
  equipment_id             uuid not null references public.equipment (id),
  handling                 public.handling_option not null,
  destination_location_id  uuid not null references public.locations (id),
  instructions             text,
  condition                public.item_condition,
  condition_note           text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  deleted_at               timestamptz
);
comment on table public.assignment_items is 'An item is involved only if selected here. handling/destination/instructions are set by management; condition/condition_note by the technician.';

create unique index assignment_items_key on public.assignment_items (assignment_id, equipment_id)
  where deleted_at is null;
create index assignment_items_equipment_idx on public.assignment_items (equipment_id);

create trigger assignment_items_updated_at before update on public.assignment_items
  for each row execute function public.set_updated_at();

create function public.assignment_items_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.check_handling_destination(new.handling, new.destination_location_id, new.assignment_id);
  return new;
end;
$$;

create trigger assignment_items_validate before insert or update on public.assignment_items
  for each row execute function public.assignment_items_validate();

-- ---------------------------------------------------------------------------
-- item_accessory_checks: e.g. HY-6100 stand / blue pipe / blue bucket
-- ---------------------------------------------------------------------------
create table public.item_accessory_checks (
  id                  uuid primary key default gen_random_uuid(),
  assignment_item_id  uuid not null references public.assignment_items (id),
  accessory_id        uuid not null references public.catalog_accessories (id),
  condition           public.item_condition not null,
  note                text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz
);

create unique index item_accessory_checks_key on public.item_accessory_checks (assignment_item_id, accessory_id)
  where deleted_at is null;

create trigger item_accessory_checks_updated_at before update on public.item_accessory_checks
  for each row execute function public.set_updated_at();

create function public.item_accessory_checks_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.assignment_items ai
    join public.equipment e on e.id = ai.equipment_id
    join public.catalog_accessories ca on ca.equipment_catalog_id = e.catalog_id
    where ai.id = new.assignment_item_id and ca.id = new.accessory_id
  ) then
    raise exception 'Accessory does not belong to this item type' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger item_accessory_checks_validate before insert or update on public.item_accessory_checks
  for each row execute function public.item_accessory_checks_validate();
