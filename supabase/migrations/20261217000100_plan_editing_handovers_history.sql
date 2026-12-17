-- 2026-12-17 changes to the Service Job workflow:
-- 1. One Service Job, saved as a draft and edited progressively. Any service
--    engineer assigned to a job may change its plan (categories, notes, stops,
--    Chair Units, items, their pickup/drop) while it is a draft or in progress
--    (user answers: plan stays editable after Start; also admin-made jobs).
--    The actual record (checklists, dismantled/installed times, handovers) is
--    separate and never changed by a plan edit; a row that already has a
--    handover cannot be removed from the plan. Every change stays in audit_log.
-- 2. Handovers no longer need a receiver name, signatures or a stamp (old ones
--    are kept in the database, not shown). Supporting documents (photos/PDFs)
--    can be attached to a handover.
-- 3. History of the responsible engineer (who was assigned, changed by whom, when).

-- 1. Plan editing -------------------------------------------------------------
create function private.engineer_can_plan(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_assigned(p_assignment_id)
     and exists (select 1 from public.assignments
                 where id = p_assignment_id and status in ('draft', 'in_progress') and deleted_at is null)
$$;

-- Column guard for engineers: "work" columns as before, plus "plan" columns
-- while the engineer may plan the job. Args: work columns, '|', plan columns.
create function private.guard_engineer_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  work text[] := array['updated_at'];
  plan text[] := '{}';
  in_plan boolean := false;
  a text;
  job uuid;
  allowed text[];
begin
  if private.staff_role() is distinct from 'service_engineer' then
    return new;
  end if;
  foreach a in array tg_argv loop
    if a = '|' then in_plan := true;
    elsif in_plan then plan := plan || a;
    else work := work || a;
    end if;
  end loop;
  job := case when tg_table_name = 'assignments' then old.id else (to_jsonb(old) ->> 'assignment_id')::uuid end;
  allowed := work || case when private.engineer_can_plan(job) then plan else '{}'::text[] end;
  if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'Service engineers may not change these details of % (the job may be completed, or the field is admin-only)', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

drop trigger assignments_guard_technician on public.assignments;
create trigger assignments_guard_technician before update on public.assignments
  for each row execute function private.guard_engineer_columns(
    'status', 'started_at', 'started_by', 'completed_at', 'completed_by',
    '|', 'service_types', 'scheduled_date', 'notes', 'store_location_id');

drop trigger assignment_items_guard_technician on public.assignment_items;
create trigger assignment_items_guard_technician before update on public.assignment_items
  for each row execute function private.guard_engineer_columns(
    'condition', 'condition_note', 'dismantled_at', 'installed_at', 'slip_no',
    '|', 'handling', 'origin_location_id', 'destination_location_id', 'instructions',
         'pickup_stop_id', 'drop_stop_id', 'deleted_at');

drop trigger assignment_chair_units_guard_technician on public.assignment_chair_units;
create trigger assignment_chair_units_guard_technician before update on public.assignment_chair_units
  for each row execute function private.guard_engineer_columns(
    'dismantled_at', 'installed_at', 'slip_no',
    '|', 'work', 'handling', 'origin_location_id', 'destination_location_id', 'notes',
         'pickup_stop_id', 'drop_stop_id', 'deleted_at');

-- The store of a job can change only while it is a draft.
create function public.assignments_store_fixed_after_start()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.store_location_id is distinct from old.store_location_id and old.status <> 'draft'
     and not private.is_management() then
    raise exception 'The store cannot change after the job has started' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger assignments_store_fixed_after_start before update of store_location_id on public.assignments
  for each row execute function public.assignments_store_fixed_after_start();

-- Policies: assigned engineers edit the plan of draft / in-progress jobs.
create policy "engineer can edit plan" on public.assignments for update to authenticated
  using (private.engineer_can_plan(id))
  with check (private.is_assigned(id) and status in ('draft', 'in_progress', 'completed'));

drop policy "technician can add chair units to own assignment" on public.assignment_chair_units;
create policy "engineer can add chair units to plan" on public.assignment_chair_units for insert to authenticated
  with check (private.engineer_can_plan(assignment_id));
create policy "engineer can edit chair units in plan" on public.assignment_chair_units for update to authenticated
  using (private.engineer_can_plan(assignment_id)) with check (private.engineer_can_plan(assignment_id));

drop policy "technician can add items to own assignment" on public.assignment_items;
create policy "engineer can add items to plan" on public.assignment_items for insert to authenticated
  with check (private.engineer_can_plan(assignment_id));
create policy "engineer can edit items in plan" on public.assignment_items for update to authenticated
  using (private.engineer_can_plan(assignment_id)) with check (private.engineer_can_plan(assignment_id));

drop policy "engineer can add stops to own job" on public.assignment_stops;
create policy "engineer can add stops to plan" on public.assignment_stops for insert to authenticated
  with check (private.engineer_can_plan(assignment_id));
create policy "engineer can edit stops in plan" on public.assignment_stops for update to authenticated
  using (private.engineer_can_plan(assignment_id)) with check (private.engineer_can_plan(assignment_id));

-- A Chair Unit / item that has a handover in this job stays in the plan
-- (the actual record refers to it).
create function public.keep_rows_with_handovers()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null and exists (
       select 1 from public.handover_lines hl join public.handovers h on h.id = hl.handover_id
        where h.assignment_id = new.assignment_id and h.deleted_at is null and hl.deleted_at is null
          and ((tg_table_name = 'assignment_items' and hl.equipment_id = (to_jsonb(new) ->> 'equipment_id')::uuid)
            or (tg_table_name = 'assignment_chair_units' and hl.chair_unit_id = (to_jsonb(new) ->> 'chair_unit_id')::uuid))) then
    raise exception 'It already has a handover in this job, so it cannot be removed from the plan'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger assignment_items_keep_handed_over before update of deleted_at on public.assignment_items
  for each row execute function public.keep_rows_with_handovers();
create trigger assignment_chair_units_keep_handed_over before update of deleted_at on public.assignment_chair_units
  for each row execute function public.keep_rows_with_handovers();

-- 2. Handovers ------------------------------------------------------------------
alter table public.handovers alter column receiver_name drop not null;
comment on column public.handovers.receiver_name is
  'No longer asked for (2026-12-17); older handovers keep it. Signature/stamp columns likewise.';

create table public.handover_documents (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id),
  handover_id   uuid not null references public.handovers (id),
  storage_path  text not null,  -- documents bucket: <assignment_id>/handovers/<handover_id>/<file>
  content_type  text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_name     text,
  uploaded_by   uuid references public.profiles (id) default auth.uid(),
  uploaded_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
comment on table public.handover_documents is 'Supporting documents of a handover (delivery notes, photos, signed papers).';
create index handover_documents_handover on public.handover_documents (handover_id);

create function public.handover_documents_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.handovers h where h.id = new.handover_id and h.assignment_id = new.assignment_id) then
    raise exception 'The handover is not part of this Service Job' using errcode = 'check_violation';
  end if;
  if split_part(new.storage_path, '/', 1) <> new.assignment_id::text then
    raise exception 'Document path must start with the Service Job id' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and (new.storage_path <> old.storage_path or new.handover_id <> old.handover_id) then
    raise exception 'An uploaded document cannot be replaced; upload a new one' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger handover_documents_before_write before insert or update on public.handover_documents
  for each row execute function public.handover_documents_before_write();
