-- Review R4-R6 (+ 2026-12-16 service_engineer_id): an engineer creates their own assignment, in upload order.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';

-- Registered on the spot.
select lives_ok(
  $$ insert into chair_units (id, titan_ref_id, unit_type, brand, registered_location_id)
     values ('0000000c-0000-4000-8000-0000000000d1', 'TEP-CU-NEW-D1', 'optical', 'apasamy', '0000000b-0000-4000-8000-000000000004') $$,
  'Technician can register a Chair Unit found on site');
select lives_ok(
  $$ insert into equipment (id, catalog_id, registered_location_id)
     values ('0000000d-0000-4000-8000-0000000000d1', md5('equipment:autorefractometer')::uuid, '0000000b-0000-4000-8000-000000000004') $$,
  'Technician can register an item found on site');

-- The job, started by its creator.
select lives_ok(
  $$ insert into assignments (id, store_location_id, status, service_category, created_by, service_engineer_id)
     values ('0000000e-0000-4000-8000-0000000000d1', '0000000b-0000-4000-8000-000000000004', 'in_progress',
             'dismantle_transport_installation', '0000000a-0000-4000-8000-000000000002',
             '0000000a-0000-4000-8000-000000000002') $$,
  'Technician can create an in_progress assignment with a service category');
select is((select started_by from assignments where id = '0000000e-0000-4000-8000-0000000000d1'),
  '0000000a-0000-4000-8000-000000000002'::uuid, 'Creating it in progress records who started it');
select throws_ok(
  $$ insert into assignments (id, store_location_id, status, created_by, service_engineer_id)
     values ('0000000e-0000-4000-8000-0000000000d2', '0000000b-0000-4000-8000-000000000004', 'in_progress',
             '0000000a-0000-4000-8000-000000000002', null) $$,
  '42501', null, 'Engineer cannot create a job without being its responsible engineer');
select ok(exists (select 1 from assignment_technicians
                  where assignment_id = '0000000e-0000-4000-8000-0000000000d1'
                    and profile_id = '0000000a-0000-4000-8000-000000000002' and deleted_at is null),
  'The responsible engineer is put on the job team automatically');
select throws_ok(
  $$ insert into assignment_technicians (assignment_id, profile_id)
     values ('0000000e-0000-4000-8000-000000000002', '0000000a-0000-4000-8000-000000000002') $$,
  '42501', null, 'Technician cannot add themselves to a job someone else created');

-- What it covers: move from Store B and install at Store A.
select lives_ok(
  $$ insert into assignment_chair_units (assignment_id, chair_unit_id, work, origin_location_id, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000000d1', '0000000c-0000-4000-8000-0000000000d1', 'both',
             '0000000b-0000-4000-8000-000000000004', '0000000b-0000-4000-8000-000000000003') $$,
  'Technician can add a Chair Unit to their own job');
select lives_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000000d1', '0000000d-0000-4000-8000-0000000000d1', 'transport',
             '0000000b-0000-4000-8000-000000000003') $$,
  'Technician can add an item to their own job');
select lives_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, destination_location_id)
     values ('0000000e-0000-4000-8000-000000000002', '0000000d-0000-4000-8000-0000000000d1', 'transport',
             '0000000b-0000-4000-8000-000000000003') $$,
  'Assigned engineer may edit an office-created draft under the plan editing policy');

-- 'install' handling: the item stays at (is installed at) the job's store.
reset role;
insert into assignments (id, store_location_id, status) values
  ('0000000e-0000-4000-8000-0000000000d3', '0000000b-0000-4000-8000-000000000003', 'draft');
select lives_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000000d3', '0000000d-0000-4000-8000-0000000000d1', 'install',
             '0000000b-0000-4000-8000-000000000003') $$,
  'An item can be installed at the job store');
select throws_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000000d3', '0000000d-0000-4000-8000-000000000002', 'install',
             '0000000b-0000-4000-8000-000000000001') $$,
  '23514', null, 'install handling must point at the job store');
select throws_ok(
  $$ insert into assignment_chair_units (assignment_id, chair_unit_id, work, handling, origin_location_id, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000000d3', '0000000c-0000-4000-8000-000000000001', 'dismantle', 'install',
             '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003') $$,
  '23514', null, 'A Chair Unit cannot use install as its handling');

select * from finish();
rollback;
