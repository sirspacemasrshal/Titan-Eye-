-- Review changes 2026-12-12: 'not_available' condition, deselecting, catalog lists.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- Fixture (as postgres): the technician's in_progress job with a Chair Unit and an item.
insert into assignments (id, store_location_id, status) values
  ('0000000e-0000-4000-8000-0000000000c1', '0000000b-0000-4000-8000-000000000004', 'in_progress');
insert into assignment_technicians (assignment_id, profile_id) values
  ('0000000e-0000-4000-8000-0000000000c1', '0000000a-0000-4000-8000-000000000002');
insert into chair_units (id, titan_ref_id, unit_type, brand, registered_location_id) values
  ('0000000c-0000-4000-8000-0000000000c1', 'TEP-CU-TEST-C1', 'optical', 'apasamy', '0000000b-0000-4000-8000-000000000004');
insert into assignment_chair_units (id, assignment_id, chair_unit_id, work, handling, origin_location_id, destination_location_id) values
  ('00000010-0000-4000-8000-0000000000c1', '0000000e-0000-4000-8000-0000000000c1', '0000000c-0000-4000-8000-0000000000c1',
   'dismantle', 'company_storage', '0000000b-0000-4000-8000-000000000004', '0000000b-0000-4000-8000-000000000001');
insert into equipment (id, catalog_id, registered_location_id) values
  ('0000000d-0000-4000-8000-0000000000c1', md5('equipment:semi_auto_lens_edger')::uuid, '0000000b-0000-4000-8000-000000000004');
insert into assignment_items (id, assignment_id, equipment_id, handling, destination_location_id) values
  ('00000011-0000-4000-8000-0000000000c1', '0000000e-0000-4000-8000-0000000000c1',
   '0000000d-0000-4000-8000-0000000000c1', 'company_storage', '0000000b-0000-4000-8000-000000000001');

-- Catalog lists as the operations team gave them.
select results_eq(
  $$ select name from equipment_catalog where category = 'lab_fitting' and deleted_at is null order by sort_order $$,
  $$ values ('Pupilometer / PD Meter'), ('Optical Frame Warmer'), ('Ultrasonic Cleaner'), ('Rimless Lens Drilling Machine'),
            ('Optical Fitting Tools & Instruments'), ('Supra Frame Grooming Machine'), ('Optical Lens Marking Machine'),
            ('Lens Demo Drill Machine'), ('Semi-Automatic Lens Edger') $$,
  'Lab Fittings list matches the 9 items');
select is((select name from equipment_catalog where code = 'autorefractometer'), 'Auto Refractometer',
  'Auto Refractometer is in the Optical Items list');

-- ---------------- Technician ----------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';

select lives_ok(
  $$ insert into component_checks (id, assignment_chair_unit_id, component_id, phase, condition)
     values ('00000012-0000-4000-8000-0000000000c1', '00000010-0000-4000-8000-0000000000c1',
             md5('component:seat_cushion')::uuid, 'after_dismantling', 'not_available') $$,
  'Technician can record a component as Not Available');
select isnt_empty(
  $$ update assignment_items set condition = 'not_available' where id = '00000011-0000-4000-8000-0000000000c1' returning id $$,
  'Technician can record an item as Not Available');

-- Deselect = soft-delete the check / clear the item condition.
select isnt_empty(
  $$ update component_checks set deleted_at = now() where id = '00000012-0000-4000-8000-0000000000c1' returning id $$,
  'Technician can deselect (soft-delete) a component check');
select lives_ok(
  $$ insert into component_checks (id, assignment_chair_unit_id, component_id, phase, condition)
     values ('00000012-0000-4000-8000-0000000000c2', '00000010-0000-4000-8000-0000000000c1',
             md5('component:seat_cushion')::uuid, 'after_dismantling', 'present') $$,
  'After deselecting, the same component can be checked again');
select isnt_empty(
  $$ update assignment_items set condition = null where id = '00000011-0000-4000-8000-0000000000c1' returning id $$,
  'Technician can deselect an item condition');
select lives_ok(
  $$ insert into item_accessory_checks (id, assignment_item_id, accessory_id, condition)
     select '00000013-0000-4000-8000-0000000000c1', '00000011-0000-4000-8000-0000000000c1', id, 'not_available'
       from catalog_accessories where equipment_catalog_id = md5('equipment:semi_auto_lens_edger')::uuid order by sort_order limit 1 $$,
  'Technician can record an accessory as Not Available');
select isnt_empty(
  $$ update item_accessory_checks set deleted_at = now() where id = '00000013-0000-4000-8000-0000000000c1' returning id $$,
  'Technician can deselect an accessory check');

select * from finish();
rollback;
