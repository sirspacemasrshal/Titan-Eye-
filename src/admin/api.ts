// Management screens (Admin and Admin/Technician apps): read and write the
// device's own database. Same functions and shapes as the old online version,
// so the screens did not change; rows are converted to those shapes here
// (service types as lists, true/false flags, JSON values).
import { db } from '@/db/powersync';
import { checkRoute, saveRoute } from '@/db/route';
import { localUri } from '@/lib/files';
import { newId, nowIso } from '@/lib/ids';
import { me } from '@/lib/profiles';
import type { StopDraft } from '@/maps/stops';
import type { Enums, Tables } from '@/types/database';
import { parseServiceTypes, serviceTypesLiteral } from '@/ui/labels';

export type Location = Tables<'locations'>;
export type ChairUnit = Tables<'chair_units'>;
export type Profile = Tables<'profiles'>;
export type CatalogItem = Tables<'equipment_catalog'>;
export type Custody = Tables<'current_custody'>;
export type Handling = Enums<'handling_option'>;
export type Work = Enums<'chair_unit_work'>;
export type Status = Enums<'assignment_status'>;
export type Bucket = 'photos' | 'signatures' | 'documents';

function database() {
  if (!db) throw new Error('The database is not available here.');
  return db;
}
const all = <T>(sql: string, params: unknown[] = []) => database().getAll<T>(sql, params);
const json = (v: unknown) => {
  if (typeof v !== 'string') return v ?? null;
  try { return JSON.parse(v); } catch { return null; }
};
const assignmentShape = (a: Record<string, unknown>) =>
  ({ ...a, service_types: parseServiceTypes(a.service_types as string | null) }) as unknown as Tables<'assignments'>;

export async function myRole(): Promise<Enums<'user_role'> | null> {
  return (me?.role ?? null) as Enums<'user_role'> | null;
}

/** Where every Chair Unit and item is now (the old current_custody view). */
const CUSTODY = `
  WITH assets AS (
    SELECT 'chair_unit' AS asset_type, cu.id AS asset_id, cu.titan_ref_id AS asset_ref,
           'Chair Unit (' || cu.unit_type || ', ' || coalesce(cu.brand_other, cu.brand) || ')' AS asset_name,
           NULL AS category, cu.owner, cu.registered_location_id
      FROM chair_units cu WHERE cu.deleted_at IS NULL
    UNION ALL
    SELECT 'equipment', e.id, e.label, ec.name || coalesce(' (' || e.variant || ')', ''), ec.category, e.owner, e.registered_location_id
      FROM equipment e JOIN equipment_catalog ec ON ec.id = e.catalog_id WHERE e.deleted_at IS NULL
  ),
  last AS (
    SELECT a.*, (
      SELECT hl.id FROM handover_lines hl
        JOIN handovers hh ON hh.id = hl.handover_id AND hh.deleted_at IS NULL
        JOIN assignments aa ON aa.id = hh.assignment_id AND aa.deleted_at IS NULL
       WHERE hl.deleted_at IS NULL
         AND ((a.asset_type = 'chair_unit' AND hl.line_type = 'chair_unit' AND hl.chair_unit_id = a.asset_id)
           OR (a.asset_type = 'equipment' AND hl.line_type = 'equipment' AND hl.equipment_id = a.asset_id))
       ORDER BY hh.handed_over_at DESC, hh.created_at DESC LIMIT 1) AS line_id
    FROM assets a
  )
  SELECT l.asset_type, l.asset_id, l.asset_ref, l.asset_name, l.category, l.owner,
         coalesce(h.to_location_id, l.registered_location_id) AS location_id,
         loc.name AS location_name, loc.type AS location_type,
         coalesce(h.receiver_name, loc.contact_name) AS custodian_name,
         coalesce(h.receiver_party, CASE loc.type WHEN 'titan_store' THEN 'titan_eye' WHEN 'other' THEN 'other' ELSE 'company' END)
           AS custodian_party,
         h.receiver_profile_id AS custodian_profile_id, h.handed_over_at AS since, h.id AS handover_id,
         h.assignment_id, hl.condition AS condition_at_handover
    FROM last l
    LEFT JOIN handover_lines hl ON hl.id = l.line_id
    LEFT JOIN handovers h ON h.id = hl.handover_id
    JOIN locations loc ON loc.id = coalesce(h.to_location_id, l.registered_location_id)`;

