alter table public.locations
  add column area text,
  add column district text,
  add column pin_code text,
  add constraint assigned_store_details check (
    (area is null and district is null and pin_code is null) or
    (type='titan_store' and nullif(trim(place_id),'') is not null
     and nullif(trim(area),'') is not null and nullif(trim(district),'') is not null
     and pin_code is not null and pin_code ~ '^[1-9][0-9]{5}$'
     and latitude between -90 and 90 and latitude is not null
     and longitude between -180 and 180 and longitude is not null
     and name='Titan Eye+ '||area||', '||district||' - '||pin_code));

-- Different branches can share the same area, district and PIN.
drop index public.live_store_name;
create unique index live_store_name on public.locations
  (lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g'))))
  where type='titan_store' and deleted_at is null and place_id is null;

create function public.register_assigned_store(
  p_id uuid, p_place_id text, p_title text, p_area text, p_district text,
  p_pin text, p_address text, p_lat double precision, p_lng double precision
) returns setof public.locations language plpgsql security definer set search_path='' as $$
declare
  existing public.locations%rowtype;
  brand constant text := '^titan[[:space:]]*eye[[:space:]]*([+]|plus\M)';
  label text := 'Titan Eye+ '||trim(p_area)||', '||trim(p_district)||' - '||p_pin;
begin
  if auth.uid() is null or private.is_staff() is not true then
    raise exception 'Staff access required';
  end if;
  if coalesce(p_title,'') !~* brand or nullif(trim(p_place_id),'') is null
     or p_area is null or p_district is null or p_pin is null then
    raise exception 'Invalid store details';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_place_id,0));
  select * into existing from public.locations where place_id=p_place_id and deleted_at is null for update;
  if not found then
    return query insert into public.locations
      (id,type,name,place_id,area,district,pin_code,address,latitude,longitude,coords_source,created_by)
      values (p_id,'titan_store',label,p_place_id,trim(p_area),trim(p_district),p_pin,p_address,p_lat,p_lng,'google',auth.uid())
      returning *;
  elsif existing.area is not null then
    return next existing;
  elsif existing.type='titan_store' or (existing.type='other' and existing.name ~* brand) then
    return query update public.locations set type='titan_store',name=label,
      area=trim(p_area),district=trim(p_district),pin_code=p_pin,address=p_address,
      latitude=p_lat,longitude=p_lng,coords_source='google'
      where id=existing.id returning *;
  else
    raise exception 'Place is already registered as a different location';
  end if;
end $$;
revoke all on function public.register_assigned_store from public, anon;
grant execute on function public.register_assigned_store to authenticated;
