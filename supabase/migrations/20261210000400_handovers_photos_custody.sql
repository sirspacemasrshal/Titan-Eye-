-- Handovers (every custody change), their lines, supporting photos, and the
-- current_custody view answering "where is it now and who has it?".

-- ---------------------------------------------------------------------------
-- handovers
-- ---------------------------------------------------------------------------
create table public.handovers (
  id                        uuid primary key default gen_random_uuid(),
  assignment_id             uuid not null references public.assignments (id),
  from_location_id          uuid not null references public.locations (id),
  to_location_id            uuid not null references public.locations (id),
  handed_over_at            timestamptz not null default now(),
  giver_name                text not null,
  giver_party               public.handover_party not null,
  giver_profile_id          uuid references public.profiles (id),
  giver_signature_path      text,
  giver_stamp_path          text,
  receiver_name             text not null,
  receiver_party            public.handover_party not null,
  receiver_profile_id       uuid references public.profiles (id),
  receiver_signature_path   text,
  receiver_stamp_path       text,
  notes                     text,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  deleted_at                timestamptz,
  -- Our own staff are linked to their profile; other parties are not.
  constraint handovers_giver_profile    check ((giver_party = 'company')    or giver_profile_id is null),
  constraint handovers_receiver_profile check ((receiver_party = 'company') or receiver_profile_id is null)
);
comment on table public.handovers is 'One custody change. from_location = where the giver held the items; to_location = where the receiver now holds them (a store, the company office, or the company vehicle while in transit).';
comment on column public.handovers.giver_signature_path    is 'Object path in the private "signatures" bucket.';
comment on column public.handovers.receiver_stamp_path     is 'Photo of the Titan Eye+ store stamp, in the "signatures" bucket.';

create index handovers_assignment_idx on public.handovers (assignment_id);

create trigger handovers_updated_at before update on public.handovers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- handover_lines: what was in each handover, and its condition then
-- ---------------------------------------------------------------------------
create table public.handover_lines (
  id             uuid primary key default gen_random_uuid(),
  handover_id    uuid not null references public.handovers (id),
  line_type      public.handover_line_type not null,
  chair_unit_id  uuid references public.chair_units (id),
  component_id   uuid references public.component_catalog (id),
  equipment_id   uuid references public.equipment (id),
  condition      public.item_condition not null,
  note           text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  constraint handover_lines_shape check (
    case line_type
      when 'chair_unit' then chair_unit_id is not null and component_id is null     and equipment_id is null
      when 'component'  then chair_unit_id is not null and component_id is not null and equipment_id is null
      when 'equipment'  then chair_unit_id is null     and component_id is null     and equipment_id is not null
    end
  )
);
comment on column public.handover_lines.line_type is 'chair_unit / equipment lines move custody. component lines only record a component''s condition at handover (components stay with their Chair Unit).';

create index handover_lines_handover_idx   on public.handover_lines (handover_id);
create index handover_lines_chair_unit_idx on public.handover_lines (chair_unit_id) where line_type = 'chair_unit';
create index handover_lines_equipment_idx  on public.handover_lines (equipment_id)  where line_type = 'equipment';

create trigger handover_lines_updated_at before update on public.handover_lines
  for each row execute function public.set_updated_at();

-- Lines may only reference the Chair Units / items of the handover's assignment.
create function public.handover_lines_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  a_id uuid;
begin
  select assignment_id into a_id from public.handovers where id = new.handover_id;
  if new.chair_unit_id is not null and not exists (
       select 1 from public.assignment_chair_units
       where assignment_id = a_id and chair_unit_id = new.chair_unit_id and deleted_at is null) then
    raise exception 'Chair Unit is not part of this assignment' using errcode = 'check_violation';
  end if;
  if new.equipment_id is not null and not exists (
       select 1 from public.assignment_items
       where assignment_id = a_id and equipment_id = new.equipment_id and deleted_at is null) then
    raise exception 'Item is not selected for this assignment' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger handover_lines_validate before insert or update on public.handover_lines
  for each row execute function public.handover_lines_validate();