/** Everything the assignment form needs, loaded once. */
export async function loadReferenceData() {
  const [locations, units, profiles, catalog, equipment, custody, components, accessories] = await Promise.all([
    all<Location>('SELECT * FROM locations WHERE deleted_at IS NULL ORDER BY name'),
    all<ChairUnit>('SELECT * FROM chair_units WHERE deleted_at IS NULL ORDER BY titan_ref_id'),
    all<Profile>('SELECT * FROM profiles WHERE deleted_at IS NULL ORDER BY full_name'),
    all<Record<string, unknown>>('SELECT * FROM equipment_catalog WHERE deleted_at IS NULL ORDER BY category, sort_order'),
    all<Tables<'equipment'>>('SELECT * FROM equipment'),
    all<Custody>(CUSTODY),
    all<Tables<'component_catalog'>>('SELECT * FROM component_catalog WHERE deleted_at IS NULL ORDER BY sort_order'),
    all<Tables<'catalog_accessories'>>('SELECT * FROM catalog_accessories WHERE deleted_at IS NULL ORDER BY sort_order'),
  ]);
  return {
    locations,
    units,
    profiles,
    // Anyone who does field work can be the responsible engineer.
    engineers: profiles.filter((p) => ['service_engineer', 'admin_engineer'].includes(p.role as string)),
    catalog: catalog.map((c) => ({
      ...c, handled_separately: !!c.handled_separately, variant_options: json(c.variant_options),
    })) as unknown as CatalogItem[],
    equipment: equipment.filter((e) => !e.deleted_at),
    allEquipment: equipment,
    custody,
    components,
    accessories,
  };
}
export type ReferenceData = Awaited<ReturnType<typeof loadReferenceData>>;

export type AssignmentListRow = Tables<'assignments'> & {
  store: { name: string; store_code: string | null } | null;
  engineer: { full_name: string } | null;
};

export async function listAssignments(): Promise<AssignmentListRow[]> {
  const rows = await all<Record<string, unknown>>(
    `SELECT a.*, l.name AS store_name, l.store_code AS store_code, p.full_name AS engineer_name
       FROM assignments a
       LEFT JOIN locations l ON l.id = a.store_location_id
       LEFT JOIN profiles p ON p.id = a.service_engineer_id
      WHERE a.deleted_at IS NULL
      ORDER BY a.scheduled_date IS NOT NULL, a.scheduled_date DESC, a.created_at DESC`);
  return rows.map(({ store_name, store_code, engineer_name, ...a }) => ({
    ...assignmentShape(a),
    store: store_name ? { name: store_name as string, store_code: (store_code as string | null) ?? null } : null,
    engineer: engineer_name ? { full_name: engineer_name as string } : null,
  }));
}

const byKey = <T, K extends keyof T>(rows: T[], key: K) => {
  const map = new Map<unknown, T[]>();
  for (const r of rows) map.set(r[key], [...(map.get(r[key]) ?? []), r]);
  return (k: unknown) => map.get(k) ?? [];
};
const inList = (ids: string[]) => (ids.length ? ids.map(() => '?').join(',') : `''`);

