// Web build: the browser database arrives with the admin web phase. Until
// then the web management screens still read the old server directly.
import type { CommonPowerSyncDatabase } from '@powersync/common';

export const db = null as unknown as CommonPowerSyncDatabase;

export async function prepareDatabase(): Promise<void> {}
