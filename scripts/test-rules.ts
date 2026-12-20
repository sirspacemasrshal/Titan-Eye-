// Tests the on-device rules (src/db/rules.ts) on a plain SQLite database laid
// out like PowerSync's local-only storage: ps_data_local__<table>(id, data JSON).
//
//   npm run test:rules
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { routeProblem } from '../src/db/route';
import { allTriggers } from '../src/db/rules';
import { AppSchema } from '../src/db/schema';

const db = new DatabaseSync(':memory:');
for (const table of AppSchema.tables) {
  db.exec(`CREATE TABLE ps_data_local__${table.name} (id TEXT PRIMARY KEY NOT NULL, data TEXT)`);
}
for (const sql of allTriggers()) db.exec(sql);

type Obj = Record<string, unknown>;
const T = (t: string) => `ps_data_local__${t}`;
const put = (t: string, id: string, data: Obj) =>
  db.prepare(`INSERT INTO ${T(t)} (id, data) VALUES (?, ?)`).run(id, JSON.stringify(data));
/** Like the view's UPDATE: rewrites the given columns (null clears). */
const patch = (t: string, id: string, data: Obj) => {
  for (const [k, v] of Object.entries(data)) {
    db.prepare(`UPDATE ${T(t)} SET data = json_set(data, ?, json(?)) WHERE id = ?`).run(`$.${k}`, JSON.stringify(v), id);
  }
};
const get = (t: string, id: string): Obj => JSON.parse((db.prepare(`SELECT data FROM ${T(t)} WHERE id = ?`).get(id) as { data: string }).data);
const all = (t: string, where = '1'): Obj[] =>
  (db.prepare(`SELECT data FROM ${T(t)} WHERE ${where}`).all() as { data: string }[]).map((r) => JSON.parse(r.data));
const session = (user: string | null, role: string | null, importing = 0) => {
  db.exec(`DELETE FROM ${T('app_session')}`);
  put('app_session', 'current', { user_id: user, role, importing });
};
const rejects = (fn: () => void, message: string) => assert.throws(fn, (e: Error) => e.message.includes(message), message);
const sleep = (ms: number) => { const end = Date.now() + ms; while (Date.now() < end) { /* wait */ } };

let passed = 0;
function test(name: string, fn: () => void) {
  db.exec('SAVEPOINT t');
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } finally {
    db.exec('ROLLBACK TO t; RELEASE t');
  }
}

const TECH = 'tech-1', ADMIN = 'admin-1', OTHER = 'tech-2';
function base() {
  session(TECH, 'service_engineer');
  put('locations', 'store', { type: 'titan_store', name: 'Titan Eye+ Store' });
  put('locations', 'store2', { type: 'titan_store', name: 'Titan Eye+ Other' });
  put('locations', 'home', { type: 'other', name: 'Somewhere' });
  put('equipment_catalog', 'cat-lab', { category: 'lab_fitting', name: 'Lab' });
  put('equipment_catalog', 'cat-opt', { category: 'optical_item', name: 'Optical' });
  put('equipment', 'eq-lab', { catalog_id: 'cat-lab' });
  put('equipment', 'eq-opt', { catalog_id: 'cat-opt' });
}
const job = (id = 'job', extra: Obj = {}) =>
  put('assignments', id, { store_location_id: 'store', status: 'draft', service_engineer_id: TECH, service_types: '{dismantling,installation}', ...extra });

console.log('Rules');

test('stamps created_at and updated_at, and a new updated_at on each change', () => {
  base();
  job();
  const a = get('assignments', 'job');
  assert.ok(a.created_at && a.updated_at);
  sleep(5);
  patch('assignments', 'job', { notes: 'x' });
  assert.ok((get('assignments', 'job').updated_at as string) > (a.updated_at as string));
  assert.equal(get('assignments', 'job').created_at, a.created_at);
});

test('keeps an updated_at the writer set itself', () => {
  base();
  job();
  patch('assignments', 'job', { notes: 'y', updated_at: '2020-01-01T00:00:00.000Z' });
  assert.equal(get('assignments', 'job').updated_at, '2020-01-01T00:00:00.000Z');
});

test('records creator, start and completion', () => {
  base();
  job();
  assert.equal(get('assignments', 'job').created_by, TECH);
  assert.equal(get('assignments', 'job').started_at ?? null, null);
  patch('assignments', 'job', { status: 'in_progress' });
  const started = get('assignments', 'job');
  assert.ok(started.started_at);
  assert.equal(started.started_by, TECH);
  patch('assignments', 'job', { status: 'completed' });
  const done = get('assignments', 'job');
  assert.equal(done.started_at, started.started_at);
  assert.ok(done.completed_at);
  assert.equal(done.completed_by, TECH);
});

