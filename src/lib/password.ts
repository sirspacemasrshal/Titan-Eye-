// Offline password check. Each build carries only its own profile's salted
// PBKDF2-SHA256 hash, written by `npm run profile:set` (never the password).
import { pbkdf2Async } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';

export type PasswordHash = { salt: string; hash: string; iterations: number };

/** Low enough to stay ~1 s on a mid-range phone's JS engine. */
export const DEFAULT_ITERATIONS = 40_000;

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  return bytesToHex(await pbkdf2Async(sha256, password, salt, { c: iterations, dkLen: 32 }));
}

export async function hashPassword(password: string, salt: Uint8Array, iterations = DEFAULT_ITERATIONS): Promise<PasswordHash> {
  return { salt: bytesToHex(salt), hash: await derive(password, salt, iterations), iterations };
}

/** Constant-time comparison of two hex strings of equal length. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  const actual = await derive(password, hexToBytes(stored.salt), stored.iterations);
  return sameHex(actual, stored.hash);
}
