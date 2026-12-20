begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok($$insert into recent_places(id,user_id,place,selected_at) values
 ('00000001-0000-4000-8000-000000000013',auth.uid(),'{"locationId":"test","name":"Example","address":null,"latitude":28,"longitude":77,"placeId":null}',now())$$,'Can save a private snapshot');
update recent_places set selected_at=now()-interval '1 day' where id='00000001-0000-4000-8000-000000000013';
select is((select selected_at from recent_places where id='00000001-0000-4000-8000-000000000013'),now(),'Stale offline write ignored');
select throws_ok($$update recent_places set user_id='0000000a-0000-4000-8000-000000000001' where id='00000001-0000-4000-8000-000000000013'$$,'42501',null,'Cannot move history to another account');
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from recent_places where id='00000001-0000-4000-8000-000000000013'),0,'Even another staff admin cannot see it');
select is_empty($$update recent_places set selected_at=now() where id='00000001-0000-4000-8000-000000000013' returning id$$,'Cannot change another history');
select throws_ok($$insert into recent_places(id,user_id,place,selected_at) values
 (gen_random_uuid(),'0000000a-0000-4000-8000-000000000002','{"locationId":"test","name":"Example","address":null,"latitude":28,"longitude":77,"placeId":null}',now())$$,'42501',null,'Cannot create history for another engineer');
select * from finish();
rollback;
