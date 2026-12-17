-- 2026-12-16 (second prompt): service types, Munirka Godown, execution order,
-- slip notes, duplicate Chair Units.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

select is(enum_range(null::public.service_type)::text[], array['dismantling', 'transportation', 'installation'],
  'Three categories, in execution order');
select is((select count(*)::int from assignments where service_category is not null and service_types is null), 0,
  'Every older job''s category was mapped to the new categories');

select is((select type::text from locations where name = 'Munirka Godown' and deleted_at is null), 'company_office',
  'Munirka Godown is a permanent company location');

-- Engineer creates a Dismantling + Transportation job to Munirka Godown.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $$ insert into assignments (id, store_location_id, status, service_types, created_by, service_engineer_id)
     values ('0000000e-0000-4000-8000-0000000008a1', '0000000b-0000-4000-8000-000000000003', 'in_progress',
             '{dismantling,transportation}', '0000000a-0000-4000-8000-000000000002',
             '0000000a-0000-4000-8000-000000000002') $$,
  'Engineer can create a Service Job with several categories');
select throws_ok(
  $$ insert into assignments (store_location_id, status, service_types, service_engineer_id)
     values ('0000000b-0000-4000-8000-000000000003', 'in_progress', '{}', '0000000a-0000-4000-8000-000000000002') $$,
  '23514', null, 'At least one category is needed');
select lives_ok(
  $$ insert into chair_units (id, titan_ref_id, unit_type, brand, registered_location_id)
     values ('0000000c-0000-4000-8000-0000000008c1', 'TEP-CU-0801', 'optical', 'apasamy', '0000000b-0000-4000-8000-000000000003') $$,
  'Engineer registers a new Chair Unit in the Service Job');
select throws_ok(
  $$ insert into chair_units (titan_ref_id, unit_type, brand, registered_location_id)
     values ('tep-cu-0801', 'optical', 'apasamy', '0000000b-0000-4000-8000-000000000003') $$,
  '23505', null, 'The same reference in other letters is a duplicate');
select lives_ok(
  $$ insert into assignment_chair_units (id, assignment_id, chair_unit_id, work, handling, origin_location_id, destination_location_id)
     values ('00000010-0000-4000-8000-0000000008b1', '0000000e-0000-4000-8000-0000000008a1', '0000000c-0000-4000-8000-0000000008c1',
             'dismantle', 'company_storage', '0000000b-0000-4000-8000-000000000003', md5('location:munirka_godown')::uuid) $$,
  'Company storage can go to Munirka Godown');

-- Execution order on a dismantle-and-install unit (as postgres).
reset role;
insert into assignment_chair_units (id, assignment_id, chair_unit_id, work, origin_location_id, destination_location_id) values
  ('00000010-0000-4000-8000-0000000008b2', '0000000e-0000-4000-8000-0000000008a1', '0000000c-0000-4000-8000-000000000001',
   'both', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000004');
select throws_ok(
  $$ update assignment_chair_units set installed_at = now() where id = '00000010-0000-4000-8000-0000000008b2' $$,
  '23514', null, 'A Chair Unit cannot be installed before it is dismantled');
select throws_ok(
  $$ update assignment_chair_units set dismantled_at = now(), installed_at = now() - interval '1 hour'
     where id = '00000010-0000-4000-8000-0000000008b2' $$,
  '23514', null, 'Installation cannot be dated before dismantling');
select lives_ok(
  $$ update assignment_chair_units set dismantled_at = now() - interval '2 hours', installed_at = now()
     where id = '00000010-0000-4000-8000-0000000008b2' $$,
  'Dismantling then installation is accepted');

-- Optical Item dismantled and re-installed at the same store.
insert into equipment (id, catalog_id, registered_location_id) values
  ('0000000d-0000-4000-8000-0000000008e1', md5('equipment:slit_lamp')::uuid, '0000000b-0000-4000-8000-000000000003');
insert into assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id) values
  ('00000012-0000-4000-8000-0000000008f1', '0000000e-0000-4000-8000-0000000008a1', '0000000d-0000-4000-8000-0000000008e1',
   'install', '0000000b-0000-4000-8000-000000000003', '0000000b-0000-4000-8000-000000000003');
select lives_ok(
  $$ update assignment_items set dismantled_at = now() - interval '1 hour', installed_at = now()
     where id = '00000012-0000-4000-8000-0000000008f1' $$,
  'An Optical Item can be dismantled and re-installed at the same store');
select throws_ok(
  $$ update assignment_items set installed_at = dismantled_at - interval '1 hour'
     where id = '00000012-0000-4000-8000-0000000008f1' $$,
  '23514', null, 'An Optical Item cannot be installed before it is dismantled');

-- Slip notes are part of the original.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $$ insert into service_documents (id, assignment_id, kind, location_id, pdf_path, notes)
     values ('00000020-0000-4000-8000-0000000008d1', '0000000e-0000-4000-8000-0000000008a1', 'pickup',
             '0000000b-0000-4000-8000-000000000003',
             '0000000e-0000-4000-8000-0000000008a1/00000020-0000-4000-8000-0000000008d1/pickup-slip.pdf',
             'Base plate cracked before pickup.') $$,
  'A slip can carry Additional Notes');
select throws_ok(
  $$ update service_documents set notes = 'changed' where id = '00000020-0000-4000-8000-0000000008d1' $$,
  '42501', null, 'Engineer cannot change a slip''s notes afterwards');
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$ update service_documents set notes = 'changed' where id = '00000020-0000-4000-8000-0000000008d1' $$,
  '23514', null, 'Nobody can change a generated slip''s notes');

select * from finish();
rollback;
