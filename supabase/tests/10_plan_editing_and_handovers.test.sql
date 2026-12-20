-- 2026-12-17: drafts and plan editing by assigned engineers (also admin-made
-- jobs, also after Start), handovers without receiver/signatures, handover
-- documents, engineer history, and the phone's one-transaction upload.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);
set constraints all immediate;

-- Fixtures (as postgres): equipment at Store A.
insert into equipment (id, catalog_id, registered_location_id) values
  ('0000000d-0000-4000-8000-000000001001', md5('equipment:slit_lamp')::uuid, '0000000b-0000-4000-8000-000000000003'),
  ('0000000d-0000-4000-8000-000000001002', md5('equipment:autorefractometer')::uuid, '0000000b-0000-4000-8000-000000000003');

-- Admin creates a draft for tech A, and a job tech A is not on.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
insert into assignments (id, store_location_id, status, service_types, service_engineer_id) values
  ('0000000e-0000-4000-8000-000000001001', '0000000b-0000-4000-8000-000000000003', 'draft', '{dismantling}', '0000000a-0000-4000-8000-000000000002'),
  ('0000000e-0000-4000-8000-000000001002', '0000000b-0000-4000-8000-000000000003', 'in_progress', '{dismantling}', null);
insert into assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id) values
  ('00000012-0000-4000-8000-000000001002', '0000000e-0000-4000-8000-000000001002', '0000000d-0000-4000-8000-000000001002',
   'packed_at_store', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003');
select is((select count(*)::int from assignment_engineer_changes where assignment_id = '0000000e-0000-4000-8000-000000001001'
            and from_engineer_id is null and to_engineer_id = '0000000a-0000-4000-8000-000000000002'
            and changed_by = '0000000a-0000-4000-8000-000000000001'), 1,
  'Assigning the engineer is recorded (from nobody, by the admin)');

-- Tech A works on the admin-made draft.
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $$ update assignments set notes = 'Bring straps', service_types = '{dismantling,transportation}'
     where id = '0000000e-0000-4000-8000-000000001001' $$,
  'Engineer edits the plan of a draft an admin made for them');
select lives_ok(
  $$ insert into assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id)
     values ('00000012-0000-4000-8000-000000001001', '0000000e-0000-4000-8000-000000001001', '0000000d-0000-4000-8000-000000001001',
             'packed_at_store', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003') $$,
  'Engineer adds an item to the draft');
select lives_ok(
  $$ update assignments set status = 'in_progress' where id = '0000000e-0000-4000-8000-000000001001' $$,
  'Engineer starts the job');
select lives_ok(
  $$ update assignment_items set handling = 'transport', destination_location_id = '0000000b-0000-4000-8000-000000000004'
     where id = '00000012-0000-4000-8000-000000001001' $$,
  'After Start the engineer can still change the plan (item now goes to Store B)');
update assignments set store_location_id = '0000000b-0000-4000-8000-000000000004'
  where id = '0000000e-0000-4000-8000-000000001001';
select is((select store_location_id from assignments where id = '0000000e-0000-4000-8000-000000001001'),
  '0000000b-0000-4000-8000-000000000004'::uuid, 'Assigned engineer can change the store after Start');
select throws_ok(
  $$ update assignments set service_engineer_id = null where id = '0000000e-0000-4000-8000-000000001001' $$,
  '42501', null, 'Engineer cannot change who the job is assigned to');
select is_empty(
  $$ update assignment_items set handling = 'transport', destination_location_id = '0000000b-0000-4000-8000-000000000004'
     where id = '00000012-0000-4000-8000-000000001002' returning id $$,
  'Engineer cannot change the plan of a job they are not on');

-- Handover without receiver name, signatures or stamp; supporting documents.
select lives_ok(
  $$ insert into handovers (id, assignment_id, from_location_id, to_location_id, giver_name, giver_party, receiver_party, receiver_profile_id)
     values ('0000000f-0000-4000-8000-000000001001', '0000000e-0000-4000-8000-000000001001', '0000000b-0000-4000-8000-000000000003',
             '0000000b-0000-4000-8000-000000000002', 'Sample Technician', 'company', 'company', '0000000a-0000-4000-8000-000000000002') $$,
  'A handover needs no receiver name, signature or stamp');
select lives_ok(
  $$ insert into handover_lines (handover_id, line_type, equipment_id, condition)
     values ('0000000f-0000-4000-8000-000000001001', 'equipment', '0000000d-0000-4000-8000-000000001001', 'present') $$,
  'The handover records the equipment and its condition');
select is(
  (select custodian_name from current_custody where asset_id = '0000000d-0000-4000-8000-000000001001'),
  'Sample Technician', 'Without a typed receiver name the custodian is the receiving staff member''s profile name');
select lives_ok(
  $$ insert into handover_documents (assignment_id, handover_id, storage_path, content_type, file_name)
     values ('0000000e-0000-4000-8000-000000001001', '0000000f-0000-4000-8000-000000001001',
             '0000000e-0000-4000-8000-000000001001/handovers/0000000f-0000-4000-8000-000000001001/note.pdf', 'application/pdf', 'note.pdf') $$,
  'Engineer attaches a supporting document to the handover');
