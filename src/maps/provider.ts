// The only file that talks to a maps provider (currently Google Maps Platform).
// To switch to free services later (e.g. OpenStreetMap search +
// OpenRouteService), re-implement these functions; nothing else changes and no
// saved data depends on the provider (stops keep their own address and
// coordinates, and always point at a saved location).
//
// Key: EXPO_PUBLIC_GOOGLE_MAPS_API_KEY (phones) / _WEB_KEY (website) in .env, see apiKey.ts (never committed). Without it,
// the app shows "Maps not configured" and stores / Munirka / saved places
// still work. Restrict the key to the Places, Routes and Maps APIs and set
// daily quotas in Google Cloud.
import { isAndroid } from './platform';
import { MAPS_KEY } from './apiKey';

export type LatLng = { latitude: number; longitude: number };
export type PlaceSuggestion = { placeId: string; title: string; subtitle: string };
// Google may leave out either field on a component.
type Component = { longText?: string; types?: string[] };
export type PlaceDetail = { addressComponents?: Component[]; placeId: string; name: string; address: string } & LatLng;
export type RouteLeg = { distanceM: number; durationS: number };
export type RouteResult = { distanceM: number; durationS: number; legs: RouteLeg[]; path: LatLng[] };

export class MapsError extends Error {
  constructor(public reason: 'not_configured' | 'offline' | 'provider', message: string) {
    super(message);
  }
}

const KEY = MAPS_KEY;
const ANDROID_PACKAGE = 'app.titaneyeservice.field';
const ANDROID_CERT = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CERT_SHA1 ?? '';

export const providerName = 'Google Maps';
export function mapsConfigured(): boolean {
  return KEY.length > 0;
}

// Replaceable for tests (scripts/test-maps.ts).
let http: typeof fetch = (...args) => fetch(...args);
let keyOverride: string | null = null;
export function __setHttpForTests(fn: typeof fetch, key = 'test-key') {
  http = fn;
  keyOverride = key;
}
const apiKey = () => keyOverride ?? KEY;

function headers(fieldMask?: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey() };
  if (fieldMask) h['X-Goog-FieldMask'] = fieldMask;
  // Lets an Android-restricted key work for these web-service calls too.
  if (isAndroid) {
    h['X-Android-Package'] = ANDROID_PACKAGE;
    if (ANDROID_CERT) h['X-Android-Cert'] = ANDROID_CERT.replace(/:/g, '');
  }
  return h;
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  if (!apiKey()) throw new MapsError('not_configured', 'Maps not configured (no API key)');
  let res: Response;
  try {
    res = await http(url, init);
  } catch {
    throw new MapsError('offline', 'No network: address search and routes need the internet');
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new MapsError('provider', `${providerName} error ${res.status}${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return (await res.json()) as T;
}

/** A new token per search session groups typing + the final pick into one billed session. */
export function newSessionToken(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

type AutocompleteResponse = {
  suggestions?: {
    placePrediction?: {
      placeId: string;
      text?: { text: string };
      structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } };
    };
  }[];
};

/** Address search (India). */
export async function searchPlaces(input: string, sessionToken: string, near?: LatLng): Promise<PlaceSuggestion[]> {
  if (input.trim().length < 3) return [];
  const body: Record<string, unknown> = { input: input.trim(), sessionToken, includedRegionCodes: ['in'] };
  if (near) body.locationBias = { circle: { center: near, radius: 50000 } };
  const data = await call<AutocompleteResponse>('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST', headers: headers(), body: JSON.stringify(body),
  });
  return (data.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<typeof p> => !!p?.placeId)
    .map((p) => ({
      placeId: p.placeId,
      title: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
      subtitle: p.structuredFormat?.secondaryText?.text ?? '',
    }));
}

type DetailResponse = {
  id: string; displayName?: { text: string }; formattedAddress?: string; location?: LatLng; addressComponents?: Component[];
};

export async function searchStoreText(textQuery: string): Promise<PlaceSuggestion[]> {
  const data = await call<{ places?: DetailResponse[] }>('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: headers('places.id,places.displayName,places.formattedAddress,places.addressComponents'),
    body: JSON.stringify({ textQuery, languageCode: 'en', regionCode: 'IN', pageSize: 5 }),
  });
  return (data.places ?? [])
    .filter(p => p.id && p.addressComponents?.some(c => c.types?.includes('country') && c.longText === 'India'))
    .map(p => ({ placeId: p.id, title: p.displayName?.text ?? '', subtitle: p.formattedAddress ?? '' }));
}

export async function placeDetails(placeId: string, sessionToken: string, store = false): Promise<PlaceDetail> {
  const d = await call<DetailResponse>(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}`,
    { method: 'GET', headers: headers('id,displayName,formattedAddress,location' + (store ? ',addressComponents' : '')) },
  );
  if (!d.location) throw new MapsError('provider', 'That place has no map position');
  return {
    ...(store ? { addressComponents: d.addressComponents } : {}),
    placeId: d.id ?? placeId,
    name: d.displayName?.text ?? d.formattedAddress ?? 'Selected place',
    address: d.formattedAddress ?? '',
    latitude: d.location.latitude,
    longitude: d.location.longitude,
  };
}

