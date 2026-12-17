-- current_custody: where is each Chair Unit / item now, and who has it?
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select results_eq(
  $$ select location_name, custodian_name, custodian_party::text, since
       from current_custody where asset_ref = 'TEP-CU-0001' $$,
  $$ values ('Titan Eye+ Sample Store B', 'Store B Manager', 'titan_eye', '2026-12-01 15:30+05:30'::timestamptz) $$,
  'Relocated Chair Unit is at Store B with Store B staff since delivery');

select results_eq(
  $$ select location_name, custodian_name, since
       from current_custody where asset_ref = 'TEP-CU-0002' $$,
  $$ values ('Titan Eye+ Sample Store B', 'Store B Manager', null::timestamptz) $$,
  'Never-handed-over Chair Unit is at its registered store');

select results_eq(
  $$ select asset_name, location_name, custodian_name
       from current_custody
      where asset_id in ('0000000d-0000-4000-8000-000000000002',   -- slit lamp
                         '0000000d-0000-4000-8000-000000000001',   -- trial lens set
                         '0000000d-0000-4000-8000-000000000003')   -- autorefractometer
      order by asset_name $$,
  $$ values ('Auto Refractometer', 'Titan Eye+ Sample Store A', 'Store A Manager'),
            ('Slit Lamp',         'Titan Eye+ Sample Store B', 'Store B Manager'),
            ('Trial Lens Set',    'Titan Eye+ Sample Store A', 'Store A Manager') $$,
  'Items: transported -> Store B, handed to staff / packed -> Store A');

select is(
  (select count(distinct owner)::int from current_custody where owner = 'Titan Eye+'),
  (select count(distinct owner)::int from current_custody),
  'Ownership stays with Titan Eye+ regardless of custody');

-- Completing an assignment does not imply installation.
select ok(
  (select a.status = 'completed' and acu.installed_at is null
     from assignments a join assignment_chair_units acu on acu.assignment_id = a.id
    where a.id = '0000000e-0000-4000-8000-000000000001'),
  'Completed assignment with a Chair Unit that was not installed');

-- A later handover moves custody: Store B -> company storage.
insert into assignments (id, store_location_id, status) values
  ('0000000e-0000-4000-8000-0000000000f1', '0000000b-0000-4000-8000-000000000004', 'in_progress');
insert into assignment_chair_units (assignment_id, chair_unit_id, work, handling, origin_location_id, destination_location_id)
values ('0000000e-0000-4000-8000-0000000000f1', '0000000c-0000-4000-8000-000000000001', 'dismantle', 'company_storage',
        '0000000b-0000-4000-8000-000000000004', '0000000b-0000-4000-8000-000000000001');
insert into handovers (id, assignment_id, from_location_id, to_location_id, handed_over_at,
                       giver_name, giver_party, receiver_name, receiver_party, receiver_profile_id)
values ('0000000f-0000-4000-8000-0000000000f1', '0000000e-0000-4000-8000-0000000000f1',
        '0000000b-0000-4000-8000-000000000004', '0000000b-0000-4000-8000-000000000001', '2026-12-05 12:00+05:30',
        'Store B Manager', 'titan_eye', 'Sample Technician', 'company', '0000000a-0000-4000-8000-000000000002');
insert into handover_lines (handover_id, line_type, chair_unit_id, condition)
values ('0000000f-0000-4000-8000-0000000000f1', 'chair_unit', '0000000c-0000-4000-8000-000000000001', 'present');

select results_eq(
  $$ select location_name, custodian_name, custodian_party::text, custodian_profile_id
       from current_custody where asset_ref = 'TEP-CU-0001' $$,
  $$ values ('Company Office', 'Sample Technician', 'company', '0000000a-0000-4000-8000-000000000002'::uuid) $$,
  'Latest handover wins: unit now in company storage, held by our technician');

select throws_ok(
  $$ insert into assignment_items (assignment_id, equipment_id, handling, destination_location_id)
     values ('0000000e-0000-4000-8000-0000000000f1', '0000000d-0000-4000-8000-000000000014',
             'company_storage', '0000000b-0000-4000-8000-000000000003') $$,
  '23514', null, 'company_storage must go to a company office');

select * from finish();
rollback;