/** Full record of one assignment, for the detail page and the edit form. */
export async function loadAssignment(id: string) {
  const [assignment] = await all<Record<string, unknown>>('SELECT * FROM assignments WHERE id = ?', [id]);
  if (!assignment) throw new Error('This Service Job is not on this device.');
  const live = 'deleted_at IS NULL';
  const [techs, units, items, handovers, documents, stops, handoverDocs, engineerChanges, audit] = await Promise.all([
    all<Tables<'assignment_technicians'>>(`SELECT * FROM assignment_technicians WHERE assignment_id = ? AND ${live}`, [id]),
    all<Tables<'assignment_chair_units'>>(`SELECT * FROM assignment_chair_units WHERE assignment_id = ? AND ${live}`, [id]),
    all<Tables<'assignment_items'>>(`SELECT * FROM assignment_items WHERE assignment_id = ? AND ${live}`, [id]),
    all<Tables<'handovers'>>(`SELECT * FROM handovers WHERE assignment_id = ? AND ${live} ORDER BY handed_over_at`, [id]),
    all<Tables<'service_documents'>>(
      `SELECT * FROM service_documents WHERE assignment_id = ? AND ${live} ORDER BY generated_at DESC`, [id]),
    all<Tables<'assignment_stops'>>(`SELECT * FROM assignment_stops WHERE assignment_id = ? AND ${live} ORDER BY seq`, [id]),
    all<Tables<'handover_documents'>>(
      `SELECT * FROM handover_documents WHERE assignment_id = ? AND ${live} ORDER BY uploaded_at`, [id]),
    all<Tables<'assignment_engineer_changes'>>(
      `SELECT * FROM assignment_engineer_changes WHERE assignment_id = ? AND ${live} ORDER BY changed_at`, [id]),
    all<Record<string, unknown>>(
      `SELECT * FROM audit_log
        WHERE table_name IN ('assignments', 'assignment_items', 'assignment_chair_units', 'assignment_stops')
          AND (row_id = ? OR json_extract(new_data, '$.assignment_id') = ? OR json_extract(old_data, '$.assignment_id') = ?)
        ORDER BY changed_at LIMIT 300`, [id, id, id]),
  ]);
  const unitIds = units.map((u) => u.id), itemIds = items.map((i) => i.id);
  const handoverIds = handovers.map((h) => h.id), documentIds = documents.map((d) => d.id);
  const [checks, accessoryChecks, lines, copies] = await Promise.all([
    all<Tables<'component_checks'>>(
      `SELECT * FROM component_checks WHERE assignment_chair_unit_id IN (${inList(unitIds)}) AND ${live}`, unitIds),
    all<Tables<'item_accessory_checks'>>(
      `SELECT * FROM item_accessory_checks WHERE assignment_item_id IN (${inList(itemIds)}) AND ${live}`, itemIds),
    all<Tables<'handover_lines'>>(`SELECT * FROM handover_lines WHERE handover_id IN (${inList(handoverIds)}) AND ${live}`, handoverIds),
    all<Tables<'signed_copies'>>(`SELECT * FROM signed_copies WHERE document_id IN (${inList(documentIds)}) AND ${live}`, documentIds),
  ]);
  const checkIds = checks.map((c) => c.id);
  const photoKeys = [...handoverIds, ...itemIds, ...checkIds];
  const photos = await all<Tables<'photos'>>(
    `SELECT * FROM photos WHERE ${live} AND (handover_id IN (${inList(photoKeys)}) OR assignment_item_id IN (${inList(photoKeys)})
       OR component_check_id IN (${inList(photoKeys)}))`, [...photoKeys, ...photoKeys, ...photoKeys]);

  const checksOf = byKey(checks, 'assignment_chair_unit_id');
  const accessoriesOf = byKey(accessoryChecks, 'assignment_item_id');
  const linesOf = byKey(lines, 'handover_id');
  const copiesOf = byKey(copies, 'document_id');
  return {
    assignment: assignmentShape(assignment),
    technicianIds: techs.map((t) => t.profile_id),
    technicianRows: techs,
    units: units.map((u) => ({ ...u, component_checks: checksOf(u.id) })),
    items: items.map((i) => ({ ...i, item_accessory_checks: accessoriesOf(i.id) })),
    handovers: handovers.map((h) => ({ ...h, handover_lines: linesOf(h.id) })),
    stops,
    handoverDocuments: handoverDocs,
    engineerChanges,
    audit: audit.map((e) => ({ ...e, old_data: json(e.old_data), new_data: json(e.new_data) })) as unknown as Tables<'audit_log'>[],
    documents: documents.map((d) => ({ ...d, signed_copies: copiesOf(d.id).sort((x, y) => x.page_no - y.page_no) })),
    photos,
  };
}
export type AssignmentRecord = Awaited<ReturnType<typeof loadAssignment>>;

/** The evidence file (photo, signature, stamp, PDF) when it is on this device. */
export async function signedUrl(_bucket: Bucket, path: string): Promise<string | null> {
  return localUri(path);
}

/** Admin only. */
export async function verifyDocument(id: string) {
  await database().execute(
    `UPDATE service_documents SET status = 'verified', verified_by = ?, verified_at = ? WHERE id = ?`, [me?.id ?? null, nowIso(), id]);
}

