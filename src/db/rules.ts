// The rules the old server enforced, now inside the device's database as
// SQLite triggers, so every write path gets them (there is no server to check).
//
// PowerSync keeps each local-only table as JSON rows in `ps_data_local__<name>`
// (columns id, data) behind a view with the table's name. The triggers sit on
// those storage tables and read/write the JSON with json_extract / json_set.
//
// - Change times: created_at / updated_at are stamped on every local change
//   (export/import uses updated_at: the newer change wins).
// - Start / completion: started_at/by and completed_at/by follow the status.
// - The responsible engineer is on the team, and every change of engineer is
//   recorded in assignment_engineer_changes.
// - Audit log of plan changes (jobs, chair units, items, stops).
// - Checks: the job has an assigned store (any saved place), which cannot change after
//   start (except by the Admin or Admin/Technician); a technician can only start or complete a
//   job; operation times in the order of the job's services; Lab Fittings are
//   never dismantled or installed; after completion an engineer may only add
//   slip numbers; slip numbers are unique within a job.
//
// While an import is applied (app_session.importing = 1) none of this runs:
// imported rows keep their own times, history and checks from the device that
// made them.
import type { AbstractPowerSyncDatabase } from '@powersync/common';

const T = (table: string) => `ps_data_local__${table}`;
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
const SESSION = (field: 'user_id' | 'role') =>
  `(SELECT json_extract(data, '$.${field}') FROM ${T('app_session')} WHERE id = 'current')`;
const LIVE = `coalesce((SELECT json_extract(data, '$.importing') FROM ${T('app_session')} WHERE id = 'current'), 0) = 0`;
const UUID = `(lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2)
  || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))))`;
const N = (col: string) => `json_extract(new.data, '$.${col}')`;
const O = (col: string) => `json_extract(old.data, '$.${col}')`;

/** Tables whose rows carry created_at / updated_at. */
const STAMPED = [
  'profiles', 'locations', 'assignment_stops', 'component_catalog', 'equipment_catalog', 'catalog_accessories',
  'chair_units', 'equipment', 'assignments', 'assignment_technicians', 'assignment_chair_units', 'component_checks',
  'assignment_items', 'item_accessory_checks', 'handovers', 'handover_lines', 'photos', 'service_documents',
  'signed_copies', 'handover_documents', 'assignment_engineer_changes',
];
const AUDITED = ['assignments', 'assignment_chair_units', 'assignment_items', 'assignment_stops'];
const WORK_ROWS = ['assignment_chair_units', 'assignment_items'];

function stampTriggers(table: string): string[] {
  const t = T(table);
  return [
    `CREATE TRIGGER rules_stamp_insert_${table} AFTER INSERT ON ${t}
     WHEN ${LIVE} AND (${N('created_at')} IS NULL OR ${N('updated_at')} IS NULL)
     BEGIN
       UPDATE ${t} SET data = json_set(data,
         '$.created_at', coalesce(json_extract(data, '$.created_at'), ${NOW}),
         '$.updated_at', coalesce(json_extract(data, '$.updated_at'), ${NOW}))
       WHERE id = new.id;
     END`,
    `CREATE TRIGGER rules_stamp_update_${table} AFTER UPDATE ON ${t}
     WHEN ${LIVE} AND new.data IS NOT old.data AND ${N('updated_at')} IS ${O('updated_at')}
     BEGIN
       UPDATE ${t} SET data = json_set(data, '$.updated_at', ${NOW}) WHERE id = new.id;
     END`,
  ];
}

/** A row without the columns the rules fill in themselves (not plan changes). */
const plain = (row: 'new' | 'old') =>
  `json_remove(${row}.data, '$.created_at', '$.updated_at', '$.created_by', '$.started_at', '$.started_by', '$.completed_at', '$.completed_by')`;

