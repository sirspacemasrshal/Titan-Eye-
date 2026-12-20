// Management web: reads and writes Supabase directly (online; RLS applies).
import type { PostgrestSingleResponse } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { StopDraft } from '@/maps/stops';
import type { Enums, Tables } from '@/types/database';

export type Location = Tables<'locations'>;
export type ChairUnit = Tables<'chair_units'>;
export type Profile = Tables<'profiles'>;
export type CatalogItem = Tables<'equipment_catalog'>;
export type Custody = Tables<'current_custody'>;
export type Handling = Enums<'handling_option'>;
export type Work = Enums<'chair_unit_work'>;
export type Status = Enums<'assignment_status'>;
export type Bucket = 'photos' | 'signatures' | 'documents';

function must<T>(result: PostgrestSingleResponse<T>): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);

export async function myRole(): Promise<Enums<'user_role'> | null> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const profile = must(await supabase.from('profiles').select('role').eq('id', data.user.id).maybeSingle());
  return profile?.role ?? null;
}

/** Everything the assignment form needs, loaded once. */
export async function loadReferenceData() {
  const [locations, units, profiles, catalog, equipment, custody, components, accessories] = await Promise.all([
    supabase.from('locations').select('*').is('deleted_at', null).order('name'),
    supabase.from('chair_units').select('*').is('deleted_at', null).order('titan_ref_id'),
    supabase.from('profiles').select('*').is('deleted_at', null).order('full_name'),
    supabase.from('equipment_catalog').select('*').is('deleted_at', null).order('category').order('sort_order'),
    supabase.from('equipment').select('*'),
    supabase.from('current_custody').select('*'),
    supabase.from('component_catalog').select('*').is('deleted_at', null).order('sort_order'),
    supabase.from('catalog_accessories').select('*').is('deleted_at', null).order('sort_order'),
  ]);
  const allProfiles = must(profiles);
  return {
    locations: must(locations),
    units: must(units),
    profiles: allProfiles,
    engineers: allProfiles.filter((p) => p.role === 'service_engineer'),
    catalog: must(catalog),
    equipment: must(equipment).filter((e) => !e.deleted_at),
    allEquipment: must(equipment),
    custody: must(custody),
    components: must(components),
    accessories: must(accessories),
  };
}
export type ReferenceData = Awaited<ReturnType<typeof loadReferenceData>>;

export type AssignmentListRow = Tables<'assignments'> & {
  store: { name: string; store_code: string | null } | null;
  engineer: { full_name: string } | null;
};

export async function listAssignments(): Promise<AssignmentListRow[]> {
  return must(
    await supabase
      .from('assignments')
      .select('*, store:locations!assignments_store_location_id_fkey(name, store_code), engineer:profiles!assignments_service_engineer_id_fkey(full_name)')
      .is('deleted_at', null)
      .order('scheduled_date', { ascending: false, nullsFirst: true }),
  ) as AssignmentListRow[];
}

