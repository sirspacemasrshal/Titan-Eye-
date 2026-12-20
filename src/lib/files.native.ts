// Evidence files (photos, signatures, stamps, slip PDFs), kept on this device.
//
// Each file is copied into the app's document folder (survives restarts)
// under its storage path; the database row that references it
// (photos.storage_path, handovers.*_signature_path, ...) stores that path.
// Files travel to other devices inside job export files.
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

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

/** Keep a copy of an image file. Returns the storage path. */
export async function saveImage(_bucket: Bucket, path: string, sourceUri: string): Promise<string> {
  ensureDir();
  const target = localFileFor(path);
  if (target.exists) target.delete();
  new File(sourceUri).copy(target);
  return path;
}

/** Keep a copy of any file (a generated PDF, a scanned signed copy). Returns the storage path. */
export async function saveFile(_bucket: Bucket, path: string, sourceUri: string, _contentType: string): Promise<string> {
  ensureDir();
  const target = localFileFor(path);
  if (target.exists) target.delete();
  new File(sourceUri).copy(target);
  return path;
}

/** Store SVG text (a signature). Returns the storage path. */
export async function saveSvg(_bucket: Bucket, path: string, svg: string): Promise<string> {
  ensureDir();
  const target = localFileFor(path);
  if (target.exists) target.delete();
  target.create();
  target.write(svg);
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

/** Link to show or open an evidence file (the phone's own copy). */
export async function fileUrl(path: string | null | undefined): Promise<string | null> {
  return localUri(path);
}

/** File contents as base64 for a job export, or null if this phone does not have it. */
export async function readBase64(path: string): Promise<string | null> {
  const file = localFileFor(path);
  return file.exists ? file.base64() : null;
}

/** Store a file received in a job export (kept as is if this phone already has it). */
export async function writeBase64(path: string, base64: string): Promise<void> {
  ensureDir();
  const target = localFileFor(path);
  if (target.exists) return;
  target.create();
  await target.write(base64, { encoding: 'base64' });
}
