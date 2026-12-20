import { randomUUID } from 'expo-crypto';

/**
 * Random v4 uuid from getRandomValues. Browsers offer crypto.randomUUID only
 * on https or localhost pages; getRandomValues works everywhere (e.g. the web
 * admin opened at http://192.168.x.x:8081 from another device).
 */
function uuidFromRandomValues(): string {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Client-generated uuid: records are created offline, so ids never come from the server. */
export const newId = (): string => {
  try {
    return randomUUID();
  } catch {
    return uuidFromRandomValues();
  }
};

export const nowIso = (): string => new Date().toISOString();
