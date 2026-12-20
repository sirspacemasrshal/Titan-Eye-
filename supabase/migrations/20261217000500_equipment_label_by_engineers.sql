-- Previously Registered Equipment (2026-12-17): engineers reuse equipment
-- records from earlier Service Jobs and may give a record an optional asset
-- tag / serial number (equipment.label, until now unused). Engineers may
-- change only the label; identity, type, variant, owner and registration stay
-- as they are (admins can still change anything).

comment on column public.equipment.label is
  'Optional asset tag or serial number, set by admin or engineer. Not unique (offline uploads must not fail on it); the app warns about repeats.';

create function private.guard_equipment_label_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not (select private.is_management())
     and (to_jsonb(new) - 'label' - 'updated_at') is distinct from (to_jsonb(old) - 'label' - 'updated_at') then
    raise exception 'Service engineers can change only the asset tag of an equipment record'
      using errcode = 'insufficient_privilege';
  end if;
  new.label := nullif(btrim(new.label), '');
  return new;
end;
$$;

create trigger equipment_guard_engineer before update on public.equipment
  for each row execute function private.guard_equipment_label_only();

create policy "staff can label equipment" on public.equipment for update to authenticated
  using ((select private.is_staff()) and deleted_at is null)
  with check ((select private.is_staff()) and deleted_at is null);
