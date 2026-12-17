-- Service Job changes (2026-12-16, second prompt):
-- 1. Categories are now Dismantling / Transportation / Installation, several
--    per job (assignments.service_types). The old single service_category is
--    kept (not dropped) for history, mapped over, and no longer written.
-- 2. Munirka Godown: a permanent company location (godown = company_office type,
--    so company storage can go there). No street address is known yet.
-- 3. Execution order: a Chair Unit that is dismantled and installed must be
--    dismantled first.
-- 4. Receiving slips can carry Additional Notes (part of the original; never changed).
-- 5. Chair Unit reference IDs are unique regardless of upper/lower case.

-- 1. -------------------------------------------------------------------------
create type public.service_type as enum ('dismantling', 'transportation', 'installation');

alter table public.assignments
  add column service_types public.service_type[]
    check (service_types is null or cardinality(service_types) > 0);
comment on column public.assignments.service_types is
  'What the Service Job covers, carried out in this order: dismantling -> transportation -> installation.';
comment on column public.assignments.service_category is
  'Superseded by service_types (2026-12-16); kept for older jobs.';

update public.assignments set service_types = case service_category::text
    when 'installation'                     then array['installation']::public.service_type[]
    when 'dismantle'                        then array['dismantling']::public.service_type[]
    when 'installation_and_dismantle'       then array['dismantling', 'installation']::public.service_type[]
    when 'dismantle_and_transport'          then array['dismantling', 'transportation']::public.service_type[]
    when 'dismantle_transport_installation' then array['dismantling', 'transportation', 'installation']::public.service_type[]
    when 'transport_and_installation'       then array['transportation', 'installation']::public.service_type[]
  end
where service_category is not null and service_types is null;

-- 2. -------------------------------------------------------------------------
insert into public.locations (id, type, name, city)
values (md5('location:munirka_godown')::uuid, 'company_office', 'Munirka Godown', 'New Delhi')
on conflict (id) do nothing;

-- 3. -------------------------------------------------------------------------
alter table public.assignment_chair_units
  add constraint acu_install_after_dismantle check (
    work <> 'both' or installed_at is null
    or (dismantled_at is not null and installed_at >= dismantled_at));

-- 4. -------------------------------------------------------------------------
alter table public.service_documents add column notes text;
comment on column public.service_documents.notes is 'Additional Notes printed on the slip (part of the generated original).';

create function public.service_documents_notes_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.notes is distinct from old.notes then
    raise exception 'A generated slip cannot be changed; generate a new one' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger service_documents_notes_fixed before update on public.service_documents
  for each row execute function public.service_documents_notes_fixed();

-- 5. -------------------------------------------------------------------------
drop index public.chair_units_titan_ref_id_key;
create unique index chair_units_titan_ref_id_key on public.chair_units (lower(titan_ref_id))
  where deleted_at is null;
