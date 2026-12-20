// New Service Job (phone), also used to edit the plan of an existing one
// (route param jobId). Categories: Dismantling, Transportation, Installation —
// any combination, carried out in selection order. Only the sections that apply are
// shown. Works offline: everything is written to the local database in one
// transaction, which uploads as one server transaction (apply_changes).
// A new job can be saved as a draft or saved and started. The engineer who
// creates it is creator and responsible engineer; the database puts them on
// the team. Any engineer on the job may edit the plan while it is a draft or
// in progress. Rows already handed over in this job
// cannot be removed. Untouched rows keep the handling the admin set.
// Transportation is planned as ordered stops (Pickup / Drop / Both); each
// Chair Unit and item is allocated a pickup and a drop stop. Planning never
// changes custody — only a recorded handover does.
import { useQuery } from '@powersync/react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { db } from '@/db/powersync';
import { useAuth } from '@/lib/auth';
import { newId, nowIso } from '@/lib/ids';
import { supabase } from '@/lib/supabase';
import { Glyph, kit, ServicePicker } from '@/ui/FieldKit';
import { StorePicker } from '@/ui/StorePicker';
import { visiblePlace } from '@/maps/locationIdentity';
import { AllocationPicker } from '@/maps/AllocationPicker';
import {
  type Allocation, allocationProblem, canPickUp, defaultAllocation, endpoints, draftsFromRows, newStop, NONE, pruneAllocation,
  type StopDraft, stopProblems, type StopRow,
} from '@/maps/stops';
import { StopsEditor } from '@/maps/StopsEditor';
import { Banner, Body, Button, Card, Choice, Field, Label, Row, Screen, styles, Title } from '@/ui/components';
import {
  conditionLabel, type Handling, parseServiceTypes, type ServiceType, toggleService, serviceTypesLiteral, shortId,
} from '@/ui/labels';
import { colors, space } from '@/ui/theme';

type Work = 'install' | 'dismantle' | 'both';
type LocationRow = {
  area: string | null; district: string | null; pin_code: string | null;
  id: string; type: string; name: string; address: string | null; city: string | null;
  latitude: number | null; longitude: number | null; place_id: string | null;
};
type UnitRow = {
  id: string; titan_ref_id: string; unit_type: string; brand: string; brand_other: string | null; model: string | null;
  registered_location_id: string; current_location_id: string;
};
type CatalogRow = { id: string; name: string; category: string; sort_order: number; handled_separately: unknown; variant_options: string | null };
type EquipmentRow = { id: string; catalog_id: string; variant: string | null; label: string | null; registered_location_id: string };
type NewUnit = { id: string; ref: string; unitType: 'optical' | 'doctor'; brand: 'apasamy' | 'plantech' | 'other'; brandOther: string; model: string };
/** rowId is set for rows already in the job. */
type UnitPick = { unitId: string; alloc: Allocation; rowId?: string; handedOver?: boolean };
type ItemPick = {
  key: string; catalogId: string; variant: string; alloc: Allocation; // no stops = not transported (stays)
  rowId?: string; equipmentId?: string; handedOver?: boolean;
  /** Optional asset tag / serial typed for this record. */
  tag?: string;
};
type JobRow = { id: string; status: string; store_location_id: string; service_types: string | null; notes: string | null };
type PlanRow = {
  id: string; handling: string | null; pickup_stop_id: string | null; drop_stop_id: string | null; handed: number;
  chair_unit_id?: string; equipment_id?: string; catalog_id?: string; variant?: string | null;
};
/** How a saved row looked when the form opened, to tell whether it was touched. */
type Original = { pickupKey: string | null; dropKey: string | null; pickupSig: string; dropSig: string };
type Snapshot = {
  status: string; typesLit: string; storeId: string; after: Handling | null;
  stopIds: string[]; units: Map<string, Original>; items: Map<string, Original>;
};

const ADD_NEW = '__add_new__';
const NOTHING_PICKED = 'Select a Chair Unit or at least one item.';
const AFTER_KINDS: string[] = ['packed_at_store', 'leave_with_store_staff'];

