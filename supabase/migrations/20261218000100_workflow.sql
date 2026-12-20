-- The existing array is the execution sequence. Do not rewrite older jobs.
comment on column public.assignments.service_types is 'Operations in user-selected order.';
create function private.valid_operations(ops public.service_type[]) returns boolean
language sql immutable set search_path='' as $$
  select cardinality(ops) between 1 and 3 and
         cardinality(ops) = (select count(distinct x) from unnest(ops) x)
$$;
grant execute on function private.valid_operations(public.service_type[]) to authenticated;
alter table public.assignments add constraint distinct_operations
  check (service_types is null or private.valid_operations(service_types)) not valid;

-- Preserve the original order for legacy jobs with no explicit pair.
alter table public.assignment_chair_units drop constraint acu_install_after_dismantle;
create function private.check_operation_times() returns trigger
language plpgsql set search_path='' as $$
declare
  ops public.service_type[];
  reversed boolean;
  required_pair boolean;
begin
  if new.installed_at is null and new.dismantled_at is null then return new; end if;
  select service_types into ops from public.assignments where id=new.assignment_id;
  reversed := coalesce(array_position(ops,'installation') < array_position(ops,'dismantling'),false);
  if tg_table_name='assignment_chair_units' then
    required_pair := new.work='both';
  else
    required_pair := new.handling in ('install','transport') and
      ops @> array['installation','dismantling']::public.service_type[];
  end if;
  if reversed then
    if new.dismantled_at < new.installed_at or
      (required_pair and new.dismantled_at is not null and new.installed_at is null) then
      raise exception 'Record installation before dismantling' using errcode='23514';
    end if;
  elsif new.installed_at < new.dismantled_at or
    (required_pair and new.installed_at is not null and new.dismantled_at is null) then
    raise exception 'Record dismantling before installation' using errcode='23514';
  end if;
  return new;
end $$;
create trigger chair_operation_times before insert or update of installed_at,dismantled_at,work,assignment_id
on public.assignment_chair_units for each row execute function private.check_operation_times();
create trigger item_operation_times before insert or update of installed_at,dismantled_at,handling,assignment_id
on public.assignment_items for each row execute function private.check_operation_times();

-- Keep the destination, optical item and lab fitting checks. The shared
-- trigger above now owns timestamp ordering.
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
  if new.installed_at is not null and new.handling::text not in ('install', 'transport') then
    raise exception 'Only an item installed here or delivered elsewhere can be marked installed'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- New stores use the same locations stream. Grant only a name-only insert.
create policy "staff can add named stores" on public.locations for insert to authenticated
with check ((select private.is_staff()) and type='titan_store' and created_by=(select auth.uid())
  and deleted_at is null and store_code is null and city is null and address is null
  and contact_name is null and contact_phone is null and place_id is null
  and latitude is null and longitude is null and coords_source is null and btrim(name)<>'');
create unique index live_store_name on public.locations
  (lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g'))))
  where type='titan_store' and deleted_at is null;

-- Validate the resulting stop list after a multi-row reorder. Older plans
-- remain readable and unrelated work updates do not revalidate their ends.
create function private.check_stop_ends() returns trigger language plpgsql set search_path='' as $$
declare kinds public.stop_type[];
begin
  select array_agg(stop_type order by seq) into kinds from public.assignment_stops
    where assignment_id=new.assignment_id and deleted_at is null;
  if kinds[1]<>'pickup' or kinds[cardinality(kinds)]<>'drop' then
    raise exception 'The first stop must be Pickup and the last Drop' using errcode='23514';
  end if;
  return null;
end $$;
create constraint trigger stop_end_types after insert or update of seq,stop_type,deleted_at
on public.assignment_stops deferrable initially deferred for each row execute function private.check_stop_ends();

-- Two devices can create the same deterministic location ID offline. On
-- replay, reuse that row without UPDATE rights or overwriting master data.
create or replace function public.apply_changes(p_ops jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  allowed constant text[] := array[
    'profiles', 'locations', 'chair_units', 'equipment', 'assignments', 'assignment_technicians',
    'assignment_chair_units', 'component_checks', 'assignment_items', 'item_accessory_checks',
    'handovers', 'handover_lines', 'photos', 'service_documents', 'signed_copies',
    'assignment_stops', 'handover_documents'];
  o jsonb;
  t text;
  rid uuid;
  data jsonb;
  cols text;
  sets text;
begin
  if jsonb_typeof(p_ops) <> 'array' then
    raise exception 'apply_changes expects an array' using errcode = 'invalid_parameter_value';
  end if;
  for o in select * from jsonb_array_elements(p_ops) loop
    t := o ->> 'type';
    rid := (o ->> 'id')::uuid;
    if not (t = any (allowed)) then
      raise exception 'Table % cannot be changed from the phone', t using errcode = 'insufficient_privilege';
    end if;

    if o ->> 'op' = 'PUT' then
      data := jsonb_strip_nulls(coalesce(o -> 'data', '{}'::jsonb)) || jsonb_build_object('id', rid);
      select string_agg(format('%I', k), ', '),
             string_agg(format('%I = excluded.%I', k, k), ', ') filter (where k <> 'id')
        into cols, sets
        from jsonb_object_keys(data) k;
      execute format(
        'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict (id) do %s',
        t, cols, cols, t, case when sets is null or t = 'locations' then 'nothing' else 'update set ' || sets end)
      using data;

    elsif o ->> 'op' = 'PATCH' then
      data := coalesce(o -> 'data', '{}'::jsonb) - 'id';
      if data = '{}'::jsonb then continue; end if;
      select string_agg(format('%I', k), ', ') into cols from jsonb_object_keys(data) k;
      execute format(
        'update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $2',
        t, cols, cols, t)
      using data, rid;

    elsif o ->> 'op' = 'DELETE' then
      execute format('delete from public.%I where id = $1', t) using rid;

    else
      raise exception 'Unknown change type %', o ->> 'op' using errcode = 'invalid_parameter_value';
    end if;
  end loop;
end;
$$;
grant execute on function public.apply_changes(jsonb) to authenticated;
