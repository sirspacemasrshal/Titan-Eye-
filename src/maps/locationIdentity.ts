import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

export const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ');
export const nameKey = (name: string) => cleanName(name).toLowerCase();

// Offline clients must agree on the foreign key before either client syncs.
export function locationId(key: string) {
  const h = bytesToHex(sha256('titan:location:' + key));
  return [h.slice(0, 8), h.slice(8, 12), '8' + h.slice(13, 16), 'a' + h.slice(17, 20), h.slice(20, 32)].join('-');
}
export const storeKey = (name: string) => locationId('store:' + nameKey(name));
export const visiblePlace = (p: { type: string; name: string }) =>
  (p.type === 'titan_store' || p.type === 'other') && !['munirka godown', 'company place'].includes(nameKey(p.name));
