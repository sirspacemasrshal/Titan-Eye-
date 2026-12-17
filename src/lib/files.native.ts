// Evidence files (photos, signatures, stamps) — offline-first upload queue.
//
// 1. The file is copied into the app's document folder (survives restarts).
// 2. A row in the local-only `pending_files` table records where it must go.
// 3. processUploads() pushes pending files to the private Storage buckets
//    whenever the phone is online, and removes the row once uploaded.
// The database row that references the file (photos.storage_path,
// handovers.*_signature_path) syncs separately through PowerSync.
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { db } from '@/db/powersync';
import { nowIso } from './ids';
import { supabase } from './supabase';

export type Bucket = 'photos' | 'signatures' | 'documents';

const evidenceDir = new Directory(Paths.document, 'evidence');

function localFileFor(path: string): File {
  return new File(evidenceDir, path.replaceAll('/', '__'));
}

function ensureDir() {
  if (!evidenceDir.exists) evidenceDir.create({ intermediates: true });
}

/** Shrink a camera photo to a sensible size before storing it. */
export async function compressPhoto(uri: string): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: 1600 });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
  return saved.uri;
}

async function enqueue(bucket: Bucket, path: string, contentType: string, file: File) {
  await db.execute(
    `INSERT INTO pending_files (id, bucket, path, local_uri, content_type, attempts, created_at)
     VALUES (uuid(), ?, ?, ?, ?, 0, ?)`,
    [bucket, path, file.uri, contentType, nowIso()],
  );
  void processUploads();
}

/** Keep a copy of an image file and queue it for upload. Returns the storage path. */
export async function saveImage(bucket: Bucket, path: string, sourceUri: string): Promise<string> {
  ensureDir();
  const target = localFileFor(path);
  if (target.exists) target.delete();
  new File(sourceUri).copy(target);
  await enqueue(bucket, path, 'image/jpeg', target);
  return path;
}

/** Keep a copy of any file (a generated PDF, a scanned signed copy) and queue it. Returns the storage path. */
export async function saveFile(bucket: Bucket, path: string, sourceUri: string, contentType: string): Promise<string> {
  ensureDir();
  const target = localFileFor(path);
  if (target.exists) target.delete();
  new File(sourceUri).copy(target);
  await enqueue(bucket, path, contentType, target);
  return path;
}

/**
 * Local copy of a file uploaded from another phone (or cleared from this
 * one): downloaded once from the private bucket. Needs a signal.
 */
export async function downloadToLocal(bucket: Bucket, path: string): Promise<string> {
  const existing = localUri(path);
  if (existing) return existing;
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) throw new Error(error?.message ?? 'Download failed');
  ensureDir();
  const target = localFileFor(path);
  target.create();
  target.write(new Uint8Array(await data.arrayBuffer()));
  return target.uri;
}

/** Store SVG text (a signature) and queue it for upload. Returns the storage path. */
export async function saveSvg(bucket: Bucket, path: string, svg: string): Promise<string> {
  ensureDir();
  const target = localFileFor(path);
  if (target.exists) target.delete();
  target.create();
  target.write(svg);
  await enqueue(bucket, path, 'image/svg+xml', target);
  return path;
}

/** Local copy of an evidence file, if this phone has one. */
export function localUri(path: string | null | undefined): string | null {
  if (!path) return null;
  const file = localFileFor(path);
  return file.exists ? file.uri : null;
}

export function readLocalText(path: string | null | undefined): string | null {
  if (!path) return null;
  const file = localFileFor(path);
  return file.exists ? file.textSync() : null;
}

type PendingFile = { id: string; bucket: Bucket; path: string; local_uri: string; content_type: string };

let running = false;

export async function processUploads(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const pending = await db.getAll<PendingFile>(
      'SELECT id, bucket, path, local_uri, content_type FROM pending_files ORDER BY created_at',
    );
    for (const item of pending) {
      const file = new File(item.local_uri);
      if (!file.exists) {
        await db.execute('UPDATE pending_files SET last_error = ? WHERE id = ?', ['Local file missing', item.id]);
        continue;
      }
      const body = await file.arrayBuffer();
      const { error } = await supabase.storage
        .from(item.bucket)
        .upload(item.path, body, { contentType: item.content_type, upsert: false });

      const alreadyThere = error && /exists|duplicate/i.test(error.message);
      if (!error || alreadyThere) {
        await db.execute('DELETE FROM pending_files WHERE id = ?', [item.id]);
      } else {
        await db.execute(
          'UPDATE pending_files SET attempts = attempts + 1, last_error = ? WHERE id = ?',
          [error.message, item.id],
        );
        break; // most likely offline: try again on the next round
      }
    }
  } catch {
    // Network failure while offline — the next round retries.
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startUploadLoop() {
  if (timer) return;
  void processUploads();
  timer = setInterval(() => void processUploads(), 20_000);
}

export function stopUploadLoop() {
  if (timer) clearInterval(timer);
  timer = null;
}
