// The device's database (Android). There is no sync service: all reads and
// writes use this local SQLite file, and data moves between devices as export
// files. A new file name, so the old synced test data is not mixed in.
import { PowerSyncDatabase } from '@powersync/react-native';

import { AppSchema } from './schema';
import { seedReferenceData } from './seed';

export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'titan-eye-local.db' },
});

let ready: Promise<void> | null = null;

/** Opens the database and fills the built-in catalogs (once per app start). */
export function prepareDatabase(): Promise<void> {
  ready ??= db.init().then(() => seedReferenceData(db));
  return ready;
}
