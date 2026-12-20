// Saves a Titan Eye+ branch picked from Google Places as a store location.
// Same rules as the old server function register_assigned_store: the id comes
// from the Google place id, so the same branch has the same id on every device
// and merges cleanly when jobs are imported.
import type { Tables } from '@/types/database';
import { nowIso } from '@/lib/ids';
import { isTitanStore, type registration } from '@/maps/assignedStore';
import { db } from './powersync';

type Registration = NonNullable<ReturnType<typeof registration>>;
type Location = Tables<'locations'>;

export async function registerAssignedStore(r: Registration, userId: string): Promise<Location> {
  if (!isTitanStore(r.p_title) || !r.p_place_id.trim() || !r.p_area || !r.p_district || !r.p_pin) {
    throw new Error('Invalid store details');
  }
  const label = `Titan Eye+ ${r.p_area.trim()}, ${r.p_district.trim()} - ${r.p_pin}`;
  const now = nowIso();

  return db.writeTransaction(async (tx) => {
    const existing = await tx.getOptional<Location>(
      'SELECT * FROM locations WHERE place_id = ? AND deleted_at IS NULL',
      [r.p_place_id],
    );
    if (!existing) {
      await tx.execute(
        `INSERT INTO locations (id, type, name, place_id, area, district, pin_code, address, latitude, longitude,
           coords_source, created_by, created_at, updated_at)
         VALUES (?, 'titan_store', ?, ?, ?, ?, ?, ?, ?, ?, 'google', ?, ?, ?)`,
        [r.p_id, label, r.p_place_id, r.p_area.trim(), r.p_district.trim(), r.p_pin, r.p_address,
          r.p_lat, r.p_lng, userId, now, now],
      );
    } else if (existing.area) {
      return existing;
    } else if (existing.type === 'titan_store' || (existing.type === 'other' && isTitanStore(existing.name))) {
      await tx.execute(
        `UPDATE locations SET type = 'titan_store', name = ?, area = ?, district = ?, pin_code = ?, address = ?,
           latitude = ?, longitude = ?, coords_source = 'google', updated_at = ? WHERE id = ?`,
        [label, r.p_area.trim(), r.p_district.trim(), r.p_pin, r.p_address, r.p_lat, r.p_lng, now, existing.id],
      );
    } else {
      throw new Error('Place is already registered as a different location');
    }
    const id = existing?.id ?? r.p_id;
    return (await tx.get<Location>('SELECT * FROM locations WHERE id = ?', [id]));
  });
}
