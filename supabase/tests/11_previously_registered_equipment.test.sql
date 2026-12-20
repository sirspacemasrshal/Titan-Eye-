-- 2026-12-17: Previously Registered Equipment. An engineer links an existing
-- equipment record (used in an earlier job) to their job: no duplicate record,
-- registration and custody unchanged. Engineers may set only the asset tag.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
set constraints all immediate;

-- Fixture (as postgres): an equipment record at Store A, used in an earlier job.
insert into equipment (id, catalog_id, registered_location_id) values
  ('0000000d-0000-4000-8000-000000001101', md5('equipment:slit_lamp')::uuid, '0000000b-0000-4000-8000-000000000003');

set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
-- Earlier job (still open, engineer not on it) and the engineer's new job.
insert into assignments (id, store_location_id, status, service_types, service_engineer_id) values
  ('0000000e-0000-4000-8000-000000001101', '0000000b-0000-4000-8000-000000000003', 'in_progress', '{dismantling}', null),
  ('0000000e-0000-4000-8000-000000001102', '0000000b-0000-4000-8000-000000000003', 'in_progress', '{dismantling}', '0000000a-0000-4000-8000-000000000002');
insert into assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id) values
  ('00000012-0000-4000-8000-000000001101', '0000000e-0000-4000-8000-000000001101', '0000000d-0000-4000-8000-000000001101',
   'packed_at_store', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003');
select set_config('t.equipment_count', (select count(*)::text from equipment), true);

-- The engineer.
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::int from assignment_items where equipment_id = '0000000d-0000-4000-8000-000000001101'), 1,
  'Engineer sees the earlier job''s use of the record (history)');
select lives_ok(
  $$ insert into assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id) values
       ('00000012-0000-4000-8000-000000001102', '0000000e-0000-4000-8000-000000001102', '0000000d-0000-4000-8000-000000001101',
        'packed_at_store', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003') $$,
  'Engineer links the previously registered record to their job (also while it is in another open job)');
select is((select count(*)::text from equipment), current_setting('t.equipment_count'), 'No new equipment record was created');
select is((select registered_location_id::text from equipment where id = '0000000d-0000-4000-8000-000000001101'),
  '0000000b-0000-4000-8000-000000000003', 'Its registration is unchanged');
select is((select location_id::text from current_custody where asset_id = '0000000d-0000-4000-8000-000000001101'),
  '0000000b-0000-4000-8000-000000000003', 'Linking it does not move custody');
select throws_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, origin_location_id, destination_location_id) values
       ('0000000e-0000-4000-8000-000000001102', '0000000d-0000-4000-8000-000000001101',
        'packed_at_store', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003') $$,
  '23505', null, 'The same record cannot be in one job twice');

select lives_ok($$ update equipment set label = '  SL-0042 ' where id = '0000000d-0000-4000-8000-000000001101' $$,
  'Engineer gives the record an asset tag');
select is((select label from equipment where id = '0000000d-0000-4000-8000-000000001101'), 'SL-0042', 'The tag is saved trimmed');
select throws_ok($$ update equipment set registered_location_id = '0000000b-0000-4000-8000-000000000004'
                    where id = '0000000d-0000-4000-8000-000000001101' $$,
  '42501', null, 'Engineer cannot change where it is registered');
select throws_ok($$ update equipment set deleted_at = now() where id = '0000000d-0000-4000-8000-000000001101' $$,
  '42501', null, 'Engineer cannot delete an equipment record');

-- Admin can still correct the registration.
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($$ update equipment set notes = 'checked', label = null where id = '0000000d-0000-4000-8000-000000001101' $$,
  'Admin can change any field');

select * from finish();
rollback;
