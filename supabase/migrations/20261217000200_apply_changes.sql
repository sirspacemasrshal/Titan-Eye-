-- Phone uploads: one local save (a PowerSync transaction) is applied on the
-- server in ONE database transaction, so changes that only make sense
-- together (reordering stops, moving an item to another stop) arrive
-- together. Runs with the caller's rights: RLS, guards and triggers apply
-- exactly as for single-row writes.
--
-- p_ops: [{op: 'PUT' | 'PATCH' | 'DELETE', type: <table>, id: <uuid>, data: {...}}]
--   PUT    = new row from the phone (upsert; null values left out so defaults apply)
--   PATCH  = changed columns
--   DELETE = delete (the app soft-deletes; kept for completeness)
create function public.apply_changes(p_ops jsonb)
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
        t, cols, cols, t, case when sets is null then 'nothing' else 'update set ' || sets end)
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
