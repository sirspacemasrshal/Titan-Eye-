// Tests job export / import (src/transfer/bundle.ts) between two simulated
// devices, each a SQLite database laid out like PowerSync's local-only
// storage (ps_data_local__<table>(id, data JSON)) with the app's rules.
//
//   npm run test:transfer
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { allTriggers } from "../src/db/rules";
import { AppSchema } from "../src/db/schema";
import {
  applyImport,
  type Bundle,
  collectJobs,
  FORMAT,
  markExported,
  parseBundle,
  planImport,
  sendStates,
  type Sql,
  VERSION,
} from "../src/transfer/bundle";

type Obj = Record<string, unknown>;
const T = (t: string) => `ps_data_local__${t}`;

class Device {
  db = new DatabaseSync(":memory:");
  files = new Map<string, string>();
  constructor(user: string, role: string) {
    for (const table of AppSchema.tables)
      this.db.exec(
        `CREATE TABLE ${T(table.name)} (id TEXT PRIMARY KEY NOT NULL, data TEXT)`,
      );
    for (const sql of allTriggers()) this.db.exec(sql);
    this.put("app_session", "current", { user_id: user, role, importing: 0 });
  }
  sql: Sql = {
    getAll: async <R>(sql: string, params: unknown[] = []) =>
      this.db.prepare(sql).all(...(params as never[])) as R[],
    execute: async (sql: string, params: unknown[] = []) =>
      this.db.prepare(sql).run(...(params as never[])),
  };
  put(t: string, id: string, data: Obj) {
    this.db
      .prepare(`INSERT INTO ${T(t)} (id, data) VALUES (?, ?)`)
      .run(id, JSON.stringify(data));
  }
  patch(t: string, id: string, data: Obj) {
    for (const [k, v] of Object.entries(data)) {
      this.db
        .prepare(
          `UPDATE ${T(t)} SET data = json_set(data, ?, json(?)) WHERE id = ?`,
        )
        .run(`$.${k}`, JSON.stringify(v), id);
    }
  }
  get(t: string, id: string): Obj | null {
    const r = this.db
      .prepare(`SELECT data FROM ${T(t)} WHERE id = ?`)
      .get(id) as { data: string } | undefined;
    return r ? (JSON.parse(r.data) as Obj) : null;
  }
  count(t: string) {
    return (
      this.db.prepare(`SELECT count(*) AS n FROM ${T(t)}`).get() as {
        n: number;
      }
    ).n;
  }
  /** What exportJobs does, minus the share sheet. */
  async export(jobs: string[], at = new Date().toISOString()): Promise<string> {
    const { tables, filePaths } = await collectJobs(this.sql, jobs);
    const files = Object.fromEntries(
      filePaths
        .filter((p) => this.files.has(p))
        .map((p) => [p, this.files.get(p)!]),
    );
    const bundle: Bundle = {
      format: FORMAT,
      version: VERSION,
      exported_at: at,
      from: { profile_id: "x", name: "X", app: "test" },
      jobs,
      tables,
      files,
    };
    await markExported(this.sql, jobs, at);
    return JSON.stringify(bundle);
  }
  /** What importJobFile does: files, then rows with the rules paused. */
  async import(text: string) {
    const bundle = parseBundle(text);
    for (const [p, d] of Object.entries(bundle.files))
      if (!this.files.has(p)) this.files.set(p, d);
    this.db.exec("BEGIN");
    this.db.exec(
      `UPDATE ${T("app_session")} SET data = json_set(data, '$.importing', 1)`,
    );
    await applyImport(this.sql, bundle, new Date().toISOString());
    this.db.exec(
      `UPDATE ${T("app_session")} SET data = json_set(data, '$.importing', 0)`,
    );
    this.db.exec("COMMIT");
  }
  async plan(text: string) {
    return planImport(this.sql, parseBundle(text));
  }
  async state(job: string) {
    return (await sendStates(this.sql)).get(job)?.state;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const TECH = "tech-1",
  ADMIN = "admin-1";

/** A technician's phone with three jobs: job1 and job2 fully worked, job3 a draft. */
function technicianPhone(): Device {
  const d = new Device(TECH, "service_engineer");
  d.put("locations", "store", {
    type: "titan_store",
    name: "Titan Eye+ Kalkaji",
  });
  d.put("locations", "store2", {
    type: "titan_store",
    name: "Titan Eye+ Green Park",
  });
  d.put("locations", "godown", { type: "other", name: "Some godown" });
  d.put("locations", "unused", { type: "other", name: "Not used by any job" });
  d.put("equipment_catalog", "cat-opt", {
    category: "optical_item",
    name: "Lensmeter",
  });
  d.put("chair_units", "cu1", {
    titan_ref_id: "CU-1",
    registered_location_id: "store",
  });
  d.put("equipment", "eq1", {
    catalog_id: "cat-opt",
    registered_location_id: "godown",
  });
  for (const [job, store] of [
    ["job1", "store"],
    ["job2", "store2"],
    ["job3", "store"],
  ]) {
    d.put("assignments", job, {
      store_location_id: store,
      status: "draft",
      service_engineer_id: TECH,
      service_types: "{dismantling,installation}",
    });
  }
  d.put("assignment_chair_units", "acu1", {
    assignment_id: "job1",
    chair_unit_id: "cu1",
    work: "dismantle_install",
    origin_location_id: "store",
    destination_location_id: "store",
  });
  d.put("component_checks", "cc1", {
    assignment_chair_unit_id: "acu1",
    phase: "before",
    condition: "ok",
  });
  d.put("photos", "ph1", {
    component_check_id: "cc1",
    storage_path: "photos/job1/ph1.jpg",
  });
  d.put("assignment_items", "it1", {
    assignment_id: "job1",
    equipment_id: "eq1",
    handling: "transport",
    origin_location_id: "godown",
    destination_location_id: "store",
  });
  d.put("handovers", "ho1", {
    assignment_id: "job1",
    from_location_id: "store",
    to_location_id: "store",
    giver_signature_path: "signatures/ho1-giver.svg",
  });
  d.put("handover_lines", "hl1", {
    handover_id: "ho1",
    line_type: "equipment",
    equipment_id: "eq1",
  });
  d.put("service_documents", "doc1", {
    assignment_id: "job1",
    kind: "receiving_slip",
    pdf_path: "documents/doc1.pdf",
  });
  d.put("signed_copies", "sc1", {
    document_id: "doc1",
    storage_path: "documents/sc1.jpg",
  });
  d.put("assignment_items", "it2", {
    assignment_id: "job2",
    equipment_id: "eq1",
    handling: "leave",
    origin_location_id: "store2",
  });
  d.files.set("photos/job1/ph1.jpg", "UEhPVE8=");
  d.files.set("signatures/ho1-giver.svg", "U1ZH");
  d.files.set("documents/doc1.pdf", "UERG");
  d.files.set("documents/sc1.jpg", "U0M=");
  d.files.set("photos/unrelated.jpg", "WA==");
  return d;
}

async function main() {
  console.log("Job export / import");

  await test("exports only the chosen jobs, with their rows, places, units, items, history and files", async () => {
    const phone = technicianPhone();
    const b = parseBundle(await phone.export(["job1"]));
    const ids = (t: string) => (b.tables[t] ?? []).map(([id]) => id).sort();
    assert.deepEqual(ids("assignments"), ["job1"]);
    assert.deepEqual(ids("assignment_items"), ["it1"]);
    assert.deepEqual(ids("component_checks"), ["cc1"]);
    assert.deepEqual(ids("photos"), ["ph1"]);
    assert.deepEqual(ids("handover_lines"), ["hl1"]);
    assert.deepEqual(ids("signed_copies"), ["sc1"]);
    assert.deepEqual(ids("chair_units"), ["cu1"]);
    assert.deepEqual(ids("equipment"), ["eq1"]);
    assert.deepEqual(ids("locations"), ["godown", "store"]);
    assert.ok(
      b.tables.audit_log.length > 0,
      "plan history travels with the job",
    );
    assert.ok(!("app_session" in b.tables) && !("job_marks" in b.tables));
    assert.deepEqual(Object.keys(b.files).sort(), [
      "documents/doc1.pdf",
      "documents/sc1.jpg",
      "photos/job1/ph1.jpg",
      "signatures/ho1-giver.svg",
    ]);
  });

  await test("import into an empty device copies the jobs exactly, without the rules touching them", async () => {
    const phone = technicianPhone();
    const file = await phone.export(["job1", "job2"]);
    const admin = new Device(ADMIN, "admin");
    const plan = await admin.plan(file);
    assert.deepEqual(
      plan.jobs.map((j) => j.state),
      ["new", "new"],
    );
    assert.equal(plan.updated, 0);
    await admin.import(file);
    for (const [t, id] of [
      ["assignments", "job1"],
      ["photos", "ph1"],
      ["handovers", "ho1"],
      ["locations", "store"],
      ["equipment", "eq1"],
    ]) {
      assert.deepEqual(admin.get(t, id), phone.get(t, id), `${t} ${id}`);
    }
    assert.equal(admin.get("assignments", "job3"), null);
    assert.equal(
      admin.count("audit_log"),
      parseBundle(file).tables.audit_log.length,
      "no extra history from the import itself",
    );
    assert.equal(admin.get("app_session", "current")!.importing, 0);
    assert.equal(admin.files.get("photos/job1/ph1.jpg"), "UEhPVE8=");
    assert.equal(admin.files.has("photos/unrelated.jpg"), false);
  });

  await test("importing the same file twice changes nothing", async () => {
    const phone = technicianPhone();
    const file = await phone.export(["job1"]);
    const admin = new Device(ADMIN, "admin");
    await admin.import(file);
    const before = admin.db.prepare(`SELECT * FROM ${T("assignments")}`).all();
    const history = admin.count("audit_log");
    const plan = await admin.plan(file);
    assert.deepEqual(
      plan.jobs.map((j) => j.state),
      ["same"],
    );
    await admin.import(file);
    assert.deepEqual(
      admin.db.prepare(`SELECT * FROM ${T("assignments")}`).all(),
      before,
    );
    assert.equal(admin.count("audit_log"), history);
  });

  await test("newer work wins both ways; older work in a file never overwrites", async () => {
    const phone = technicianPhone();
    const first = await phone.export(["job1"]);
    const admin = new Device(ADMIN, "admin");
    await admin.import(first);

    await sleep(5);
    admin.patch("assignments", "job1", { notes: "Bring the ladder" });
    const back = await admin.export(["job1"]);
    const plan = await phone.plan(back);
    assert.equal(plan.jobs[0].state, "update");
    await phone.import(back);
    assert.equal(phone.get("assignments", "job1")!.notes, "Bring the ladder");

    // The old first file again: the phone's copy is newer and is kept.
    const again = await phone.plan(first);
    assert.equal(again.jobs[0].state, "older");
    await phone.import(first);
    assert.equal(phone.get("assignments", "job1")!.notes, "Bring the ladder");
  });

  await test("both sides changed different rows: each newer row wins", async () => {
    const phone = technicianPhone();
    const admin = new Device(ADMIN, "admin");
    await admin.import(await phone.export(["job1"]));
    await sleep(5);
    admin.patch("assignments", "job1", { notes: "admin note" });
    phone.patch("component_checks", "cc1", { condition: "damaged" });
    await phone.import(await admin.export(["job1"]));
    assert.equal(phone.get("assignments", "job1")!.notes, "admin note");
    assert.equal(phone.get("component_checks", "cc1")!.condition, "damaged");
  });

  await test("send labels: not sent, sent, changed since, received", async () => {
    const phone = technicianPhone();
    assert.equal(await phone.state("job1"), "never");
    const file = await phone.export(["job1"]);
    assert.equal(await phone.state("job1"), "sent");
    assert.equal(await phone.state("job2"), "never");
    await sleep(5);
    phone.patch("assignment_items", "it1", { instructions: "fragile" });
    assert.equal(await phone.state("job1"), "changed");

    const admin = new Device(ADMIN, "admin");
    await admin.import(file);
    assert.equal(await admin.state("job1"), "received");
    await sleep(5);
    admin.patch("assignments", "job1", { notes: "x" });
    assert.equal(await admin.state("job1"), "changed");
  });

  await test("a device that kept newer work shows the job as changed after import", async () => {
    const phone = technicianPhone();
    const file = await phone.export(["job1"]);
    const admin = new Device(ADMIN, "admin");
    await admin.import(file);
    await sleep(5);
    admin.patch("assignments", "job1", { notes: "newer here" });
    await admin.import(file);
    assert.equal(admin.get("assignments", "job1")!.notes, "newer here");
    assert.equal(await admin.state("job1"), "changed");
  });

  await test("rejects files that are not job files or carry device-only data", async () => {
    assert.throws(() => parseBundle("not json"), /not a job file/);
    assert.throws(
      () => parseBundle(JSON.stringify({ format: "other" })),
      /not a Titan Eye\+ job file/,
    );
    assert.throws(
      () =>
        parseBundle(
          JSON.stringify({ format: FORMAT, version: 99, jobs: [], tables: {} }),
        ),
      /newer version/,
    );
    const sneaky = {
      format: FORMAT,
      version: VERSION,
      jobs: [],
      tables: { app_session: [["current", '{"role":"admin"}']] },
      files: {},
    };
    assert.throws(
      () => parseBundle(JSON.stringify(sneaky)),
      /unexpected data \(app_session\)/,
    );
    const stray = {
      format: FORMAT,
      version: VERSION,
      jobs: [],
      tables: { assignments: [] },
      files: { "photos/x.jpg": "AA==" },
    };
    assert.deepEqual(parseBundle(JSON.stringify(stray)).files, {});
  });

  console.log(`${passed} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
