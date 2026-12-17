-- 2026-12-16: item origin / actual work / slip numbers, and receiving-slip documents.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Fixture (as postgres): engineer A's in-progress job at Store A, one Optical
-- Item and one Lab Fitting there, and engineer B who is not on the job.
insert into auth.users (id, email) values ('0000000a-0000-4000-8000-0000000000b2', 'engineer-b@example.com');
insert into assignments (id, store_location_id, status, service_engineer_id) values
  ('0000000e-0000-4000-8000-0000000007a1', '0000000b-0000-4000-8000-000000000003', 'in_progress',
   '0000000a-0000-4000-8000-000000000002'),
  ('0000000e-0000-4000-8000-0000000007a2', '0000000b-0000-4000-8000-000000000003', 'in_progress',
   '0000000a-0000-4000-8000-0000000000b2');
insert into equipment (id, catalog_id, registered_location_id) values
  ('0000000d-0000-4000-8000-0000000007e1', md5('equipment:slit_lamp')::uuid, '0000000b-0000-4000-8000-000000000003'),
  ('0000000d-0000-4000-8000-0000000007e2', md5('equipment:ultrasonic_cleaner')::uuid, '0000000b-0000-4000-8000-000000000003'),
  ('0000000d-0000-4000-8000-0000000007e3', md5('equipment:lensmeter')::uuid, '0000000b-0000-4000-8000-000000000001');
insert into assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id) values
  ('00000012-0000-4000-8000-0000000007a1', '0000000e-0000-4000-8000-0000000007a1', '0000000d-0000-4000-8000-0000000007e1',
   'transport', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000004'),
  ('00000012-0000-4000-8000-0000000007a2', '0000000e-0000-4000-8000-0000000007a1', '0000000d-0000-4000-8000-0000000007e2',
   'company_storage', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000001');

-- ---- Item rules -----------------------------------------------------------
select throws_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, origin_location_id, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000007a1', '0000000d-0000-4000-8000-0000000007e2', 'install',
             '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003') $$,
  '23514', null, 'A Lab Fitting cannot be installed');
select throws_ok(
  $$ update assignment_items set dismantled_at = now() where id = '00000012-0000-4000-8000-0000000007a2' $$,
  '23514', null, 'A Lab Fitting cannot be marked dismantled');
select throws_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, origin_location_id, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000007a1', '0000000d-0000-4000-8000-0000000007e3', 'transport',
             '0000000b-0000-4000-8000-000000000001', '0000000b-0000-4000-8000-000000000001') $$,
  '23514', null, 'Transport must go somewhere other than where the item is');
select lives_ok(
  $$ insert into assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id)
     values ('00000012-0000-4000-8000-0000000007a3', '0000000e-0000-4000-8000-0000000007a1',
             '0000000d-0000-4000-8000-0000000007e3', 'transport',
             '0000000b-0000-4000-8000-000000000001', '0000000b-0000-4000-8000-000000000003') $$,
  'An item can be brought from the office to the job store (second pickup location)');
select throws_ok(
  $$ update assignment_items set slip_no = 1 where id = '00000012-0000-4000-8000-0000000007a1';
     update assignment_items set slip_no = 1 where id = '00000012-0000-4000-8000-0000000007a2' $$,
  '23505', null, 'Slip numbers are unique within an assignment');
update assignment_items set slip_no = null where assignment_id = '0000000e-0000-4000-8000-0000000007a1';

-- Engineer A on their job.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $$ update assignment_items set dismantled_at = now(), slip_no = 2 where id = '00000012-0000-4000-8000-0000000007a1' $$,
  'Engineer can record an Optical Item as dismantled and give it a slip number');
select lives_ok(
  $$ update assignment_items set installed_at = now() where id = '00000012-0000-4000-8000-0000000007a1' $$,
  'Engineer can record an Optical Item as installed at its destination');
select throws_ok(
  $$ update assignment_items set equipment_id = '0000000d-0000-4000-8000-000000000001'
     where id = '00000012-0000-4000-8000-0000000007a1' $$,
  '42501', null, 'Engineer cannot swap which equipment a job row is (remove and add instead)');

-- ---- Documents ------------------------------------------------------------
select lives_ok(
  $$ insert into service_documents (id, assignment_id, kind, location_id, pdf_path)
     values ('00000020-0000-4000-8000-0000000007d1', '0000000e-0000-4000-8000-0000000007a1', 'pickup',
             '0000000b-0000-4000-8000-000000000003',
             '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d1/pickup.pdf') $$,
  'Engineer can generate a slip for their job');
