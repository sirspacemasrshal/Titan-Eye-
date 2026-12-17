-- Receiving slips (implementation prompt §4–6).
-- service_documents: one generated PDF (pickup / drop / service slip) for one
--   location of an assignment. Regenerating creates a new row; an original is
--   never overwritten.
-- signed_copies: the signed/stamped return, one row per page (photo) or PDF,
--   kept separately from the original.
-- Files live in the private "documents" bucket under <assignment_id>/<document_id>/.

create type public.document_kind   as enum ('pickup', 'drop', 'service');
create type public.document_status as enum ('generated', 'shared', 'signed_copy_uploaded', 'verified');

create table public.service_documents (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null references public.assignments (id),
  kind           public.document_kind not null,
  location_id    uuid not null references public.locations (id),
  handover_id    uuid references public.handovers (id),
  pdf_path       text not null,
  status         public.document_status not null default 'generated',
  generated_by   uuid references public.profiles (id) default auth.uid(),
  generated_at   timestamptz not null default now(),
  shared_by      uuid references public.profiles (id),
  shared_at      timestamptz,
  verified_by    uuid references public.profiles (id),
  verified_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
comment on table public.service_documents is
  'Generated receiving slips. location_id = pickup/service location or drop destination. Sharing a slip does not prove delivery; handovers do.';
comment on column public.service_documents.status is
  'generated -> shared (engineer confirms) -> signed_copy_uploaded (automatic) -> verified (admin only).';

create index service_documents_assignment_idx on public.service_documents (assignment_id);
create unique index service_documents_pdf_path_key on public.service_documents (pdf_path);

create trigger service_documents_updated_at before update on public.service_documents
  for each row execute function public.set_updated_at();

create table public.signed_copies (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references public.service_documents (id),
  storage_path  text not null,
  content_type  text not null check (content_type in ('image/jpeg', 'image/png', 'application/pdf')),
  page_no       integer not null default 1 check (page_no > 0),
  uploaded_by   uuid references public.profiles (id) default auth.uid(),
  uploaded_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
comment on table public.signed_copies is 'Signed/stamped return of a receiving slip (photo pages or a scanned PDF).';

create index signed_copies_document_idx on public.signed_copies (document_id);
create unique index signed_copies_path_key on public.signed_copies (storage_path);

create trigger signed_copies_updated_at before update on public.signed_copies
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------

-- Engineers may work on documents of jobs they are on, while in progress or
-- after completion (the signed copy often comes back later).
create function private.engineer_can_document(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_assigned(p_assignment_id)
     and exists (select 1 from public.assignments
                 where id = p_assignment_id and status in ('in_progress', 'completed') and deleted_at is null)
$$;
grant execute on function private.engineer_can_document(uuid) to authenticated;

create function public.service_documents_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  is_engineer boolean := coalesce(private.staff_role() = 'service_engineer', false);
begin
  if new.pdf_path not like new.assignment_id::text || '/' || new.id::text || '/%' then
    raise exception 'pdf_path must be <assignment_id>/<document_id>/...' using errcode = 'check_violation';
  end if;
  if new.handover_id is not null and not exists (
       select 1 from public.handovers where id = new.handover_id and assignment_id = new.assignment_id) then
    raise exception 'Handover belongs to another assignment' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' then
    new.generated_by := coalesce(auth.uid(), new.generated_by);
    if is_engineer and new.status <> 'generated' then
      raise exception 'A new slip starts as generated' using errcode = 'insufficient_privilege';
    end if;
  else
    -- The generated original and its identity never change.
    if (new.assignment_id, new.kind, new.location_id, new.pdf_path, new.generated_by, new.generated_at)
       is distinct from (old.assignment_id, old.kind, old.location_id, old.pdf_path, old.generated_by, old.generated_at) then
      raise exception 'A generated slip cannot be changed; generate a new one' using errcode = 'check_violation';
    end if;
    if is_engineer and new.status is distinct from old.status
       and not ((old.status = 'generated' and new.status = 'shared')
             or (old.status in ('generated', 'shared') and new.status = 'signed_copy_uploaded')) then
      raise exception 'Engineers can only confirm sharing; only an admin can verify' using errcode = 'insufficient_privilege';
    end if;
    if is_engineer and (new.verified_by, new.verified_at) is distinct from (old.verified_by, old.verified_at) then
      raise exception 'Only an admin can verify a slip' using errcode = 'insufficient_privilege';
    end if;
  end if;

  if new.status = 'shared' and new.shared_at is null then
    new.shared_at := now();
    new.shared_by := coalesce(auth.uid(), new.shared_by);
  end if;
  if new.status = 'verified' and new.verified_at is null then
    new.verified_at := now();
    new.verified_by := coalesce(auth.uid(), new.verified_by);
  elsif new.status <> 'verified' then
    new.verified_at := null;
    new.verified_by := null;
  end if;
  return new;
end;
$$;

create trigger service_documents_validate before insert or update on public.service_documents
  for each row execute function public.service_documents_before_write();

create function public.signed_copies_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  a_id uuid;
begin
  select assignment_id into a_id from public.service_documents where id = new.document_id;
  if new.storage_path not like a_id::text || '/' || new.document_id::text || '/%' then
    raise exception 'storage_path must be <assignment_id>/<document_id>/...' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and (new.document_id, new.storage_path) is distinct from (old.document_id, old.storage_path) then
    raise exception 'An uploaded signed copy cannot be replaced; upload another page' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    new.uploaded_by := coalesce(auth.uid(), new.uploaded_by);
  end if;
  return new;
end;
$$;

create trigger signed_copies_validate before insert or update on public.signed_copies
  for each row execute function public.signed_copies_before_write();

-- A signed copy moves the slip to signed_copy_uploaded (unless already verified).
create function public.signed_copies_after_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.service_documents
  set status = 'signed_copy_uploaded'
  where id = new.document_id and status in ('generated', 'shared');
  return new;
end;
$$;

create trigger signed_copies_mark_document after insert on public.signed_copies
  for each row execute function public.signed_copies_after_insert();

-- ---------------------------------------------------------------------------
-- RLS: staff read (both roles may view all records), admin everything,
-- engineers insert/update on jobs they are on.
-- ---------------------------------------------------------------------------
alter table public.service_documents enable row level security;
alter table public.signed_copies enable row level security;

create policy "staff can read" on public.service_documents for select to authenticated
  using ((select private.is_staff()));
create policy "management can do everything" on public.service_documents for all to authenticated
  using ((select private.is_management())) with check ((select private.is_management()));
create policy "engineer can generate slips" on public.service_documents for insert to authenticated
  with check (private.engineer_can_document(assignment_id) and deleted_at is null);
create policy "engineer can update slip status" on public.service_documents for update to authenticated
  using (private.engineer_can_document(assignment_id))
  with check (private.engineer_can_document(assignment_id) and deleted_at is null);

create policy "staff can read" on public.signed_copies for select to authenticated
  using ((select private.is_staff()));
create policy "management can do everything" on public.signed_copies for all to authenticated
  using ((select private.is_management())) with check ((select private.is_management()));
create policy "engineer can upload signed copies" on public.signed_copies for insert to authenticated
  with check (deleted_at is null and exists (
    select 1 from public.service_documents d
    where d.id = document_id and private.engineer_can_document(d.assignment_id)));

-- Engineers never change who/what of a document except status (above).
create trigger service_documents_guard_technician before update on public.service_documents
  for each row execute function private.guard_technician_columns('status', 'shared_by', 'shared_at');
create trigger signed_copies_guard_technician before update on public.signed_copies
  for each row execute function private.guard_technician_columns();

-- Audit
create trigger service_documents_audit after insert or update or delete on public.service_documents
  for each row execute function public.write_audit_log();
create trigger signed_copies_audit after insert or update or delete on public.signed_copies
  for each row execute function public.write_audit_log();

-- Phone sync
alter publication powersync add table public.service_documents, public.signed_copies;

-- ---------------------------------------------------------------------------
-- Storage: private "documents" bucket, <assignment_id>/<document_id>/<file>.
-- Read: staff. Upload: admin, or an engineer who may document that job.
-- Overwrite/delete: admin only (originals are never overwritten).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create function private.path_assignment_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;
grant execute on function private.path_assignment_id(text) to authenticated;

create policy "staff can read documents" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (select private.is_staff()));
create policy "staff can upload documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents'
              and ((select private.is_management())
                   or private.engineer_can_document(private.path_assignment_id(name))));
create policy "admin can update documents" on storage.objects for update to authenticated
  using (bucket_id = 'documents' and (select private.is_management()))
  with check (bucket_id = 'documents' and (select private.is_management()));
create policy "admin can delete documents" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (select private.is_management()));
