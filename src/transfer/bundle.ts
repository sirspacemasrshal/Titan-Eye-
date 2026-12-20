// Job export files: which rows belong to a Service Job, how a set of jobs is
// packed into one file, and how a received file is merged in.
//
// Rows are copied as PowerSync stores them (ps_data_local__<table>: id + JSON
// data), so they arrive exactly as they left. Merging is by id: a row the
// device does not have is added; a row it has is replaced only when the file's
// copy is newer (updated_at). Importing the same file twice changes nothing,
// and files can go both ways (technician -> admin -> technician).
//
// Everything here takes a plain SQL handle, so it runs the same on the phone,
// in the browser and in the tests (scripts/test-transfer.ts).

export interface Sql {
  getAll<T>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<unknown>;
}

type Link = { table: string; parents: [field: string, parentTable: string][] };

/** Tables that belong to a Service Job, parents before children. */
export const JOB_TABLES: Link[] = [
  { table: 'assignments', parents: [] },
  ...[
    'assignment_technicians', 'assignment_chair_units', 'assignment_items', 'assignment_stops', 'handovers',
    'service_documents', 'handover_documents', 'assignment_engineer_changes',
  ].map((table): Link => ({ table, parents: [['assignment_id', 'assignments']] })),
  { table: 'component_checks', parents: [['assignment_chair_unit_id', 'assignment_chair_units']] },
  { table: 'item_accessory_checks', parents: [['assignment_item_id', 'assignment_items']] },
  { table: 'handover_lines', parents: [['handover_id', 'handovers']] },
  {
    table: 'photos',
    parents: [['component_check_id', 'component_checks'], ['assignment_item_id', 'assignment_items'], ['handover_id', 'handovers']],
  },
  { table: 'signed_copies', parents: [['document_id', 'service_documents']] },
];

/** Shared records the jobs point at; merged the same way (newer wins). */
const SHARED_TABLES = ['locations', 'chair_units', 'equipment'];
/** Plan-change history of the exported rows; only ever added. */
const HISTORY_TABLE = 'audit_log';
/** Every table an export file may carry, in the order they are written. */
export const EXPORT_TABLES = [...SHARED_TABLES, ...JOB_TABLES.map((l) => l.table), HISTORY_TABLE];

const LOCATION_FIELDS = [
  'store_location_id', 'origin_location_id', 'destination_location_id', 'location_id', 'from_location_id',
  'to_location_id', 'registered_location_id',
];
/** Columns holding the storage path of an evidence file. */
export const FILE_FIELDS = [
  'storage_path', 'pdf_path', 'giver_signature_path', 'giver_stamp_path', 'receiver_signature_path', 'receiver_stamp_path',
];

export const FORMAT = 'titan-eye-jobs';
export const VERSION = 1;

/** [id, data JSON] exactly as stored. */
export type RawRow = [id: string, data: string];

export type Bundle = {
  format: typeof FORMAT;
  version: typeof VERSION;
  exported_at: string;
  from: { profile_id: string | null; name: string | null; app: string };
  jobs: string[];
  tables: Record<string, RawRow[]>;
  /** storage path -> file contents (base64). */
  files: Record<string, string>;
};

const raw = (table: string) => `ps_data_local__${table}`;
type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

// ---------------------------------------------------------------------------
// Which job each row belongs to

type Slim = { id: string; u: string | null; parents: (string | null)[] };

/** Row id -> job id for each job table, plus each job's fingerprint. */
type JobIndex = { byTable: Map<string, Map<string, string>>; fingerprints: Map<string, string> };

function indexRows(source: (link: Link) => Slim[]): JobIndex {
  const owner = new Map<string, string>();
  const byTable = new Map<string, Map<string, string>>();
  const parts = new Map<string, string[]>();
  for (const link of JOB_TABLES) {
    const rows = new Map<string, string>();
    for (const r of source(link)) {
      const job = link.parents.length === 0 ? r.id : r.parents.map((p) => (p ? owner.get(p) : undefined)).find(Boolean);
      if (!job) continue;
      owner.set(r.id, job);
      rows.set(r.id, job);
      const list = parts.get(job) ?? [];
      list.push(`${r.id}@${r.u ?? ''}`);
      parts.set(job, list);
    }
    byTable.set(link.table, rows);
  }
  const fingerprints = new Map<string, string>();
  for (const [job, list] of parts) fingerprints.set(job, hash(list.sort().join('|')));
  return { byTable, fingerprints };
}

