// "Add Stop" route editor, used by the phone New Service Job form and the web
// admin form. Each stop: Pickup / Drop / Both, and a place chosen from saved
// Titan Eye+ stores, Munirka Godown (and other company places), other saved
// places, an address search, or a pin on the map.
// Planning only: nothing here changes custody.
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Banner, Body, Button, Card, Choice, Field, Label, Row, styles } from '@/ui/components';
import { colors, space } from '@/ui/theme';

import {
  addressForPin, computeRoute, formatDistance, formatDuration, type LatLng, MapsError, mapsConfigured,
  newSessionToken, placeDetails, type PlaceSuggestion, searchPlaces,
} from './provider';
import { RouteMap } from './RouteMap';
import {
  moveStop, newStop, type PlaceRow, placeFromLocation, removeStop, routeTotals, type StopDraft, type StopPlace,
  stopPoint, stopTypeLabel, type StopType, updateStop,
} from './stops';

type Props = {
  stops: StopDraft[];
  onChange: (stops: StopDraft[]) => void;
  places: PlaceRow[]; // saved locations (not the vehicle)
  allocatedKeys: Set<string>; // stops with equipment allocated
  newId: () => string;
};

const errText = (e: unknown) => (e instanceof MapsError || e instanceof Error ? e.message : String(e));

export function StopsEditor({ stops, onChange, places, allocatedKeys, newId }: Props) {
  const [editing, setEditing] = useState<string | null>(stops.find((s) => !s.place)?.key ?? null);
  const [path, setPath] = useState<LatLng[] | null>(null);
  const [routeBusy, setRouteBusy] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const change = (next: StopDraft[]) => {
    setPath(null); // the drawn route no longer matches
    onChange(next);
  };
  const points = stops.map(stopPoint);
  const missing = stops.map((s, i) => (points[i] ? null : i + 1)).filter((x): x is number => x != null);
  const totals = routeTotals(stops);

  const calculate = async () => {
    if (missing.length) return;
    setRouteBusy(true);
    setRouteError(null);
    try {
      const r = await computeRoute(points as LatLng[]);
      setPath(r.path);
      onChange(stops.map((s, i) => ({
        ...s,
        legDistanceM: i < r.legs.length ? r.legs[i].distanceM : null,
        legDurationS: i < r.legs.length ? r.legs[i].durationS : null,
      })));
    } catch (e) {
      setRouteError(errText(e));
    } finally {
      setRouteBusy(false);
    }
  };

  return (
    <View style={{ gap: space.md }}>
      {stops.map((s, i) => (
        <Card key={s.key}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={styles.navTitle}>Stop {i + 1} · {stopTypeLabel[s.stopType]}</Text>
            <Row>
              <Button title="↑" variant="secondary" disabled={i === 0} onPress={() => change(moveStop(stops, i, -1))} />
              <Button title="↓" variant="secondary" disabled={i === stops.length - 1} onPress={() => change(moveStop(stops, i, 1))} />
              <Button title="Remove" variant="secondary" disabled={stops.length <= 1} onPress={() => change(removeStop(stops, s.key))} />
            </Row>
          </Row>
          {allocatedKeys.has(s.key) ? <Body muted>Equipment is allocated to this stop; removing it clears that choice.</Body> : null}
          <Choice options={(['pickup', 'drop', 'both'] as StopType[]).map((t) => ({ value: t, label: stopTypeLabel[t] }))}
            value={s.stopType} onChange={(stopType) => change(updateStop(stops, s.key, { stopType }))} />
          {s.place ? (
            <View>
              <Text style={styles.body}>{s.place.name}{s.place.isNew ? ' (new place)' : ''}</Text>
              {s.place.address ? <Body muted>{s.place.address}</Body> : null}
              <Body muted>{points[i] ? `Map position: ${points[i]!.latitude.toFixed(5)}, ${points[i]!.longitude.toFixed(5)}` : 'No map position yet'}</Body>
              {i < stops.length - 1 && s.legDistanceM != null ? (
                <Body muted>To stop {i + 2}: {formatDistance(s.legDistanceM)}, about {formatDuration(s.legDurationS)}</Body>
              ) : null}
            </View>
          ) : null}
          {editing === s.key ? (
            <PlacePicker
              places={places}
              current={s.place}
              taken={new Set(stops.filter((x) => x.key !== s.key && x.place).map((x) => x.place!.locationId))}
              newId={newId}
              onDone={(place) => {
                if (place) change(updateStop(stops, s.key, { place }));
                setEditing(null);
              }}
            />
          ) : (
            <Button title={s.place ? 'Change place' : 'Choose place'} variant="secondary" onPress={() => setEditing(s.key)} />
          )}
        </Card>
      ))}
      <Button title="+ Add Stop" variant="secondary" onPress={() => {
        const key = newId();
        change([...stops, newStop(key, 'drop')]);
        setEditing(key);
      }} />

      <Card>
        <Title2>Route</Title2>
        <RouteMap
          stops={stops.flatMap((s, i) => (points[i] ? [{ seq: i + 1, title: s.place?.name ?? '', ...points[i]! }] : []))}
          path={path}
        />
        {missing.length ? <Body muted>Stop {missing.join(', ')} has no map position, so it is not on the map. Set a pin for it to include it in the route.</Body> : null}
        {totals ? <Text style={styles.body}>Total: {formatDistance(totals.distanceM)}, about {formatDuration(totals.durationS)} driving</Text> : null}
        {routeError ? <Banner tone="warn">Route not calculated: {routeError}</Banner> : null}
        <Button title={totals ? 'Recalculate distance & time' : 'Calculate distance & time'} variant="secondary"
          busy={routeBusy} disabled={!mapsConfigured() || missing.length > 0 || stops.length < 2} onPress={calculate} />
        {!mapsConfigured() ? <Body muted>Distance and time need a Google Maps key and a network connection.</Body> : null}
      </Card>
    </View>
  );
}

