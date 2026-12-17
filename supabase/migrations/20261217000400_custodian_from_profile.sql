-- Handovers no longer ask for the receiver's name (2026-12-17). The custodian
-- of something handed to a staff member is then that person's profile name;
-- older handovers keep their typed name. Same columns as before.

create or replace view public.current_custody
with (security_invoker = true)
as
with assets as (
  select 'chair_unit'::text  as asset_type,
         cu.id               as asset_id,
         cu.titan_ref_id     as asset_ref,
         'Chair Unit (' || cu.unit_type || ', ' || coalesce(cu.brand_other, cu.brand::text) || ')' as asset_name,
         null::public.equipment_category as category,
         cu.owner,
         cu.registered_location_id
  from public.chair_units cu
  where cu.deleted_at is null
  union all
  select 'equipment', e.id, e.label,
         ec.name || coalesce(' (' || e.variant || ')', ''),
         ec.category, e.owner, e.registered_location_id
  from public.equipment e
  join public.equipment_catalog ec on ec.id = e.catalog_id
  where e.deleted_at is null
)
select a.asset_type,
       a.asset_id,
       a.asset_ref,
       a.asset_name,
       a.category,
       a.owner,
       coalesce(h.to_location_id, a.registered_location_id) as location_id,
       loc.name                                             as location_name,
       loc.type                                             as location_type,
       coalesce(h.receiver_name, rp.full_name, loc.contact_name) as custodian_name,
       coalesce(h.receiver_party,
                case loc.type when 'titan_store' then 'titan_eye'::public.handover_party
                              when 'other'       then 'other'::public.handover_party
                              else 'company'::public.handover_party end) as custodian_party,
       h.receiver_profile_id                                as custodian_profile_id,
       h.handed_over_at                                     as since,
       h.id                                                 as handover_id,
       h.assignment_id                                      as assignment_id,
       hl.condition                                         as condition_at_handover
from assets a
left join lateral (
  select hl.handover_id, hl.condition
  from public.handover_lines hl
  join public.handovers hh on hh.id = hl.handover_id and hh.deleted_at is null
  join public.assignments aa on aa.id = hh.assignment_id and aa.deleted_at is null
  where hl.deleted_at is null
    and ((a.asset_type = 'chair_unit' and hl.line_type = 'chair_unit' and hl.chair_unit_id = a.asset_id)
      or (a.asset_type = 'equipment'  and hl.line_type = 'equipment'  and hl.equipment_id  = a.asset_id))
  order by hh.handed_over_at desc, hh.created_at desc
  limit 1
) hl on true
left join public.handovers h on h.id = hl.handover_id
left join public.profiles rp on rp.id = h.receiver_profile_id
join public.locations loc on loc.id = coalesce(h.to_location_id, a.registered_location_id);

comment on view public.current_custody is 'Current location and custodian of every Chair Unit and item. Never handed over => at its registered location, custodian = that location''s contact.';
