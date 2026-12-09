// Management web: reads and writes Supabase directly (online; RLS applies).
import type { PostgrestSingleResponse } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { Enums, Tables } from '@/types/database';

export type Location = Tables<'locations'>;
export type ChairUnit = Tables<'chair_units'>;
export type Profile = Tables<'profiles'>;
export type CatalogItem = Tables<'equipment_catalog'>;
export type Custody = Tables<'current_custody'>;
export type Handling = Enums<'handling_option'>;
export type Work = Enums<'chair_unit_work'>;
export type Status = Enums<'assignment_status'>;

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
    technicians: allProfiles.filter((p) => p.role === 'technician'),
    catalog: must(catalog),
    equipment: must(equipment).filter((e) => !e.deleted_at),
    allEquipment: must(equipment),
    custody: must(custody),
    components: must(components),
    accessories: must(accessories),
  };
}
export type ReferenceData = Awaited<ReturnType<typeof loadReferenceData>>;

export type AssignmentListRow = Tables<'assignments'> & { store: { name: string; store_code: string | null } | null };

export async function listAssignments(): Promise<AssignmentListRow[]> {
  return must(
    await supabase
      .from('assignments')
      .select('*, store:locations!assignments_store_location_id_fkey(name, store_code)')
      .is('deleted_at', null)
      .order('scheduled_date', { ascending: false, nullsFirst: true }),
  ) as AssignmentListRow[];
}

/** Full record of one assignment, for the detail page and the edit form. */
export async function loadAssignment(id: string) {
  const [assignment, techs, units, items, handovers] = await Promise.all([
    supabase.from('assignments').select('*').eq('id', id).single(),
    supabase.from('assignment_technicians').select('*').eq('assignment_id', id).is('deleted_at', null),
    supabase.from('assignment_chair_units').select('*, component_checks(*)').eq('assignment_id', id).is('deleted_at', null),
    supabase.from('assignment_items').select('*, item_accessory_checks(*)').eq('assignment_id', id).is('deleted_at', null),
    supabase.from('handovers').select('*, handover_lines(*)').eq('assignment_id', id).is('deleted_at', null).order('handed_over_at'),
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
    photos,
  };
}
export type AssignmentRecord = Awaited<ReturnType<typeof loadAssignment>>;

/** Short-lived link to a private evidence file (photo, signature, stamp). */
export async function signedUrl(bucket: 'photos' | 'signatures', path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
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
};

export type ItemDraft = {
  rowId: string; // assignment_items.id
  equipmentId: string;
  handling: Handling;
  destinationId: string;
  instructions: string;
};

export type NewEquipment = { id: string; catalogId: string; variant: string | null; label: string | null };
export type NewChairUnit = { id: string; titanRefId: string; unitType: Enums<'chair_unit_type'>; brand: Enums<'chair_unit_brand'>; brandOther: string | null; model: string | null };

export type AssignmentDraft = {
  id: string;
  storeId: string;
  scheduledDate: string | null;
  notes: string;
  technicianIds: string[];
  units: UnitDraft[];
  items: ItemDraft[];
  newEquipment: NewEquipment[];
  newUnits: NewChairUnit[];
};

/**
 * Create or update an assignment. Rows use client uuids, so saving is an
 * upsert; rows removed in the form are soft-deleted. Not one transaction
 * (supabase-js has none): the form validates the same rules as the database
 * first, so a half-saved draft is unlikely, and re-saving repairs it.
 */
export async function saveAssignment(draft: AssignmentDraft, existing: AssignmentRecord | null) {
  const now = new Date().toISOString();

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
    notes: draft.notes.trim() || null,
    ...(existing ? {} : { status: 'draft' as const }),
  }));

  // Technicians
  const keepTech = new Set(draft.technicianIds);
  for (const row of existing?.technicianRows ?? []) {
    if (!keepTech.has(row.profile_id)) {
      must(await supabase.from('assignment_technicians').update({ deleted_at: now }).eq('id', row.id));
    }
  }
  const already = new Set(existing?.technicianIds ?? []);
  const addTech = draft.technicianIds.filter((t) => !already.has(t));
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
      destination_location_id: i.destinationId, instructions: i.instructions.trim() || null,
    }))));
  }
}