function auditTriggers(table: string): string[] {
  const t = T(table);
  const row = (op: string, oldData: string, newData: string) => `
     BEGIN
       INSERT INTO ${T('audit_log')} (id, data) VALUES (${UUID}, json_object(
         'table_name', '${table}', 'row_id', coalesce(new_id, old_id), 'operation', '${op}',
         'old_data', ${oldData}, 'new_data', ${newData},
         'changed_by', ${SESSION('user_id')}, 'changed_at', ${NOW}));
     END`;
  // SQLite has no `new` in DELETE / `old` in INSERT; substitute per operation.
  return [
    `CREATE TRIGGER rules_audit_insert_${table} AFTER INSERT ON ${t} WHEN ${LIVE}` +
      row('INSERT', 'NULL', 'json(new.data)').replace('coalesce(new_id, old_id)', 'new.id'),
    `CREATE TRIGGER rules_audit_update_${table} AFTER UPDATE ON ${t} WHEN ${LIVE} AND ${plain('new')} IS NOT ${plain('old')}` +
      row('UPDATE', 'json(old.data)', 'json(new.data)').replace('coalesce(new_id, old_id)', 'new.id'),
    `CREATE TRIGGER rules_audit_delete_${table} AFTER DELETE ON ${t} WHEN ${LIVE}` +
      row('DELETE', 'json(old.data)', 'NULL').replace('coalesce(new_id, old_id)', 'old.id'),
  ];
}

const assignmentTriggers = (): string[] => {
  const t = T('assignments');
  const store = `(SELECT 1 FROM ${T('locations')} WHERE id = ${N('store_location_id')})`;
  const addToTeam = `
       INSERT INTO ${T('assignment_technicians')} (id, data)
       SELECT ${UUID}, json_object('assignment_id', new.id, 'profile_id', ${N('service_engineer_id')},
                                   'created_at', ${NOW}, 'updated_at', ${NOW})
       WHERE NOT EXISTS (SELECT 1 FROM ${T('assignment_technicians')}
                         WHERE json_extract(data, '$.assignment_id') = new.id
                           AND json_extract(data, '$.profile_id') = ${N('service_engineer_id')});`;
  const recordChange = (from: string) => `
       INSERT INTO ${T('assignment_engineer_changes')} (id, data) VALUES (${UUID}, json_object(
         'assignment_id', new.id, 'from_engineer_id', ${from}, 'to_engineer_id', ${N('service_engineer_id')},
         'changed_by', ${SESSION('user_id')}, 'changed_at', ${NOW}, 'created_at', ${NOW}, 'updated_at', ${NOW}));`;
  const statusTimes = `
       UPDATE ${t} SET data = CASE
         WHEN json_extract(data, '$.status') = 'completed' THEN json_set(data,
           '$.started_at', coalesce(json_extract(data, '$.started_at'), ${NOW}),
           '$.started_by', coalesce(json_extract(data, '$.started_by'), ${SESSION('user_id')}),
           '$.completed_at', coalesce(json_extract(data, '$.completed_at'), ${NOW}),
           '$.completed_by', coalesce(json_extract(data, '$.completed_by'), ${SESSION('user_id')}))
         WHEN json_extract(data, '$.status') = 'in_progress' THEN json_set(data,
           '$.started_at', coalesce(json_extract(data, '$.started_at'), ${NOW}),
           '$.started_by', coalesce(json_extract(data, '$.started_by'), ${SESSION('user_id')}),
           '$.completed_at', NULL, '$.completed_by', NULL)
         ELSE json_set(data, '$.completed_at', NULL, '$.completed_by', NULL)
       END
       WHERE id = new.id;`;
  return [
    // Checks first (BEFORE), so a rejected write changes nothing.
    `CREATE TRIGGER rules_check_insert_assignments BEFORE INSERT ON ${t} WHEN ${LIVE}
     BEGIN
       SELECT RAISE(ABORT, 'Choose the job''s assigned store') WHERE ${store} IS NULL;
     END`,
    `CREATE TRIGGER rules_check_update_assignments BEFORE UPDATE ON ${t} WHEN ${LIVE} AND new.data IS NOT old.data
     BEGIN
       SELECT RAISE(ABORT, 'Choose the job''s assigned store')
        WHERE ${N('store_location_id')} IS NOT ${O('store_location_id')} AND ${store} IS NULL;
       SELECT RAISE(ABORT, 'The store cannot change after the job has started')
        WHERE ${N('store_location_id')} IS NOT ${O('store_location_id')} AND ${O('status')} <> 'draft'
          AND coalesce(${SESSION('role')}, '') NOT IN ('admin', 'admin_engineer');
       SELECT RAISE(ABORT, 'A technician can only start or complete a job')
        WHERE ${SESSION('role')} = 'service_engineer' AND ${N('status')} IS NOT ${O('status')}
          AND NOT ((${O('status')} = 'draft' AND ${N('status')} = 'in_progress')
                OR (${O('status')} = 'in_progress' AND ${N('status')} = 'completed'));
     END`,
    `CREATE TRIGGER rules_after_insert_assignments AFTER INSERT ON ${t} WHEN ${LIVE}
     BEGIN
       UPDATE ${t} SET data = json_set(data, '$.created_by', coalesce(json_extract(data, '$.created_by'), ${SESSION('user_id')}))
        WHERE id = new.id;
       ${statusTimes}
     END`,
    `CREATE TRIGGER rules_engineer_insert_assignments AFTER INSERT ON ${t}
     WHEN ${LIVE} AND ${N('service_engineer_id')} IS NOT NULL
     BEGIN ${addToTeam} ${recordChange('NULL')} END`,
    `CREATE TRIGGER rules_after_update_assignments AFTER UPDATE ON ${t}
     WHEN ${LIVE} AND ${N('status')} IS NOT ${O('status')}
     BEGIN ${statusTimes} END`,
    `CREATE TRIGGER rules_engineer_update_assignments AFTER UPDATE ON ${t}
     WHEN ${LIVE} AND ${N('service_engineer_id')} IS NOT ${O('service_engineer_id')}
     BEGIN ${recordChange(O('service_engineer_id'))} END`,
    `CREATE TRIGGER rules_team_update_assignments AFTER UPDATE ON ${t}
     WHEN ${LIVE} AND ${N('service_engineer_id')} IS NOT NULL AND ${N('service_engineer_id')} IS NOT ${O('service_engineer_id')}
     BEGIN ${addToTeam} END`,
  ];
};

