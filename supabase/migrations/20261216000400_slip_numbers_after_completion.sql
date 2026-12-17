-- Slip numbers are given when the first receiving slip is generated, which can
-- be after the job is completed (signed copies often come back later). The
-- engineer may then set slip_no, and nothing else, on rows of a job they may
-- document. Everything else stays locked after completion.

create function private.only_slip_no_after_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.staff_role() = 'service_engineer'
     and not exists (select 1 from public.assignments
                     where id = new.assignment_id and status = 'in_progress' and deleted_at is null)
     and (to_jsonb(new) - 'slip_no' - 'updated_at') is distinct from (to_jsonb(old) - 'slip_no' - 'updated_at') then
    raise exception 'This job is no longer in progress; only slip numbers can be added'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger assignment_items_slip_no_only before update on public.assignment_items
  for each row execute function private.only_slip_no_after_completion();
create trigger assignment_chair_units_slip_no_only before update on public.assignment_chair_units
  for each row execute function private.only_slip_no_after_completion();

create policy "engineer can number slip rows" on public.assignment_items
  for update to authenticated
  using (private.engineer_can_document(assignment_id))
  with check (private.engineer_can_document(assignment_id));
create policy "engineer can number slip rows" on public.assignment_chair_units
  for update to authenticated
  using (private.engineer_can_document(assignment_id))
  with check (private.engineer_can_document(assignment_id));