/** Full record of one assignment, for the detail page and the edit form. */
export async function loadAssignment(id: string) {
  const [assignment, techs, units, items, handovers, documents, stops, handoverDocs, engineerChanges, audit] = await Promise.all([
    supabase.from('assignments').select('*').eq('id', id).single(),
    supabase.from('assignment_technicians').select('*').eq('assignment_id', id).is('deleted_at', null),
    supabase.from('assignment_chair_units').select('*, component_checks(*)').eq('assignment_id', id).is('deleted_at', null),
    supabase.from('assignment_items').select('*, item_accessory_checks(*)').eq('assignment_id', id).is('deleted_at', null),
    supabase.from('handovers').select('*, handover_lines(*)').eq('assignment_id', id).is('deleted_at', null).order('handed_over_at'),
    supabase.from('service_documents').select('*, signed_copies(*)').eq('assignment_id', id).is('deleted_at', null)
      .order('generated_at', { ascending: false }),
    supabase.from('assignment_stops').select('*').eq('assignment_id', id).is('deleted_at', null).order('seq'),
    supabase.from('handover_documents').select('*').eq('assignment_id', id).is('deleted_at', null).order('uploaded_at'),
    supabase.from('assignment_engineer_changes').select('*').eq('assignment_id', id).order('changed_at'),
    // Plan changes (admins can read the audit log; others get nothing).
    supabase.from('audit_log').select('*')
      .in('table_name', ['assignments', 'assignment_items', 'assignment_chair_units', 'assignment_stops'])
      .or(`row_id.eq.${id},new_data->>assignment_id.eq.${id}`)
      .order('changed_at').limit(300),
  ]);
  const unitRows = must(units).map((u) => ({ ...u, component_checks: live(u.component_checks) }));
  const itemRows = must(items).map((i) => ({ ...i, item_accessory_checks: live(i.item_accessory_checks) }));
  const handoverRows = must(handovers).map((h) => ({ ...h, handover_lines: live(h.handover_lines) }));

  const checkIds = unitRows.flatMap((u) => u.component_checks.map((c) => c.id));
  const photoFilters = [
    `handover_id.in.(${handoverRows.map((h) => h.id).join(',') || '00000000-0000-0000-0000-000000000000'})`,
    `assignment_item_id.in.(${itemRows.map((i) => i.id).join(',') || '00000000-0000-0000-0000-000000000000'})`,
    `component_check_id.in.(${checkIds.join(',') || '00000000-0000-0000-0000-000000000000'})`,
  ].join(',');
  const photos = must(await supabase.from('photos').select('*').is('deleted_at', null).or(photoFilters));

  return {
    assignment: must(assignment),
    technicianIds: must(techs).map((t) => t.profile_id),
    technicianRows: must(techs),
    units: unitRows,
    items: itemRows,
    handovers: handoverRows,
    stops: must(stops),
    handoverDocuments: must(handoverDocs),
    engineerChanges: must(engineerChanges),
    audit: audit.error ? [] : audit.data,
    documents: must(documents).map((d) => ({ ...d, signed_copies: live(d.signed_copies).sort((x, y) => x.page_no - y.page_no) })),
    photos,
  };
}
export type AssignmentRecord = Awaited<ReturnType<typeof loadAssignment>>;