/** FNV-1a, enough to notice that a job's rows changed. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${h.toString(36)}`;
}

async function indexDevice(sql: Sql): Promise<JobIndex> {
  const fetched = new Map<string, Slim[]>();
  for (const link of JOB_TABLES) {
    const cols = link.parents.map(([f], i) => `, json_extract(data, '$.${f}') AS p${i}`).join('');
    const rows = await sql.getAll<Obj>(`SELECT id, json_extract(data, '$.updated_at') AS u${cols} FROM ${raw(link.table)}`);
    fetched.set(link.table, rows.map((r) => ({
      id: r.id as string, u: str(r.u), parents: link.parents.map((_, i) => str(r[`p${i}`])),
    })));
  }
  return indexRows((link) => fetched.get(link.table) ?? []);
}

function indexBundle(tables: Record<string, RawRow[]>): JobIndex {
  return indexRows((link) => (tables[link.table] ?? []).map(([id, data]) => {
    const d = JSON.parse(data) as Obj;
    return { id, u: str(d.updated_at), parents: link.parents.map(([f]) => str(d[f])) };
  }));
}

// ---------------------------------------------------------------------------
// "Not sent yet" / "changed since" labels

export type Mark = { id: string; fingerprint: string | null; exported_at: string | null; imported_at: string | null };
export type JobSendState = { id: string; state: 'never' | 'changed' | 'sent' | 'received'; at: string | null };

/** For every job on this device: sent, received, changed since, or never sent. */
export async function sendStates(sql: Sql): Promise<Map<string, JobSendState>> {
  const index = await indexDevice(sql);
  const marks = new Map(
    (await sql.getAll<Mark>(`SELECT id, json_extract(data, '$.fingerprint') AS fingerprint,
      json_extract(data, '$.exported_at') AS exported_at, json_extract(data, '$.imported_at') AS imported_at
      FROM ${raw('job_marks')}`)).map((m) => [m.id, m]),
  );
  const out = new Map<string, JobSendState>();
  for (const [id, fp] of index.fingerprints) {
    const m = marks.get(id);
    if (!m) out.set(id, { id, state: 'never', at: null });
    else if (m.fingerprint !== fp) out.set(id, { id, state: 'changed', at: m.exported_at ?? m.imported_at });
    else if ((m.exported_at ?? '') >= (m.imported_at ?? '')) out.set(id, { id, state: 'sent', at: m.exported_at });
    else out.set(id, { id, state: 'received', at: m.imported_at });
  }
  return out;
}

/** Records the jobs' fingerprints (by default as they are on this device now). */
async function mark(sql: Sql, jobs: Iterable<string>, field: 'exported_at' | 'imported_at', at: string, fingerprints?: Map<string, string>) {
  const known = fingerprints ?? (await indexDevice(sql)).fingerprints;
  for (const id of jobs) {
    const fp = known.get(id) ?? null;
    await sql.execute(
      `INSERT INTO ${raw('job_marks')} (id, data) VALUES (?, json_object('fingerprint', ?, '${field}', ?))
       ON CONFLICT(id) DO UPDATE SET data = json_set(data, '$.fingerprint', ?, '$.${field}', ?)`,
      [id, fp, at, fp, at],
    );
  }
}

/** Remember that these jobs were sent as they are now. */
export const markExported = (sql: Sql, jobs: Iterable<string>, at: string) => mark(sql, jobs, 'exported_at', at);

// ---------------------------------------------------------------------------
// Export

