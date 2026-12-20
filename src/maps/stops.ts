// Route stops while a Service Job is being planned (phone form and web admin).
// Pure functions; no provider or database calls.
import type { LatLng } from './provider';

export type StopType = 'pickup' | 'drop' | 'both';
export const stopTypeLabel: Record<StopType, string> = { pickup: 'Pickup', drop: 'Drop', both: 'Pickup & Drop' };

/** A place chosen for a stop. New places (address search / pin) become a location of type 'other'. */
export type StopPlace = {
  locationId: string;
  isNew: boolean;
  type: string; // location type
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  placeId: string | null;
  coordsSource: 'google' | 'pin' | 'manual' | null;
};

export type StopDraft = {
  key: string; // also the assignment_stops id
  stopType: StopType;
  place: StopPlace | null;
  legDistanceM: number | null; // to the next stop
  legDurationS: number | null;
};

/** Pickup and drop stop of a Chair Unit or item; both null = not transported. */
export type Allocation = { pickupKey: string | null; dropKey: string | null };
export const NONE: Allocation = { pickupKey: null, dropKey: null };

export const canPickUp = (s: StopDraft) => s.stopType !== 'drop';
export const canDrop = (s: StopDraft) => s.stopType !== 'pickup';

export function newStop(key: string, stopType: StopType = 'drop'): StopDraft {
  return { key, stopType, place: null, legDistanceM: null, legDurationS: null };
}

export function endpoints(stops: StopDraft[]): StopDraft[] {
  return stops.map((s,i) => i === 0 ? {...s,stopType:'pickup'} :
    i === stops.length-1 ? {...s,stopType:'drop'} : s);
}

const clearLegs = (stops: StopDraft[]) => stops.map((s) => ({ ...s, legDistanceM: null, legDurationS: null }));

export function moveStop(stops: StopDraft[], index: number, dir: -1 | 1): StopDraft[] {
  const j = index + dir;
  if (j < 0 || j >= stops.length) return stops;
  const next = [...stops];
  [next[index], next[j]] = [next[j], next[index]];
  return endpoints(clearLegs(next));
}

export function removeStop(stops: StopDraft[], key: string): StopDraft[] {
  return stops.length <= 2 ? stops : endpoints(clearLegs(stops.filter((s) => s.key !== key)));
}

export function updateStop(stops: StopDraft[], key: string, patch: Partial<StopDraft>): StopDraft[] {
  const changesRoute = 'place' in patch;
  const next = stops.map((s) => (s.key === key ? { ...s, ...patch } : s));
  return endpoints(changesRoute ? clearLegs(next) : next);
}

/** Map position of a stop, if known. */
export function stopPoint(s: StopDraft): LatLng | null {
  return s.place?.latitude != null && s.place.longitude != null
    ? { latitude: s.place.latitude, longitude: s.place.longitude }
    : null;
}

/** Problems with the stop list itself. */
export function stopProblems(stops: StopDraft[]): string[] {
  const out: string[] = [];
  stops.forEach((s, i) => {
    if (!s.place) out.push(`Stop ${i + 1}: choose its place.`);
  });
  const seen = new Map<string, number>();
  stops.forEach((s, i) => {
    if (!s.place) return;
    const first = seen.get(s.place.locationId);
    if (first != null) out.push(`Stop ${i + 1} is the same place as stop ${first + 1}; use one "Pickup & Drop" stop instead.`);
    else seen.set(s.place.locationId, i);
  });
  if (stops.length < 2) out.push('Add at least two stops (a pickup and a drop).');
  else {
    if (!stops.some(canPickUp)) out.push('At least one stop must be a Pickup.');
    if (!stops.some(canDrop)) out.push('At least one stop must be a Drop.');
    if (stops[0] && stops[0].stopType !== 'pickup') out.push('The first stop must be a Pickup.');
    const last = stops[stops.length - 1];
    if (last && last.stopType !== 'drop') out.push('The last stop must be a Drop.');
  }
  return out;
}

