// Web build: the offline database is Android-only in Phase 2. The management
// web screens (Phase 3) read Supabase directly, so nothing here is used yet.
import type { CommonPowerSyncDatabase } from '@powersync/common';

export const db = null as unknown as CommonPowerSyncDatabase;

export async function connectSync(): Promise<void> {}
export async function disconnectAndClear(): Promise<void> {}
