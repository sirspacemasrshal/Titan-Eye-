-- audit_log: who changed what, and when, on every domain table.
-- Server-side only (not synced to devices); written solely by the trigger.

create table public.audit_log (
  id          uuid primary key default gen_random_uuid(),
  table_name  text not null,
  row_id      uuid not null,
  operation   text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
comment on table public.audit_log is 'Append-only change history. changed_by = auth.uid() of the caller (null for migrations/seed/service role).';

create index audit_log_row_idx on public.audit_log (table_name, row_id, changed_at);

create function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (table_name, row_id, operation, old_data, new_data, changed_by)
  values (
    tg_table_name,
    coalesce(new.id, old.id),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end;
$$;

-- Attach to every domain table.
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'locations', 'component_catalog', 'equipment_catalog', 'catalog_accessories',
    'chair_units', 'equipment', 'assignments', 'assignment_technicians', 'assignment_chair_units',
    'component_checks', 'assignment_items', 'item_accessory_checks', 'handovers', 'handover_lines', 'photos'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function public.write_audit_log()',
      t || '_audit', t);
  end loop;
end;
$$;
