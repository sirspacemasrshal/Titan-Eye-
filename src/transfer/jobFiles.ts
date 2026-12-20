// Making and opening job files on this device (phone or browser).
import { Platform } from 'react-native';

import { db } from '@/db/powersync';
import { withRulesPaused } from '@/db/rules';
import { readBase64, writeBase64 } from '@/lib/files';
import { nowIso } from '@/lib/ids';
import { appProfile, me } from '@/lib/profiles';

import {
  applyImport, type Bundle, collectJobs, FORMAT, markExported, parseBundle, planImport, type Sql, VERSION,
} from './bundle';
import { pickJobFile, sendJobFile } from './io';

const sql = db as unknown as Sql;

export type ExportResult = { jobs: number; files: number; missingFiles: number; sizeKb: number };

/** e.g. titan-jobs_AE-DL-01_20261220-1845.json (local time). */
function fileName(at: Date): string {
  const who = (me?.loginId ?? appProfile).replace(/[^A-Za-z0-9]+/g, '-');
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}`;
  return `titan-jobs_${who}_${stamp}.json`;
}

/** Packs the chosen jobs with their photos, signatures and slips, and opens the share sheet / download. */
export async function exportJobs(jobIds: string[]): Promise<ExportResult> {
  const now = new Date();
  const at = now.toISOString();
  const { tables, filePaths } = await collectJobs(sql, jobIds);
  const files: Record<string, string> = {};
  let missingFiles = 0;
  for (const path of filePaths) {
    const data = await readBase64(path);
    if (data) files[path] = data;
    else missingFiles++;
  }
  const bundle: Bundle = {
    format: FORMAT, version: VERSION, exported_at: at,
    from: { profile_id: me?.id ?? null, name: me?.fullName ?? null, app: `${appProfile}${Platform.OS === 'web' ? ' (web)' : ''}` },
    jobs: jobIds, tables, files,
  };
  const text = JSON.stringify(bundle);
  await sendJobFile(fileName(now), text);
  await db.writeTransaction((tx) => markExported(tx as unknown as Sql, jobIds, at));
  return { jobs: jobIds.length, files: Object.keys(files).length, missingFiles, sizeKb: Math.round(text.length / 1024) };
}

export type OpenedFile = { bundle: Bundle; plan: Awaited<ReturnType<typeof planImport>>; newFiles: number };

/** Lets the user choose a job file and shows what importing it would do. Null if they cancel. */
export async function openJobFile(): Promise<OpenedFile | null> {
  const text = await pickJobFile();
  if (text === null) return null;
  const bundle = parseBundle(text);
  const plan = await planImport(sql, bundle);
  return { bundle, plan, newFiles: Object.keys(bundle.files).length };
}

/** Merges an opened job file into this device. */
export async function importJobFile(bundle: Bundle): Promise<void> {
  // Files first, so no record ever points at a file that is not here.
  for (const [path, data] of Object.entries(bundle.files)) await writeBase64(path, data);
  await withRulesPaused(db, (tx) => applyImport(tx as unknown as Sql, bundle, nowIso()));
}