test('adds the engineer to the team and records engineer changes', () => {
  base();
  job();
  assert.equal(all('assignment_technicians').length, 1);
  assert.deepEqual(all('assignment_engineer_changes').map((c) => [c.from_engineer_id, c.to_engineer_id, c.changed_by]), [[null, TECH, TECH]]);
  session(ADMIN, 'admin');
  patch('assignments', 'job', { service_engineer_id: OTHER });
  patch('assignments', 'job', { notes: 'no engineer change' });
  const changes = all('assignment_engineer_changes', `1 ORDER BY json_extract(data, '$.changed_at')`);
  assert.equal(changes.length, 2);
  assert.deepEqual([changes[1].from_engineer_id, changes[1].to_engineer_id, changes[1].changed_by], [TECH, OTHER, ADMIN]);
  assert.equal(all('assignment_technicians').length, 2);
  const ids = db.prepare(`SELECT id FROM ${T('assignment_engineer_changes')}`).all() as { id: string }[];
  for (const { id } of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('the job needs an assigned store, which may be any saved place', () => {
  base();
  put('assignments', 'ok', { store_location_id: 'home', status: 'draft' });
  rejects(() => put('assignments', 'bad', { store_location_id: null, status: 'draft' }), 'assigned store');
  rejects(() => put('assignments', 'bad', { store_location_id: 'nowhere', status: 'draft' }), 'assigned store');
});

test('the store is fixed after start, except for the admin', () => {
  base();
  job();
  patch('assignments', 'job', { store_location_id: 'store2' }); // draft: allowed
  patch('assignments', 'job', { status: 'in_progress' });
  rejects(() => patch('assignments', 'job', { store_location_id: 'store' }), 'cannot change after the job has started');
  session(ADMIN, 'admin');
  patch('assignments', 'job', { store_location_id: 'store' });
  assert.equal(get('assignments', 'job').store_location_id, 'store');
  session('admin-tech', 'admin_engineer'); // the Admin/Technician has the same power
  patch('assignments', 'job', { store_location_id: 'store2' });
  assert.equal(get('assignments', 'job').store_location_id, 'store2');
});

test('a technician can only start or complete a job', () => {
  base();
  job();
  rejects(() => patch('assignments', 'job', { status: 'completed' }), 'only start or complete');
  patch('assignments', 'job', { status: 'in_progress' });
  rejects(() => patch('assignments', 'job', { status: 'draft' }), 'only start or complete');
  session(ADMIN, 'admin');
  patch('assignments', 'job', { status: 'draft' });
  assert.equal(get('assignments', 'job').completed_at ?? null, null);
});

test('operation times follow the order of the services', () => {
  base();
  job('job', { status: 'in_progress' });
  put('assignment_chair_units', 'u1', { assignment_id: 'job', work: 'both' });
  rejects(() => patch('assignment_chair_units', 'u1', { installed_at: '2026-12-20T10:00:00.000Z' }), 'dismantling before installation');
  patch('assignment_chair_units', 'u1', { dismantled_at: '2026-12-20T10:00:00.000Z' });
  rejects(() => patch('assignment_chair_units', 'u1', { installed_at: '2026-12-20T09:00:00.000Z' }), 'dismantling before installation');
  patch('assignment_chair_units', 'u1', { installed_at: '2026-12-20T11:00:00.000Z' });

  job('rev', { status: 'in_progress', service_types: '{installation,dismantling}' });
  put('assignment_chair_units', 'u2', { assignment_id: 'rev', work: 'both' });
  rejects(() => patch('assignment_chair_units', 'u2', { dismantled_at: '2026-12-20T10:00:00.000Z' }), 'installation before dismantling');
  patch('assignment_chair_units', 'u2', { installed_at: '2026-12-20T10:00:00.000Z' });
  patch('assignment_chair_units', 'u2', { dismantled_at: '2026-12-20T11:00:00.000Z' });
});

test('Lab Fittings are never dismantled or installed', () => {
  base();
  job('job', { status: 'in_progress' });
  rejects(() => put('assignment_items', 'i1', { assignment_id: 'job', equipment_id: 'eq-lab', handling: 'install' }), 'Lab Fittings');
  put('assignment_items', 'i1', { assignment_id: 'job', equipment_id: 'eq-lab', handling: 'transport' });
  rejects(() => patch('assignment_items', 'i1', { dismantled_at: '2026-12-20T10:00:00.000Z' }), 'Lab Fittings');
  put('assignment_items', 'i2', { assignment_id: 'job', equipment_id: 'eq-opt', handling: 'packed_at_store' });
  rejects(() => patch('assignment_items', 'i2', { dismantled_at: '2026-12-20T09:00:00.000Z', installed_at: '2026-12-20T10:00:00.000Z' }),
    'Only an item installed here or delivered elsewhere');
});

test('slip numbers are unique within a job, and only they may change after completion', () => {
  base();
  job('job', { status: 'in_progress' });
  put('assignment_chair_units', 'u1', { assignment_id: 'job', work: 'dismantle' });
  put('assignment_items', 'i1', { assignment_id: 'job', equipment_id: 'eq-opt', handling: 'transport' });
  patch('assignments', 'job', { status: 'completed' });
  patch('assignment_chair_units', 'u1', { slip_no: 1 });
  rejects(() => patch('assignment_items', 'i1', { slip_no: 1 }), 'already used in this job');
  patch('assignment_items', 'i1', { slip_no: 2 });
  rejects(() => patch('assignment_items', 'i1', { handling: 'install' }), 'only slip numbers can be added');
  job('job2', { status: 'in_progress' });
  put('assignment_items', 'i9', { assignment_id: 'job2', equipment_id: 'eq-opt', handling: 'transport', slip_no: 1 }); // other job: fine
});

test('a technician can plan the work rows of a draft job, and not of a cancelled one', () => {
  base();
  job('job');
  put('assignment_chair_units', 'u1', { assignment_id: 'job', work: 'dismantle' });
  put('assignment_items', 'i1', { assignment_id: 'job', equipment_id: 'eq-opt', handling: 'transport' });
  patch('assignment_items', 'i1', { handling: 'install' });
  session(ADMIN, 'admin');
  patch('assignments', 'job', { status: 'cancelled' });
  session(TECH, 'service_engineer');
  rejects(() => patch('assignment_items', 'i1', { handling: 'transport' }), 'only slip numbers can be added');
});

test('the audit log records plan changes with who made them', () => {
  base();
  job();
  patch('assignments', 'job', { notes: 'changed' });
  const log = all('audit_log', `json_extract(data, '$.row_id') = 'job'`);
  assert.deepEqual(log.map((l) => l.operation).sort(), ['INSERT', 'UPDATE']);
  assert.ok(log.every((l) => l.changed_by === TECH));
  const update = log.find((l) => l.operation === 'UPDATE')!;
  // Stored as a JSON object; the table's view reads it back as JSON text.
  assert.equal((update.new_data as Obj).notes, 'changed');
  const text = db.prepare(`SELECT json_extract(data, '$.new_data') AS v FROM ${T('audit_log')} LIMIT 1`).get() as { v: string };
  assert.equal(typeof text.v, 'string');
});

test('an import keeps its own times and history, and skips the checks', () => {
  base();
  session(TECH, 'service_engineer', 1);
  put('assignments', 'imp', {
    store_location_id: 'store', status: 'completed', service_engineer_id: OTHER,
    created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z',
  });
  patch('assignments', 'imp', { store_location_id: 'store2', status: 'in_progress', updated_at: '2026-01-03T00:00:00.000Z' });
  const a = get('assignments', 'imp');
  assert.equal(a.updated_at, '2026-01-03T00:00:00.000Z');
  assert.equal(a.started_at ?? null, null);
  assert.equal(all('assignment_engineer_changes').length, 0);
  assert.equal(all('assignment_technicians').length, 0);
  assert.equal(all('audit_log').length, 0);
});

console.log('Route');
const stop = (id: string, seq: number, stop_type: 'pickup' | 'drop' | 'both', location_id = `loc-${id}`) => ({ id, seq, stop_type, location_id });
const row = (pickup_stop_id: string | null, drop_stop_id: string | null) => ({
  id: 'r', table: 'assignment_items' as const, pickup_stop_id, drop_stop_id, origin_location_id: null, destination_location_id: null,
});
const route = [stop('a', 1, 'pickup'), stop('b', 2, 'both'), stop('c', 3, 'drop')];
test('a good route passes', () => assert.equal(routeProblem(route, [row('a', 'b'), row('b', 'c'), row(null, null)]), null));
test('no route passes', () => assert.equal(routeProblem([], []), null));
test('route problems are found', () => {
  assert.match(routeProblem([stop('a', 1, 'pickup'), stop('b', 1, 'drop')], [])!, /same number/);
  assert.match(routeProblem([stop('a', 1, 'pickup', 'x'), stop('b', 2, 'drop', 'x')], [])!, /only one stop/);
  assert.match(routeProblem([stop('a', 1, 'both'), stop('b', 2, 'drop')], [])!, /first stop must be Pickup/);
  assert.match(routeProblem([stop('a', 1, 'pickup'), stop('b', 2, 'both')], [])!, /last Drop/);
  assert.match(routeProblem(route, [row('c', null)])!, /picked up at a Drop stop/);
  assert.match(routeProblem(route, [row(null, 'a')])!, /delivered at a Pickup stop/);
  assert.match(routeProblem(route, [row('b', 'b')])!, /earlier stop/);
  assert.match(routeProblem(route, [row('zz', null)])!, /not a stop of this Service Job/);
});

console.log(`${passed} passed`);