function workRowTriggers(table: string): string[] {
  const t = T(table);
  const job = (col: string) => `(SELECT json_extract(data, '$.${col}') FROM ${T('assignments')} WHERE id = ${N('assignment_id')})`;
  const types = job('service_types');
  // Same as the server: the order of 'installation' / 'dismantling' in the job's services.
  const reversed = `(instr(${types}, 'installation') > 0 AND instr(${types}, 'dismantling') > 0
                     AND instr(${types}, 'installation') < instr(${types}, 'dismantling'))`;
  const pair = table === 'assignment_chair_units'
    ? `${N('work')} = 'both'`
    : `(${N('handling')} IN ('install', 'transport') AND instr(${types}, 'installation') > 0 AND instr(${types}, 'dismantling') > 0)`;
  const category = `(SELECT json_extract(c.data, '$.category') FROM ${T('equipment')} e
                     JOIN ${T('equipment_catalog')} c ON c.id = json_extract(e.data, '$.catalog_id')
                     WHERE e.id = ${N('equipment_id')})`;
  const itemChecks = table === 'assignment_items' ? `
       SELECT RAISE(ABORT, 'Lab Fittings are collected and delivered, never dismantled or installed')
        WHERE ${category} = 'lab_fitting'
          AND (${N('handling')} = 'install' OR ${N('dismantled_at')} IS NOT NULL OR ${N('installed_at')} IS NOT NULL);
       SELECT RAISE(ABORT, 'Only an item installed here or delivered elsewhere can be marked installed')
        WHERE ${N('installed_at')} IS NOT NULL AND ${N('handling')} NOT IN ('install', 'transport');` : '';
  const otherTable = table === 'assignment_items' ? 'assignment_chair_units' : 'assignment_items';
  const checks = `
       SELECT RAISE(ABORT, 'Record installation before dismantling')
        WHERE ${reversed} AND (${N('dismantled_at')} < ${N('installed_at')}
              OR (${pair} AND ${N('dismantled_at')} IS NOT NULL AND ${N('installed_at')} IS NULL));
       SELECT RAISE(ABORT, 'Record dismantling before installation')
        WHERE NOT ${reversed} AND (${N('installed_at')} < ${N('dismantled_at')}
              OR (${pair} AND ${N('installed_at')} IS NOT NULL AND ${N('dismantled_at')} IS NULL));
       SELECT RAISE(ABORT, 'This slip number is already used in this job')
        WHERE ${N('slip_no')} IS NOT NULL AND ${N('deleted_at')} IS NULL AND (
          EXISTS (SELECT 1 FROM ${t} x WHERE x.id <> new.id AND json_extract(x.data, '$.assignment_id') = ${N('assignment_id')}
                    AND json_extract(x.data, '$.slip_no') = ${N('slip_no')} AND json_extract(x.data, '$.deleted_at') IS NULL)
          OR EXISTS (SELECT 1 FROM ${T(otherTable)} x WHERE json_extract(x.data, '$.assignment_id') = ${N('assignment_id')}
                    AND json_extract(x.data, '$.slip_no') = ${N('slip_no')} AND json_extract(x.data, '$.deleted_at') IS NULL));
       ${itemChecks}`;
  return [
    `CREATE TRIGGER rules_check_insert_${table} BEFORE INSERT ON ${t} WHEN ${LIVE}
     BEGIN ${checks} END`,
    `CREATE TRIGGER rules_check_update_${table} BEFORE UPDATE ON ${t} WHEN ${LIVE} AND new.data IS NOT old.data
     BEGIN
       SELECT RAISE(ABORT, 'This job is no longer in progress; only slip numbers can be added')
        WHERE coalesce(${SESSION('role')}, '') NOT IN ('admin', 'admin_engineer') AND ${job('status')} NOT IN ('draft', 'in_progress')
          AND json_remove(new.data, '$.slip_no', '$.updated_at') IS NOT json_remove(old.data, '$.slip_no', '$.updated_at');
       ${checks}
     END`,
  ];
}

