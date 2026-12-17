-- Engineer history: exact time of each change (several changes in one
-- transaction would otherwise share one timestamp and lose their order).
create or replace function private.record_engineer_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.service_engineer_id is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.service_engineer_id is not distinct from old.service_engineer_id then
    return null;
  end if;
  insert into public.assignment_engineer_changes (assignment_id, from_engineer_id, to_engineer_id, changed_by, changed_at)
  values (new.id, case when tg_op = 'UPDATE' then old.service_engineer_id end, new.service_engineer_id, auth.uid(), clock_timestamp());
  return null;
end;
$$;
