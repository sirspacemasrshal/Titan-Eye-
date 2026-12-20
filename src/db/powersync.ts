// The admin web app's database: a SQLite file kept in this browser
// (IndexedDB). Like the phones there is no server: data arrives and leaves
// as export files. Clearing the site's data in the browser deletes it.
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web';

import { me } from '@/lib/profiles';

import { installRules } from './rules';
import { AppSchema } from './schema';
import { seedReferenceData } from './seed';

export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: {
    dbFilename: 'titan-eye-local.db',
    vfs: WASQLiteVFS.IDBBatchAtomicVFS,
    // Copied into public/ by `npm run web:assets` (also runs after npm install).
    worker: '/@powersync/worker.js',
  },
  sync: { worker: '/@powersync/worker.js' },
});

let ready: Promise<void> | null = null;

/** Opens the database, installs the rules and fills the built-in catalogs (once per page load). */
export function prepareDatabase(): Promise<void> {
  // Ask the browser not to clear this site's storage when space runs low.
  void navigator.storage?.persist?.().catch(() => false);
  ready ??= db.init().then(() => installRules(db, me)).then(() => seedReferenceData(db));
  return ready;
}