select is((select generated_by from service_documents where id = '00000020-0000-4000-8000-0000000007d1'),
  '0000000a-0000-4000-8000-000000000002'::uuid, 'generated_by is the signed-in engineer');
select throws_ok(
  $$ insert into service_documents (assignment_id, kind, location_id, pdf_path)
     values ('0000000e-0000-4000-8000-0000000007a1', 'drop', '0000000b-0000-4000-8000-000000000004', 'elsewhere/x.pdf') $$,
  '23514', null, 'A slip file must sit under its assignment and document folder');
select lives_ok(
  $$ update service_documents set status = 'shared' where id = '00000020-0000-4000-8000-0000000007d1' $$,
  'Engineer can confirm they shared the slip');
select isnt((select shared_at from service_documents where id = '00000020-0000-4000-8000-0000000007d1'), null,
  'Confirming records when it was shared');
select throws_ok(
  $$ update service_documents set status = 'verified' where id = '00000020-0000-4000-8000-0000000007d1' $$,
  '42501', null, 'Engineer cannot verify a slip');
select throws_ok(
  $$ update service_documents
     set pdf_path = '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d1/other.pdf'
     where id = '00000020-0000-4000-8000-0000000007d1' $$,
  '42501', null, 'The generated original cannot be replaced');
select lives_ok(
  $$ insert into signed_copies (document_id, storage_path, content_type, page_no) values
       ('00000020-0000-4000-8000-0000000007d1',
        '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d1/signed-1.jpg', 'image/jpeg', 1),
       ('00000020-0000-4000-8000-0000000007d1',
        '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d1/signed-2.jpg', 'image/jpeg', 2) $$,
  'Engineer can upload a two-page signed copy');
select is((select status::text from service_documents where id = '00000020-0000-4000-8000-0000000007d1'),
  'signed_copy_uploaded', 'Uploading a signed copy updates the slip status');
select is((select pdf_path from service_documents where id = '00000020-0000-4000-8000-0000000007d1'),
  '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d1/pickup.pdf',
  'The original stays separate from the signed copy');

-- Storage follows the same rule.
select lives_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('documents', '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d1/pickup.pdf') $$,
  'Engineer can upload the slip file for their job');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('documents', '0000000e-0000-4000-8000-0000000007a2/x/pickup.pdf') $$,
  '42501', null, 'Engineer cannot upload documents for a job they are not on');

-- Engineer B: not on the job.
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ insert into service_documents (id, assignment_id, kind, location_id, pdf_path)
     values ('00000020-0000-4000-8000-0000000007d2', '0000000e-0000-4000-8000-0000000007a1', 'drop',
             '0000000b-0000-4000-8000-000000000004',
             '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d2/drop.pdf') $$,
  '42501', null, 'An engineer not on the job cannot generate its slips');
select is((select count(*)::int from service_documents where id = '00000020-0000-4000-8000-0000000007d1'), 1,
  'Other engineers can still view the slip (read-only history)');

-- Admin verifies.
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $$ update service_documents set status = 'verified' where id = '00000020-0000-4000-8000-0000000007d1' $$,
  'Admin can verify a slip');
select is((select verified_by from service_documents where id = '00000020-0000-4000-8000-0000000007d1'),
  '0000000a-0000-4000-8000-000000000001'::uuid, 'verified_by is the admin');

-- After completion the engineer can still upload a signed copy that came back later.
reset role;
update assignments set status = 'completed' where id = '0000000e-0000-4000-8000-0000000007a1';
insert into service_documents (id, assignment_id, kind, location_id, pdf_path) values
  ('00000020-0000-4000-8000-0000000007d3', '0000000e-0000-4000-8000-0000000007a1', 'drop',
   '0000000b-0000-4000-8000-000000000004',
   '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d3/drop.pdf');
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $$ insert into signed_copies (document_id, storage_path, content_type)
     values ('00000020-0000-4000-8000-0000000007d3',
             '0000000e-0000-4000-8000-0000000007a1/00000020-0000-4000-8000-0000000007d3/signed.pdf', 'application/pdf') $$,
  'Engineer can upload a scanned PDF after the job is completed');
select throws_ok(
  $$ update assignment_items set condition = 'present' where id = '00000012-0000-4000-8000-0000000007a1' $$,
  '42501', null, 'The service record itself stays locked after completion');
select lives_ok(
  $$ update assignment_items set slip_no = 3 where id = '00000012-0000-4000-8000-0000000007a2' $$,
  'After completion the engineer can still give a slip number (first slip generated late)');

-- Nobody else.
set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is((select count(*)::int from service_documents), 0, 'Anonymous users see no slips');
select is((select count(*)::int from signed_copies), 0, 'Anonymous users see no signed copies');

select * from finish();
rollback;
