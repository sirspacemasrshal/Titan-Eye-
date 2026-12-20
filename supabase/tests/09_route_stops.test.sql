-- 2026-12-16 (Add Stop): route stops, new places, per-stop allocation, and
-- custody untouched by planning.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- Whole-route checks are deferred to commit; tests roll back, so run them per statement.
set constraints all immediate;

select is((select count(*)::int from assignment_items i join assignments j on j.id = i.assignment_id
            where i.deleted_at is null and j.deleted_at is null
              and i.origin_location_id <> i.destination_location_id and i.pickup_stop_id is null)
        + (select count(*)::int from assignment_chair_units u join assignments j on j.id = u.assignment_id
            where u.deleted_at is null and j.deleted_at is null
              and u.origin_location_id <> u.destination_location_id and u.pickup_stop_id is null), 0,
  'Older jobs: every moved Chair Unit and item was given its pickup and drop stops');

select set_config('t.unit_before',
  (select location_id::text from current_custody where asset_id = '0000000c-0000-4000-8000-000000000001'), true);

-- Engineer (tech A) plans a job on the phone.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';

select lives_ok(
  $$ insert into locations (id, type, name, address, latitude, longitude, place_id, coords_source)
     values ('0000000b-0000-4000-8000-000000000901', 'other', 'Customer site, Saket', 'Saket, New Delhi 110017',
             28.5245, 77.2066, 'test-place-saket', 'google') $$,
  'Engineer saves a place found by address search');
select throws_ok(
  $$ insert into locations (type, name, store_code) values ('titan_store', 'Fake store', 'ADMIN-ONLY') $$,
  '42501', null, 'Engineer cannot set a managed store code');
select throws_ok(
  $$ insert into locations (type, name, place_id) values ('other', 'Same place again', 'test-place-saket') $$,
  '23505', null, 'The same Google place is saved only once');

insert into assignments (id, store_location_id, status, service_types, created_by, service_engineer_id)
values ('0000000e-0000-4000-8000-0000000009a1', '0000000b-0000-4000-8000-000000000003', 'in_progress',
        '{dismantling,transportation}', '0000000a-0000-4000-8000-000000000002', '0000000a-0000-4000-8000-000000000002');

select lives_ok(
  $$ insert into assignment_stops (id, assignment_id, seq, stop_type, location_id, address, coords_source) values
       ('00000030-0000-4000-8000-000000000901', '0000000e-0000-4000-8000-0000000009a1', 1, 'pickup',
        '0000000b-0000-4000-8000-000000000003', 'Sample address A', 'manual'),
       ('00000030-0000-4000-8000-000000000902', '0000000e-0000-4000-8000-0000000009a1', 2, 'both',
        '0000000b-0000-4000-8000-000000000901', 'Saket, New Delhi 110017', 'google'),
       ('00000030-0000-4000-8000-000000000903', '0000000e-0000-4000-8000-0000000009a1', 3, 'drop',
        md5('location:munirka_godown')::uuid, null, null) $$,
  'Engineer adds three stops (Pickup, Both, Drop) to their own job');
select throws_ok(
  $$ insert into assignment_stops (assignment_id, seq, stop_type, location_id)
     values ('0000000e-0000-4000-8000-000000000001', 9, 'drop', '0000000b-0000-4000-8000-000000000004') $$,
  '42501', null, 'Engineer cannot add stops to a completed job');
select throws_ok(
  $$ insert into assignment_stops (assignment_id, seq, stop_type, location_id)
     values ('0000000e-0000-4000-8000-0000000009a1', 4, 'drop', '0000000b-0000-4000-8000-000000000002') $$,
  '23514', null, 'The company vehicle is not a stop');
select throws_ok(
  $$ insert into assignment_stops (assignment_id, seq, stop_type, location_id)
     values ('0000000e-0000-4000-8000-0000000009a1', 4, 'drop', '0000000b-0000-4000-8000-000000000003') $$,
  '23505', null, 'A place is only one stop per job');

insert into equipment (id, catalog_id, registered_location_id) values
  ('0000000d-0000-4000-8000-000000000901', md5('equipment:slit_lamp')::uuid, '0000000b-0000-4000-8000-000000000003');

select lives_ok(
  $$ insert into assignment_items (id, assignment_id, equipment_id, handling, pickup_stop_id, drop_stop_id,
                                   origin_location_id, destination_location_id)
     values ('00000012-0000-4000-8000-000000000901', '0000000e-0000-4000-8000-0000000009a1',
             '0000000d-0000-4000-8000-000000000901', 'transport',
             '00000030-0000-4000-8000-000000000901', '00000030-0000-4000-8000-000000000903',
             '0000000b-0000-4000-8000-000000000003', md5('location:munirka_godown')::uuid) $$,
  'Engineer allocates an item: pick up at stop 1, drop at stop 3');
