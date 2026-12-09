-- Foundation: enums, shared trigger helpers, profiles and locations.
-- Conventions (offline-sync friendly, see docs/decisions.md):
--   * uuid primary keys, client may supply them (default only as fallback)
--   * created_at / updated_at / deleted_at on every table
--   * no sequences relied on by application logic

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role          as enum ('management', 'technician');
create type public.location_type      as enum ('titan_store', 'company_office', 'company_vehicle', 'other');
create type public.chair_unit_type    as enum ('doctor', 'optical');
create type public.chair_unit_brand   as enum ('apasamy', 'plantech', 'other');
create type public.equipment_category as enum ('optical_item', 'lab_fitting');
create type public.assignment_status  as enum ('draft', 'in_progress', 'completed', 'cancelled');
create type public.chair_unit_work    as enum ('install', 'dismantle', 'both');
create type public.handling_option    as enum ('transport', 'company_storage', 'packed_at_store', 'leave_with_store_staff');
create type public.check_phase        as enum ('after_dismantling', 'before_installation');
create type public.item_condition     as enum ('present', 'missing', 'damaged');
create type public.handover_party     as enum ('company', 'titan_eye', 'other');
create type public.handover_line_type as enum ('chair_unit', 'component', 'equipment');

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one per auth user
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  role        public.user_role not null default 'technician',
  full_name   text not null,
  phone       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
comment on table public.profiles is 'Our staff (management and technicians). Role defaults to technician; only management can promote.';

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- New auth users always get a technician profile. Role is never taken from
-- user-supplied metadata, so nobody can sign themselves up as management.
create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email, 'Unnamed'),
    new.raw_user_meta_data ->> 'phone'
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- locations: Titan Eye+ stores, our office, our vehicle
-- ---------------------------------------------------------------------------
create table public.locations (
  id             uuid primary key default gen_random_uuid(),
  type           public.location_type not null,
  name           text not null,
  store_code     text,
  city           text,
  address        text,
  contact_name   text,
  contact_phone  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  constraint locations_store_code_only_for_stores
    check (store_code is null or type = 'titan_store')
);
comment on table public.locations is 'Places equipment can be: Titan Eye+ stores, the company office (storage), the company vehicle (in transit).';

create unique index locations_store_code_key on public.locations (store_code)
  where store_code is not null and deleted_at is null;

create trigger locations_updated_at before update on public.locations
  for each row execute function public.set_updated_at();
