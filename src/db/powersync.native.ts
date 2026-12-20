// Offline database + sync (Android). Reads come from local SQLite; writes go
// to local SQLite first and are uploaded to Supabase when online (RLS applies).
import {
  type Authenticator,
  type CrudEntry,
  type MutationUploader,
  UpdateType,
} from '@powersync/common';
import { PowerSyncDatabase } from '@powersync/react-native';

import { config } from '@/lib/config';
import { supabase } from '@/lib/supabase';
import { AppSchema } from './schema';

export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'titan-eye-service.db' },
});

class SupabaseAuthenticator implements Authenticator {
  async resolveCredentials() {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session) throw new Error('Not signed in');
    return data.session.access_token;
  }

  invalidateCredentials() {
    void supabase.auth.refreshSession();
  }
}

// Errors that retrying can never fix: data / constraint errors (22xxx, 23xxx),
// permission / RLS (42501), and PostgREST request errors (PGRST1xx/2xx).
const FATAL = [/^22...$/, /^23...$/, /^42501$/, /^PGRST[12]\d\d$/];

function isFatal(error: unknown): error is { code: string; message?: string } {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' && FATAL.some((re) => re.test(code));
}

function withoutNulls(data: Record<string, unknown> | undefined) {
  return Object.fromEntries(Object.entries(data ?? {}).filter(([, v]) => v !== null && v !== undefined));
}

async function applyToSupabase(op: CrudEntry) {
  // Table names come from our own schema; supabase-js typing is per-table, so
  // the dynamic call is untyped here.
  const table = supabase.from(op.table as never) as any;
  let result: { error: unknown };
  switch (op.op) {
    case UpdateType.PUT:
      // New row created on the phone (client-generated uuid). Nulls are left
      // out so server defaults (created_at, ...) apply.
      result = await table.upsert({ ...withoutNulls(op.opData), id: op.id });
      break;
    case UpdateType.PATCH:
      result = await table.update(op.opData ?? {}).eq('id', op.id);
      break;
    case UpdateType.DELETE:
      result = await table.delete().eq('id', op.id);
      break;
  }
  if (result.error) throw result.error;
}

// One local save (transaction) = one server transaction, so changes that only
// make sense together (e.g. reordering stops) arrive together. RLS and all
// database rules apply as for single-row writes. Falls back to row-by-row if
// the server does not have apply_changes yet.
let batchUploads = true;

async function applyTransaction(crud: CrudEntry[]) {
  // Recents are independent single-row writes, protected by owner-only RLS.
  if (crud.length === 1 && crud[0].table === 'recent_places') {
    return applyToSupabase(crud[0]);
  }
  if (batchUploads) {
    const { error } = await supabase.rpc('apply_changes', {
      p_ops: crud.map((op) => ({ op: op.op, type: op.table, id: op.id, data: op.opData ?? null })),
    });
    if (!error) return;
    if ((error as { code?: string }).code !== 'PGRST202') throw error; // PGRST202 = function not found
    batchUploads = false;
  }
  for (const op of crud) await applyToSupabase(op);
}

const upload: MutationUploader = async ({ database }) => {
  const transaction = await database.getNextCrudTransaction();
  if (!transaction) return;

  const index = 0; // the whole transaction succeeds or fails together
  try {
    await applyTransaction(transaction.crud);
    await transaction.complete();
  } catch (error) {
    if (!isFatal(error)) throw error; // offline / server hiccup: retried later

    // The server refused this change (e.g. the job is already completed).
    // Keep a copy of it and the rest of the transaction, then move on so the
    // queue is not blocked forever.
    const now = new Date().toISOString();
    for (const op of transaction.crud.slice(index)) {
      await database.execute(
        `INSERT INTO upload_errors (id, table_name, op, row_id, data, message, created_at)
         VALUES (uuid(), ?, ?, ?, ?, ?, ?)`,
        [op.table, op.op, op.id, JSON.stringify(op.opData ?? null),
         `${error.code}: ${error.message ?? 'rejected'}`, now],
      );
    }
    await transaction.complete();
  }
};

export async function connectSync() {
  await db.connect({
    powerSyncEndpoint: config.powerSyncUrl,
    authenticator: new SupabaseAuthenticator(),
    upload,
  });
}

/** Sign-out: stop syncing and wipe local data (another technician may use the phone). */
export async function disconnectAndClear() {
  await db.disconnectAndClear();
}