async function rowsById(sql: Sql, table: string, ids: Iterable<string>): Promise<RawRow[]> {
  const list = [...new Set(ids)];
  if (!list.length) return [];
  const rows = await sql.getAll<{ id: string; data: string }>(
    `SELECT id, data FROM ${raw(table)} WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    [JSON.stringify(list)],
  );
  return rows.map((r) => [r.id, r.data]);
}

const values = (rows: RawRow[], fields: string[]) =>
  rows.flatMap(([, data]) => {
    const d = JSON.parse(data) as Obj;
    return fields.map((f) => str(d[f])).filter((v): v is string => !!v);
  });

/** The rows of these jobs and everything they point at (no files yet). */
export async function collectJobs(sql: Sql, jobIds: string[]): Promise<{ tables: Record<string, RawRow[]>; filePaths: string[] }> {
  const index = await indexDevice(sql);
  const wanted = new Set(jobIds);
  const tables: Record<string, RawRow[]> = {};
  const jobRowIds: string[] = [];
  for (const link of JOB_TABLES) {
    const ids = [...(index.byTable.get(link.table) ?? [])].filter(([, job]) => wanted.has(job)).map(([id]) => id);
    tables[link.table] = await rowsById(sql, link.table, ids);
    jobRowIds.push(...ids);
  }
  const jobRows = Object.values(tables).flat();

  const history = await sql.getAll<{ id: string; data: string }>(
    `SELECT id, data FROM ${raw(HISTORY_TABLE)} WHERE json_extract(data, '$.row_id') IN (SELECT value FROM json_each(?)) ORDER BY id`,
    [JSON.stringify(jobRowIds)],
  );
  tables[HISTORY_TABLE] = history.map((r) => [r.id, r.data]);

  tables.chair_units = await rowsById(sql, 'chair_units', values(jobRows, ['chair_unit_id']));
  tables.equipment = await rowsById(sql, 'equipment', values(jobRows, ['equipment_id']));
  const places = values([...jobRows, ...tables.chair_units, ...tables.equipment], LOCATION_FIELDS);
  tables.locations = await rowsById(sql, 'locations', places);

  const filePaths = [...new Set(values(jobRows, FILE_FIELDS))];
  return { tables, filePaths };
}

// ---------------------------------------------------------------------------
// Import

/** Checks a received file and returns it as a Bundle, or throws a plain-language error. */
export function parseBundle(text: string): Bundle {
  let b: Partial<Bundle>;
  try {
    b = JSON.parse(text) as Partial<Bundle>;
  } catch {
    throw new Error('This is not a job file (it could not be read).');
  }
  if (b?.format !== FORMAT) throw new Error('This is not a Titan Eye+ job file.');
  if (b.version !== VERSION) throw new Error('This job file was made by a newer version of the app. Update the app first.');
  if (!Array.isArray(b.jobs) || typeof b.tables !== 'object' || !b.tables) throw new Error('This job file is damaged.');
  const tables: Record<string, RawRow[]> = {};
  for (const [table, rows] of Object.entries(b.tables)) {
    if (!EXPORT_TABLES.includes(table)) throw new Error(`This job file contains unexpected data (${table}).`);
    if (!Array.isArray(rows)) throw new Error('This job file is damaged.');
    tables[table] = rows.map((r) => {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || typeof r[1] !== 'string') throw new Error('This job file is damaged.');
      const d: unknown = JSON.parse(r[1]);
      if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('This job file is damaged.');
      return [r[0], r[1]];
    });
  }
  // Only files the rows refer to are kept.
  const referenced = new Set(values(Object.values(tables).flat(), FILE_FIELDS));
  const files: Record<string, string> = {};
  for (const [path, data] of Object.entries(b.files ?? {})) {
    if (referenced.has(path) && typeof data === 'string') files[path] = data;
  }
  return {
    format: FORMAT, version: VERSION, exported_at: String(b.exported_at ?? ''),
    from: { profile_id: str(b.from?.profile_id), name: str(b.from?.name), app: String(b.from?.app ?? '') },
    jobs: b.jobs.filter((j): j is string => typeof j === 'string'), tables, files,
  };
}

export type JobPlan = {
  id: string;
  store: string | null;
  status: string | null;
  /** new = not on this device; update = the file has newer work; same = nothing new; older = this device is newer. */
  state: 'new' | 'update' | 'same' | 'older';
  added: number;
  updated: number;
  kept: number;
};
export type ImportPlan = { jobs: JobPlan[]; added: number; updated: number; kept: number };

type RowFate = 'add' | 'update' | 'same' | 'keep';

async function fates(sql: Sql, b: Bundle): Promise<Map<string, RowFate>> {
  const out = new Map<string, RowFate>();
  for (const [table, rows] of Object.entries(b.tables)) {
    const local = new Map(
      (await sql.getAll<{ id: string; u: string | null }>(
        `SELECT id, json_extract(data, '$.updated_at') AS u FROM ${raw(table)} WHERE id IN (SELECT value FROM json_each(?))`,
        [JSON.stringify(rows.map(([id]) => id))],
      )).map((r) => [r.id, r.u ?? '']),
    );
    for (const [id, data] of rows) {
      const theirs = str((JSON.parse(data) as Obj).updated_at) ?? '';
      const mine = local.get(id);
      out.set(id, mine === undefined ? 'add' : table === HISTORY_TABLE || theirs === mine ? 'same' : theirs > mine ? 'update' : 'keep');
    }
  }
  return out;
}

/** What importing the file would do, job by job (changes nothing). */
export async function planImport(sql: Sql, b: Bundle): Promise<ImportPlan> {
  const fate = await fates(sql, b);
  const index = indexBundle(b.tables);
  const places = new Map((b.tables.locations ?? []).map(([id, data]) => [id, str((JSON.parse(data) as Obj).name)]));
  const jobs: JobPlan[] = [];
  for (const [id, data] of b.tables.assignments ?? []) {
    const a = JSON.parse(data) as Obj;
    const plan: JobPlan = { id, store: places.get(str(a.store_location_id) ?? '') ?? null, status: str(a.status), state: 'same', added: 0, updated: 0, kept: 0 };
    for (const rows of index.byTable.values()) {
      for (const [rowId, job] of rows) {
        if (job !== id) continue;
        const f = fate.get(rowId);
        if (f === 'add') plan.added++;
        else if (f === 'update') plan.updated++;
        else if (f === 'keep') plan.kept++;
      }
    }
    plan.state = fate.get(id) === 'add' ? 'new' : plan.added || plan.updated ? 'update' : plan.kept ? 'older' : 'same';
    jobs.push(plan);
  }
  const sum = (k: 'added' | 'updated' | 'kept') => jobs.reduce((n, j) => n + j[k], 0);
  return { jobs, added: sum('added'), updated: sum('updated'), kept: sum('kept') };
}

/**
 * Merges the file's rows (newer wins) and remembers the jobs as received.
 * Run inside withRulesPaused: the rows already carry their own times and
 * history, and the rules must not stamp or re-check them.
 */
export async function applyImport(sql: Sql, b: Bundle, now: string): Promise<void> {
  for (const table of EXPORT_TABLES) {
    for (const [id, data] of b.tables[table] ?? []) {
      if (table === HISTORY_TABLE) {
        await sql.execute(`INSERT OR IGNORE INTO ${raw(table)} (id, data) VALUES (?, ?)`, [id, data]);
      } else {
        await sql.execute(
          `INSERT INTO ${raw(table)} (id, data) VALUES (?, ?)
           ON CONFLICT(id) DO UPDATE SET data = excluded.data
           WHERE COALESCE(json_extract(excluded.data, '$.updated_at'), '') > COALESCE(json_extract(data, '$.updated_at'), '')`,
          [id, data],
        );
      }
    }
  }
  // As the file had them: if this device kept newer work, the job shows as
  // changed (the sender does not have that work yet).
  await mark(sql, (b.tables.assignments ?? []).map(([id]) => id), 'imported_at', now, indexBundle(b.tables).fingerprints);
}