create trigger handover_documents_updated_at before update on public.handover_documents
  for each row execute function public.set_updated_at();
create trigger handover_documents_audit after insert or update or delete on public.handover_documents
  for each row execute function public.write_audit_log();
create trigger handover_documents_guard_technician before update on public.handover_documents
  for each row execute function private.guard_engineer_columns('deleted_at');

alter table public.handover_documents enable row level security;
create policy "staff can read" on public.handover_documents for select to authenticated
  using ((select private.is_staff()));
create policy "management can do everything" on public.handover_documents for all to authenticated
  using ((select private.is_management())) with check ((select private.is_management()));
create policy "engineer can attach handover documents" on public.handover_documents for insert to authenticated
  with check (private.engineer_can_document(assignment_id) and deleted_at is null);
create policy "engineer can remove own handover documents" on public.handover_documents for update to authenticated
  using (private.engineer_can_document(assignment_id) and uploaded_by = (select auth.uid()))
  with check (private.engineer_can_document(assignment_id));

-- 3. Responsible engineer history -----------------------------------------------
create table public.assignment_engineer_changes (
  id              uuid primary key default gen_random_uuid(),
  assignment_id   uuid not null references public.assignments (id),
  from_engineer_id uuid references public.profiles (id),
  to_engineer_id  uuid references public.profiles (id),
  changed_by      uuid references public.profiles (id),
  changed_at      timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
comment on table public.assignment_engineer_changes is 'Who was the responsible service engineer of a job, and when it changed. Written by trigger only.';
create index assignment_engineer_changes_assignment on public.assignment_engineer_changes (assignment_id);

create function private.record_engineer_change()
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
  insert into public.assignment_engineer_changes (assignment_id, from_engineer_id, to_engineer_id, changed_by)
  values (new.id, case when tg_op = 'UPDATE' then old.service_engineer_id end, new.service_engineer_id, auth.uid());
  return null;
end;
$$;
create trigger assignments_record_engineer_change after insert or update of service_engineer_id on public.assignments
  for each row execute function private.record_engineer_change();

-- Earlier changes, from the audit log.
insert into public.assignment_engineer_changes (assignment_id, from_engineer_id, to_engineer_id, changed_by, changed_at)
select al.row_id::uuid,
       (al.old_data ->> 'service_engineer_id')::uuid,
       (al.new_data ->> 'service_engineer_id')::uuid,
       al.changed_by, al.changed_at
  from public.audit_log al
  join public.assignments a on a.id = al.row_id::uuid
 where al.table_name = 'assignments'
   and (al.old_data ->> 'service_engineer_id') is distinct from (al.new_data ->> 'service_engineer_id')
   and (al.new_data ->> 'service_engineer_id') is not null;
-- Jobs whose engineer was set before auditing covered it (e.g. the backfill).
insert into public.assignment_engineer_changes (assignment_id, from_engineer_id, to_engineer_id, changed_by, changed_at)
select a.id, null, a.service_engineer_id, a.created_by, a.created_at
  from public.assignments a
 where a.service_engineer_id is not null
   and not exists (select 1 from public.assignment_engineer_changes c where c.assignment_id = a.id);

alter table public.assignment_engineer_changes enable row level security;
create policy "staff can read" on public.assignment_engineer_changes for select to authenticated
  using ((select private.is_staff()));

alter publication powersync add table public.handover_documents, public.assignment_engineer_changes;

grant execute on all functions in schema private to authenticated;
