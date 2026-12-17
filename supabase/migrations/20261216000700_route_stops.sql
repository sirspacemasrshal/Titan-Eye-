-- Route stops (2026-12-16, "Add Stop"):
-- A Service Job's transport plan is an ordered list of stops (Pickup, Drop or
-- Both). Each stop points at a saved location: a Titan Eye+ store, Munirka
-- Godown, or a place found by address search / map pin (saved as a location of
-- type 'other' so handovers, custody and slips keep working unchanged).
-- Each Chair Unit / item may be allocated a pickup stop and a drop stop; their
-- origin/destination are then taken from those stops.
--
-- Planning never moves custody: custody still comes only from recorded
-- handovers (custody view unchanged).
--
-- One stop per place per job (a place that is both picked up from and
-- delivered to is one "Both" stop), so a slip per place is a slip per stop.

-- 1. Places: coordinates and Google Place ID ---------------------------------
alter table public.locations
  add column latitude      double precision check (latitude between -90 and 90),
  add column longitude     double precision check (longitude between -180 and 180),
  add column place_id      text,
  add column coords_source text check (coords_source in ('google', 'pin', 'manual')),
  add column created_by    uuid references public.profiles (id) default auth.uid(),
  add constraint locations_coords_together check ((latitude is null) = (longitude is null));
comment on column public.locations.coords_source is
  'Where latitude/longitude came from: google (address search; provider terms may limit keeping them), pin (dropped by the user), manual.';

create unique index locations_place_id_key on public.locations (place_id)
  where place_id is not null and deleted_at is null;

-- Engineers may add a new place found by search or pin (type other only).
create policy "staff can add other places" on public.locations
  for insert to authenticated
  with check ((select private.is_staff()) and type = 'other' and deleted_at is null
              and created_by = (select auth.uid()));

-- 2. Stops --------------------------------------------------------------------
create type public.stop_type as enum ('pickup', 'drop', 'both');

create table public.assignment_stops (
  id               uuid primary key default gen_random_uuid(),
  assignment_id    uuid not null references public.assignments (id),
  seq              integer not null check (seq > 0),
  stop_type        public.stop_type not null,
  location_id      uuid not null references public.locations (id),
  -- Snapshot of what was chosen, kept with the plan:
  address          text,
  latitude         double precision check (latitude between -90 and 90),
  longitude        double precision check (longitude between -180 and 180),
  place_id         text,
  coords_source    text check (coords_source in ('google', 'pin', 'manual')),
  -- Planned leg from this stop to the next (from the routing provider):
  leg_distance_m   integer check (leg_distance_m >= 0),
  leg_duration_s   integer check (leg_duration_s >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  constraint assignment_stops_coords_together check ((latitude is null) = (longitude is null))
);
comment on table public.assignment_stops is
  'Ordered pickup/drop stops of a Service Job. Planning only: custody changes only with a recorded handover.';
create index assignment_stops_assignment on public.assignment_stops (assignment_id) where deleted_at is null;

create trigger assignment_stops_updated_at before update on public.assignment_stops
  for each row execute function public.set_updated_at();

alter table public.assignment_items
  add column pickup_stop_id uuid references public.assignment_stops (id),
  add column drop_stop_id   uuid references public.assignment_stops (id);
alter table public.assignment_chair_units
  add column pickup_stop_id uuid references public.assignment_stops (id),
  add column drop_stop_id   uuid references public.assignment_stops (id);

-- 3. Rules --------------------------------------------------------------------

-- Stop row itself (immediate): a real place, not the vehicle; no removal
-- while equipment is still allocated to it.
create function public.assignment_stops_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.locations l where l.id = new.location_id
             and (l.type = 'company_vehicle' or l.deleted_at is not null)) then
    raise exception 'A stop must be a store, godown or address, not the company vehicle'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.assignment_id <> old.assignment_id then
    raise exception 'A stop cannot move to another Service Job' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.deleted_at is not null and old.deleted_at is null
     and (exists (select 1 from public.assignment_items i where i.deleted_at is null
                  and (i.pickup_stop_id = new.id or i.drop_stop_id = new.id))
          or exists (select 1 from public.assignment_chair_units u where u.deleted_at is null
                  and (u.pickup_stop_id = new.id or u.drop_stop_id = new.id))) then
    raise exception 'Move the equipment allocated to this stop before removing it'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger assignment_stops_before_write before insert or update on public.assignment_stops
  for each row execute function public.assignment_stops_before_write();

