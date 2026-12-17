-- Web admin saves a Service Job's whole route in one transaction: stops
-- (added, changed, reordered, removed) and every Chair Unit's / item's pickup
-- and drop stop. Runs with the caller's rights (RLS applies); admins only.
--
-- p_stops:       [{id, seq, stop_type, location_id, address, latitude, longitude,
--                   place_id, coords_source, leg_distance_m, leg_duration_s}]
-- p_allocations: [{kind: 'unit' | 'item', id, pickup_stop_id, drop_stop_id}]
create function public.save_route(p_assignment_id uuid, p_stops jsonb, p_allocations jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s jsonb;
  a jsonb;
  kept uuid[];
begin
  if not private.is_management() then
    raise exception 'Only an admin can change a saved route' using errcode = 'insufficient_privilege';
  end if;

  -- 1. Free the allocation so stops can change place and order freely.
  update public.assignment_items set pickup_stop_id = null, drop_stop_id = null
   where assignment_id = p_assignment_id and (pickup_stop_id is not null or drop_stop_id is not null);
  update public.assignment_chair_units set pickup_stop_id = null, drop_stop_id = null
   where assignment_id = p_assignment_id and (pickup_stop_id is not null or drop_stop_id is not null);

  -- 2. Stops.
  for s in select * from jsonb_array_elements(coalesce(p_stops, '[]'::jsonb)) loop
    insert into public.assignment_stops as t (id, assignment_id, seq, stop_type, location_id, address, latitude, longitude,
                                              place_id, coords_source, leg_distance_m, leg_duration_s)
    values ((s->>'id')::uuid, p_assignment_id, (s->>'seq')::int, (s->>'stop_type')::public.stop_type,
            (s->>'location_id')::uuid, s->>'address', (s->>'latitude')::double precision, (s->>'longitude')::double precision,
            s->>'place_id', s->>'coords_source', (s->>'leg_distance_m')::int, (s->>'leg_duration_s')::int)
    on conflict (id) do update set
      seq = excluded.seq, stop_type = excluded.stop_type, location_id = excluded.location_id, address = excluded.address,
      latitude = excluded.latitude, longitude = excluded.longitude, place_id = excluded.place_id,
      coords_source = excluded.coords_source, leg_distance_m = excluded.leg_distance_m,
      leg_duration_s = excluded.leg_duration_s, deleted_at = null
    where t.assignment_id = p_assignment_id;
    kept := kept || (s->>'id')::uuid;
  end loop;

  -- 3. Allocation (origin/destination follow the stops).
  for a in select * from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) loop
    if a->>'kind' = 'unit' then
      update public.assignment_chair_units
         set pickup_stop_id = (a->>'pickup_stop_id')::uuid, drop_stop_id = (a->>'drop_stop_id')::uuid
       where id = (a->>'id')::uuid and assignment_id = p_assignment_id;
    else
      update public.assignment_items
         set pickup_stop_id = (a->>'pickup_stop_id')::uuid, drop_stop_id = (a->>'drop_stop_id')::uuid
       where id = (a->>'id')::uuid and assignment_id = p_assignment_id;
    end if;
  end loop;

  -- 4. Stops no longer in the route.
  update public.assignment_stops set deleted_at = now()
   where assignment_id = p_assignment_id and deleted_at is null and not (id = any (coalesce(kept, '{}')));
  -- Whole-route rules are checked when the transaction commits.
end;
$$;
grant execute on function public.save_route(uuid, jsonb, jsonb) to authenticated;
