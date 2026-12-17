-- 2026-12-16: exactly two roles; creator vs responsible service engineer.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

-- A second service engineer (B) for this test; new users always get the default role.
insert into auth.users (id, email) values ('0000000a-0000-4000-8000-0000000000b2', 'engineer-b@example.com');

select is(enum_range(null::public.user_role)::text[], array['admin', 'service_engineer'],
  'Exactly two roles: admin and service_engineer');
select is((select role::text from profiles where id = '0000000a-0000-4000-8000-0000000000b2'), 'service_engineer',
  'A new user is a service engineer by default');

-- Engineer B cannot promote themselves.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-0000000000b2","role":"authenticated"}';
update profiles set role = 'admin' where id = '0000000a-0000-4000-8000-0000000000b2';
reset role;
select is((select role::text from profiles where id = '0000000a-0000-4000-8000-0000000000b2'), 'service_engineer',
  'An engineer cannot promote themselves to admin');

-- Admin creates a job on behalf of engineer B (and tries to spoof the creator).
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $$ insert into assignments (id, store_location_id, status, created_by, service_engineer_id)
     values ('0000000e-0000-4000-8000-0000000006a1', '0000000b-0000-4000-8000-000000000003', 'draft',
             '0000000a-0000-4000-8000-0000000000b2', '0000000a-0000-4000-8000-0000000000b2') $$,
  'Admin can create an assignment for a service engineer');
select is((select created_by from assignments where id = '0000000e-0000-4000-8000-0000000006a1'),
  '0000000a-0000-4000-8000-000000000001'::uuid, 'Creator is the admin who created it (cannot be spoofed)');
select is((select service_engineer_id from assignments where id = '0000000e-0000-4000-8000-0000000006a1'),
  '0000000a-0000-4000-8000-0000000000b2'::uuid, 'Responsible engineer is engineer B');
select ok(exists (select 1 from assignment_technicians
                  where assignment_id = '0000000e-0000-4000-8000-0000000006a1'
                    and profile_id = '0000000a-0000-4000-8000-0000000000b2' and deleted_at is null),
  'Engineer B is put on the team automatically');
select throws_ok(
  $$ insert into assignments (store_location_id, status, service_engineer_id)
     values ('0000000b-0000-4000-8000-000000000003', 'draft', '0000000a-0000-4000-8000-000000000001') $$,
  '23514', null, 'The responsible engineer must be a service engineer');

-- Engineer A (sample technician) and B.
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok(
  $$ insert into assignments (store_location_id, status, service_engineer_id)
     values ('0000000b-0000-4000-8000-000000000003', 'in_progress', '0000000a-0000-4000-8000-0000000000b2') $$,
  '42501', null, 'An engineer cannot create an assignment on behalf of another engineer');
reset role;
select set_config('test.total_jobs', (select count(*)::text from assignments), true);

set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::text from assignments), current_setting('test.total_jobs'),
  'An engineer can view every assignment record');
select ok((select count(*) from assignments where id = '0000000e-0000-4000-8000-0000000006a1') = 1,
  'Engineer A can view an assignment they are not on (history is read-only for all)');
update assignments set status = 'in_progress' where id = '0000000e-0000-4000-8000-0000000006a1';
reset role;
select is((select status::text from assignments where id = '0000000e-0000-4000-8000-0000000006a1'), 'draft',
  'Engineer A cannot start a job they are not on');

-- Engineer B cannot reassign their own job.
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-0000000000b2","role":"authenticated"}';
select throws_ok(
  $$ update assignments set service_engineer_id = '0000000a-0000-4000-8000-000000000002'
     where id = '0000000e-0000-4000-8000-0000000006a1' $$,
  '42501', null, 'An engineer cannot reassign a job');

-- Admin reassigns to engineer A: creator unchanged, change audited.
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
update assignments set service_engineer_id = '0000000a-0000-4000-8000-000000000002', created_by = null
where id = '0000000e-0000-4000-8000-0000000006a1';
reset role;
select is((select created_by from assignments where id = '0000000e-0000-4000-8000-0000000006a1'),
  '0000000a-0000-4000-8000-000000000001'::uuid, 'Reassigning keeps the creator');
select ok(exists (select 1 from audit_log
                  where table_name = 'assignments' and row_id = '0000000e-0000-4000-8000-0000000006a1'
                    and old_data ->> 'service_engineer_id' = '0000000a-0000-4000-8000-0000000000b2'
                    and new_data ->> 'service_engineer_id' = '0000000a-0000-4000-8000-000000000002'),
  'The reassignment is in the audit log');

select * from finish();
rollback;
