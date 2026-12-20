import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { Banner, Body, Button, Card, Choice, Field, Label, Row, styles } from '@/ui/components';
import { space } from '@/ui/theme';
import { branchLabel, isTitanStore } from './assignedStore';
import { locationId, nameKey, visiblePlace } from './locationIdentity';
import {
  addressForPin,
  type LatLng,
  newSessionToken,
  placeDetails,
  type PlaceSuggestion,
  searchPlaces,
} from './provider';
import { PlaceSearch } from './PlaceSearch';
import { useRecents } from './useRecents';
import { RouteMap } from './RouteMap';
import {
  endpoints,
  moveStop,
  newStop,
  type PlaceRow,
  placeFromLocation,
  removeStop,
  type StopDraft,
  type StopPlace,
  stopPoint,
  stopTypeLabel,
  type StopType,
  updateStop,
} from './stops';

type Props = {
  stops: StopDraft[];
  onChange: (stops: StopDraft[]) => void;
  places: PlaceRow[]; // saved locations (not the vehicle)
  allocatedKeys: Set<string>; // stops with equipment allocated
  newId: () => string;
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function StopsEditor({ stops, onChange, places, allocatedKeys, newId }: Props) {
  const [editing, setEditing] = useState<string | null>(stops.find((s) => !s.place)?.key ?? null);
  const change = (next: StopDraft[]) => onChange(endpoints(next));
  const points = stops.map(stopPoint);

  return (
    <View style={{ gap: space.md }}>
      {stops.map((s, i) => (
        <Card key={s.key}>
          <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <Text style={styles.navTitle}>
              Stop {i + 1} · {stopTypeLabel[s.stopType]}
            </Text>
            <Row>
              <Button title="↑" variant="secondary" disabled={i === 0} onPress={() => change(moveStop(stops, i, -1))} />
              <Button
                title="↓"
                variant="secondary"
                disabled={i === stops.length - 1}
                onPress={() => change(moveStop(stops, i, 1))}
              />
              <Button
                title="Remove"
                variant="secondary"
                disabled={stops.length <= 2}
                onPress={() => change(removeStop(stops, s.key))}
              />
            </Row>
          </Row>
          {allocatedKeys.has(s.key) ? (
            <Body muted>Equipment is allocated to this stop; removing it clears that choice.</Body>
          ) : null}
          {i > 0 && i < stops.length - 1 ? (
            <Choice
              options={(['pickup', 'drop', 'both'] as StopType[]).map((t) => ({ value: t, label: stopTypeLabel[t] }))}
              value={s.stopType}
              onChange={(stopType) => change(updateStop(stops, s.key, { stopType }))}
            />
          ) : null}
          {s.place ? (
            <View>
              <Text style={styles.body}>
                {s.place.name}
                {s.place.isNew ? ' (new place)' : ''}
              </Text>
              {s.place.address ? <Body muted>{s.place.address}</Body> : null}
              <Body muted>
                {points[i]
                  ? `Map position: ${points[i]!.latitude.toFixed(5)}, ${points[i]!.longitude.toFixed(5)}`
                  : 'No map position yet'}
              </Body>
            </View>
          ) : null}
          {editing === s.key ? (
            <PlacePicker
              places={places}
              current={s.place}
              taken={new Set(stops.filter((x) => x.key !== s.key && x.place).map((x) => x.place!.locationId))}
              onDone={(place) => {
                if (place) change(updateStop(stops, s.key, { place }));
                setEditing(null);
              }}
            />
          ) : (
            <>
            {s.place && points[i] ? <RouteMap stops={[]} pin={points[i]} height={280}/> : null}
            <Button
              title={s.place ? 'Change place' : 'Choose place'}
              variant="secondary"
              onPress={() => setEditing(s.key)}
            /></>
          )}
        </Card>
      ))}
      <Button
        title="+ Add Stop"
        variant="secondary"
        onPress={() => {
          const key = newId();
          change([...stops, newStop(key, 'drop')]);
          setEditing(key);
        }}
      />
    </View>
  );
}

export function PlacePicker({
  places,
  current,
  taken,
  onDone,
  cancellable = true,
}: {
  places: PlaceRow[];
  current: StopPlace | null;
  taken: Set<string>;
  onDone: (p: StopPlace | null) => void;
  cancellable?: boolean;
}) {
  const { userId } = useAuth();
  const {history,remember}=useRecents(userId??'');
  const [query, setQuery] = useState('');
  const [open, updateOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [error, setError] = useState('');
  const [candidate, setCandidate] = useState<StopPlace | null>(null);
  const [busy, setBusy] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const version = useRef(0);
  const session = useRef(newSessionToken());
  useEffect(() => {
    if (!open || query.trim().length < 3) return;
    let active = true;
    const timer = setTimeout(() => {
      searchPlaces(query, session.current).then(
        (rows) => {
          if (active) setSuggestions(rows);
        },
        (e) => {
          if (active) setError(errText(e));
        },
      );
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, open]);
  const setOpen=useCallback((value:boolean)=>{updateOpen(value);if(!value){setQuery('');setSuggestions([])}},[]);
  const available = places.filter((p) => visiblePlace(p) && !taken.has(p.id));
  function resolve(p: StopPlace) {
    const saved = places.find((l) => l.id === p.locationId || (p.placeId && p.placeId === l.place_id));
    return saved ? { ...p, locationId: saved.id, type: saved.type, isNew: false, name: saved.name } : p;
  }
  const recent = history
    .map(resolve)
    .filter((p) => !taken.has(p.locationId) && (p.isNew || available.some((l) => l.id === p.locationId)));
  const matches = (p: StopPlace) => nameKey(p.name + ' ' + (p.address ?? '')).includes(nameKey(query));
  const saved = available
    .filter((l) => !suggestions.some((r) => r.placeId === l.place_id))
    .map(placeFromLocation)
    .filter(matches);
  function finish(p: StopPlace) {
    const result = resolve(p);
    if (taken.has(result.locationId)) {
      setError('That place is already another stop.');
      return;
    }
    if(userId)void remember(result).catch(()=>console.warn('Unable to save recent place locally'));
    Keyboard.dismiss();
    onDone(result);
  }
  function preview(p: StopPlace) {
    version.current++;
    setGeocoding(false);
    setError('');
    setOpen(false);
    Keyboard.dismiss();
    setCandidate(p);
  }
  async function select(s: PlaceSuggestion) {
    setBusy(true);
    setError('');
    setOpen(false);
    Keyboard.dismiss();
    try {
      const d = await placeDetails(s.placeId, session.current, isTitanStore(s.title));
      const p = resolve({
        locationId: locationId('google:' + d.placeId),
        isNew: true,
        type: 'other',
        name: branchLabel(d) || d.name || s.title,
        address: d.address || s.subtitle,
        latitude: d.latitude,
        longitude: d.longitude,
        placeId: d.placeId,
        coordsSource: 'google',
      });
      if (taken.has(p.locationId)) throw new Error('That place is already another stop.');
      finish(p);
    } catch (e) {
      setError(errText(e));
    } finally {
      session.current = newSessionToken();
      setBusy(false);
    }
  }
  function move(point: LatLng) {
    if (!candidate) return;
    const request = ++version.current;
    setCandidate({ ...candidate, ...point, coordsSource: 'pin', address: null });
    setGeocoding(true);
    addressForPin(point)
      .then((address) => {
        if (request === version.current) setCandidate((p) => p && { ...p, address });
      })
      .catch(() => {})
      .finally(() => {
        if (request === version.current) setGeocoding(false);
      });
  }
  function confirm(p: StopPlace) {
    if (!p.name.trim()) p={...p,name:p.address?.trim()||'Dropped pin'};
    if (!p.placeId && p.isNew) {
      const same = places.find(
        (l) => l.latitude === p.latitude && l.longitude === p.longitude,
      );
      if (same) return finish(placeFromLocation(same));
      p = { ...p, locationId: locationId('pin:' + p.latitude + ',' + p.longitude) };
    }
    finish({ ...p, name: p.name.trim() });
  }
  const pin =
    candidate?.latitude != null && candidate.longitude != null
      ? { latitude: candidate.latitude, longitude: candidate.longitude }
      : null;
  const point=pin??(!candidate&&current?.latitude!=null&&current.longitude!=null?{latitude:current.latitude,longitude:current.longitude}:null);
  return (<View style={{gap:space.sm}}>
    <Label>Choose place</Label>
    <PlaceSearch open={open} setOpen={setOpen} query={query} change={v=>{setQuery(v);setSuggestions([]);setError('')}}
      history={recent} saved={saved} suggestions={suggestions} error={error} busy={busy}
      select={select} choose={finish} drop={()=>preview({locationId:'',isNew:true,type:'other',name:'',address:null,latitude:null,longitude:null,placeId:null,coordsSource:'pin'})}>
      <RouteMap stops={[]} pin={point} onPick={candidate&&!open?move:undefined} height={280}/>
    </PlaceSearch>
      {busy ? <Body muted>Getting the place…</Body> : null}
      {error && !open ? <Banner tone="warn">{error}</Banner> : null}
      {!open && !candidate && current ? (
        <Button title="Adjust pin" variant="secondary" onPress={() => preview(current)} />
      ) : null}
      {!open && candidate && !busy ? (
        <View style={{ gap: space.sm }}>
          <Body muted>Tap the map to place or adjust the pin.</Body>

          {pin ? (
            <Body muted>
              {pin.latitude.toFixed(5)}, {pin.longitude.toFixed(5)}
            </Body>
          ) : null}
          <Field
            label="Place name"
            value={candidate.name}
            editable={candidate.isNew}
            onChangeText={(name) => setCandidate({ ...candidate, name })}
          />
          <Field
            label="Address"
            value={candidate.address ?? ''}
            multiline
            onChangeText={(address) => {
              version.current++;
              setGeocoding(false);
              setCandidate({ ...candidate, address });
            }}
          />
          <Button
            title={geocoding ? 'Looking up address…' : 'Confirm location'}
            disabled={geocoding || !pin}
            onPress={() => confirm(candidate)}
          />
        </View>
      ) : null}
      {cancellable ? <Button title="Cancel" variant="secondary" onPress={() => onDone(null)} /> : null}
    </View>
  );
}