-- ---------------------------------------------------------------------------
-- photos: supporting evidence, attached to exactly one parent
-- ---------------------------------------------------------------------------
create table public.photos (
  id                  uuid primary key default gen_random_uuid(),
  storage_path        text not null,
  caption             text,
  taken_at            timestamptz not null default now(),
  taken_by            uuid references public.profiles (id) default auth.uid(),
  component_check_id  uuid references public.component_checks (id),
  assignment_item_id  uuid references public.assignment_items (id),
  handover_id         uuid references public.handovers (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  constraint photos_one_parent check (num_nonnulls(component_check_id, assignment_item_id, handover_id) = 1)
);
comment on column public.photos.storage_path is 'Object path in the private "photos" bucket.';

create index photos_component_check_idx on public.photos (component_check_id) where component_check_id is not null;
create index photos_assignment_item_idx on public.photos (assignment_item_id) where assignment_item_id is not null;
create index photos_handover_idx        on public.photos (handover_id)        where handover_id is not null;

create trigger photos_updated_at before update on public.photos
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- current_custody: where is each Chair Unit / item now, and who has it?
-- Latest custody-moving handover line wins; with no handover yet, the asset
-- is at its registered location. Ownership is always Titan Eye+.
-- ---------------------------------------------------------------------------
create view public.current_custody
with (security_invoker = true)
as
with assets as (
  select 'chair_unit'::text  as asset_type,
         cu.id               as asset_id,
         cu.titan_ref_id     as asset_ref,
         'Chair Unit (' || cu.unit_type || ', ' || coalesce(cu.brand_other, cu.brand::text) || ')' as asset_name,
         null::public.equipment_category as category,
         cu.owner,
         cu.registered_location_id
  from public.chair_units cu
  where cu.deleted_at is null
  union all
  select 'equipment', e.id, e.label,
         ec.name || coalesce(' (' || e.variant || ')', ''),
         ec.category, e.owner, e.registered_location_id
  from public.equipment e
  join public.equipment_catalog ec on ec.id = e.catalog_id
  where e.deleted_at is null
)
select a.asset_type,
       a.asset_id,
       a.asset_ref,
       a.asset_name,
       a.category,
       a.owner,
       coalesce(h.to_location_id, a.registered_location_id) as location_id,
       loc.name                                             as location_name,
       loc.type                                             as location_type,
       coalesce(h.receiver_name, loc.contact_name)          as custodian_name,
       coalesce(h.receiver_party,
                case loc.type when 'titan_store' then 'titan_eye'::public.handover_party
                              when 'other'       then 'other'::public.handover_party
                              else 'company'::public.handover_party end) as custodian_party,
       h.receiver_profile_id                                as custodian_profile_id,
       h.handed_over_at                                     as since,
       h.id                                                 as handover_id,
       h.assignment_id                                      as assignment_id,
       hl.condition                                         as condition_at_handover
from assets a
left join lateral (
  select hl.handover_id, hl.condition
  from public.handover_lines hl
  join public.handovers hh on hh.id = hl.handover_id and hh.deleted_at is null
  where hl.deleted_at is null
    and ((a.asset_type = 'chair_unit' and hl.line_type = 'chair_unit' and hl.chair_unit_id = a.asset_id)
      or (a.asset_type = 'equipment'  and hl.line_type = 'equipment'  and hl.equipment_id  = a.asset_id))
  order by hh.handed_over_at desc, hh.created_at desc
  limit 1
) hl on true
left join public.handovers h on h.id = hl.handover_id
join public.locations loc on loc.id = coalesce(h.to_location_id, a.registered_location_id);

comment on view public.current_custody is 'Current location and custodian of every Chair Unit and item. Never handed over => at its registered location, custodian = that location''s contact.';