type GeocodeResponse = { status: string; results?: { formatted_address: string }[] };

/** Address for a dropped pin; null if none (the pin's coordinates are still used). */
export async function addressForPin(p: LatLng): Promise<string | null> {
  const d = await call<GeocodeResponse>(
    `https://maps.googleapis.com/maps/api/geocode/json?latlng=${p.latitude},${p.longitude}&key=${encodeURIComponent(apiKey())}`,
    { method: 'GET', headers: headers() },
  );
  return d.results?.[0]?.formatted_address ?? null;
}

type RoutesResponse = {
  routes?: {
    distanceMeters?: number; duration?: string;
    legs?: { distanceMeters?: number; duration?: string }[];
    polyline?: { encodedPolyline?: string };
  }[];
};

const seconds = (d?: string) => (d ? Math.round(parseFloat(d.replace(/s$/, ''))) : 0);
const waypoint = (p: LatLng) => ({ location: { latLng: { latitude: p.latitude, longitude: p.longitude } } });

/** Driving route through the stops in order. */
export async function computeRoute(points: LatLng[]): Promise<RouteResult> {
  if (points.length < 2) return { distanceM: 0, durationS: 0, legs: [], path: points };
  const data = await call<RoutesResponse>('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: headers('routes.distanceMeters,routes.duration,routes.legs.distanceMeters,routes.legs.duration,routes.polyline.encodedPolyline'),
    body: JSON.stringify({
      origin: waypoint(points[0]),
      destination: waypoint(points[points.length - 1]),
      intermediates: points.slice(1, -1).map(waypoint),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE',
    }),
  });
  const r = data.routes?.[0];
  if (!r) throw new MapsError('provider', 'No driving route found between these stops');
  return {
    distanceM: r.distanceMeters ?? 0,
    durationS: seconds(r.duration),
    legs: (r.legs ?? []).map((l) => ({ distanceM: l.distanceMeters ?? 0, durationS: seconds(l.duration) })),
    path: r.polyline?.encodedPolyline ? decodePolyline(r.polyline.encodedPolyline) : points,
  };
}

/** Google encoded polyline -> points. */
export function decodePolyline(encoded: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  while (i < encoded.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do {
        b = encoded.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += delta; else lng += delta;
    }
    out.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return out;
}

// ---- Provider-free helpers ----

export function formatDistance(m: number | null | undefined): string {
  if (m == null) return '—';
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

export function formatDuration(s: number | null | undefined): string {
  if (s == null) return '—';
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Straight-line distance, used only to label "as the crow flies" when offline. */
export function straightLineM(a: LatLng, b: LatLng): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad, dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