/** Short-lived link to a private evidence file (photo, signature, stamp). */
export async function signedUrl(bucket: Bucket, path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

/** Admin only (enforced in the database). */
export async function verifyDocument(id: string) {
  must(await supabase.from('service_documents').update({ status: 'verified' }).eq('id', id).select('id'));
}

export async function setStatus(id: string, status: Status) {
  must(await supabase.from('assignments').update({ status }).eq('id', id).select('id'));
}

// ---------------------------------------------------------------------------
// Saving the assignment form
// ---------------------------------------------------------------------------

export type UnitDraft = {
  rowId: string; // assignment_chair_units.id (client uuid)
  chairUnitId: string;
  work: Work;
  handling: Handling | null;
  originId: string;
  destinationId: string;
  pickupStopId: string | null; // route stops (when transported)
  dropStopId: string | null;
};

export type ItemDraft = {
  rowId: string; // assignment_items.id
  equipmentId: string;
  handling: Handling;
  originId: string; // where it is picked up
  destinationId: string;
  instructions: string;
  pickupStopId: string | null;
  dropStopId: string | null;
};

export type NewEquipment = { id: string; catalogId: string; variant: string | null; label: string | null };
export type NewChairUnit = { id: string; titanRefId: string; unitType: Enums<'chair_unit_type'>; brand: Enums<'chair_unit_brand'>; brandOther: string | null; model: string | null };

export type AssignmentDraft = {
  id: string;
  storeId: string;
  scheduledDate: string | null;
  notes: string;
  serviceTypes: Enums<'service_type'>[]; // Dismantling / Transportation / Installation
  serviceEngineerId: string | null; // responsible engineer
  technicianIds: string[]; // the whole team, including the responsible engineer
  units: UnitDraft[];
  items: ItemDraft[];
  newEquipment: NewEquipment[];
  newUnits: NewChairUnit[];
  stops: StopDraft[]; // ordered route; empty when the job has no transportation
};

/**
 * Create or update an assignment. Rows use client uuids, so saving is an
 * upsert; rows removed in the form are soft-deleted. Not one transaction
 * (supabase-js has none): the form validates the same rules as the database
 * first, so a half-saved draft is unlikely, and re-saving repairs it.
 */
export async function saveAssignment(draft: AssignmentDraft, existing: AssignmentRecord | null) {
  const now = new Date().toISOString();

  // New places found by address search or pin (before anything refers to them).
  for (const st of draft.stops) {
    const pl = st.place;
    if (!pl?.isNew) continue;
    must(await supabase.from('locations').upsert({
      id: pl.locationId, type: 'other', name: pl.name, address: pl.address,
      latitude: pl.latitude, longitude: pl.longitude, place_id: pl.placeId, coords_source: pl.coordsSource,
    }, {ignoreDuplicates:true}));
  }

  for (const u of draft.newUnits) {
    must(await supabase.from('chair_units').insert({
      id: u.id, titan_ref_id: u.titanRefId.trim(), unit_type: u.unitType, brand: u.brand,
      brand_other: u.brand === 'other' ? u.brandOther : null, model: u.model || null, registered_location_id: draft.storeId,
    }));
  }
  for (const e of draft.newEquipment) {
    must(await supabase.from('equipment').insert({
      id: e.id, catalog_id: e.catalogId, variant: e.variant, label: e.label || null, registered_location_id: draft.storeId,
    }));
  }

  must(await supabase.from('assignments').upsert({
    id: draft.id, store_location_id: draft.storeId, scheduled_date: draft.scheduledDate || null,
    notes: draft.notes.trim() || null, service_engineer_id: draft.serviceEngineerId,
    service_types: draft.serviceTypes,
    ...(existing ? {} : { status: 'draft' as const }),
  }));

  // Team. The database adds the responsible engineer itself (trigger), so
  // they are never inserted here and never removed.
  const keepTech = new Set([...draft.technicianIds, ...(draft.serviceEngineerId ? [draft.serviceEngineerId] : [])]);
  for (const row of existing?.technicianRows ?? []) {
    if (!keepTech.has(row.profile_id)) {
      must(await supabase.from('assignment_technicians').update({ deleted_at: now }).eq('id', row.id));
    }
  }
  const { data: teamNow } = await supabase.from('assignment_technicians').select('profile_id')
    .eq('assignment_id', draft.id).is('deleted_at', null);
  const already = new Set((teamNow ?? []).map((t) => t.profile_id));
  const addTech = draft.technicianIds.filter((t) => !already.has(t) && t !== draft.serviceEngineerId);
  if (addTech.length) {
    must(await supabase.from('assignment_technicians').insert(addTech.map((profile_id) => ({ assignment_id: draft.id, profile_id }))));
  }

  // Chair Units
  const keepUnits = new Set(draft.units.map((u) => u.rowId));
  for (const row of existing?.units ?? []) {
    if (!keepUnits.has(row.id)) must(await supabase.from('assignment_chair_units').update({ deleted_at: now }).eq('id', row.id));
  }
  if (draft.units.length) {
    must(await supabase.from('assignment_chair_units').upsert(draft.units.map((u) => ({
      id: u.rowId, assignment_id: draft.id, chair_unit_id: u.chairUnitId, work: u.work,
      handling: u.work === 'dismantle' ? u.handling : null,
      origin_location_id: u.originId, destination_location_id: u.destinationId,
      pickup_stop_id: null, drop_stop_id: null, // set with the route below
    }))));
  }

  // Items
  const keepItems = new Set(draft.items.map((i) => i.rowId));
  for (const row of existing?.items ?? []) {
    if (!keepItems.has(row.id)) must(await supabase.from('assignment_items').update({ deleted_at: now }).eq('id', row.id));
  }
  if (draft.items.length) {
    must(await supabase.from('assignment_items').upsert(draft.items.map((i) => ({
      id: i.rowId, assignment_id: draft.id, equipment_id: i.equipmentId, handling: i.handling,
      origin_location_id: i.originId, destination_location_id: i.destinationId, instructions: i.instructions.trim() || null,
      pickup_stop_id: null, drop_stop_id: null,
    }))));
  }

  // Route: stops and each row's pickup/drop stop, in one transaction.
  if (draft.stops.length || existing?.stops.length) {
    must(await supabase.rpc('save_route', {
      p_assignment_id: draft.id,
      p_stops: draft.stops.map((st, i) => ({
        id: st.key, seq: i + 1, stop_type: st.stopType, location_id: st.place!.locationId, address: st.place!.address,
        latitude: st.place!.latitude, longitude: st.place!.longitude, place_id: st.place!.placeId,
        coords_source: st.place!.coordsSource,
        leg_distance_m: i < draft.stops.length - 1 ? st.legDistanceM : null,
        leg_duration_s: i < draft.stops.length - 1 ? st.legDurationS : null,
      })),
      p_allocations: [
        ...draft.units.filter((u) => u.pickupStopId || u.dropStopId)
          .map((u) => ({ kind: 'unit', id: u.rowId, pickup_stop_id: u.pickupStopId, drop_stop_id: u.dropStopId })),
        ...draft.items.filter((i) => i.pickupStopId || i.dropStopId)
          .map((i) => ({ kind: 'item', id: i.rowId, pickup_stop_id: i.pickupStopId, drop_stop_id: i.dropStopId })),
      ],
    }));
  }
}
