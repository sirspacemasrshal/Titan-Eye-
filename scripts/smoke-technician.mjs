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
  await manager.from('assignments').insert({ id: job, store_location_id: STORE_B, status: 'draft', notes: 'smoke test' }),
  await manager.from('assignment_technicians').insert({ assignment_id: job, profile_id: TECH }),
  await manager.from('assignment_chair_units').insert({
    id: acu, assignment_id: job, chair_unit_id: UNIT, work: 'dismantle', handling: 'company_storage',
    origin_location_id: STORE_B, destination_location_id: OFFICE,
  }),
];
check(setup.every((r) => !r.error), 'management creates a draft job', setup.find((r) => r.error)?.error?.message);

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
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1 L9 9" stroke="#000"/></svg>';
r = await tech.storage.from('signatures').upload(`${handover}/giver.svg`, new Blob([svg], { type: 'image/svg+xml' }), { contentType: 'image/svg+xml' });
check(!r.error, 'technician uploads an SVG signature', r.error?.message);

const anon = createClient(url, key, { auth: { persistSession: false } });
r = await anon.storage.from('signatures').download(`${handover}/giver.svg`);
check(!!r.error, 'anonymous user cannot download the signature');

// Handover: Store B staff -> technician (vehicle), then lines.
r = await tech.from('handovers').upsert({
  id: handover, assignment_id: job, from_location_id: STORE_B, to_location_id: VEHICLE,
  handed_over_at: new Date().toISOString(), giver_name: 'Store B Manager', giver_party: 'titan_eye',
  giver_signature_path: `${handover}/giver.svg`, receiver_name: 'Sample Technician', receiver_party: 'company',
  receiver_profile_id: TECH, receiver_signature_path: `${handover}/receiver.svg`,
});
check(!r.error, 'technician records a handover', r.error?.message);
r = await tech.from('handover_lines').upsert({ id: randomUUID(), handover_id: handover, line_type: 'chair_unit', chair_unit_id: UNIT, condition: 'present' });
check(!r.error, 'technician records a handover line', r.error?.message);

r = await tech.from('current_custody').select('location_name, custodian_name').eq('asset_ref', 'TEP-CU-0002').single();
check(r.data?.location_name === 'Company Vehicle' && r.data?.custodian_name === 'Sample Technician',
  'custody view: unit is now in the company vehicle with the technician', JSON.stringify(r.data));

// Management-only field is refused.
r = await tech.from('assignment_chair_units').update({ destination_location_id: STORE_B }).eq('id', acu);
check(r.error?.code === '42501', 'technician cannot change the destination', r.error?.code);

// Complete, then locked.
r = await tech.from('assignments').update({ status: 'completed' }).eq('id', job).select('completed_by');
check(!r.error && r.data?.[0]?.completed_by === TECH, 'technician completes the job', r.error?.message);
r = await tech.from('component_checks').upsert({ id: randomUUID(), assignment_chair_unit_id: acu, component_id: components[0].id, phase: 'after_dismantling', condition: 'missing' });
check(r.error?.code === '42501', 'after completion a new write is refused with 42501 (uploader keeps it in upload_errors)', r.error?.code);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll technician write-path checks passed');
process.exit(failures ? 1 : 0);
