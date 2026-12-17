// A Service Job's planned route on the phone (works offline from synced data):
// stops in order, what is picked up and dropped at each, and whether each drop
// has been recorded by a handover. Planning never moves custody; the ✓ marks
// come only from recorded handovers.
import { useQuery } from '@powersync/react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { useDeliveries } from '@/db/queries';
import { formatDistance, formatDuration } from '@/maps/provider';
import { RouteMap } from '@/maps/RouteMap';
import { draftsFromRows, type PlaceRow, routeTotals, stopPoint, type StopRow, stopTypeLabel } from '@/maps/stops';
import { Body, Card, Screen, styles } from '@/ui/components';
import { colors, space } from '@/ui/theme';

type Allocated = { kind: 'unit' | 'item'; asset_id: string; name: string; pickup_stop_id: string | null; drop_stop_id: string | null };

export default function JobRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: rows } = useQuery<StopRow>(
    `SELECT id, seq, stop_type, location_id, address, latitude, longitude, place_id, coords_source, leg_distance_m, leg_duration_s
     FROM assignment_stops WHERE assignment_id = ? AND deleted_at IS NULL ORDER BY seq`, [id]);
  const { data: places } = useQuery<PlaceRow>(
    'SELECT id, type, name, address, city, latitude, longitude, place_id FROM locations');
  const { data: allocated } = useQuery<Allocated>(
    `SELECT 'unit' AS kind, cu.id AS asset_id, 'Chair Unit ' || cu.titan_ref_id AS name, acu.pickup_stop_id, acu.drop_stop_id
       FROM assignment_chair_units acu JOIN chair_units cu ON cu.id = acu.chair_unit_id
      WHERE acu.assignment_id = ? AND acu.deleted_at IS NULL
     UNION ALL
     SELECT 'item', e.id, ec.name || COALESCE(' — ' || e.label, ''), ai.pickup_stop_id, ai.drop_stop_id
       FROM assignment_items ai JOIN equipment e ON e.id = ai.equipment_id JOIN equipment_catalog ec ON ec.id = e.catalog_id
      WHERE ai.assignment_id = ? AND ai.deleted_at IS NULL`, [id, id]);
  const { data: deliveries } = useDeliveries(id);

  const stops = draftsFromRows(rows, places);
  const totals = routeTotals(stops);
  const delivered = (assetId: string, locationId: string) =>
    deliveries.some((d) => d.asset_id === assetId && d.to_location_id === locationId);

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Route' }} />
      {stops.length === 0 ? <Body muted>This Service Job has no route stops.</Body> : null}
      {stops.length ? (
        <Card>
          <RouteMap stops={stops.flatMap((s, i) => {
            const p = stopPoint(s);
            return p ? [{ seq: i + 1, title: s.place?.name ?? '', ...p }] : [];
          })} />
          {totals ? <Text style={styles.body}>Planned: {formatDistance(totals.distanceM)}, about {formatDuration(totals.durationS)} driving</Text>
            : <Body muted>Distance and time were not calculated for this route.</Body>}
        </Card>
      ) : null}
      {stops.map((s, i) => {
        const pickups = allocated.filter((a) => a.pickup_stop_id === s.key);
        const drops = allocated.filter((a) => a.drop_stop_id === s.key);
        return (
          <Card key={s.key}>
            <Text style={styles.navTitle}>Stop {i + 1} · {stopTypeLabel[s.stopType]}</Text>
            <Text style={styles.body}>{s.place?.name}</Text>
            {s.place?.address ? <Body muted>{s.place.address}</Body> : null}
            {i < stops.length - 1 && s.legDistanceM != null
              ? <Body muted>Next stop: {formatDistance(s.legDistanceM)}, about {formatDuration(s.legDurationS)}</Body> : null}
            {pickups.length ? (
              <View style={{ gap: space.xs }}>
                <Text style={styles.label}>Pick up here</Text>
                {pickups.map((a) => <Body key={a.asset_id}>• {a.name}</Body>)}
              </View>
            ) : null}
            {drops.length ? (
              <View style={{ gap: space.xs }}>
                <Text style={styles.label}>Drop here</Text>
                {drops.map((a) => {
                  const done = !!s.place && delivered(a.asset_id, s.place.locationId);
                  return (
                    <Text key={a.asset_id} style={[styles.body, { color: done ? colors.present : colors.text }]}>
                      {done ? '✓' : '•'} {a.name}{done ? ' (handover recorded)' : ''}
                    </Text>
                  );
                })}
              </View>
            ) : null}
            {!pickups.length && !drops.length ? <Body muted>No equipment allocated to this stop.</Body> : null}
          </Card>
        );
      })}
      <Body muted>A ✓ appears only when the handover at that stop is recorded. Planning a stop does not move custody.</Body>
    </Screen>
  );
}