select throws_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, pickup_stop_id, drop_stop_id,
                                   origin_location_id, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000009a1', '0000000d-0000-4000-8000-000000000901', 'transport',
             '00000030-0000-4000-8000-000000000903', '00000030-0000-4000-8000-000000000902',
             md5('location:munirka_godown')::uuid, '0000000b-0000-4000-8000-000000000901') $$,
  '23514', null, 'Nothing is picked up at a Drop stop');
select lives_ok(
  $$ insert into assignment_chair_units (id, assignment_id, chair_unit_id, work, handling, pickup_stop_id, drop_stop_id,
                                         origin_location_id, destination_location_id)
     values ('00000010-0000-4000-8000-000000000901', '0000000e-0000-4000-8000-0000000009a1',
             '0000000c-0000-4000-8000-000000000001', 'dismantle', 'transport',
             '00000030-0000-4000-8000-000000000901', '00000030-0000-4000-8000-000000000902',
             '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000901') $$,
  'Engineer allocates the Chair Unit: stop 1 to stop 2');

-- 2026-12-17: an engineer on the job may edit its plan, including saved stops.
update assignment_stops set address = 'Gate 2' where id = '00000030-0000-4000-8000-000000000903';
reset role;
select is((select address from assignment_stops where id = '00000030-0000-4000-8000-000000000903'), 'Gate 2',
  'Engineer on the job can change a saved stop');

-- Planning alone never moves custody.
select is((select location_id from current_custody where asset_id = '0000000d-0000-4000-8000-000000000901'),
          '0000000b-0000-4000-8000-000000000003'::uuid,
  'Adding stops and allocating the item leaves it in custody at Store A');
select is((select location_id from current_custody where asset_id = '0000000c-0000-4000-8000-000000000001'),
          current_setting('t.unit_before')::uuid,
  'The planned Chair Unit has not moved either');

-- Admin edits the route.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ update assignment_stops set seq = case seq when 1 then 3 else 1 end
     where assignment_id = '0000000e-0000-4000-8000-0000000009a1' and seq in (1, 3) $$,
  '23514', null, 'Reordering cannot put a drop before its pickup');
select lives_ok(
  $$ update assignment_stops set seq = case seq when 2 then 3 else 2 end, stop_type = 'drop'
     where assignment_id = '0000000e-0000-4000-8000-0000000009a1' and seq in (2, 3) $$,
  'Admin swaps stops 2 and 3 in one save');
select lives_ok(
  $$ update assignment_stops set location_id = '0000000b-0000-4000-8000-000000000004'
     where id = '00000030-0000-4000-8000-000000000903' $$,
  'Admin changes the drop place of a stop');
select is((select destination_location_id from assignment_items where id = '00000012-0000-4000-8000-000000000901'),
          '0000000b-0000-4000-8000-000000000004'::uuid,
  'The allocated item''s destination follows its stop');
select throws_ok(
  $$ update assignment_stops set deleted_at = now() where id = '00000030-0000-4000-8000-000000000901' $$,
  '23514', null, 'A stop with equipment allocated cannot be removed');

-- Web admin saves a changed route in one go: new stop order, a new stop,
-- the item reallocated to it, and the old drop stop removed. Route rules run
-- at commit, as in real use.
set constraints all deferred;
select lives_ok(
  $$ select save_route('0000000e-0000-4000-8000-0000000009a1',
       '[{"id":"00000030-0000-4000-8000-000000000901","seq":1,"stop_type":"pickup","location_id":"0000000b-0000-4000-8000-000000000003"},
         {"id":"00000030-0000-4000-8000-000000000902","seq":2,"stop_type":"both","location_id":"0000000b-0000-4000-8000-000000000901"},
         {"id":"00000030-0000-4000-8000-000000000904","seq":3,"stop_type":"drop","location_id":"0000000b-0000-4000-8000-000000000001","leg_distance_m":null}]',
       '[{"kind":"item","id":"00000012-0000-4000-8000-000000000901","pickup_stop_id":"00000030-0000-4000-8000-000000000901","drop_stop_id":"00000030-0000-4000-8000-000000000904"},
         {"kind":"unit","id":"00000010-0000-4000-8000-000000000901","pickup_stop_id":"00000030-0000-4000-8000-000000000901","drop_stop_id":"00000030-0000-4000-8000-000000000902"}]') $$,
  'Admin saves a changed route in one transaction');
select lives_ok($$ set constraints all immediate $$, 'The saved route passes the whole-route rules');
select is((select destination_location_id from assignment_items where id = '00000012-0000-4000-8000-000000000901'),
          '0000000b-0000-4000-8000-000000000001'::uuid,
  'The item now goes to the new drop stop');
select ok((select deleted_at is not null from assignment_stops where id = '00000030-0000-4000-8000-000000000903'),
  'The stop left out of the route is removed');

set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok(
  $$ select save_route('0000000e-0000-4000-8000-0000000009a1', '[]', '[]') $$,
  '42501', null, 'Only an admin can change a saved route');

select * from finish();
rollback;