-- Allocation (immediate): the stops belong to the same job, are live and of the
-- right type; origin/destination follow the stops. Named "a_..." so it runs
-- before the existing validate trigger, which then checks handling vs places.
create function public.allocation_follows_stops()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  s public.assignment_stops;
begin
  if new.pickup_stop_id is not null then
    select * into s from public.assignment_stops where id = new.pickup_stop_id;
    if s.assignment_id is distinct from new.assignment_id or s.deleted_at is not null then
      raise exception 'Pickup stop is not a stop of this Service Job' using errcode = 'check_violation';
    end if;
    if s.stop_type = 'drop' then
      raise exception 'Equipment cannot be picked up at a Drop stop' using errcode = 'check_violation';
    end if;
    new.origin_location_id := s.location_id;
  end if;
  if new.drop_stop_id is not null then
    select * into s from public.assignment_stops where id = new.drop_stop_id;
    if s.assignment_id is distinct from new.assignment_id or s.deleted_at is not null then
      raise exception 'Drop stop is not a stop of this Service Job' using errcode = 'check_violation';
    end if;
    if s.stop_type = 'pickup' then
      raise exception 'Equipment cannot be delivered at a Pickup stop' using errcode = 'check_violation';
    end if;
    new.destination_location_id := s.location_id;
  end if;
  return new;
end;
$$;
create trigger assignment_items_a_follow_stops before insert or update on public.assignment_items
  for each row execute function public.allocation_follows_stops();
create trigger assignment_chair_units_a_follow_stops before insert or update on public.assignment_chair_units
  for each row execute function public.allocation_follows_stops();

-- When a stop's place changes, the allocated equipment follows.
create function public.assignment_stops_after_place_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.assignment_items set pickup_stop_id = pickup_stop_id
   where deleted_at is null and (pickup_stop_id = new.id or drop_stop_id = new.id);
  update public.assignment_chair_units set pickup_stop_id = pickup_stop_id
   where deleted_at is null and (pickup_stop_id = new.id or drop_stop_id = new.id);
  return null;
end;
$$;
create trigger assignment_stops_after_place_change after update of location_id on public.assignment_stops
  for each row when (new.location_id is distinct from old.location_id)
  execute function public.assignment_stops_after_place_change();

-- Whole-route rules, checked at commit so stops can be reordered in one save:
-- unique sequence numbers, one stop per place, types still fit the
-- allocation, and every pickup comes before its drop.
create function private.check_route(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.assignment_stops where assignment_id = p_assignment_id and deleted_at is null
             group by seq having count(*) > 1) then
    raise exception 'Two stops have the same number' using errcode = 'unique_violation';
  end if;
  if exists (select 1 from public.assignment_stops where assignment_id = p_assignment_id and deleted_at is null
             group by location_id having count(*) > 1) then
    raise exception 'A place can be only one stop per Service Job (use "Both" for pickup and drop there)'
      using errcode = 'unique_violation';
  end if;
  if exists (
    select 1 from (
      select pickup_stop_id p, drop_stop_id d from public.assignment_items
       where assignment_id = p_assignment_id and deleted_at is null
      union all
      select pickup_stop_id, drop_stop_id from public.assignment_chair_units
       where assignment_id = p_assignment_id and deleted_at is null) a
    left join public.assignment_stops sp on sp.id = a.p
    left join public.assignment_stops sd on sd.id = a.d
    where (sp.id is not null and sp.stop_type = 'drop')
       or (sd.id is not null and sd.stop_type = 'pickup')
       or (sp.id is not null and sd.id is not null and sp.seq >= sd.seq)) then
    raise exception 'Equipment must be picked up at an earlier stop than it is dropped at'
      using errcode = 'check_violation';
  end if;
