// Smoke test of the management web data layer (src/admin/api.ts) against
// LOCAL Supabase, using the real module code. Soft-deletes its test job after.
// Usage: npx tsx --env-file=.env scripts/smoke-admin.ts

import { loadAssignment, loadReferenceData, myRole, saveAssignment, setStatus, type AssignmentDraft } from '../src/admin/api';
import { supabase } from '../src/lib/supabase';
import { placeFromLocation, type StopDraft } from '../src/maps/stops';

if (!/localhost|127\.0\.0\.1/.test(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '')) throw new Error('Local Supabase only');

let failures = 0;
const check = (ok: boolean, label: string, extra = '') => {
  console.log(`${ok ? 'ok    ' : 'FAIL  '} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
};

async function main() {
  const { error } = await supabase.auth.signInWithPassword({ email: 'manager@example.com', password: 'password123' });
  if (error) throw error;
  check((await myRole()) === 'admin', 'manager signs in with the admin role');

  const ref = await loadReferenceData();
  const store = ref.locations.find((l) => l.store_code === 'TEP-A01')!;
  const storeB = ref.locations.find((l) => l.store_code === 'TEP-B01')!;
  const office = ref.locations.find((l) => l.type === 'company_office')!;
  const tech = ref.engineers[0];
  const atStoreA = ref.equipment.filter((e) => ref.custody.find((c) => c.asset_id === e.id)?.location_id === store.id);
  check(atStoreA.length >= 3, 'equipment currently at Store A is offered', `${atStoreA.length} items`);

  // Scenario 4-style job at Store A: new unit registered on the spot, dismantled
  // and transported to Store B; one item to company storage, one left with staff.
  const id = crypto.randomUUID();
  const newUnitId = crypto.randomUUID();
  const newItemId = crypto.randomUUID();
  const draft: AssignmentDraft = {
    id, storeId: store.id, scheduledDate: '2026-12-20', notes: 'admin smoke test', serviceTypes: ['dismantling', 'transportation'], serviceEngineerId: null, technicianIds: [],
    newUnits: [{ id: newUnitId, titanRefId: `TEP-CU-SMOKE-${id.slice(0, 6)}`, unitType: 'optical', brand: 'other', brandOther: 'Sample brand', model: null }],
    units: [{ rowId: crypto.randomUUID(), chairUnitId: newUnitId, work: 'dismantle', handling: 'transport', originId: store.id, destinationId: storeB.id, pickupStopId: null, dropStopId: null }],
    newEquipment: [{ id: newItemId, catalogId: ref.catalog.find((c) => c.code === 'lensmeter')!.id, variant: null, label: 'second lensmeter' }],
    items: [
      { rowId: crypto.randomUUID(), equipmentId: atStoreA[0].id, handling: 'company_storage', originId: store.id, destinationId: office.id, instructions: '', pickupStopId: null, dropStopId: null },
      { rowId: crypto.randomUUID(), equipmentId: atStoreA[1].id, handling: 'leave_with_store_staff', originId: store.id, destinationId: store.id, instructions: 'Hand to the manager', pickupStopId: null, dropStopId: null },
      { rowId: crypto.randomUUID(), equipmentId: newItemId, handling: 'transport', originId: store.id, destinationId: storeB.id, instructions: '', pickupStopId: null, dropStopId: null },
    ],
    stops: [],
  };
  await saveAssignment(draft, null);
  let rec = await loadAssignment(id);
  check(rec.assignment.status === 'draft' && rec.units.length === 1 && rec.items.length === 3, 'create: draft with 1 Chair Unit and 3 items');

  check(JSON.stringify(rec.assignment.service_types) === '["dismantling","transportation"]', 'create: Service Categories saved');
  check(rec.assignment.created_by === (await supabase.auth.getUser()).data.user?.id, 'create: the admin is recorded as creator');

  // Edit: assign the responsible engineer, move item 1 from storage to Store B, drop item 2.
  const edited: AssignmentDraft = {
    ...draft, newUnits: [], newEquipment: [], serviceEngineerId: tech.id, technicianIds: [],
    items: [{ ...draft.items[0], handling: 'transport', destinationId: storeB.id }, draft.items[2]],
  };
  await saveAssignment(edited, rec);
  rec = await loadAssignment(id);
  check(rec.assignment.service_engineer_id === tech.id && rec.technicianIds.includes(tech.id),
    'edit: responsible engineer assigned and on the team');
  check(rec.assignment.created_by !== tech.id, 'edit: creator stays the admin');
  check(rec.items.length === 2, 'edit: removed item is soft-deleted', `${rec.items.length} items`);
  check(rec.items.find((i) => i.equipment_id === atStoreA[0].id)?.destination_location_id === storeB.id, 'edit: destination changed to Store B');

  // Route with stops: Store A (pickup) -> company place (drop) -> a new pinned site (drop).
  const custodyBefore = (await supabase.from('current_custody').select('location_id').eq('asset_id', atStoreA[0].id).single()).data?.location_id;
  const [S1, S2, S3, siteId] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const site = { locationId: siteId, isNew: true, type: 'other', name: 'Smoke test site', address: 'Test address, New Delhi',
    latitude: 28.55, longitude: 77.2, placeId: null, coordsSource: 'pin' as const };
  const stop = (key: string, stopType: StopDraft['stopType'], place: StopDraft['place']): StopDraft =>
    ({ key, stopType, place, legDistanceM: null, legDurationS: null });
  let routed: AssignmentDraft = {
    ...edited,
    stops: [stop(S1, 'pickup', placeFromLocation(store)), stop(S2, 'drop', placeFromLocation(office)), stop(S3, 'drop', site)],
    units: [{ ...draft.units[0], destinationId: siteId, pickupStopId: S1, dropStopId: S3 }],
    items: [
      { ...edited.items[0], handling: 'company_storage', destinationId: office.id, pickupStopId: S1, dropStopId: S2 },
      { ...edited.items[1], destinationId: siteId, pickupStopId: S1, dropStopId: S3 },
    ],
  };
  await saveAssignment(routed, rec);
  rec = await loadAssignment(id);
  check(rec.stops.map((x) => x.id).join() === [S1, S2, S3].join(), 'route: three stops saved in order');
  check(rec.units[0]?.drop_stop_id === S3 && rec.units[0]?.destination_location_id === siteId, 'route: Chair Unit dropped at the new pinned site');
  check(rec.items.find((i) => i.equipment_id === atStoreA[0].id)?.destination_location_id === office.id, 'route: storage item dropped at the company place');
  const after = (await supabase.from('current_custody').select('location_id').eq('asset_id', atStoreA[0].id).single()).data?.location_id;
  check(after === custodyBefore, 'route: planning the route did not move custody');

  routed = { ...routed, stops: [routed.stops[0], routed.stops[2], routed.stops[1]] };
  await saveAssignment(routed, rec);
  rec = await loadAssignment(id);
  check(rec.stops.find((x) => x.id === S3)?.seq === 2, 'route: stops reordered');

  routed = {
    ...routed, stops: [routed.stops[0], routed.stops[1]],
    items: [{ ...routed.items[0], handling: 'transport', destinationId: siteId, dropStopId: S3 }, routed.items[1]],
  };
  await saveAssignment(routed, rec);
  rec = await loadAssignment(id);
  check(rec.stops.length === 2 && !rec.stops.some((x) => x.id === S2), 'route: a stop is removed after its equipment is reallocated');

  // Database rule still guards the web: storage must go to the office.
  const bad = { ...edited, items: [{ ...edited.items[0], handling: 'company_storage' as const, destinationId: storeB.id }] };
  let rejected = false;
  try { await saveAssignment(bad, rec); } catch { rejected = true; }
  check(rejected, 'database rejects company_storage to a store');

  await setStatus(id, 'cancelled');
  rec = await loadAssignment(id);
  check(rec.assignment.status === 'cancelled', 'status change: cancelled');

  // Clean up: hide the test job and test data everywhere (soft delete).
  const now = new Date().toISOString();
  await supabase.from('assignments').update({ deleted_at: now }).eq('id', id);
  await supabase.from('chair_units').update({ deleted_at: now }).eq('id', newUnitId);
  await supabase.from('equipment').update({ deleted_at: now }).eq('id', newItemId);
  await supabase.from('locations').update({ deleted_at: now }).eq('id', siteId);

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll admin data-layer checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
