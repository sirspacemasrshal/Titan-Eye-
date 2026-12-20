// Assigned Store of a Service Job: any place, chosen the same way as a
// pickup / drop stop (saved or recent places, Google search, or a dropped pin).
// A newly found place is saved straight away, so the rest of the form can use it.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { db } from '@/db/powersync';
import { useAuth } from '@/lib/auth';
import { errorText } from '@/lib/errors';
import { nowIso } from '@/lib/ids';
import { isTitanStore } from '@/maps/assignedStore';
import { Icon } from '@/maps/PlaceSearch';
import { PlacePicker } from '@/maps/StopsEditor';
import { placeFromLocation, type PlaceRow, type StopPlace } from '@/maps/stops';
import { Banner } from './components';
import { colors } from './theme';

export type PlaceLocation = PlaceRow & {
  address: string | null; city: string | null; latitude: number | null; longitude: number | null; place_id: string | null;
  area: string | null; district: string | null; pin_code: string | null;
};

type Props = {
  places: PlaceLocation[]; // saved places that can be chosen
  value: string | null;
  onChange: (id: string | null, selected?: PlaceLocation) => void;
};

/** Saves a place found by search or pin (type: Titan Eye+ store when it is one). */
async function savePlace(p: StopPlace, userId: string | null): Promise<PlaceLocation> {
  const row: PlaceLocation = {
    id: p.locationId, type: p.placeId && isTitanStore(p.name) ? 'titan_store' : 'other', name: p.name,
    address: p.address, city: null, latitude: p.latitude, longitude: p.longitude, place_id: p.placeId,
    area: null, district: null, pin_code: null,
  };
  await db.execute(
    `INSERT OR IGNORE INTO locations (id, type, name, address, latitude, longitude, place_id, coords_source, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.type, row.name, row.address, row.latitude, row.longitude, row.place_id, p.coordsSource, userId, nowIso()],
  );
  return row;
}

export function AssignedPlacePicker({ places, value, onChange }: Props) {
  const { userId } = useAuth();
  const [choosing, setChoosing] = useState(!value);
  const [error, setError] = useState('');
  const current = places.find((p) => p.id === value);

  async function done(p: StopPlace | null) {
    setError('');
    if (!p) {
      if (value) setChoosing(false);
      return;
    }
    try {
      const saved = p.isNew ? await savePlace(p, userId) : places.find((l) => l.id === p.locationId);
      onChange(p.locationId, saved);
      setChoosing(false);
    } catch (e) {
      setError(`Could not save this place: ${errorText(e)}`);
    }
  }

  if (!choosing && value) {
    return (
      <View style={styles.box}>
        <View style={styles.row}>
          <Icon name="pin" />
          <View style={{ flex: 1 }}>
            <Text style={styles.main}>{current?.name ?? '…'}</Text>
            {current?.address ? <Text style={styles.detail}>{current.address}</Text> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Change assigned store" hitSlop={10}
            onPress={() => setChoosing(true)}>
            <Icon name="clear" />
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 8 }}>
      {error ? <Banner tone="warn">{error}</Banner> : null}
      <PlacePicker places={places} current={current ? placeFromLocation(current) : null} taken={new Set()} onDone={done}
        cancellable={!!value} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: 26, borderWidth: 1, borderColor: colors.border, elevation: 2 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  main: { fontSize: 16, color: colors.text, fontWeight: '500' },
  detail: { fontSize: 13, color: colors.muted, marginTop: 3 },
});
