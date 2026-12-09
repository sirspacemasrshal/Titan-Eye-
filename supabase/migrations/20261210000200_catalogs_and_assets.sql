-- Catalogs (reference data every environment needs) and the asset registers:
-- chair_units and equipment (physical Optical Items / Lab Fittings).
-- Catalog rows get deterministic uuids (md5 of their code) so every
-- environment and every offline client agrees on them.

-- ---------------------------------------------------------------------------
-- component_catalog: the 15 Chair Unit components (briefing §4)
-- ---------------------------------------------------------------------------
create table public.component_catalog (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  sort_order  int  not null unique,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
comment on table public.component_catalog is 'Fixed list of Chair Unit components. Components are never inventory on their own; they are checked under their parent Chair Unit.';

create trigger component_catalog_updated_at before update on public.component_catalog
  for each row execute function public.set_updated_at();

insert into public.component_catalog (id, code, name, sort_order)
select md5('component:' || c.code)::uuid, c.code, c.name, c.sort_order
from (values
  ( 1, 'base_plate',                   'Base Plate'),
  ( 2, 'main_control_panel',           'Main Control Panel'),
  ( 3, 'control_unit',                 'Control Unit'),
  ( 4, 'up_down_motor',                'Up Down Motor'),
  ( 5, 'chair_frame',                  'Chair Frame'),
  ( 6, 'sliding_table',                'Sliding Table'),
  ( 7, 'lamp_stand',                   'Lamp Stand'),
  ( 8, 'back_cushion',                 'Back Cushion'),
  ( 9, 'seat_cushion',                 'Seat Cushion'),
  (10, 'foot_rest_cushion',            'Foot Rest Cushion'),
  (11, 'foot_rest',                    'Foot Rest'),
  (12, 'foot_pedal',                   'Foot Pedal'),
  (13, 'sliding_panel_for_trial_frame','Sliding Panel for Trial Frame'),
  (14, 'small_plastic_table',          'Small Plastic Table'),
  (15, 'opto_stool',                   'Opto Stool')
) as c (sort_order, code, name);

-- ---------------------------------------------------------------------------
-- equipment_catalog: Optical Items and Lab Fittings (briefing §5, §6)
-- ---------------------------------------------------------------------------
create table public.equipment_catalog (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique,
  name                text not null,
  category            public.equipment_category not null,
  sort_order          int  not null,
  handled_separately  boolean not null default false,
  variant_options     text[],
  paired_with_code    text,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  unique (category, sort_order)
);
comment on table public.equipment_catalog is 'Optical Items and Lab Fittings, kept as two categories (separate checklists).';
comment on column public.equipment_catalog.handled_separately is 'True for the Chair Unit: listed with Optical Items but managed in its own section, never selectable as an item.';
comment on column public.equipment_catalog.variant_options is 'Allowed values for equipment.variant (e.g. Vision Chart: led / projector).';
comment on column public.equipment_catalog.paired_with_code is 'Item normally present alongside this one, for the app to prompt (Phoropter -> Junction Box).';

create trigger equipment_catalog_updated_at before update on public.equipment_catalog
  for each row execute function public.set_updated_at();

insert into public.equipment_catalog
  (id, code, name, category, sort_order, handled_separately, variant_options, paired_with_code, notes)
select md5('equipment:' || e.code)::uuid, e.code, e.name, e.category::public.equipment_category,
       e.sort_order, e.handled_separately, e.variant_options, e.paired_with_code, e.notes
from (values
  -- Optical Items (briefing §5) + Junction Box as its own item (decision D3)
  ('optical_item', 1, 'chair_unit',        'Chair Unit',          true,  null::text[], null, 'Managed in the dedicated Chair Unit section.'),
  ('optical_item', 2, 'trial_lens_set',    'Trial Lens Set',      false, null, null, null),
  ('optical_item', 3, 'slit_lamp',         'Slit Lamp',           false, null, null, null),
  ('optical_item', 4, 'autorefractometer', 'AutoRefractometer',   false, null, null, null),
  ('optical_item', 5, 'lensmeter',         'Lensmeter',           false, null, null, null),
  ('optical_item', 6, 'vision_chart',      'Vision Chart',        false, array['led','projector'], null, 'Projector charts are less common than LED. A projector chart connects to the Junction Box.'),
  ('optical_item', 7, 'phoropter',         'Phoropter',           false, null, 'junction_box', 'A Phoropter always has a Junction Box.'),
  ('optical_item', 8, 'junction_box',      'Junction Box',        false, null, null, 'Tracked separately: may go with the Phoropter or the Projector Vision Chart.'),
  -- Lab Fittings (briefing §6)
  ('lab_fitting',  1, 'pupilometer',               'Pupilometer / PD Meter',               false, null, null, null),
  ('lab_fitting',  2, 'optical_frame_warmer',      'Optical Frame Warmer',                 false, null, null, null),
  ('lab_fitting',  3, 'ultrasonic_cleaner',        'Ultrasonic Cleaner',                   false, null, null, null),
  ('lab_fitting',  4, 'rimless_lens_drilling',     'Rimless Lens Drilling Machine',        false, null, null, null),
  ('lab_fitting',  5, 'optical_fitting_tools',     'Optical Fitting Tools & Instruments',  false, null, null, null),
  ('lab_fitting',  6, 'supra_frame_grooming',      'Supra Frame Grooming Machine',         false, null, null, null),
  ('lab_fitting',  7, 'optical_lens_marking',      'Optical Lens Marking Machine',         false, null, null, null),
  ('lab_fitting',  8, 'lens_demo_drill',           'Lens Demo Drill Machine',              false, null, null, null),
  ('lab_fitting',  9, 'semi_auto_lens_edger',      'Semi-Automatic Lens Edger (Visionstar HY-6100)', false, null, null,
     'Main machine and dedicated stand; blue pipe and blue bucket/reservoir. Pump arrangement needs physical verification.')
) as e (category, sort_order, code, name, handled_separately, variant_options, paired_with_code, notes);

-- ---------------------------------------------------------------------------
-- catalog_accessories: parts that travel with a catalog item (HY-6100)
-- ---------------------------------------------------------------------------
create table public.catalog_accessories (
  id                    uuid primary key default gen_random_uuid(),
  equipment_catalog_id  uuid not null references public.equipment_catalog (id),
  code                  text not null unique,
  name                  text not null,
  sort_order            int  not null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  deleted_at            timestamptz,
  unique (equipment_catalog_id, sort_order)
);
comment on table public.catalog_accessories is 'Accessories checked together with their parent item (not separate items). Power cords are deliberately excluded.';

create trigger catalog_accessories_updated_at before update on public.catalog_accessories
  for each row execute function public.set_updated_at();

insert into public.catalog_accessories (id, equipment_catalog_id, code, name, sort_order)
select md5('accessory:' || a.code)::uuid, md5('equipment:semi_auto_lens_edger')::uuid, a.code, a.name, a.sort_order
from (values
  (1, 'hy6100_stand',       'Dedicated Stand'),
  (2, 'hy6100_blue_pipe',   'Blue Pipe'),
  (3, 'hy6100_blue_bucket', 'Blue Bucket / Reservoir')
) as a (sort_order, code, name);

-- ---------------------------------------------------------------------------
-- chair_units: owned by Titan Eye+; location/custody come from handovers
-- ---------------------------------------------------------------------------
create table public.chair_units (
  id                      uuid primary key default gen_random_uuid(),
  titan_ref_id            text not null,
  unit_type               public.chair_unit_type not null,
  brand                   public.chair_unit_brand not null,
  brand_other             text,
  model                   text,
  owner                   text not null default 'Titan Eye+',
  registered_location_id  uuid not null references public.locations (id),
  notes                   text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  deleted_at              timestamptz,
  constraint chair_units_owner_is_titan check (owner = 'Titan Eye+'),
  constraint chair_units_brand_other check ((brand = 'other') = (brand_other is not null))
);
comment on column public.chair_units.registered_location_id is 'Where the unit was when first registered. Current location is derived from handovers (view current_custody).';

create unique index chair_units_titan_ref_id_key on public.chair_units (titan_ref_id)
  where deleted_at is null;

create trigger chair_units_updated_at before update on public.chair_units
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- equipment: physical Optical Items / Lab Fittings (no serial numbers, D1)
-- ---------------------------------------------------------------------------
create table public.equipment (
  id                      uuid primary key default gen_random_uuid(),
  catalog_id              uuid not null references public.equipment_catalog (id),
  variant                 text,
  label                   text,
  owner                   text not null default 'Titan Eye+',
  registered_location_id  uuid not null references public.locations (id),
  notes                   text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  deleted_at              timestamptz,
  constraint equipment_owner_is_titan check (owner = 'Titan Eye+')
);
comment on table public.equipment is 'One row per physical Titan Eye+ item. No serial numbers exist; identified by type + registered store + optional label.';

create index equipment_registered_location_idx on public.equipment (registered_location_id);

create trigger equipment_updated_at before update on public.equipment
  for each row execute function public.set_updated_at();

-- Chair Units are not equipment rows; variant must be one the catalog allows.
create function public.validate_equipment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cat public.equipment_catalog;
begin
  select * into cat from public.equipment_catalog where id = new.catalog_id;
  if cat.handled_separately then
    raise exception 'Catalog item "%" is handled in its own section and cannot be registered as equipment', cat.name
      using errcode = 'check_violation';
  end if;
  if cat.variant_options is null and new.variant is not null then
    raise exception '"%" has no variants', cat.name using errcode = 'check_violation';
  end if;
  if cat.variant_options is not null and (new.variant is null or not new.variant = any (cat.variant_options)) then
    raise exception '"%" needs a variant, one of %', cat.name, cat.variant_options using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger equipment_validate before insert or update on public.equipment
  for each row execute function public.validate_equipment();
