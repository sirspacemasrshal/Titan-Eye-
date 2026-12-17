-- Dismantling + Installation at the same store (renovation): an Optical Item
-- is dismantled and re-installed there, so `install` handling may now carry a
-- dismantled_at. Execution order: when both are recorded, dismantling comes first.

create or replace function public.assignment_items_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cat public.equipment_category;
begin
  perform public.check_handling_destination(new.handling, new.destination_location_id, new.assignment_id,
                                            new.origin_location_id);

  select ec.category into cat
  from public.equipment e join public.equipment_catalog ec on ec.id = e.catalog_id
  where e.id = new.equipment_id;

  if cat = 'lab_fitting' and (new.handling::text = 'install' or new.dismantled_at is not null or new.installed_at is not null) then
    raise exception 'Lab Fittings are collected and delivered, never dismantled or installed'
      using errcode = 'check_violation';
  end if;
  if new.installed_at is not null and new.handling::text not in ('install', 'transport') then
    raise exception 'Only an item installed here or delivered elsewhere can be marked installed'
      using errcode = 'check_violation';
  end if;
  if new.installed_at is not null and new.dismantled_at is not null and new.installed_at < new.dismantled_at then
    raise exception 'Installation cannot be recorded before dismantling' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
