// Smoke test of the technician write path, exactly as the app's sync uploader
// sends it (supabase-js upsert / update, Storage upload), against LOCAL Supabase.
// Creates a throwaway job; `npx supabase db reset` removes it.
// Usage: node --env-file=.env scripts/smoke-technician.mjs
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url?.includes('localhost') && !url?.includes('127.0.0.1')) throw new Error('Refusing to run against a non-local Supabase');

const STORE_B = '0000000b-0000-4000-8000-000000000004';
const OFFICE = '0000000b-0000-4000-8000-000000000001';
const VEHICLE = '0000000b-0000-4000-8000-000000000002';
const TECH = '0000000a-0000-4000-8000-000000000002';
const UNIT = '0000000c-0000-4000-8000-000000000002';

let failures = 0;
const check = (ok, label, extra = '') => {
  console.log(`${ok ? 'ok    ' : 'FAIL  '} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures++;
};

async function login(email) {
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: 'password123' });
  if (error) throw error;
  return client;
}

const manager = await login('manager@example.com');
const tech = await login('tech@example.com');

// Management sets up a draft job: dismantle Plantech unit at Store B into company storage.
const job = randomUUID();
const acu = randomUUID();
const setup = [
  await manager.from('assignments').insert({ id: job, store_location_id: STORE_B, status: 'draft', notes: 'smoke test', service_engineer_id: TECH }),
  await manager.from('assignment_chair_units').insert({
    id: acu, assignment_id: job, chair_unit_id: UNIT, work: 'dismantle', handling: 'company_storage',
    origin_location_id: STORE_B, destination_location_id: OFFICE,
  }),
];
check(setup.every((r) => !r.error), 'management creates a draft job', setup.find((r) => r.error)?.error?.message);

// Creator and assignment history (admin creates, engineer is assignee).
let h0 = await tech.from('assignment_engineer_changes').select('from_engineer_id, to_engineer_id, changed_by').eq('assignment_id', job);
check(h0.data?.length === 1 && h0.data[0].to_engineer_id === TECH && h0.data[0].from_engineer_id === null && h0.data[0].changed_by !== TECH,
  'engineer history: admin assigned the engineer (readable on the phone)', JSON.stringify(h0.data));
h0 = await tech.from('assignments').select('created_by').eq('id', job).single();
check(h0.data?.created_by && h0.data.created_by !== TECH, 'the admin is recorded as creator', JSON.stringify(h0.data));

// The engineer edits the admin's draft plan before starting it.
h0 = await tech.from('assignments').update({ notes: 'smoke test (engineer note)' }).eq('id', job).select('notes');
check(!h0.error && h0.data?.[0]?.notes === 'smoke test (engineer note)', 'engineer edits the plan of an admin-made draft', h0.error?.message);
h0 = await tech.from('assignments').update({ service_engineer_id: null }).eq('id', job).select('id');
check(h0.error?.code === '42501', 'engineer cannot reassign the job', h0.error?.code);

// Technician: Start job (PATCH).
let r = await tech.from('assignments').update({ status: 'in_progress' }).eq('id', job).select('started_by');
check(!r.error && r.data?.[0]?.started_by === TECH, 'technician starts the job', r.error?.message);

// Component checks (PUT = upsert, nulls stripped like the app does).
const { data: components } = await tech.from('component_catalog').select('id').order('sort_order');
r = await tech.from('component_checks').upsert(components.map((c, i) => ({
  id: randomUUID(), assignment_chair_unit_id: acu, component_id: c.id, phase: 'after_dismantling',
  condition: i === 8 ? 'damaged' : 'present', checked_by: TECH, checked_at: new Date().toISOString(),
})));
check(!r.error, 'technician upserts 15 component checks', r.error?.message);

r = await tech.from('assignment_chair_units').update({ dismantled_at: new Date().toISOString() }).eq('id', acu);
check(!r.error, 'technician marks unit dismantled', r.error?.message);

// Evidence files.
const handover = randomUUID();
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
r = await tech.storage.from('photos').upload(`${job}/${randomUUID()}.jpg`, jpeg, { contentType: 'image/jpeg' });
check(!r.error, 'technician uploads a photo to the private bucket', r.error?.message);
const anon = createClient(url, key, { auth: { persistSession: false } });

// Handover: Store B staff -> technician (vehicle), then lines. No receiver name,
// signatures or stamp any more; supporting documents are uploaded instead.
r = await tech.from('handovers').upsert({
  id: handover, assignment_id: job, from_location_id: STORE_B, to_location_id: VEHICLE,
  handed_over_at: new Date().toISOString(), giver_name: 'Store B Manager', giver_party: 'titan_eye',
  receiver_party: 'company', receiver_profile_id: TECH,
});
check(!r.error, 'technician records a handover without receiver name or signatures', r.error?.message);
r = await tech.from('handover_lines').upsert({ id: randomUUID(), handover_id: handover, line_type: 'chair_unit', chair_unit_id: UNIT, condition: 'present' });
check(!r.error, 'technician records a handover line', r.error?.message);
const hdoc = randomUUID();
const hdocPath = `${job}/handovers/${handover}/${hdoc}.jpg`;
r = await tech.storage.from('documents').upload(hdocPath, jpeg, { contentType: 'image/jpeg' });
check(!r.error, 'technician uploads a handover document to the private bucket', r.error?.message);
r = await tech.from('handover_documents').upsert({ id: hdoc, assignment_id: job, handover_id: handover, storage_path: hdocPath, content_type: 'image/jpeg', file_name: 'delivery-note.jpg' });
check(!r.error, 'technician links the document to the handover', r.error?.message);
r = await tech.from('handover_documents').upsert({ id: randomUUID(), assignment_id: job, handover_id: handover, storage_path: `${randomUUID()}/x.jpg`, content_type: 'image/jpeg' });
check(!!r.error, 'a handover document must be stored under its own job', r.error?.code);
r = await anon.storage.from('documents').download(hdocPath);
check(!!r.error, 'anonymous user cannot download the handover document');
r = await manager.from('handover_documents').select('uploaded_by').eq('id', hdoc).single();
check(r.data?.uploaded_by === TECH, 'admin sees who uploaded the handover document', JSON.stringify(r.data));

r = await tech.from('current_custody').select('location_name, custodian_name').eq('asset_ref', 'TEP-CU-0002').single();
check(r.data?.location_name === 'Company Vehicle' && r.data?.custodian_name === 'Sample Technician',
  'custody view: unit is now in the company vehicle with the technician', JSON.stringify(r.data));

// A Chair Unit already handed over in this job cannot be taken out of the plan.
r = await tech.from('assignment_chair_units').update({ deleted_at: new Date().toISOString() }).eq('id', acu);
check(r.error?.code === '23514', 'a handed-over Chair Unit cannot be removed from the plan', r.error?.code);
r = await tech.from('assignment_chair_units').update({ chair_unit_id: OFFICE }).eq('id', acu);
check(r.error?.code === '42501', 'engineer cannot swap the Chair Unit of a plan row', r.error?.code);

// Complete, then locked.
r = await tech.from('assignments').update({ status: 'completed' }).eq('id', job).select('completed_by');
check(!r.error && r.data?.[0]?.completed_by === TECH, 'technician completes the job', r.error?.message);
r = await tech.from('component_checks').upsert({ id: randomUUID(), assignment_chair_unit_id: acu, component_id: components[0].id, phase: 'after_dismantling', condition: 'missing' });
check(r.error?.code === '42501', 'after completion a new write is refused with 42501 (uploader keeps it in upload_errors)', r.error?.code);

// Technician creates their own job on the phone (review R4-R6): the same
// rows, in the same order, as the uploader sends them (upserts).
const own = { job: randomUUID(), unit: randomUUID(), equipment: randomUUID(), equipment2: randomUUID(), item: '', item2: '' };
const STORE_A = '0000000b-0000-4000-8000-000000000003';
const MUNIRKA = (await tech.from('locations').select('id').eq('name', 'Munirka Godown').single()).data?.id;
check(!!MUNIRKA, 'Munirka Godown is a location the phone can pick');
const autoref = (await tech.from('equipment_catalog').select('id').eq('code', 'autorefractometer').single()).data.id;
const stop = { s1: randomUUID(), s2: randomUUID(), s3: randomUUID(), s4: randomUUID(), site: randomUUID() };
const steps = [
  // A place found by pin/search, then the route (before the rows that use it).
  ['locations', { id: stop.site, type: 'other', name: 'Smoke pinned site', address: 'Test, New Delhi', latitude: 28.55, longitude: 77.2, coords_source: 'pin', created_by: TECH }],
  ['chair_units', { id: own.unit, titan_ref_id: `SMOKE-${own.unit.slice(0, 8)}`, unit_type: 'optical', brand: 'apasamy', owner: 'Titan Eye+', registered_location_id: STORE_B }],
  ['equipment', { id: own.equipment, catalog_id: autoref, registered_location_id: STORE_B }],
  ['equipment', { id: own.equipment2, catalog_id: autoref, registered_location_id: STORE_B }],
  ['assignments', { id: own.job, store_location_id: STORE_B, status: 'in_progress', service_types: '{dismantling,transportation,installation}', created_by: TECH, service_engineer_id: TECH, started_by: TECH, started_at: new Date().toISOString() }],
  ['assignment_stops', { id: stop.s1, assignment_id: own.job, seq: 1, stop_type: 'pickup', location_id: STORE_B, coords_source: null }],
  ['assignment_stops', { id: stop.s2, assignment_id: own.job, seq: 2, stop_type: 'drop', location_id: STORE_A, leg_distance_m: 12000, leg_duration_s: 1500 }],
  ['assignment_stops', { id: stop.s3, assignment_id: own.job, seq: 3, stop_type: 'drop', location_id: MUNIRKA }],
  ['assignment_stops', { id: stop.s4, assignment_id: own.job, seq: 4, stop_type: 'drop', location_id: stop.site, latitude: 28.55, longitude: 77.2, coords_source: 'pin' }],
  ['assignment_chair_units', { id: randomUUID(), assignment_id: own.job, chair_unit_id: own.unit, work: 'both', origin_location_id: STORE_B, destination_location_id: STORE_A, pickup_stop_id: stop.s1, drop_stop_id: stop.s2 }],
  ['assignment_items', { id: own.item = randomUUID(), assignment_id: own.job, equipment_id: own.equipment, handling: 'transport', origin_location_id: STORE_B, destination_location_id: STORE_A, pickup_stop_id: stop.s1, drop_stop_id: stop.s2 }],
  // Another drop: Store B -> Munirka Godown (storage).
  ['assignment_items', { id: own.item2 = randomUUID(), assignment_id: own.job, equipment_id: own.equipment2, handling: 'company_storage', origin_location_id: STORE_B, destination_location_id: MUNIRKA, pickup_stop_id: stop.s1, drop_stop_id: stop.s3 }],
];
for (const [table, row] of steps) {
  r = await tech.from(table).upsert(row);
  check(!r.error, `technician's own job: upload ${table}`, r.error?.message);
}
r = await tech.from('assignment_stops').select('seq').eq('assignment_id', own.job).is('deleted_at', null).order('seq');
check(r.data?.map((x) => x.seq).join() === '1,2,3,4', 'phone route: four stops uploaded in order', JSON.stringify(r.data));
// Plan edit after start, uploaded the way the phone does (one apply_changes call per local transaction):
// swap stops 2 and 3 in one go (only valid as a whole).
r = await tech.rpc('apply_changes', { p_ops: [
  { op: 'PATCH', type: 'assignment_stops', id: stop.s2, data: { seq: 3 } },
  { op: 'PATCH', type: 'assignment_stops', id: stop.s3, data: { seq: 2 } },
] });
check(!r.error, 'engineer reorders stops of a job in progress (apply_changes batch)', r.error?.message);
r = await tech.from('assignment_stops').select('id').eq('assignment_id', own.job).is('deleted_at', null).order('seq');
check(r.data?.map((x) => x.id).join() === [stop.s1, stop.s3, stop.s2, stop.s4].join(), 'stops saved in the new order', JSON.stringify(r.data));
r = await tech.rpc('apply_changes', { p_ops: [{ op: 'PATCH', type: 'assignment_stops', id: stop.s2, data: { seq: 3 } }, { op: 'PATCH', type: 'assignment_stops', id: stop.s3, data: { seq: 3 } }] });
check(!!r.error, 'a batch that leaves two stops with one number is refused as a whole', r.error?.code);
r = await tech.rpc('apply_changes', { p_ops: [{ op: 'PATCH', type: 'equipment_catalog', id: autoref, data: { name: 'Hacked' } }] });
check(r.error?.code === '42501', 'apply_changes refuses tables outside the plan/work list', r.error?.code);
r = await tech.from('locations').insert({ type: 'titan_store', name: 'Fake store', created_by: TECH });
check(r.error?.code === '42501', 'engineer cannot add a Titan Eye+ store', r.error?.code);
r = await tech.from('current_custody').select('location_id').eq('asset_id', own.equipment2).single();
check(r.data?.location_id === STORE_B, 'planned drop at Munirka has not moved custody', JSON.stringify(r.data));
r = await tech.from('assignments').select('service_types').eq('id', own.job).single();
check(JSON.stringify(r.data?.service_types) === '["dismantling","transportation","installation"]', 'Service Categories saved in order', JSON.stringify(r.data));
r = await tech.from('assignment_technicians').select('profile_id').eq('assignment_id', own.job).is('deleted_at', null);
check(r.data?.some((t) => t.profile_id === TECH), 'the server put the engineer on their own job team', JSON.stringify(r.data));
r = await tech.from('assignment_items').update({ dismantled_at: new Date().toISOString() }).eq('id', own.item).select('id');
check(!r.error && r.data?.length === 1, 'technician marks an Optical Item dismantled', r.error?.message);
r = await tech.from('assignments').update({ status: 'completed' }).eq('id', own.job).select('id');
check(!r.error && r.data?.length === 1, "technician can complete the job they created", r.error?.message);

// Receiving slip after completion (signed copies often come back later):
// slip number, PDF original, share confirmation, two signed pages.
r = await tech.from('assignment_items').update({ slip_no: 1 }).eq('id', own.item).select('id');
check(!r.error && r.data?.length === 1, 'after completion the slip number can still be saved', r.error?.message);
r = await tech.from('assignment_items').update({ condition: 'damaged' }).eq('id', own.item);
check(r.error?.code === '42501', 'after completion the checklist itself stays locked', r.error?.code);
const doc = randomUUID();
const pdfPath = `${own.job}/${doc}/pickup-slip.pdf`;
r = await tech.storage.from('documents').upload(pdfPath, Buffer.from('%PDF-1.4\n% smoke test\n'), { contentType: 'application/pdf', upsert: false });
check(!r.error, 'technician uploads the generated slip PDF', r.error?.message);
r = await tech.from('service_documents').upsert({ id: doc, assignment_id: own.job, kind: 'pickup', location_id: STORE_B, pdf_path: pdfPath, status: 'generated', notes: 'Handed to store manager' });
check(!r.error, 'technician records the generated slip', r.error?.message);
r = await tech.from('service_documents').update({ notes: 'changed later' }).eq('id', doc);
check(!!r.error, 'slip notes cannot change after the PDF is made', r.error?.code);
r = await tech.storage.from('documents').upload(pdfPath, Buffer.from('%PDF-1.4\n% other\n'), { contentType: 'application/pdf', upsert: true });
check(!!r.error, 'the original PDF cannot be overwritten');
r = await tech.from('service_documents').update({ status: 'shared' }).eq('id', doc).select('status, shared_at');
check(!r.error && r.data?.[0]?.shared_at, 'technician confirms they shared it', r.error?.message);
for (const page of [1, 2]) {
  const p = `${own.job}/${doc}/signed-${randomUUID()}.jpg`;
  r = await tech.storage.from('documents').upload(p, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { contentType: 'image/jpeg' });
  check(!r.error, `technician uploads signed page ${page}`, r.error?.message);
  r = await tech.from('signed_copies').upsert({ id: randomUUID(), document_id: doc, storage_path: p, content_type: 'image/jpeg', page_no: page });
  check(!r.error, `technician records signed page ${page}`, r.error?.message);
}
r = await tech.from('service_documents').select('status, pdf_path').eq('id', doc).single();
check(r.data?.status === 'signed_copy_uploaded' && r.data?.pdf_path === pdfPath, 'slip shows the signed copy; original kept separately', JSON.stringify(r.data));
r = await tech.from('service_documents').update({ status: 'verified' }).eq('id', doc);
check(r.error?.code === '42501', 'technician cannot verify the slip', r.error?.code);
r = await manager.from('service_documents').update({ status: 'verified' }).eq('id', doc).select('verified_by');
check(!r.error && r.data?.[0]?.verified_by, 'manager verifies the slip', r.error?.message);
r = await anon.storage.from('documents').download(pdfPath);
check(!!r.error, 'anonymous user cannot download the slip');

// Clean up: soft-delete the test jobs and test registrations so they do not show anywhere.
const gone = { deleted_at: new Date().toISOString() };
r = await manager.from('assignments').update(gone).in('id', [job, own.job]);
await manager.from('locations').update(gone).eq('id', stop.site);
check(!r.error, 'test jobs soft-deleted', r.error?.message);
await manager.from('chair_units').update(gone).eq('id', own.unit);
await manager.from('equipment').update(gone).eq('id', own.equipment);
await manager.from('handover_documents').update(gone).eq('id', hdoc);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll technician write-path checks passed');
process.exit(failures ? 1 : 0);
