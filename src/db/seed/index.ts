// Fills the built-in reference data on every start (idempotent): catalogs are
// inserted once (no company places are built in); the three profiles are refreshed from
// this build's configuration (names may change between builds, ids never do).
import type { AbstractPowerSyncDatabase } from '@powersync/common';

import { people } from '@/lib/profiles';
import { catalogAccessories, componentCatalog, equipmentCatalog } from './reference';

type Row = Record<string, unknown> & { id: string };

async function insertMissing(
  tx: { execute: (sql: string, params?: unknown[]) => Promise<unknown> },
  table: string,
  rows: Row[],
  now: string,
) {
  for (const row of rows) {
    const values = { ...row, created_at: now, updated_at: now };
    const cols = Object.keys(values);
    await tx.execute(
      `INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map((c) => (values as Record<string, unknown>)[c] ?? null),
    );
  }
}

export async function seedReferenceData(db: AbstractPowerSyncDatabase): Promise<void> {
  const now = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    await insertMissing(tx, 'component_catalog', componentCatalog as Row[], now);
    await insertMissing(tx, 'equipment_catalog', equipmentCatalog as Row[], now);
    await insertMissing(tx, 'catalog_accessories', catalogAccessories as Row[], now);
    for (const p of people) {
      const existing = await tx.getOptional<{ id: string }>('SELECT id FROM profiles WHERE id = ?', [p.id]);
      if (existing) {
        await tx.execute('UPDATE profiles SET full_name = ?, role = ?, deleted_at = NULL WHERE id = ?', [p.fullName, p.role, p.id]);
      } else {
        await tx.execute(
          'INSERT INTO profiles (id, role, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          [p.id, p.role, p.fullName, now, now],
        );
      }
    }
  });
}
