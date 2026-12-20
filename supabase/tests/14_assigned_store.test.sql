begin;
create extension if not exists pgtap with schema extensions;
select plan(4);
set local role authenticated;
set local request.jwt.claims to '{"sub":"0000000a-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select name from register_assigned_store(gen_random_uuid(),'branch1','Titan Eye+ in mall','Anna Nagar','Chennai','600040','Full address',13,80)),
  'Titan Eye+ Anna Nagar, Chennai - 600040','Canonical branch name');
select is((select area from register_assigned_store(gen_random_uuid(),'branch1','Titan Eye+','Changed','Chennai','600040','Full address',13,80)),
  'Anna Nagar','Reuses exact place without rewriting the saved name');
select lives_ok($$select * from register_assigned_store(gen_random_uuid(),'branch2','Titan Eye Plus','Anna Nagar','Chennai','600040','Second address',13,80)$$,'Separate branch with same name');
select throws_ok($$select * from register_assigned_store(gen_random_uuid(),'branch3','Other shop','Anna Nagar','Chennai','600040','Address',13,80)$$,'P0001','Invalid store details','Other brands rejected');
select * from finish();
rollback;
