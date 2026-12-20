import { registration, searchStores } from '../src/maps/assignedStore';
// Route stop rules and the maps provider, with Google responses mocked (no
// network, no key, no billing). Usage: npx tsx scripts/test-maps.ts
import {
  __setHttpForTests, computeRoute, decodePolyline, formatDistance, formatDuration, MapsError, placeDetails, searchPlaces,
} from '../src/maps/provider';
import {
  allocationProblem, defaultAllocation, moveStop, newStop, pruneAllocation, removeStop, routeTotals, type StopDraft,
  stopProblems, updateStop,
} from '../src/maps/stops';

let failures = 0;
const check = (ok: boolean, label: string, extra?: unknown) => {
  console.log(`${ok ? 'ok    ' : 'FAIL  '} ${label}${ok || extra === undefined ? '' : ` — ${JSON.stringify(extra)}`}`);
  if (!ok) failures++;
};

const branch = {
  placeId: 'sample', name: 'Titan Eye+ at VR Mall', address: 'Mall, street, landmark', latitude: 13, longitude: 80,
  addressComponents: [
    { longText: 'Anna Nagar', types: ['sublocality_level_1'] },
    { longText: 'Chennai', types: ['administrative_area_level_3'] },
    { longText: '600040', types: ['postal_code'] },
  ],
};
const fields = registration('sample', branch);
check(fields?.p_area === 'Anna Nagar' && fields.p_district === 'Chennai' && fields.p_pin === '600040', 'Structured store address excludes landmarks');
check(!registration('sample', { ...branch, addressComponents: [] }), 'Incomplete store details rejected');
check(!registration('sample', { ...branch, name: 'Other shop' }), 'Unrelated store rejected');
check(!registration('different', branch), 'Place ID must match selected suggestion');


const place = (id: string, type = 'titan_store', lat: number | null = 28.6) => ({
  locationId: id, isNew: false, type, name: id, address: null, latitude: lat, longitude: lat == null ? null : 77.2,
  placeId: null, coordsSource: null,
});
const stop = (key: string, stopType: StopDraft['stopType'], id: string | null): StopDraft =>
  ({ ...newStop(key, stopType), place: id ? place(id) : null });

