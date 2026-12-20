// Route rules of a Service Job (the server's check_route, check_stop_ends,
// allocation_follows_stops and save_route), run at the end of the
// transaction that saves a route, when every stop and allocation is in place.
type Tx = {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>;
  getAll: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
};

type Stop = { id: string; seq: number; stop_type: 'pickup' | 'drop' | 'both'; location_id: string };
type Allocated = {
  id: string; table: 'assignment_chair_units' | 'assignment_items';
  pickup_stop_id: string | null; drop_stop_id: string | null;
  origin_location_id: string | null; destination_location_id: string | null;
};

/** The first problem with a route, or null. Pure, so it can be tested on its own. */
export function routeProblem(stops: Stop[], rows: Allocated[]): string | null {
  const ordered = [...stops].sort((a, b) => a.seq - b.seq);
  if (new Set(stops.map((s) => s.seq)).size < stops.length) return 'Two stops have the same number';
  if (new Set(stops.map((s) => s.location_id)).size < stops.length) {
    return 'A place can be only one stop per Service Job (use "Both" for pickup and drop there)';
  }
  if (ordered.length && (ordered[0].stop_type !== 'pickup' || ordered[ordered.length - 1].stop_type !== 'drop')) {
    return 'The first stop must be Pickup and the last Drop';
  }
  const byId = new Map(stops.map((s) => [s.id, s]));
  for (const r of rows) {
    const p = r.pickup_stop_id ? byId.get(r.pickup_stop_id) : undefined;
    const d = r.drop_stop_id ? byId.get(r.drop_stop_id) : undefined;
    if (r.pickup_stop_id && !p) return 'Pickup stop is not a stop of this Service Job';
    if (r.drop_stop_id && !d) return 'Drop stop is not a stop of this Service Job';
    if (p?.stop_type === 'drop') return 'Equipment cannot be picked up at a Drop stop';
    if (d?.stop_type === 'pickup') return 'Equipment cannot be delivered at a Pickup stop';
    if (p && d && p.seq >= d.seq) return 'Equipment must be picked up at an earlier stop than it is dropped at';
  }
  return null;
}

/**
 * Checks the saved route of a job and makes each row's origin / destination
 * follow its pickup / drop stop. Throws (rolling the transaction back) on a
 * problem.
 */
export async function checkRoute(tx: Tx, assignmentId: string): Promise<void> {
  const stops = await tx.getAll<Stop>(
    `SELECT id, seq, stop_type, location_id FROM assignment_stops WHERE assignment_id = ? AND deleted_at IS NULL`, [assignmentId]);
  const rows: Allocated[] = [];
  for (const table of ['assignment_chair_units', 'assignment_items'] as const) {
    const found = await tx.getAll<Omit<Allocated, 'table'>>(
      `SELECT id, pickup_stop_id, drop_stop_id, origin_location_id, destination_location_id FROM ${table}
        WHERE assignment_id = ? AND deleted_at IS NULL`, [assignmentId]);
    rows.push(...found.map((r) => ({ ...r, table })));
  }
  const problem = routeProblem(stops, rows);
  if (problem) throw new Error(problem);

  const placeOf = new Map(stops.map((s) => [s.id, s.location_id]));
  for (const r of rows) {
    const origin = (r.pickup_stop_id && placeOf.get(r.pickup_stop_id)) || r.origin_location_id;
    const destination = (r.drop_stop_id && placeOf.get(r.drop_stop_id)) || r.destination_location_id;
    if (origin !== r.origin_location_id || destination !== r.destination_location_id) {
      await tx.execute(`UPDATE ${r.table} SET origin_location_id = ?, destination_location_id = ? WHERE id = ?`,
        [origin, destination, r.id]);
    }
  }
}

export type RouteStopInput = {
  id: string; seq: number; stop_type: Stop['stop_type']; location_id: string; address: string | null;
  latitude: number | null; longitude: number | null; place_id: string | null; coords_source: string | null;
  leg_distance_m: number | null; leg_duration_s: number | null;
};
export type RouteAllocationInput = { kind: 'unit' | 'item'; id: string; pickup_stop_id: string | null; drop_stop_id: string | null };

/** Replaces the route and allocation of a saved job (admin), like the server's save_route. */
export async function saveRoute(tx: Tx, assignmentId: string, stops: RouteStopInput[], allocations: RouteAllocationInput[], now: string) {
  // 1. Free the allocation so stops can change place and order freely.
  for (const table of ['assignment_items', 'assignment_chair_units']) {
    await tx.execute(`UPDATE ${table} SET pickup_stop_id = NULL, drop_stop_id = NULL
                       WHERE assignment_id = ? AND (pickup_stop_id IS NOT NULL OR drop_stop_id IS NOT NULL)`, [assignmentId]);
  }
  // 2. Stops.
  const existing = new Set((await tx.getAll<{ id: string }>(
    'SELECT id FROM assignment_stops WHERE assignment_id = ?', [assignmentId])).map((r) => r.id));
  for (const s of stops) {
    const values = [s.seq, s.stop_type, s.location_id, s.address, s.latitude, s.longitude, s.place_id, s.coords_source,
      s.leg_distance_m, s.leg_duration_s];
    if (existing.has(s.id)) {
      await tx.execute(
        `UPDATE assignment_stops SET seq = ?, stop_type = ?, location_id = ?, address = ?, latitude = ?, longitude = ?,
                place_id = ?, coords_source = ?, leg_distance_m = ?, leg_duration_s = ?, deleted_at = NULL
          WHERE id = ? AND assignment_id = ?`, [...values, s.id, assignmentId]);
    } else {
      await tx.execute(
        `INSERT INTO assignment_stops (seq, stop_type, location_id, address, latitude, longitude, place_id, coords_source,
                                       leg_distance_m, leg_duration_s, id, assignment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...values, s.id, assignmentId]);
    }
  }
  // 3. Allocation.
  for (const a of allocations) {
    await tx.execute(
      `UPDATE ${a.kind === 'unit' ? 'assignment_chair_units' : 'assignment_items'} SET pickup_stop_id = ?, drop_stop_id = ?
        WHERE id = ? AND assignment_id = ?`, [a.pickup_stop_id, a.drop_stop_id, a.id, assignmentId]);
  }
  // 4. Stops no longer in the route.
  const kept = new Set(stops.map((s) => s.id));
  for (const id of existing) {
    if (!kept.has(id)) {
      await tx.execute('UPDATE assignment_stops SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL', [now, id]);
    }
  }
  await checkRoute(tx, assignmentId);
}
