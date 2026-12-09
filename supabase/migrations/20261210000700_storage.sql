-- Private storage buckets for supporting photos and handover signatures/stamps.
-- Readable by authenticated staff only; staff may upload; only management may
-- delete or overwrite. Database rows (photos, handovers) hold the object paths.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('photos',     'photos',     false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('signatures', 'signatures', false,  5242880, array['image/png', 'image/jpeg', 'image/svg+xml'])
on conflict (id) do nothing;

create policy "staff can read service files" on storage.objects
  for select to authenticated
  using (bucket_id in ('photos', 'signatures') and (select private.is_staff()));

create policy "staff can upload service files" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('photos', 'signatures') and (select private.is_staff()));

create policy "management can update service files" on storage.objects
  for update to authenticated
  using (bucket_id in ('photos', 'signatures') and (select private.is_management()))
  with check (bucket_id in ('photos', 'signatures') and (select private.is_management()));

create policy "management can delete service files" on storage.objects
  for delete to authenticated
  using (bucket_id in ('photos', 'signatures') and (select private.is_management()));