async function main() {
  console.log('— Stop list');
  const route = [stop('a', 'pickup', 'StoreA'), stop('b', 'both', 'Site'), stop('c', 'drop', 'Munirka')];
  check(stopProblems(route).length === 0, 'Pickup, Both, Drop is a valid route', stopProblems(route));
  check(stopProblems([stop('a', 'pickup', 'StoreA')]).some((p) => p.includes('at least two')), 'One stop is not a route');
  check(stopProblems([...route, stop('d', 'drop', 'StoreA')]).some((p) => p.includes('same place')), 'The same place twice is refused');
  check(stopProblems([stop('a', 'drop', 'X'), stop('b', 'drop', 'Y')]).some((p) => p.includes('first stop must be a Pickup')), 'The route starts with a pickup');
  check(stopProblems([stop('a', 'pickup', 'X'), stop('b', 'pickup', 'Y')]).some((p) => p.includes('last stop must be a Drop')), 'The route ends with a drop');
  check(stopProblems([stop('a', 'pickup', 'X'), stop('b', 'drop', null)]).some((p) => p.includes('Stop 2: choose')), 'Every stop needs a place');

  console.log('— Reorder, remove, allocation');
  const moved = moveStop(route, 2, -1);
  check(moved.map((s) => s.key).join() === 'a,c,b', 'Move a stop up');
  check(moveStop(route, 0, -1) === route, 'The first stop cannot move up');
  const legs = route.map((s) => ({ ...s, legDistanceM: 1000, legDurationS: 120 }));
  check(routeTotals(legs)?.distanceM === 2000 && routeTotals(legs)?.durationS === 240, 'Totals add the legs (last stop has none)');
  check(moveStop(legs, 1, 1).every((s) => s.legDistanceM == null), 'Reordering clears distance and time (must be recalculated)');
  check(updateStop(legs, 'b', { stopType: 'drop' })[0].legDistanceM === 1000, 'Changing a stop type keeps the route figures');
  check(updateStop(legs, 'b', { place: place('Other') })[0].legDistanceM == null, 'Changing a place clears them');

  check(defaultAllocation(route).pickupKey === 'a' && defaultAllocation(route).dropKey === 'b', 'Default: first pickup, then the next drop');
  check(allocationProblem(route, { pickupKey: 'a', dropKey: 'c' }, true) === null, 'Pick up at 1, drop at 3 is fine');
  check(!!allocationProblem(route, { pickupKey: 'c', dropKey: 'b' }, true)?.includes('Drop stop'), 'Nothing is picked up at a Drop stop');
  check(!!allocationProblem([...moved.slice(0,2),route[1],stop('d','drop','Site2')], { pickupKey: 'b', dropKey: 'c' }, true)?.includes('before'), 'A drop cannot come before its pickup');
  check(allocationProblem(route, { pickupKey: null, dropKey: null }, false) === null, 'Not transported is fine when allowed');
  check(!!allocationProblem(route, { pickupKey: null, dropKey: null }, true), 'Not transported is refused when it must travel');
  const pruned = pruneAllocation(removeStop(route, 'c'), { pickupKey: 'a', dropKey: 'c' });
  check(pruned.pickupKey === 'a' && pruned.dropKey === null, 'Removing a stop clears allocations to it');

  console.log('— Provider (mocked Google responses)');
  const calls: { url: string; init: RequestInit }[] = [];
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  __setHttpForTests((async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('places:autocomplete')) {
      return reply({ suggestions: [{ placePrediction: { placeId: 'P1', text: { text: 'Saket, New Delhi' },
        structuredFormat: { mainText: { text: 'Saket' }, secondaryText: { text: 'New Delhi, Delhi' } } } }] });
    }
    if (url.includes('/places/P1')) {
      return reply({ id: 'P1', displayName: { text: 'Saket' }, formattedAddress: 'Saket, New Delhi 110017', location: { latitude: 28.52, longitude: 77.21 } });
    }
    if (url.includes('computeRoutes')) {
      return reply({ routes: [{ distanceMeters: 25300, duration: '3120s', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
        legs: [{ distanceMeters: 10300, duration: '1320s' }, { distanceMeters: 15000, duration: '1800s' }] }] });
    }
    return reply({ error: 'unknown' }, 404);
  }) as typeof fetch);

  check((await searchPlaces('Sa', 'tok')).length === 0 && calls.length === 0, 'Fewer than 3 letters: no search (no cost)');
  const found = await searchPlaces('Saket', 'tok');
  check(found[0]?.placeId === 'P1' && found[0].title === 'Saket' && found[0].subtitle === 'New Delhi, Delhi', 'Address search returns suggestions');
  const sent = JSON.parse(String(calls[0].init.body));
  check(sent.includedRegionCodes?.[0] === 'in' && sent.sessionToken === 'tok', 'Search is limited to India and uses a session token');
  const d = await placeDetails('P1', 'tok');
  check(d.latitude === 28.52 && d.address.includes('110017'), 'Place details give address and position');
  check((calls[1].init.headers as Record<string, string>)['X-Goog-FieldMask'] === 'id,displayName,formattedAddress,location',
    'Place details ask only for the fields used (cheapest tier)');
  const r = await computeRoute([{ latitude: 28.6, longitude: 77.2 }, { latitude: 28.52, longitude: 77.21 }, { latitude: 28.55, longitude: 77.17 }]);
  check(r.distanceM === 25300 && r.durationS === 3120 && r.legs.length === 2 && r.legs[1].durationS === 1800, 'Route: total and per-leg distance/time');
  check(JSON.parse(String(calls[2].init.body)).intermediates.length === 1, 'Route goes through the middle stop in order');
  check(r.path.length === 3 && Math.abs(r.path[0].latitude - 38.5) < 1e-6, 'Route line is decoded');
  check(decodePolyline('_p~iF~ps|U')[0].longitude === -120.2, 'Polyline decoding matches Google’s example');
  check(formatDistance(25300) === '25 km' && formatDistance(950) === '950 m' && formatDuration(3120) === '52 min' && formatDuration(4000) === '1 h 7 min',
    'Distance and time are shown plainly');

  const storeCalls: string[] = [];
  __setHttpForTests((async (url: string) => {
    storeCalls.push(url);
    const addressComponents = [{ types: ['country'], longText: 'India' }];
    return Response.json(url.endsWith('searchText') ? { places: [
      { id: 'kundli', displayName: { text: 'Titan Eye+ at Sonipat, Kundli' }, addressComponents },
      { id: 'other', displayName: { text: 'Titan World' }, addressComponents },
    ] } : {});
  }) as typeof fetch);
  const matches = await searchStores('Titan Eye+ Kundli', 'tok');
  check(matches.length === 1 && matches[0].placeId === 'kundli', 'Missing autocomplete branch recovered by text search');
  await searchStores('Titan Eye+', 'tok');
  check(storeCalls.length === 3, 'Brand-only input requests suggestions');
  __setHttpForTests((async () => { throw new TypeError('Network request failed'); }) as typeof fetch);
  let reason = '';
  try { await searchPlaces('Saket', 'tok'); } catch (e) { reason = e instanceof MapsError ? e.reason : 'other'; }
  check(reason === 'offline', 'No network gives a clear "offline" message');
  __setHttpForTests((async () => new Response('denied', { status: 403 })) as typeof fetch);
  try { await searchPlaces('Saket', 'tok'); } catch (e) { reason = e instanceof MapsError ? e.reason : 'other'; }
  check(reason === 'provider', 'A rejected key is reported, not hidden');
  __setHttpForTests(fetch, '');
  try { await computeRoute([{ latitude: 1, longitude: 1 }, { latitude: 2, longitude: 2 }]); } catch (e) { reason = e instanceof MapsError ? e.reason : 'other'; }
  check(reason === 'not_configured', 'Without a key nothing is sent to Google');

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll route and maps checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