export async function setStatus(id: string, status: Status) {
  await database().execute('UPDATE assignments SET status = ? WHERE id = ?', [status, id]);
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

/** Create or update an assignment, all in one transaction (nothing is half-saved). */
export async function saveAssignment(draft: AssignmentDraft, existing: AssignmentRecord | null) {
  const now = nowIso();
  await database().writeTransaction(async (tx) => {
    const upsert = async (table: string, row: Record<string, unknown>) => {
      const found = await tx.getOptional<{ id: string }>(`SELECT id FROM ${table} WHERE id = ?`, [row.id]);
      const cols = Object.keys(row).filter((c) => c !== 'id');
      if (found) {
        await tx.execute(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
          [...cols.map((c) => row[c]), row.id]);
      } else {
        await tx.execute(`INSERT INTO ${table} (id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`,
          [row.id, ...cols.map((c) => row[c])]);
      }
    };

    // New places found by address search or pin (before anything refers to them).
    for (const st of draft.stops) {
      const pl = st.place;
      if (!pl?.isNew) continue;
      await tx.execute(
        `INSERT OR IGNORE INTO locations (id, type, name, address, latitude, longitude, place_id, coords_source, created_by)
         VALUES (?, 'other', ?, ?, ?, ?, ?, ?, ?)`,
        [pl.locationId, pl.name, pl.address, pl.latitude, pl.longitude, pl.placeId, pl.coordsSource, me?.id ?? null]);
    }
    for (const u of draft.newUnits) {
      await tx.execute(
        `INSERT INTO chair_units (id, titan_ref_id, unit_type, brand, brand_other, model, owner, registered_location_id)
         VALUES (?, ?, ?, ?, ?, ?, 'Titan Eye+', ?)`,
        [u.id, u.titanRefId.trim(), u.unitType, u.brand, u.brand === 'other' ? u.brandOther : null, u.model || null, draft.storeId]);
    }
    for (const e of draft.newEquipment) {
      await tx.execute(
        `INSERT INTO equipment (id, catalog_id, variant, label, owner, registered_location_id) VALUES (?, ?, ?, ?, 'Titan Eye+', ?)`,
        [e.id, e.catalogId, e.variant, e.label || null, draft.storeId]);
    }

    await upsert('assignments', {
      id: draft.id, store_location_id: draft.storeId, scheduled_date: draft.scheduledDate || null,
      notes: draft.notes.trim() || null, service_engineer_id: draft.serviceEngineerId,
      service_types: serviceTypesLiteral(draft.serviceTypes),
      ...(existing ? {} : { status: 'draft' }),
    });

    // Team. The rules add the responsible engineer themselves; helpers are added or removed here.
    const keepTech = new Set([...draft.technicianIds, ...(draft.serviceEngineerId ? [draft.serviceEngineerId] : [])]);
    for (const row of existing?.technicianRows ?? []) {
      if (!keepTech.has(row.profile_id)) await tx.execute('UPDATE assignment_technicians SET deleted_at = ? WHERE id = ?', [now, row.id]);
    }
    const teamNow = await tx.getAll<{ profile_id: string }>(
      'SELECT profile_id FROM assignment_technicians WHERE assignment_id = ? AND deleted_at IS NULL', [draft.id]);
    const already = new Set(teamNow.map((t) => t.profile_id));
    for (const profileId of draft.technicianIds.filter((t) => !already.has(t) && t !== draft.serviceEngineerId)) {
      await tx.execute('INSERT INTO assignment_technicians (id, assignment_id, profile_id) VALUES (?, ?, ?)', [newId(), draft.id, profileId]);
    }

    // Chair Units
    const keepUnits = new Set(draft.units.map((u) => u.rowId));
    for (const row of existing?.units ?? []) {
      if (!keepUnits.has(row.id)) await tx.execute('UPDATE assignment_chair_units SET deleted_at = ? WHERE id = ?', [now, row.id]);
    }
    for (const u of draft.units) {
      await upsert('assignment_chair_units', {
        id: u.rowId, assignment_id: draft.id, chair_unit_id: u.chairUnitId, work: u.work,
        handling: u.work === 'dismantle' ? u.handling : null,
        origin_location_id: u.originId, destination_location_id: u.destinationId,
        pickup_stop_id: null, drop_stop_id: null, // set with the route below
      });
    }

    // Items
    const keepItems = new Set(draft.items.map((i) => i.rowId));
    for (const row of existing?.items ?? []) {
      if (!keepItems.has(row.id)) await tx.execute('UPDATE assignment_items SET deleted_at = ? WHERE id = ?', [now, row.id]);
    }
    for (const i of draft.items) {
      await upsert('assignment_items', {
        id: i.rowId, assignment_id: draft.id, equipment_id: i.equipmentId, handling: i.handling,
        origin_location_id: i.originId, destination_location_id: i.destinationId, instructions: i.instructions.trim() || null,
        pickup_stop_id: null, drop_stop_id: null,
      });
    }

    // Route: stops and each row's pickup/drop stop, then the whole-route rules.
    if (draft.stops.length || existing?.stops.length) {
      await saveRoute(tx, draft.id, draft.stops.map((st, i) => ({
        id: st.key, seq: i + 1, stop_type: st.stopType, location_id: st.place!.locationId, address: st.place!.address,
        latitude: st.place!.latitude, longitude: st.place!.longitude, place_id: st.place!.placeId,
        coords_source: st.place!.coordsSource,
        leg_distance_m: i < draft.stops.length - 1 ? st.legDistanceM ?? null : null,
        leg_duration_s: i < draft.stops.length - 1 ? st.legDurationS ?? null : null,
      })), [
        ...draft.units.filter((u) => u.pickupStopId || u.dropStopId)
          .map((u) => ({ kind: 'unit' as const, id: u.rowId, pickup_stop_id: u.pickupStopId, drop_stop_id: u.dropStopId })),
        ...draft.items.filter((i) => i.pickupStopId || i.dropStopId)
          .map((i) => ({ kind: 'item' as const, id: i.rowId, pickup_stop_id: i.pickupStopId, drop_stop_id: i.dropStopId })),
      ], now);
    } else {
      await checkRoute(tx, draft.id);
    }
  });
}
