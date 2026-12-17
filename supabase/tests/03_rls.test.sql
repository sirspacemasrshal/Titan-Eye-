-- Row Level Security: technician vs management vs anon.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- Fixture (as postgres): an in_progress assignment assigned to the technician.
insert into assignments (id, store_location_id, status) values
  ('0000000e-0000-4000-8000-0000000000a1', '0000000b-0000-4000-8000-000000000004', 'in_progress');
insert into assignments (id, store_location_id, status) values
  ('0000000e-0000-4000-8000-0000000000a2', '0000000b-0000-4000-8000-000000000004', 'draft'),
  ('0000000e-0000-4000-8000-0000000000a3', '0000000b-0000-4000-8000-000000000004', 'draft');
insert into assignment_technicians (assignment_id, profile_id) values
  ('0000000e-0000-4000-8000-0000000000a1', '0000000a-0000-4000-8000-000000000002'),
  ('0000000e-0000-4000-8000-0000000000a2', '0000000a-0000-4000-8000-000000000002');
-- a3 is NOT assigned to the technician
insert into equipment (id, catalog_id, registered_location_id) values
  ('0000000d-0000-4000-8000-0000000000a1', md5('equipment:lensmeter')::uuid, '0000000b-0000-4000-8000-000000000004');
insert into assignment_items (id, assignment_id, equipment_id, handling, destination_location_id) values
  ('00000011-0000-4000-8000-0000000000a1', '0000000e-0000-4000-8000-0000000000a1',
   '0000000d-0000-4000-8000-0000000000a1', 'company_storage', '0000000b-0000-4000-8000-000000000001');

-- ---------------- Technician ----------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';

select ok((select count(*) from assignments) >= 2, 'Technician can read assignments');

-- Completed assignment is read-only for technicians.
select is_empty(
  $$ update assignments set status = 'in_progress'
      where id = '0000000e-0000-4000-8000-000000000001' returning id $$,
  'Technician cannot reopen a completed assignment');
select throws_ok(
  $$ update assignment_items set condition = 'damaged'
      where assignment_id = '0000000e-0000-4000-8000-000000000001' $$,
  '42501', null, 'Technician cannot change item condition on a completed assignment');
select is_empty(
  $$ update component_checks set condition = 'missing'
      where assignment_chair_unit_id in (select id from assignment_chair_units where assignment_id = '0000000e-0000-4000-8000-000000000001') returning id $$,
  'Technician cannot change component checks on a completed assignment');
select throws_ok(
  $$ insert into handovers (assignment_id, from_location_id, to_location_id, giver_name, giver_party, receiver_name, receiver_party)
     values ('0000000e-0000-4000-8000-000000000001', '0000000b-0000-4000-8000-000000000003',
             '0000000b-0000-4000-8000-000000000003', 'X', 'company', 'Y', 'titan_eye') $$,
  '42501', null, 'Technician cannot add a handover to a completed assignment');
select throws_ok(
  $$ insert into photos (storage_path, handover_id) values ('x.jpg', '0000000f-0000-4000-8000-000000000001') $$,
  '42501', null, 'Technician cannot add a photo to a completed assignment');

-- In-progress assignment assigned to them: allowed writes.
select isnt_empty(
  $$ update assignment_items set condition = 'present', condition_note = 'ok'
      where id = '00000011-0000-4000-8000-0000000000a1' returning id $$,
  'Technician can record item condition on their in_progress assignment');
select throws_ok(
  $$ update assignment_items set assignment_id = '0000000e-0000-4000-8000-000000000001'
      where id = '00000011-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'Technician cannot move an item to another job (2026-12-17: the plan itself is editable)');
select lives_ok(
  $$ insert into handovers (id, assignment_id, from_location_id, to_location_id, giver_name, giver_party, receiver_name, receiver_party)
     values ('0000000f-0000-4000-8000-0000000000a1', '0000000e-0000-4000-8000-0000000000a1',
             '0000000b-0000-4000-8000-000000000004', '0000000b-0000-4000-8000-000000000002',
             'Store B Manager', 'titan_eye', 'Sample Technician', 'company') $$,
  'Technician can record a handover on their in_progress assignment');
select lives_ok(
  $$ insert into chair_units (titan_ref_id, unit_type, brand, registered_location_id)
     values ('TEP-CU-9999', 'optical', 'apasamy', '0000000b-0000-4000-8000-000000000003') $$,
  'Technician can register a Chair Unit found on site (review R6)');
select is((select count(*)::int from audit_log), 0, 'Technician cannot read the audit log');

-- Start job (decision D7).
select throws_ok(
  $$ update assignments set status = 'completed' where id = '0000000e-0000-4000-8000-0000000000a2' $$,
  '42501', null, 'Technician cannot jump a draft job straight to completed');
select isnt_empty(
  $$ update assignments set status = 'in_progress' where id = '0000000e-0000-4000-8000-0000000000a2' returning id $$,
  'Technician can start an assigned draft job');
select is(
  (select started_by from assignments where id = '0000000e-0000-4000-8000-0000000000a2'),
  '0000000a-0000-4000-8000-000000000002'::uuid, 'started_by records who started the job');
select is_empty(
  $$ update assignments set status = 'in_progress' where id = '0000000e-0000-4000-8000-0000000000a3' returning id $$,
  'Technician cannot start a job they are not assigned to');

-- Technician completes their assignment, then it is locked.
select isnt_empty(
  $$ update assignments set status = 'completed' where id = '0000000e-0000-4000-8000-0000000000a1' returning id $$,
  'Technician can mark their in_progress assignment completed');
select throws_ok(
  $$ update assignment_items set condition = 'damaged' where id = '00000011-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'After completion the technician can no longer edit it');

-- ---------------- Management ----------------
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
select isnt_empty(
  $$ update assignments set notes = 'Reviewed' where id = '0000000e-0000-4000-8000-000000000001' returning id $$,
  'Management can edit a completed assignment');
select ok((select count(*) from audit_log where changed_by = '0000000a-0000-4000-8000-000000000002') > 0,
  'Audit log records the technician''s changes');

-- ---------------- Anonymous ----------------
reset role;
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is((select count(*)::int from assignments), 0, 'Anonymous users see nothing');

select * from finish();
rollback;