/** All rule triggers (exported for scripts/test-rules.ts). */
export function allTriggers(): string[] {
  return [
    ...STAMPED.flatMap(stampTriggers),
    ...AUDITED.flatMap(auditTriggers),
    ...assignmentTriggers(),
    ...WORK_ROWS.flatMap(workRowTriggers),
  ];
}

/** Names of the triggers, from their CREATE statements. */
const triggerName = (sql: string) => /CREATE TRIGGER (\w+)/.exec(sql)![1];

/**
 * Installs the rules (fresh each start, so changes here always apply) and
 * records who uses this device for the "changed by" columns.
 */
export async function installRules(
  db: AbstractPowerSyncDatabase,
  user: { id: string; role: string } | undefined,
): Promise<void> {
  const statements = allTriggers();
  await db.writeTransaction(async (tx) => {
    const old = await tx.getAll<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'rules\\_%' ESCAPE '\\'`);
    for (const { name } of old) await tx.execute(`DROP TRIGGER IF EXISTS ${name}`);
    for (const sql of statements) await tx.execute(sql);
    await tx.execute(`DELETE FROM app_session WHERE id = 'current'`);
    await tx.execute(`INSERT INTO app_session (id, user_id, role, importing) VALUES ('current', ?, ?, 0)`,
      [user?.id ?? null, user?.role ?? null]);
  });
  if (__DEV__) console.log(`[rules] ${statements.length} triggers installed: ${statements.slice(0, 2).map(triggerName).join(', ')}, …`);
}

/** Runs `apply` with the rules paused (import: rows keep the other device's times and history). */
export async function withRulesPaused<R>(
  db: AbstractPowerSyncDatabase,
  apply: (tx: Parameters<Parameters<AbstractPowerSyncDatabase['writeTransaction']>[0]>[0]) => Promise<R>,
): Promise<R> {
  return db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE app_session SET importing = 1 WHERE id = 'current'`);
    try {
      return await apply(tx);
    } finally {
      await tx.execute(`UPDATE app_session SET importing = 0 WHERE id = 'current'`);
    }
  });
}
