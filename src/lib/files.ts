// Web build: the admin web app cannot capture evidence, but it keeps the
// files that arrive in job export files (photos, signatures, slip PDFs) in
// the browser's storage, so the records can show them and send them on.
export type Bucket = 'photos' | 'signatures' | 'documents';

const unsupported = () => {
  throw new Error('Capturing evidence is only available in the Android app.');
};

export const compressPhoto = async (_uri: string): Promise<string> => unsupported();
export const saveImage = async (_b: Bucket, _p: string, _uri: string): Promise<string> => unsupported();
export const saveFile = async (_b: Bucket, _p: string, _uri: string, _type: string): Promise<string> => unsupported();
export const saveSvg = async (_b: Bucket, _p: string, _svg: string): Promise<string> => unsupported();
export const localUri = (_path: string | null | undefined): string | null => null;
export const readLocalText = (_path: string | null | undefined): string | null => null;

const CACHE = 'titan-eye-evidence';
const keyFor = (path: string) => `/evidence/${encodeURIComponent(path)}`;

function contentType(path: string): string {
  if (/\.pdf$/i.test(path)) return 'application/pdf';
  if (/\.svg$/i.test(path)) return 'image/svg+xml';
  if (/\.png$/i.test(path)) return 'image/png';
  return 'image/jpeg';
}

async function stored(path: string): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null;
  const hit = await (await caches.open(CACHE)).match(keyFor(path));
  return hit ? hit.blob() : null;
}

const urls = new Map<string, string>();

/** Link to show or open an evidence file kept in this browser. */
export async function fileUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  if (urls.has(path)) return urls.get(path)!;
  const blob = await stored(path);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(path, url);
  return url;
}

/** File contents as base64 for a job export, or null if this browser does not have it. */
export async function readBase64(path: string): Promise<string | null> {
  const blob = await stored(path);
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Store a file received in a job export (kept as is if this browser already has it). */
export async function writeBase64(path: string, base64: string): Promise<void> {
  if (typeof caches === 'undefined') throw new Error('This browser cannot store files (open the app over https).');
  const cache = await caches.open(CACHE);
  if (await cache.match(keyFor(path))) return;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  await cache.put(keyFor(path), new Response(bytes, { headers: { 'Content-Type': contentType(path) } }));
}