function parseVariants(v: string | null): string[] {
  if (!v) return [];
  try {
    const parsed = JSON.parse(v);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch { /* Postgres array literal, e.g. {led,projector} */ }
  return v.replace(/[{}"]/g, '').split(',').filter(Boolean);
}
const isTrue = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true' || v === 't';
const variantLabel = (v: string) => (v === 'led' ? 'LED' : v === 'projector' ? 'Projector' : v);

export default function NewServiceJob() {
  const { userId } = useAuth();
  const router = useRouter();
  const { jobId: editId } = useLocalSearchParams<{ jobId?: string }>();
  const editing = !!editId;
  const [addedStores, setAddedStores] = useState<LocationRow[]>([]);
  const { data: syncedLocations, isLoading: locationsLoading } = useQuery<LocationRow>(
    `SELECT id, type, name, address, city, latitude, longitude, place_id, area, district, pin_code FROM locations WHERE deleted_at IS NULL
     ORDER BY CASE type WHEN 'titan_store' THEN 0 WHEN 'company_office' THEN 1 ELSE 2 END, name`);
  // Include new registrations immediately, before PowerSync delivers the location.
  const pending = addedStores.filter(row => !syncedLocations.some(l => l.id === row.id && l.area));
  const locations = [...pending, ...syncedLocations.filter(l => !pending.some(row => row.id === l.id))];
  // Current location = latest custody-moving handover this phone knows of, else where it was registered.
  const { data: units } = useQuery<UnitRow>(
    `SELECT cu.id, cu.titan_ref_id, cu.unit_type, cu.brand, cu.brand_other, cu.model, cu.registered_location_id,
            COALESCE((SELECT h.to_location_id FROM handover_lines hl JOIN handovers h ON h.id = hl.handover_id
                      WHERE hl.chair_unit_id = cu.id AND hl.line_type = 'chair_unit'
                        AND hl.deleted_at IS NULL AND h.deleted_at IS NULL
                      ORDER BY h.handed_over_at DESC LIMIT 1), cu.registered_location_id) AS current_location_id
     FROM chair_units cu WHERE cu.deleted_at IS NULL ORDER BY cu.titan_ref_id`);
  const { data: catalogRows } = useQuery<CatalogRow>(
    'SELECT id, name, category, sort_order, handled_separately, variant_options FROM equipment_catalog WHERE deleted_at IS NULL ORDER BY sort_order');
  const { data: equipment } = useQuery<EquipmentRow>(
    'SELECT id, catalog_id, variant, label, registered_location_id FROM equipment WHERE deleted_at IS NULL');

  const { data: me } = useQuery<{ full_name: string | null }>('SELECT full_name FROM profiles WHERE id = ?', [userId ?? '']);

  // ---- The saved plan, when editing ----
  const { data: jobRows, isLoading: jobLoading } = useQuery<JobRow>(
    'SELECT id, status, store_location_id, service_types, notes FROM assignments WHERE id = ? AND deleted_at IS NULL', [editId ?? '']);
  const { data: stopRows, isLoading: stopsLoading } = useQuery<StopRow>(
    `SELECT id, seq, stop_type, location_id, address, latitude, longitude, place_id, coords_source, leg_distance_m, leg_duration_s
     FROM assignment_stops WHERE assignment_id = ? AND deleted_at IS NULL ORDER BY seq`, [editId ?? '']);
  const handedOver = (col: 'chair_unit_id' | 'equipment_id', alias: string) =>
    `EXISTS (SELECT 1 FROM handover_lines hl JOIN handovers h ON h.id = hl.handover_id
             WHERE h.assignment_id = ${alias}.assignment_id AND h.deleted_at IS NULL AND hl.deleted_at IS NULL
               AND hl.${col} = ${alias}.${col}) AS handed`;
  const { data: savedUnits, isLoading: unitsLoading } = useQuery<PlanRow>(
    `SELECT acu.id, acu.chair_unit_id, acu.handling, acu.pickup_stop_id, acu.drop_stop_id, ${handedOver('chair_unit_id', 'acu')}
     FROM assignment_chair_units acu WHERE acu.assignment_id = ? AND acu.deleted_at IS NULL`, [editId ?? '']);
  const { data: savedItems, isLoading: itemsLoading } = useQuery<PlanRow>(
    `SELECT ai.id, ai.equipment_id, e.catalog_id, e.variant, ai.handling, ai.pickup_stop_id, ai.drop_stop_id, ${handedOver('equipment_id', 'ai')}
     FROM assignment_items ai JOIN equipment e ON e.id = ai.equipment_id
     WHERE ai.assignment_id = ? AND ai.deleted_at IS NULL`, [editId ?? '']);

  const [types, setTypes] = useState<ServiceType[]>([]);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [after, setAfter] = useState<Handling | null>(null);
  const [stops, setStops] = useState<StopDraft[]>(() => [newStop(newId(), 'pickup'), newStop(newId(), 'drop')]);
  const [unitPicks, setUnitPicks] = useState<UnitPick[]>([]);
  const [newUnits, setNewUnits] = useState<NewUnit[]>([]);
  const [adding, setAdding] = useState(false);
  const [draftUnit, setDraftUnit] = useState<NewUnit>({ id: '', ref: '', unitType: 'optical', brand: 'apasamy', brandOther: '', model: '' });
  const [items, setItems] = useState<ItemPick[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orig, setOrig] = useState<Snapshot | null>(null);

  // Fill the form once from the saved plan (render-time, not an effect).
  const loaded = !locationsLoading && !jobLoading && !stopsLoading && !unitsLoading && !itemsLoading;
  if (editing && !orig && loaded && jobRows[0]) {
    const job = jobRows[0];
    const drafts = draftsFromRows(stopRows, locations);
    const sig = (k: string | null) => {
      const s = drafts.find((x) => x.key === k);
      return s ? `${s.stopType}|${s.place?.locationId ?? ''}` : '';
    };
    const original = (r: PlanRow): Original => ({ pickupKey: r.pickup_stop_id, dropKey: r.drop_stop_id, pickupSig: sig(r.pickup_stop_id), dropSig: sig(r.drop_stop_id) });
    const jobTypes = parseServiceTypes(job.service_types);
    const afterKind = (jobTypes.includes('dismantling') && !jobTypes.includes('installation'))
      ? ([...savedUnits, ...savedItems].find((r) => r.handling && AFTER_KINDS.includes(r.handling))?.handling as Handling | undefined) ?? null
      : null;
    setTypes(jobTypes);
    setStoreId(job.store_location_id);
    setAfter(afterKind);
    setNotes(job.notes ?? '');
    if (drafts.length) setStops(endpoints(drafts));
    setUnitPicks(savedUnits.map((r) => ({
      unitId: r.chair_unit_id!, rowId: r.id, handedOver: isTrue(r.handed),
      alloc: { pickupKey: r.pickup_stop_id, dropKey: r.drop_stop_id },
    })));
    setItems(savedItems.map((r) => ({
      key: r.id, rowId: r.id, catalogId: r.catalog_id!, variant: r.variant ?? '', equipmentId: r.equipment_id, handedOver: isTrue(r.handed),
      tag: equipment.find((e) => e.id === r.equipment_id)?.label ?? '',
      alloc: { pickupKey: r.pickup_stop_id, dropKey: r.drop_stop_id },
    })));
    setOrig({
      status: job.status, typesLit: serviceTypesLiteral(jobTypes), storeId: job.store_location_id, after: afterKind,
      stopIds: stopRows.map((s) => s.id),
      units: new Map(savedUnits.map((r) => [r.id, original(r)])),
      items: new Map(savedItems.map((r) => [r.id, original(r)])),
    });
  }

  const D = types.includes('dismantling');
  const T = types.includes('transportation');
  const I = types.includes('installation');
  const status = orig?.status ?? 'new';

  const loc = (id: string | null | undefined) => locations.find((l) => l.id === id);
  const locName = (id: string | null | undefined) => loc(id)?.name ?? '—';
  const stores = locations.filter((l) => l.type === 'titan_store');
  const stopPlaces = locations.filter(visiblePlace);
  const catalog = catalogRows.filter((c) => !isTrue(c.handled_separately));
  const stopByKey = (k: string | null) => stops.find((x) => x.key === k);
  const stopNo = (k: string | null) => stops.findIndex((x) => x.key === k) + 1;
  const placeName = (id: string) => loc(id)?.name ?? stops.find((x) => x.place?.locationId === id)?.place?.name ?? '—';

  // Chair Units on offer: those at the store (dismantling / installation there)
  // or at a pickup stop (picked up elsewhere).
  const sourceIds = new Set<string>([
    ...(storeId && (D || !T) ? [storeId] : []),
    ...(T ? stops.filter(canPickUp).map((x) => x.place?.locationId).filter((x): x is string => !!x) : []),
  ]);
  const unitsHere = units.filter((u) => sourceIds.has(u.current_location_id));
  const allPicked = new Set(unitPicks.map((p) => p.unitId));
  const allocatedKeys = new Set([...unitPicks.map((p) => p.alloc), ...items.map((i) => i.alloc)]
    .flatMap((a) => [a.pickupKey, a.dropKey]).filter((k): k is string => !!k));
  const startAlloc = (): Allocation => (T ? defaultAllocation(stops) : NONE);

  // A saved row is rewritten only when something it depends on changed.
  const stopSig = (k: string | null) => {
    const s = stopByKey(k);
    return s ? `${s.stopType}|${s.place?.locationId ?? ''}` : '';
  };
  const jobChanged = !orig || orig.typesLit !== serviceTypesLiteral(types) || orig.after !== after;
  const touched = (o: Original | undefined, a: Allocation) => !o || jobChanged
    || (orig?.storeId !== storeId && !a.pickupKey && !a.dropKey)
    || o.pickupKey !== a.pickupKey || o.dropKey !== a.dropKey || o.pickupSig !== stopSig(a.pickupKey) || o.dropSig !== stopSig(a.dropKey);
  const unitTouched = (p: UnitPick) => !p.rowId || touched(orig?.units.get(p.rowId), p.alloc);
  const itemTouched = (p: ItemPick) => !p.rowId || touched(orig?.items.get(p.rowId), p.alloc);

  const changeStops = (next: StopDraft[]) => {
    setStops(next);
    setUnitPicks((p) => p.map((u) => ({ ...u, alloc: pruneAllocation(next, u.alloc) })));
    setItems((p) => p.map((v) => ({ ...v, alloc: pruneAllocation(next, v.alloc) })));
  };

  // When dismantling at the store, the first stop starts there.
  const defaultFirstRoute = (nextTypes: ServiceType[], nextStore: string | null, selected?: LocationRow) => {
    const l = selected ?? locations.find((x) => x.id === nextStore);
    if (nextTypes.includes('dismantling') && nextTypes.indexOf('transportation') > nextTypes.indexOf('dismantling') && l) {
      setStops((st) => (st[0] && !st[0].place ? [{ ...st[0], place: {
        locationId: l.id, isNew: false, type: l.type, name: l.name, address: [l.address, l.city].filter(Boolean).join(', ') || null,
        latitude: l.latitude, longitude: l.longitude, placeId: l.place_id, coordsSource: l.latitude != null ? 'manual' : null,
      } }, ...st.slice(1)] : st));
    }
  };
  const toggleType = (t: ServiceType) => {
    const next = toggleService(types, t);
    setTypes(next);
    defaultFirstRoute(next, storeId);
  };
  const chooseStore = (id: string | null, selected?: LocationRow) => {
    if (selected) setAddedStores(prev => [...prev.filter(l => l.id !== selected.id), selected]);
    setStoreId(id);
    defaultFirstRoute(types, id, selected);
  };

  // ---------------- What each pick means for the database ----------------
  type UnitPlan = { work: Work; handling: Handling | null; origin: string; dest: string };
  const unitPlan = (p: UnitPick): UnitPlan | string => {
    if (!storeId) return 'Choose the store';
    if (T) {
      const problem = allocationProblem(stops, p.alloc, true);
      if (problem) return problem[0].toUpperCase() + problem.slice(1);
      const from = stopByKey(p.alloc.pickupKey)!.place, to = stopByKey(p.alloc.dropKey)!.place;
      if (!from || !to) return 'Choose the places of its stops';
      if (I && to.type === 'company_office') {
        return `It is to be installed, so it must be dropped at a store or site, not ${to.name}`;
      }
      if (I) return { work: D ? 'both' : 'install', handling: null, origin: from.locationId, dest: to.locationId };
      return { work: 'dismantle', handling: to.type === 'company_office' ? 'company_storage' : 'transport', origin: from.locationId, dest: to.locationId };
    }
    if (D && I) return { work: 'both', handling: null, origin: storeId, dest: storeId };
    if (D) return after ? { work: 'dismantle', handling: after, origin: storeId, dest: storeId } : 'Choose what happens after dismantling';
    return { work: 'install', handling: null, origin: storeId, dest: storeId };
  };

  type ItemPlan = { handling: Handling; origin: string; dest: string };
  const itemPlan = (pick: ItemPick): ItemPlan | string => {
    if (!storeId) return 'Choose the store';
    const lab = catalog.find((c) => c.id === pick.catalogId)?.category === 'lab_fitting';
    if (T && (pick.alloc.pickupKey || pick.alloc.dropKey || !(D || I))) {
      const problem = allocationProblem(stops, pick.alloc, true);
      if (problem) return problem[0].toUpperCase() + problem.slice(1);
      const from = stopByKey(pick.alloc.pickupKey)!.place, to = stopByKey(pick.alloc.dropKey)!.place;
      if (!from || !to) return 'Choose the places of its stops';
      return { handling: to.type === 'company_office' ? 'company_storage' : 'transport', origin: from.locationId, dest: to.locationId };
    }
    // Not transported: it stays at the store.
    if (I && !lab) return { handling: 'install', origin: storeId, dest: storeId };
    if (I && lab) return { handling: 'leave_with_store_staff', origin: storeId, dest: storeId };
    if (D) return after ? { handling: after, origin: storeId, dest: storeId } : 'Choose what happens after dismantling';
    return { handling: 'packed_at_store', origin: storeId, dest: storeId };
  };

  // ---------------- Validation ----------------
  // A draft may be saved with nothing selected and no route yet; starting needs the full plan.
  const routeEmpty = T && stops.every((s) => !s.place) && allocatedKeys.size === 0;
  const saveStops = T && !routeEmpty;
  const baseProblems: string[] = [];
  if (types.length === 0) baseProblems.push('Choose at least one Service Category.');
  if (!storeId) baseProblems.push('Select an assigned store.');
  const stopIssues = T ? stopProblems(stops) : [];
  const rowProblems: string[] = [];
  for (const p of unitPicks) {
    const plan = unitTouched(p) ? unitPlan(p) : null;
    if (typeof plan === 'string') rowProblems.push(`Chair Unit ${unitRef(p.unitId)}: ${plan}.`);
  }
  for (const pick of items) {
    const plan = itemTouched(pick) ? itemPlan(pick) : null;
    if (typeof plan === 'string') rowProblems.push(`${catalog.find((c) => c.id === pick.catalogId)?.name}: ${plan}.`);
  }
  const startProblems = [
    ...baseProblems, ...stopIssues,
    ...(D && !T && !I && !after ? ['Choose what happens after dismantling.'] : []),
    ...(unitPicks.length === 0 && items.length === 0 ? [NOTHING_PICKED] : []),
    ...rowProblems,
  ];
  // Asset tags are not unique in the database (offline uploads must not fail on them): warn only.
  const tagOf = (i: ItemPick) => (i.tag ?? '').trim().toLowerCase();
  const tagWarnings = items.filter((i) => tagOf(i)).flatMap((i) => {
    const others = [...equipment.filter((e) => e.id !== i.equipmentId && (e.label ?? '').trim().toLowerCase() === tagOf(i)).map((e) => e.id),
      ...items.filter((o) => o !== i && tagOf(o) === tagOf(i)).map((o) => o.key)];
    return others.length ? [`Asset tag ${i.tag!.trim()} is also used by another record.`] : [];
  }).filter((w, n, all) => all.indexOf(w) === n);
  const draftProblems = [...baseProblems, ...(saveStops ? stopIssues : []), ...rowProblems];
  function unitRef(id: string) {
    return units.find((u) => u.id === id)?.titan_ref_id ?? newUnits.find((n) => n.id === id)?.ref ?? '?';
  }

  // ---------------- Save ----------------
  /** start: the job is (or becomes) in progress. A job already in progress is always saved as such. */
  const save = async (start: boolean) => {
    const problemsNow = start ? startProblems : draftProblems;
    if (problemsNow.length || !storeId || !userId) return;
    const jobId = editId ?? newId();
    const now = nowIso();
    const stopsToSave = saveStops ? stops : [];
    setSaving(true);
    setError(null);
    try {
      await db.writeTransaction(async (tx) => {
        // 0. New places found by address search or pin (saved as type 'other').
        for (const st of stopsToSave) {
          const pl = st.place!;
          if (!pl.isNew || loc(pl.locationId)) continue;
          await tx.execute(
            `INSERT INTO locations (id, type, name, address, latitude, longitude, place_id, coords_source, created_by, created_at)
             VALUES (?, 'other', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [pl.locationId, pl.name, pl.address, pl.latitude, pl.longitude, pl.placeId, pl.coordsSource, userId, now],
          );
        }
        // 1. Chair Units registered in this Service Job (before the job rows).
        for (const u of newUnits.filter((n) => allPicked.has(n.id))) {
          const p = unitPlan(unitPicks.find((x) => x.unitId === u.id)!) as UnitPlan;
          await tx.execute(
            `INSERT INTO chair_units (id, titan_ref_id, unit_type, brand, brand_other, model, owner, registered_location_id)
             VALUES (?, ?, ?, ?, ?, ?, 'Titan Eye+', ?)`,
            [u.id, u.ref.trim(), u.unitType, u.brand, u.brand === 'other' ? u.brandOther.trim() : null, u.model.trim() || null, p.origin],
          );
        }
        // 2. New items: reuse the record already at the pickup place, else register one there.
        const used = new Set<string>(items.map((i) => i.equipmentId).filter((x): x is string => !!x));
        const newEquipment = new Map<string, string>(); // pick key → equipment id
        for (const pick of items.filter((i) => !i.rowId && !i.equipmentId)) {
          const plan = itemPlan(pick) as ItemPlan;
          const tag = pick.tag?.trim() || null;
          const existing = equipment.find((e) => e.catalog_id === pick.catalogId && e.registered_location_id === plan.origin
            && (e.variant ?? '') === pick.variant && !used.has(e.id) && (!tag || !e.label || e.label === tag));
          let equipmentId = existing?.id;
          if (!equipmentId) {
            equipmentId = newId();
            await tx.execute(
              'INSERT INTO equipment (id, catalog_id, variant, label, registered_location_id) VALUES (?, ?, ?, ?, ?)',
              [equipmentId, pick.catalogId, pick.variant || null, tag, plan.origin],
            );
          } else if (tag && existing!.label !== tag) {
            await tx.execute('UPDATE equipment SET label = ? WHERE id = ?', [tag, equipmentId]);
          }
          used.add(equipmentId);
          newEquipment.set(pick.key, equipmentId);
        }
        // Existing records already in the plan: only the asset tag may change.
        for (const pick of items.filter((i) => i.equipmentId)) {
          const tag = pick.tag?.trim() || null;
          const now = equipment.find((e) => e.id === pick.equipmentId)?.label ?? null;
          if (tag !== now && (tag || now)) await tx.execute('UPDATE equipment SET label = ? WHERE id = ?', [tag, pick.equipmentId!]);
        }
        // 3. The Service Job.
        if (!orig) {
          await tx.execute(
            `INSERT INTO assignments (id, store_location_id, status, service_types, scheduled_date, notes,
                                      created_by, service_engineer_id, started_at, started_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [jobId, storeId, start ? 'in_progress' : 'draft', serviceTypesLiteral(types), now.slice(0, 10), notes.trim() || null,
              userId, userId, start ? now : null, start ? userId : null, now],
          );
        } else {
          const storeChanged = orig.storeId !== storeId;
          await tx.execute(
            `UPDATE assignments SET service_types = ?, notes = ?${storeChanged ? ', store_location_id = ?' : ''} WHERE id = ?`,
            [serviceTypesLiteral(types), notes.trim() || null, ...(storeChanged ? [storeId] : []), jobId],
          );
          // Free the saved rows from their stops, so stops can be reordered, retyped or removed.
          for (const table of ['assignment_chair_units', 'assignment_items']) {
            await tx.execute(
              `UPDATE ${table} SET pickup_stop_id = NULL, drop_stop_id = NULL
               WHERE assignment_id = ? AND deleted_at IS NULL AND (pickup_stop_id IS NOT NULL OR drop_stop_id IS NOT NULL)`, [jobId]);
          }
          const keep = new Set(stopsToSave.map((s) => s.key));
          for (const id of orig.stopIds.filter((x) => !keep.has(x))) {
            await tx.execute('UPDATE assignment_stops SET deleted_at = ? WHERE id = ?', [now, id]);
          }
        }
        // 4. The route (planning only; custody moves with handovers).
        for (const [i, st] of stopsToSave.entries()) {
          const pl = st.place!;
          const values = [i + 1, st.stopType, pl.locationId, pl.address, pl.latitude, pl.longitude, pl.placeId, pl.coordsSource,
            i < stopsToSave.length - 1 ? st.legDistanceM : null, i < stopsToSave.length - 1 ? st.legDurationS : null];
          if (orig?.stopIds.includes(st.key)) {
            await tx.execute(
              `UPDATE assignment_stops SET seq = ?, stop_type = ?, location_id = ?, address = ?, latitude = ?, longitude = ?,
                                           place_id = ?, coords_source = ?, leg_distance_m = ?, leg_duration_s = ? WHERE id = ?`,
              [...values, st.key]);
          } else {
            await tx.execute(
              `INSERT INTO assignment_stops (seq, stop_type, location_id, address, latitude, longitude,
                                             place_id, coords_source, leg_distance_m, leg_duration_s, id, assignment_id, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [...values, st.key, jobId, now]);
          }
        }
        // 5. What it covers, with each one's pickup and drop stop.
        const stopIds = (a: Allocation) => (T ? [a.pickupKey, a.dropKey] : [null, null]);
        for (const pick of unitPicks) {
          if (pick.rowId && !unitTouched(pick)) {
            await tx.execute('UPDATE assignment_chair_units SET pickup_stop_id = ?, drop_stop_id = ? WHERE id = ?',
              [...stopIds(pick.alloc), pick.rowId]);
            continue;
          }
          const p = unitPlan(pick) as UnitPlan;
          if (pick.rowId) {
            await tx.execute(
              `UPDATE assignment_chair_units SET work = ?, handling = ?, origin_location_id = ?, destination_location_id = ?,
                                                 pickup_stop_id = ?, drop_stop_id = ? WHERE id = ?`,
              [p.work, p.handling, p.origin, p.dest, ...stopIds(pick.alloc), pick.rowId]);
          } else {
            await tx.execute(
              `INSERT INTO assignment_chair_units (id, assignment_id, chair_unit_id, work, handling, origin_location_id, destination_location_id,
                                                   pickup_stop_id, drop_stop_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [newId(), jobId, pick.unitId, p.work, p.handling, p.origin, p.dest, ...stopIds(pick.alloc)]);
          }
        }
        for (const pick of items) {
          if (pick.rowId && !itemTouched(pick)) {
            await tx.execute('UPDATE assignment_items SET pickup_stop_id = ?, drop_stop_id = ? WHERE id = ?',
              [...stopIds(pick.alloc), pick.rowId]);
            continue;
          }
          const plan = itemPlan(pick) as ItemPlan;
          const alloc = T && plan.origin !== plan.dest ? pick.alloc : NONE;
          if (pick.rowId) {
            await tx.execute(
              `UPDATE assignment_items SET handling = ?, origin_location_id = ?, destination_location_id = ?,
                                           pickup_stop_id = ?, drop_stop_id = ? WHERE id = ?`,
              [plan.handling, plan.origin, plan.dest, alloc.pickupKey, alloc.dropKey, pick.rowId]);
          } else {
            await tx.execute(
              `INSERT INTO assignment_items (id, assignment_id, equipment_id, handling, origin_location_id, destination_location_id,
                                             pickup_stop_id, drop_stop_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [newId(), jobId, pick.equipmentId ?? newEquipment.get(pick.key)!, plan.handling, plan.origin, plan.dest, alloc.pickupKey, alloc.dropKey]);
          }
        }
        // 6. Rows taken out of the plan (never those already handed over).
        if (orig) {
          const keptUnits = new Set(unitPicks.map((p) => p.rowId));
          for (const id of [...orig.units.keys()].filter((x) => !keptUnits.has(x))) {
            await tx.execute('UPDATE assignment_chair_units SET deleted_at = ? WHERE id = ?', [now, id]);
          }
          const keptItems = new Set(items.map((p) => p.rowId));
          for (const id of [...orig.items.keys()].filter((x) => !keptItems.has(x))) {
            await tx.execute('UPDATE assignment_items SET deleted_at = ? WHERE id = ?', [now, id]);
          }
        }
        // 7. Starting a draft (same as the Start button on the job screen).
        if (orig && start && orig.status === 'draft') {
          await tx.execute(`UPDATE assignments SET status = 'in_progress' WHERE id = ?`, [jobId]);
        }
      });
      if (orig) router.back();
      else router.replace({ pathname: '/job/[id]', params: { id: jobId } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  const refTaken = (ref: string) =>
    [...units.map((u) => u.titan_ref_id), ...newUnits.map((u) => u.ref)].some((r) => r.trim().toLowerCase() === ref.trim().toLowerCase());
  let section = 0;

  if (editing && !orig) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Edit plan' }} />
        <Body muted>{loaded ? 'This Service Job is not on this phone.' : 'Loading…'}</Body>
      </Screen>
    );
  }
  if (orig && orig.status !== 'draft' && orig.status !== 'in_progress') {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Edit plan' }} />
        <Banner tone="warn">This Service Job is {orig.status.replace('_', ' ')}; its plan can no longer be changed.</Banner>
      </Screen>
    );
  }
  // Shown as what is still missing to start (a draft needs less; its button says so).
  const problems = startProblems;

  return (
    <Screen>
      {editing ? <Stack.Screen options={{ title: 'Edit plan' }} /> : null}
      {/* Service Category */}
      <Card>
        <Title>Service category</Title>
        <Body muted>Select services in the order of work.</Body>
        <ServicePicker types={types} onToggle={toggleType} />
      </Card>

      {!editing && userId ? (
        <Card style={kit.inline}>
          <View style={kit.iconBox}><Glyph name="engineer" size={23} /></View>
          <View style={{ flex: 1, gap: 3 }}>
            <Body muted>Service engineer · {shortId(userId)}</Body>
            <Text style={styles.navTitle}>{me[0]?.full_name ?? '—'}</Text>
          </View>
        </Card>
      ) : null}

      {types.length ? (
        <Card>
          <Label>Assigned Store</Label>
          <StorePicker stores={stores} value={storeId} onChange={chooseStore} />
          {D && !I ? (
            <>
              <Label>After dismantling{T ? ' (items not transported)' : ''}</Label>
              <Choice options={[{ value: 'packed_at_store' as Handling, label: 'Packed at store' }, { value: 'leave_with_store_staff' as Handling, label: 'Handed over to store staff' }]}
                value={after} onChange={setAfter} />
            </>
          ) : null}
          <Field label="Notes (optional)" placeholder="Add instructions for this job" value={notes} onChangeText={setNotes} multiline />
        </Card>
      ) : null}

      {/* Transportation stops */}
      {T && storeId ? (
        <>
          <Text style={styles.title}>{++section}. Transportation stops</Text>
          <Body muted>Add every pickup and drop in the order the vehicle will go. Planning a stop does not move any equipment; custody changes only when a handover is recorded.</Body>
          <StopsEditor stops={stops} onChange={changeStops} places={stopPlaces} allocatedKeys={allocatedKeys} newId={newId} />
        </>
      ) : null}

      {/* Chair Unit */}
      {storeId && types.length ? (
        <>
          <Text style={styles.title}>{++section}. Chair Unit</Text>
          <Card>
            <Label>Select a Chair Unit{T ? ' (at the store or a pickup stop)' : ` at ${locName(storeId)}`}</Label>
            <Choice
              options={[
                { value: ADD_NEW, label: '+ ADD NEW CHAIR UNIT' },
                ...unitsHere.filter((u) => !allPicked.has(u.id)).map((u) => ({ value: u.id, label: `${u.titan_ref_id} (${locName(u.current_location_id)})` })),
              ]}
              value={null}
              onChange={(v) => (v === ADD_NEW ? setAdding(true) : setUnitPicks((p) => [...p, { unitId: v, alloc: startAlloc() }]))}
            />
            {unitsHere.length === 0 ? <Body muted>No Chair Unit is registered there yet.</Body> : null}
            {adding ? (
              <View style={{ gap: space.sm }}>
                <Field label="Titan Eye+ reference ID" value={draftUnit.ref} onChangeText={(ref) => setDraftUnit((d) => ({ ...d, ref }))} autoCapitalize="characters" />
                {draftUnit.ref.trim() && refTaken(draftUnit.ref) ? <Banner tone="warn">This Chair Unit is already registered — select it from the list instead.</Banner> : null}
                <Choice options={[{ value: 'optical' as const, label: 'Optical Unit' }, { value: 'doctor' as const, label: 'Doctor Unit' }]}
                  value={draftUnit.unitType} onChange={(unitType) => setDraftUnit((d) => ({ ...d, unitType }))} />
                <Choice options={[{ value: 'apasamy' as const, label: 'Apasamy' }, { value: 'plantech' as const, label: 'Plantech' }, { value: 'other' as const, label: 'Other brand' }]}
                  value={draftUnit.brand} onChange={(brand) => setDraftUnit((d) => ({ ...d, brand }))} />
                {draftUnit.brand === 'other' ? <Field label="Brand name" value={draftUnit.brandOther} onChangeText={(brandOther) => setDraftUnit((d) => ({ ...d, brandOther }))} /> : null}
                <Field label="Model (optional)" value={draftUnit.model} onChangeText={(model) => setDraftUnit((d) => ({ ...d, model }))} />
                <Row>
                  <Button title="Register in this Service Job"
                    disabled={!draftUnit.ref.trim() || refTaken(draftUnit.ref) || (draftUnit.brand === 'other' && !draftUnit.brandOther.trim())}
                    onPress={() => {
                      const n = { ...draftUnit, id: newId() };
                      setNewUnits((p) => [...p, n]);
                      setUnitPicks((p) => [...p, { unitId: n.id, alloc: startAlloc() }]);
                      setDraftUnit({ id: '', ref: '', unitType: 'optical', brand: 'apasamy', brandOther: '', model: '' });
                      setAdding(false);
                    }} />
                  <Button title="Cancel" variant="secondary" onPress={() => setAdding(false)} />
                </Row>
              </View>
            ) : null}
          </Card>
          {unitPicks.map((p) => {
            const existing = units.find((u) => u.id === p.unitId);
            const fresh = newUnits.find((n) => n.id === p.unitId);
            const plan = unitTouched(p) ? unitPlan(p) : null;
            return (
              <Card key={p.unitId} style={{ borderColor: colors.primary, borderWidth: 2 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={[styles.navTitle, { flexShrink: 1 }]}>
                    {existing
                      ? `${existing.titan_ref_id} · ${existing.unit_type === 'doctor' ? 'Doctor' : 'Optical'} Unit · ${existing.brand_other ?? existing.brand}${existing.model ? ` ${existing.model}` : ''}`
                      : `${fresh?.ref} · new · ${fresh?.unitType === 'doctor' ? 'Doctor' : 'Optical'} Unit · ${fresh?.brand === 'other' ? fresh.brandOther : fresh?.brand}`}
                  </Text>
                  <Button title="Remove" variant="secondary" disabled={p.handedOver} onPress={() => {
                    setUnitPicks((x) => x.filter((y) => y.unitId !== p.unitId));
                    setNewUnits((x) => x.filter((y) => y.id !== p.unitId));
                  }} />
                </Row>
                {p.handedOver ? <Body muted>Already handed over in this job, so it stays in the plan.</Body> : null}
                {existing ? <Body muted>Now at: {locName(existing.current_location_id)}</Body> : <Body muted>Registered at {plan && typeof plan !== 'string' ? placeName(plan.origin) : 'its pickup place'} when the job is saved.</Body>}
                {existing ? <LastComponentRecord chairUnitId={existing.id} /> : null}
                {T ? (
                  <AllocationPicker stops={stops} value={p.alloc}
                    onChange={(alloc) => setUnitPicks((x) => x.map((y) => (y.unitId === p.unitId ? { ...y, alloc } : y)))} />
                ) : null}
                {plan === null
                  ? <Body muted>As planned (unchanged).</Body>
                  : typeof plan === 'string'
                    ? <Banner tone="warn">{plan}</Banner>
                    : <Body>{workText(plan.work)}: {placeName(plan.origin)}{plan.dest !== plan.origin ? ` → ${placeName(plan.dest)}` : ''}{T && p.alloc.pickupKey ? ` (stop ${stopNo(p.alloc.pickupKey)} → stop ${stopNo(p.alloc.dropKey)})` : ''}</Body>}
              </Card>
            );
          })}
        </>
      ) : null}

      {/* Optical Items and Lab Fittings (by type; no equipment dropdowns) */}
      {storeId && types.length ? (['optical_item', 'lab_fitting'] as const).map((cat) => (
        <View key={cat} style={{ gap: space.md }}>
          <Text style={styles.title}>{++section}. {cat === 'optical_item' ? 'Optical Items' : 'Lab Fittings'}</Text>
          <Card>
            {catalog.filter((c) => c.category === cat).map((c) => {
              const variants = parseVariants(c.variant_options);
              const saved = items.filter((i) => i.catalogId === c.id && i.rowId);
              const pick = items.find((i) => i.catalogId === c.id && !i.rowId);
              const setPick = (next: Omit<ItemPick, 'key' | 'catalogId'> | null) => setItems((p) => {
                const rest = p.filter((i) => i !== pick);
                return next ? [...rest, { ...next, key: pick?.key ?? newId(), catalogId: c.id }] : rest;
              });
              const updateRow = (row: ItemPick, next: ItemPick | null) =>
                setItems((p) => (next ? p.map((i) => (i.key === row.key ? next : i)) : p.filter((i) => i.key !== row.key)));
              return (
                <View key={c.id} style={{ gap: space.xs }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={[styles.body, { flexShrink: 1 }]}>{c.name}</Text>
                    {variants.length || saved.length ? null : (
                      <Button title={pick ? '✓ Selected' : 'Select'} variant={pick ? 'primary' : 'secondary'}
                        onPress={() => setPick(pick ? null : { variant: '', alloc: startAlloc() })} />
                    )}
                  </Row>
                  {saved.map((row) => (
                    <ItemRowEditor key={row.key} row={row} T={T} D={D} I={I} stops={stops} storeName={locName(storeId)}
                      plan={itemTouched(row) ? itemPlan(row) : null} onChange={(next) => updateRow(row, next)} />
                  ))}
                  {variants.length && !saved.length ? (
                    <Choice options={variants.map((v) => ({ value: v, label: variantLabel(v) }))} value={pick?.variant ?? null}
                      onChange={(v) => setPick({ variant: v, alloc: pick?.alloc ?? startAlloc() })} onClear={() => setPick(null)} />
                  ) : null}
                  {pick ? (
                    <>
                      <ItemRowEditor row={pick} T={T} D={D} I={I} stops={stops} storeName={locName(storeId)} plan={itemPlan(pick)}
                        onChange={(next) => updateRow(pick, next)} hideHeader />
                      <Field label="Asset tag / serial (optional)" value={pick.tag ?? ''} onChangeText={(tag) => updateRow(pick, { ...pick, tag })} />
                    </>
                  ) : null}
                </View>
              );
            })}
          </Card>
        </View>
      )) : null}

      {tagWarnings.length ? <Banner tone="warn">{tagWarnings.join('\n')}</Banner> : null}
      {problems.length && types.length ? <Banner tone="warn">{problems.join('\n')}</Banner> : null}
      {error ? <Banner tone="error">Not saved: {error}</Banner> : null}
      {status === 'in_progress' ? (
        <>
          <Body muted>Changes upload when there is a signal. Handovers already recorded are not changed.</Body>
          <Button title="Save changes" onPress={() => save(true)} busy={saving} disabled={startProblems.length > 0} />
        </>
      ) : (
        <>
          <Body muted>
            Save a draft to finish later, or complete the plan to start work. Changes sync when online.
          </Body>
          <Button title={status === 'draft' ? 'Save draft' : 'Save as draft'} variant="secondary" onPress={() => save(false)} busy={saving} disabled={draftProblems.length > 0} />
          <Button title="Save & start" onPress={() => save(true)} busy={saving} disabled={startProblems.length > 0} />
        </>
      )}
    </Screen>
  );
}

/** One item row: variant (fixed once saved), remove, stops, and what will happen to it. */
function ItemRowEditor({ row, T, D, I, stops, storeName, plan, onChange, hideHeader }: {
  row: ItemPick; T: boolean; D: boolean; I: boolean; stops: StopDraft[]; storeName: string;
  plan: { handling: Handling; origin: string; dest: string } | string | null;
  onChange: (next: ItemPick | null) => void; hideHeader?: boolean;
}) {
  return (
    <View style={{ gap: space.xs }}>
      {hideHeader ? null : (
        <Row style={{ justifyContent: 'space-between' }}>
          <Body muted>In plan{row.variant ? ` · ${variantLabel(row.variant)}` : ''}{row.handedOver ? ' · handed over, stays in the plan' : ''}</Body>
          <Button title="Remove" variant="secondary" disabled={row.handedOver} onPress={() => onChange(null)} />
        </Row>
      )}
      {T ? (
        <AllocationPicker stops={stops} value={row.alloc} onChange={(alloc) => onChange({ ...row, alloc })}
          stayLabel={D || I ? `Not transported (stays at ${storeName})` : undefined} />
      ) : null}
      {typeof plan === 'string' ? <Banner tone="warn">{plan}</Banner> : null}
    </View>
  );
}

function workText(work: Work) {
  return work === 'both' ? 'Dismantle, then install' : work === 'install' ? 'Install' : 'Dismantle / collect';
}

type CheckSummary = { checked_at: string; condition: string; name: string };

/** The unit's most recent component records: this phone's copy, else from the server when online. */
function LastComponentRecord({ chairUnitId }: { chairUnitId: string }) {
  const { data: local } = useQuery<CheckSummary>(
    `SELECT cc.checked_at, cc.condition, c.name FROM component_checks cc
     JOIN assignment_chair_units acu ON acu.id = cc.assignment_chair_unit_id
     JOIN component_catalog c ON c.id = cc.component_id
     WHERE acu.chair_unit_id = ? AND cc.deleted_at IS NULL AND acu.deleted_at IS NULL
     ORDER BY cc.checked_at DESC`, [chairUnitId]);
  const [remote, setRemote] = useState<CheckSummary[] | null>(null);

  useEffect(() => {
    let active = true;
    supabase.from('component_checks')
      .select('checked_at, condition, component:component_catalog(name), acu:assignment_chair_units!inner(chair_unit_id, deleted_at)')
      .eq('acu.chair_unit_id', chairUnitId).is('acu.deleted_at', null).is('deleted_at', null)
      .order('checked_at', { ascending: false }).limit(60)
      .then(({ data }) => {
        if (!active || !data) return;
        setRemote(data.map((r) => ({ checked_at: r.checked_at, condition: r.condition, name: (r.component as { name: string } | null)?.name ?? '?' })));
      }, () => {});
    return () => { active = false; };
  }, [chairUnitId]);

  const rows = remote && remote.length ? remote : local;
  if (!rows.length) return <Body muted>No component records yet.</Body>;
  // Latest record of each component.
  const latest = new Map<string, CheckSummary>();
  for (const r of rows) if (!latest.has(r.name)) latest.set(r.name, r);
  const list = [...latest.values()];
  const notOk = list.filter((r) => r.condition !== 'present');
  const when = new Date(list[0].checked_at).toLocaleDateString();
  return (
    <View>
      <Body muted>Last component record ({when}): {list.length - notOk.length}/{list.length} Available</Body>
      {notOk.map((r) => <Body key={r.name} muted>• {r.name}: {conditionLabel[r.condition] ?? r.condition}</Body>)}
    </View>
  );
}