select throws_ok(
  $$ insert into handover_documents (assignment_id, handover_id, storage_path, content_type)
     values ('0000000e-0000-4000-8000-000000001001', '0000000f-0000-4000-8000-000000001001', 'elsewhere/x.jpg', 'image/jpeg') $$,
  '23514', null, 'A handover document must be stored under its Service Job');
select throws_ok(
  $$ insert into handover_documents (assignment_id, handover_id, storage_path, content_type)
     values ('0000000e-0000-4000-8000-000000001001', '0000000f-0000-4000-8000-000000001001',
             '0000000e-0000-4000-8000-000000001001/handovers/x.docx', 'application/msword') $$,
  '23514', null, 'Only PDF, JPEG and PNG documents');
select throws_ok(
  $$ update assignment_items set deleted_at = now() where id = '00000012-0000-4000-8000-000000001001' $$,
  '23514', null, 'An item that has a handover cannot be removed from the plan');

-- One local save on the phone = one server transaction (apply_changes):
-- a new place, two stops and the item allocated to them, all at once.
set constraints all deferred;
select lives_ok(
  $$ select apply_changes('[
       {"op":"PUT","type":"locations","id":"0000000b-0000-4000-8000-000000001001",
        "data":{"type":"other","name":"Pinned site","latitude":28.5,"longitude":77.2,"coords_source":"pin","created_by":"0000000a-0000-4000-8000-000000000002"}},
       {"op":"PUT","type":"assignment_stops","id":"00000030-0000-4000-8000-000000001001",
        "data":{"assignment_id":"0000000e-0000-4000-8000-000000001001","seq":1,"stop_type":"pickup","location_id":"0000000b-0000-4000-8000-000000000003","address":null}},
       {"op":"PUT","type":"assignment_stops","id":"00000030-0000-4000-8000-000000001002",
        "data":{"assignment_id":"0000000e-0000-4000-8000-000000001001","seq":2,"stop_type":"drop","location_id":"0000000b-0000-4000-8000-000000001001"}},
       {"op":"PATCH","type":"assignment_items","id":"00000012-0000-4000-8000-000000001001",
        "data":{"pickup_stop_id":"00000030-0000-4000-8000-000000001001","drop_stop_id":"00000030-0000-4000-8000-000000001002"}}
     ]') $$,
  'The phone''s save (place, stops, allocation) is applied in one go');
select lives_ok($$ set constraints all immediate $$, 'and passes the whole-route rules');
select is((select destination_location_id from assignment_items where id = '00000012-0000-4000-8000-000000001001'),
          '0000000b-0000-4000-8000-000000001001'::uuid, 'The item now goes to the pinned site');
set constraints all deferred;
select lives_ok(
  $$ select apply_changes('[
       {"op":"PUT","type":"assignment_stops","id":"00000030-0000-4000-8000-000000001003",
        "data":{"assignment_id":"0000000e-0000-4000-8000-000000001001","seq":3,"stop_type":"drop","location_id":"0000000b-0000-4000-8000-000000000004"}},
       {"op":"PATCH","type":"assignment_stops","id":"00000030-0000-4000-8000-000000001002","data":{"seq":3}},
       {"op":"PATCH","type":"assignment_stops","id":"00000030-0000-4000-8000-000000001003","data":{"seq":2}}
     ]') $$,
  'A stop added and stops swapped in one save (temporarily two stops share a number)');
select lives_ok($$ set constraints all immediate $$, 'The final route is valid');
select throws_ok(
  $$ select apply_changes('[{"op":"PUT","type":"audit_log","id":"00000099-0000-4000-8000-000000000001","data":{}}]') $$,
  '42501', null, 'The phone cannot write tables outside the app');

-- Completed: the plan is locked again; history of engineer changes kept.
update assignments set status = 'completed' where id = '0000000e-0000-4000-8000-000000001001';
select is_empty(
  $$ update assignments set notes = 'late change' where id = '0000000e-0000-4000-8000-000000001001' returning id $$,
  'After completion the plan is locked');
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
update assignments set service_engineer_id = null where id = '0000000e-0000-4000-8000-000000001001';
update assignments set service_engineer_id = '0000000a-0000-4000-8000-000000000002' where id = '0000000e-0000-4000-8000-000000001001';
select is((select string_agg(coalesce(from_engineer_id::text, '-') || '>' || coalesce(to_engineer_id::text, '-'), ' ' order by changed_at)
             from assignment_engineer_changes where assignment_id = '0000000e-0000-4000-8000-000000001001'),
  (select string_agg(x, ' ') from (values ('->0000000a-0000-4000-8000-000000000002'), ('0000000a-0000-4000-8000-000000000002>-'),
                                          ('->0000000a-0000-4000-8000-000000000002')) v(x)),
  'Every change of the responsible engineer is kept');

select * from finish();
rollback;