end;
$$;

create function private.check_route_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_route(new.assignment_id);
  return null;
end;
$$;
create constraint trigger assignment_stops_route_check after insert or update on public.assignment_stops
  deferrable initially deferred for each row execute function private.check_route_trigger();
create constraint trigger assignment_items_route_check after insert or update on public.assignment_items
  deferrable initially deferred for each row execute function private.check_route_trigger();
create constraint trigger assignment_chair_units_route_check after insert or update on public.assignment_chair_units
  deferrable initially deferred for each row execute function private.check_route_trigger();

-- 4. Access -------------------------------------------------------------------
alter table public.assignment_stops enable row level security;
create policy "staff can read" on public.assignment_stops for select to authenticated
  using ((select private.is_staff()));
create policy "management can do everything" on public.assignment_stops for all to authenticated
  using ((select private.is_management())) with check ((select private.is_management()));
-- Engineers plan stops when they create their own job on the phone; changes
-- after that are made by an admin (management decides destinations).
create policy "engineer can add stops to own job" on public.assignment_stops
  for insert to authenticated
  with check (private.tech_owns_job(assignment_id) and deleted_at is null);

create trigger assignment_stops_audit after insert or update or delete on public.assignment_stops
  for each row execute function public.write_audit_log();

alter publication powersync add table public.assignment_stops;

grant execute on all functions in schema private to authenticated;

-- 5. Existing jobs: stops from their current origins/destinations -------------
-- Pickup-only places first, then places that are both, then drop-only places.
with moves as (
  select assignment_id a, origin_location_id o, destination_location_id d
    from public.assignment_items where deleted_at is null and origin_location_id <> destination_location_id
  union
  select assignment_id, origin_location_id, destination_location_id
    from public.assignment_chair_units where deleted_at is null and origin_location_id <> destination_location_id
), places as (
  select a, o loc, true is_pick, false is_drop from moves
  union all
  select a, d, false, true from moves
), typed as (
  select a, loc, bool_or(is_pick) p, bool_or(is_drop) d from places group by a, loc
)
insert into public.assignment_stops (assignment_id, seq, stop_type, location_id, address)
select t.a,
       row_number() over (partition by t.a order by case when t.p and not t.d then 0 when t.p then 1 else 2 end, l.name, l.id),
       (case when t.p and t.d then 'both' when t.p then 'pickup' else 'drop' end)::public.stop_type,
       t.loc, l.address
  from typed t
  join public.locations l on l.id = t.loc
  join public.assignments j on j.id = t.a and j.deleted_at is null
 where l.type <> 'company_vehicle';

update public.assignment_items i
   set pickup_stop_id = sp.id, drop_stop_id = sd.id
  from public.assignment_stops sp, public.assignment_stops sd
 where i.deleted_at is null and i.origin_location_id <> i.destination_location_id
   and sp.assignment_id = i.assignment_id and sp.location_id = i.origin_location_id and sp.deleted_at is null
   and sd.assignment_id = i.assignment_id and sd.location_id = i.destination_location_id and sd.deleted_at is null;

update public.assignment_chair_units u
   set pickup_stop_id = sp.id, drop_stop_id = sd.id
  from public.assignment_stops sp, public.assignment_stops sd
 where u.deleted_at is null and u.origin_location_id <> u.destination_location_id
   and sp.assignment_id = u.assignment_id and sp.location_id = u.origin_location_id and sp.deleted_at is null
   and sd.assignment_id = u.assignment_id and sd.location_id = u.destination_location_id and sd.deleted_at is null;
