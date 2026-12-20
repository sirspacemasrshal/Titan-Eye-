-- Private search snapshots, independent of locations, jobs and custody.
create table public.recent_places (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  place text not null check (length(place) <= 16384 and jsonb_typeof(place::jsonb) = 'object'
    and place::jsonb ?& array['locationId','name','address','latitude','longitude','placeId']),
  selected_at timestamptz not null
);
create index recent_places_by_user on public.recent_places(user_id,selected_at desc);
alter table public.recent_places enable row level security;
revoke all on public.recent_places from public,anon,authenticated;
grant select,insert,update on public.recent_places to authenticated;
create policy own_recent_places on public.recent_places to authenticated
  using (user_id = (select auth.uid()) and (select private.is_staff()))
  with check (user_id = (select auth.uid()) and (select private.is_staff()));

-- A late offline upload must not replace a more recent selection.
create function private.keep_latest_place() returns trigger language plpgsql set search_path='' as $$
begin
  if new.selected_at < old.selected_at then return old; end if;
  return new;
end $$;
create trigger newest_selection before update on public.recent_places
  for each row execute function private.keep_latest_place();
alter publication powersync add table public.recent_places;
