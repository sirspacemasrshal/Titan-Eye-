-- Seeded Scenario 7 assignment: correct handling + destination for each item.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select results_eq(
  $$ select ec.code, ai.handling::text, l.store_code
       from assignment_items ai
       join equipment e on e.id = ai.equipment_id
       join equipment_catalog ec on ec.id = e.catalog_id
       join locations l on l.id = ai.destination_location_id
      where ai.assignment_id = '0000000e-0000-4000-8000-000000000001' and ai.deleted_at is null
      order by ec.code collate "C" $$,
  $$ values
       ('autorefractometer',    'packed_at_store',        'TEP-A01'),
       ('junction_box',         'packed_at_store',        'TEP-A01'),
       ('lensmeter',            'leave_with_store_staff', 'TEP-A01'),
       ('optical_frame_warmer', 'transport',              'TEP-B01'),
       ('phoropter',            'packed_at_store',        'TEP-A01'),
       ('pupilometer',          'transport',              'TEP-B01'),
       ('semi_auto_lens_edger', 'transport',              'TEP-B01'),
       ('slit_lamp',            'transport',              'TEP-B01'),
       ('trial_lens_set',       'leave_with_store_staff', 'TEP-A01'),
       ('ultrasonic_cleaner',   'transport',              'TEP-B01'),
       ('vision_chart',         'packed_at_store',        'TEP-A01') $$,
  'Scenario 7: Slit Lamp + selected Lab Fittings go to Store B; other Optical Items stay at Store A'
);

select results_eq(
  $$ select cu.titan_ref_id, acu.work::text, acu.handling::text, o.store_code, d.store_code
       from assignment_chair_units acu
       join chair_units cu on cu.id = acu.chair_unit_id
       join locations o on o.id = acu.origin_location_id
       join locations d on d.id = acu.destination_location_id
      where acu.assignment_id = '0000000e-0000-4000-8000-000000000001' $$,
  $$ values ('TEP-CU-0001', 'dismantle', 'transport', 'TEP-A01', 'TEP-B01') $$,
  'Scenario 7: Chair Unit has its own record: dismantled at Store A, transported to Store B'
);

select is_empty(
  $$ select 1 from assignment_items ai join equipment e on e.id = ai.equipment_id
      where ai.assignment_id = '0000000e-0000-4000-8000-000000000001'
        and e.id = '0000000d-0000-4000-8000-000000000014' $$,
  'Unselected Lab Fitting (Rimless Lens Drilling Machine) is not involved'
);

select is(
  (select count(*)::int from component_checks cc
     join assignment_chair_units acu on acu.id = cc.assignment_chair_unit_id
    where acu.assignment_id = '0000000e-0000-4000-8000-000000000001' and cc.phase = 'after_dismantling'),
  15, 'All 15 components checked after dismantling');

select is(
  (select count(*)::int from item_accessory_checks
    where assignment_item_id = '00000011-0000-4000-8000-000000000019'),
  3, 'HY-6100 stand, blue pipe and blue bucket checked');

-- Catalog shape
select results_eq(
  $$ select category::text, count(*)::int from equipment_catalog group by 1 order by 1 $$,
  $$ values ('lab_fitting', 9), ('optical_item', 8) $$,
  '9 Lab Fittings; 8 Optical Items (incl. Chair Unit and Junction Box)');

select throws_ok(
  $$ insert into equipment (catalog_id, registered_location_id)
     values (md5('equipment:chair_unit')::uuid, '0000000b-0000-4000-8000-000000000003') $$,
  '23514', null, 'Chair Unit cannot be registered as an ordinary item');

select * from finish();
rollback;
