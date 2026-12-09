// Smoke test of the management web data layer (src/admin/api.ts) against
// LOCAL Supabase, using the real module code. Soft-deletes its test job after.
// Usage: npx tsx --env-file=.env scripts/smoke-admin.ts

import { loadAssignment, loadReferenceData, myRole, saveAssignment, setStatus, type AssignmentDraft } from '../src/admin/api';
import { supabase } from '../src/lib/supabase';

if (!/localhost|127\.0\.0\.1/.test(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '')) throw new Error('Local Supabase only');

let failures = 0;
const check = (ok: boolean, label: string, extra = '') => {
  console.log(`${ok ? 'ok    ' : 'FAIL  '} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
};

async function main() {
  const { error } = await supabase.auth.signInWithPassword({ email: 'manager@example.com', password: 'password123' });
  if (error) throw error;
  check((await myRole()) === 'management', 'manager signs in with management role');

  const ref = await loadReferenceData();
  const store = ref.locations.find((l) => l.store_code === 'TEP-A01')!;
  const storeB = ref.locations.find((l) => l.store_code === 'TEP-B01')!;
  const office = ref.locations.find((l) => l.type === 'company_office')!;
  const tech = ref.technicians[0];
  const atStoreA = ref.equipment.filter((e) => ref.custody.find((c) => c.asset_id === e.id)?.location_id === store.id);
  check(atStoreA.length >= 3, 'equipment currently at Store A is offered', `${atStoreA.length} items`);

  // Scenario 4-style job at Store A: new unit registered on the spot, dismantled
  // and transported to Store B; one item to company storage, one left with staff.
  const id = crypto.randomUUID();
  const newUnitId = crypto.randomUUID();
  const newItemId = crypto.randomUUID();
  const draft: AssignmentDraft = {
    id, storeId: store.id, scheduledDate: '2026-12-20', notes: 'admin smoke test', technicianIds: [],
    newUnits: [{ id: newUnitId, titanRefId: `TEP-CU-SMOKE-${id.slice(0, 6)}`, unitType: 'optical', brand: 'other', brandOther: 'Sample brand', model: null }],
    units: [{ rowId: crypto.randomUUID(), chairUnitId: newUnitId, work: 'dismantle', handling: 'transport', originId: store.id, destinationId: storeB.id }],
    newEquipment: [{ id: newItemId, catalogId: ref.catalog.find((c) => c.code === 'lensmeter')!.id, variant: null, label: 'second lensmeter' }],
    items: [
      { rowId: crypto.randomUUID(), equipmentId: atStoreA[0].id, handling: 'company_storage', destinationId: office.id, instructions: '' },
      { rowId: crypto.randomUUID(), equipmentId: atStoreA[1].id, handling: 'leave_with_store_staff', destinationId: store.id, instructions: 'Hand to the manager' },
      { rowId: crypto.randomUUID(), equipmentId: newItemId, handling: 'transport', destinationId: storeB.id, instructions: '' },
    ],
  };
  await saveAssignment(draft, null);
  let rec = await loadAssignment(id);
  check(rec.assignment.status === 'draft' && rec.units.length === 1 && rec.items.length === 3, 'create: draft with 1 Chair Unit and 3 items');

  // Edit: assign technician, move item 1 from storage to Store B, drop item 2.
  const edited: AssignmentDraft = {
    ...draft, newUnits: [], newEquipment: [], technicianIds: [tech.id],
    items: [{ ...draft.items[0], handling: 'transport', destinationId: storeB.id }, draft.items[2]],
  };
  await saveAssignment(edited, rec);
  rec = await loadAssignment(id);
  check(rec.technicianIds.includes(tech.id), 'edit: technician assigned');
  check(rec.items.length === 2, 'edit: removed item is soft-deleted', `${rec.items.length} items`);
  check(rec.items.find((i) => i.equipment_id === atStoreA[0].id)?.destination_location_id === storeB.id, 'edit: destination changed to Store B');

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

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll admin data-layer checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