/** Problem with one allocation, or null when fine. */
export function allocationProblem(stops: StopDraft[], a: Allocation, mustMove: boolean): string | null {
  if (!a.pickupKey && !a.dropKey) return mustMove ? 'choose its pickup and drop stops' : null;
  const p = stops.findIndex((s) => s.key === a.pickupKey);
  const d = stops.findIndex((s) => s.key === a.dropKey);
  if (p < 0) return 'choose its pickup stop';
  if (d < 0) return 'choose its drop stop';
  if (!canPickUp(stops[p])) return `stop ${p + 1} is a Drop stop, so nothing is picked up there`;
  if (!canDrop(stops[d])) return `stop ${d + 1} is a Pickup stop, so nothing is dropped there`;
  if (p >= d) return `it must be picked up (stop ${p + 1}) before it is dropped (stop ${d + 1})`;
  return null;
}

/** Default allocation: first pickup stop, then the first drop stop after it. */
export function defaultAllocation(stops: StopDraft[]): Allocation {
  const p = stops.findIndex(canPickUp);
  if (p < 0) return { pickupKey: null, dropKey: null };
  const d = stops.findIndex((s, i) => i > p && canDrop(s));
  return { pickupKey: stops[p].key, dropKey: d < 0 ? null : stops[d].key };
}

/** Allocations pointing at removed stops are cleared. */
export function pruneAllocation(stops: StopDraft[], a: Allocation): Allocation {
  const has = (k: string | null) => !!k && stops.some((s) => s.key === k);
  return { pickupKey: has(a.pickupKey) ? a.pickupKey : null, dropKey: has(a.dropKey) ? a.dropKey : null };
}

export function routeTotals(stops: StopDraft[]): { distanceM: number; durationS: number } | null {
  const legs = stops.slice(0, -1);
  if (!legs.length || legs.some((s) => s.legDistanceM == null || s.legDurationS == null)) return null;
  return {
    distanceM: legs.reduce((n, s) => n + (s.legDistanceM ?? 0), 0),
    durationS: legs.reduce((n, s) => n + (s.legDurationS ?? 0), 0),
  };
}

/** Saved stop rows (from the database) back into drafts, in order. */
export type StopRow = {
  id: string; seq: number; stop_type: StopType; location_id: string; address: string | null;
  latitude: number | null; longitude: number | null; place_id: string | null; coords_source: string | null;
  leg_distance_m: number | null; leg_duration_s: number | null;
};
export type PlaceRow = {
  id: string; type: string; name: string; address: string | null; city?: string | null;
  latitude?: number | null; longitude?: number | null; place_id?: string | null;
};

export function placeFromLocation(l: PlaceRow): StopPlace {
  return {
    locationId: l.id, isNew: false, type: l.type, name: l.name,
    address: [l.address, l.city].filter(Boolean).join(', ') || null,
    latitude: l.latitude ?? null, longitude: l.longitude ?? null, placeId: l.place_id ?? null,
    coordsSource: l.latitude != null ? 'manual' : null,
  };
}

export function draftsFromRows(rows: StopRow[], places: PlaceRow[]): StopDraft[] {
  return [...rows].sort((a, b) => a.seq - b.seq).map((r) => {
    const l = places.find((p) => p.id === r.location_id);
    const base = l ? placeFromLocation(l) : null;
    return {
      key: r.id,
      stopType: r.stop_type,
      place: {
        locationId: r.location_id, isNew: false, type: l?.type ?? 'other', name: l?.name ?? 'Unknown place',
        address: r.address ?? base?.address ?? null,
        latitude: r.latitude ?? base?.latitude ?? null, longitude: r.longitude ?? base?.longitude ?? null,
        placeId: r.place_id ?? base?.placeId ?? null,
        coordsSource: (r.coords_source as StopPlace['coordsSource']) ?? base?.coordsSource ?? null,
      },
      legDistanceM: r.leg_distance_m, legDurationS: r.leg_duration_s,
    };
  });
}