function Title2({ children }: { children: string }) {
  return <Text style={styles.navTitle}>{children}</Text>;
}

type Mode = 'saved' | 'search' | 'pin';

/** Choose a stop's place. Saved places work offline; search and pin need the network for addresses. */
function PlacePicker({ places, current, taken, newId, onDone }: {
  places: PlaceRow[];
  current: StopPlace | null;
  taken: Set<string>;
  newId: () => string;
  onDone: (p: StopPlace | null) => void;
}) {
  const [mode, setMode] = useState<Mode>('saved');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [pinName, setPinName] = useState('');
  const [pinAddress, setPinAddress] = useState('');
  const session = useRef(newSessionToken());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const available = places.filter((p) => p.type !== 'company_vehicle' && !taken.has(p.id));
  const groups: { label: string; list: PlaceRow[] }[] = [
    { label: 'Titan Eye+ stores', list: available.filter((p) => p.type === 'titan_store') },
    { label: 'Company places (Munirka Godown, office)', list: available.filter((p) => p.type === 'company_office') },
    { label: 'Other saved places', list: available.filter((p) => p.type === 'other') },
  ];

  const onQuery = (text: string) => {
    setQuery(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      searchPlaces(text, session.current).then((s) => { setSuggestions(s); setSearchError(null); },
        (e) => { setSuggestions([]); setSearchError(errText(e)); });
    }, 400);
  };

  const pickSuggestion = async (s: PlaceSuggestion) => {
    setBusy(true);
    try {
      const d = await placeDetails(s.placeId, session.current);
      session.current = newSessionToken();
      const saved = places.find((p) => p.place_id === d.placeId);
      if (saved) {
        if (taken.has(saved.id)) throw new Error('That place is already another stop');
        onDone(placeFromLocation(saved));
      } else {
        onDone({ locationId: newId(), isNew: true, type: 'other', name: s.title || d.name, address: d.address || s.subtitle,
          latitude: d.latitude, longitude: d.longitude, placeId: d.placeId, coordsSource: 'google' });
      }
    } catch (e) {
      setSearchError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const dropPin = (p: LatLng) => {
    setPin(p);
    addressForPin(p).then((a) => { if (a) setPinAddress(a); }, () => { /* offline: type it */ });
  };

  // A saved place without a map position can get one from a pin (kept on this stop).
  const pinForCurrent = current && !current.isNew && current.latitude == null;

  return (
    <View style={{ gap: space.sm, borderTopWidth: 1, borderColor: colors.border, paddingTop: space.sm }}>
      <Choice<Mode>
        options={[{ value: 'saved', label: 'Saved place' }, { value: 'search', label: 'Search address' }, { value: 'pin', label: 'Pin on map' }]}
        value={mode} onChange={setMode} />

      {mode === 'saved' ? groups.map((g) => (g.list.length ? (
        <View key={g.label}>
          <Label>{g.label}</Label>
          <Choice options={g.list.map((p) => ({ value: p.id, label: p.name }))} value={current?.locationId ?? null}
            onChange={(id) => onDone(placeFromLocation(places.find((p) => p.id === id)!))} />
        </View>
      ) : null)) : null}

      {mode === 'search' ? (
        <View style={{ gap: space.xs }}>
          {!mapsConfigured() ? <Banner tone="warn">Address search needs a Google Maps key. Use a saved place for now.</Banner> : null}
          <Field label="Address or place name" value={query} onChangeText={onQuery} autoCorrect={false} />
          {searchError ? <Banner tone="warn">{searchError}</Banner> : null}
          {busy ? <Body muted>Getting the place…</Body> : null}
          {suggestions.map((s) => (
            <Pressable key={s.placeId} onPress={() => pickSuggestion(s)} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border }}>
              <Text style={styles.body}>{s.title}</Text>
              {s.subtitle ? <Body muted>{s.subtitle}</Body> : null}
            </Pressable>
          ))}
        </View>
      ) : null}

      {mode === 'pin' ? (
        <View style={{ gap: space.xs }}>
          <Body muted>Tap the map where the stop is.</Body>
          <RouteMap stops={[]} pin={pin} onPick={dropPin} height={280} />
          {pin ? <Body muted>Position: {pin.latitude.toFixed(5)}, {pin.longitude.toFixed(5)}</Body> : null}
          {pinForCurrent ? (
            <Button title={`Use this position for ${current!.name}`} disabled={!pin}
              onPress={() => onDone({ ...current!, latitude: pin!.latitude, longitude: pin!.longitude, coordsSource: 'pin' })} />
          ) : null}
          <Field label="Name of the place (for a new place)" value={pinName} onChangeText={setPinName} />
          <Field label="Address" value={pinAddress} onChangeText={setPinAddress} multiline />
          <Button title="Save as a new place" disabled={!pin || !pinName.trim()}
            onPress={() => onDone({ locationId: newId(), isNew: true, type: 'other', name: pinName.trim(),
              address: pinAddress.trim() || null, latitude: pin!.latitude, longitude: pin!.longitude, placeId: null, coordsSource: 'pin' })} />
        </View>
      ) : null}

      <Button title="Cancel" variant="secondary" onPress={() => onDone(null)} />
    </View>
  );
}
