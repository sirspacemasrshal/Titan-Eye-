// One assignment's full record, from this device's database. Used by the
// management screens (with management actions) and by the engineers'
// read-only Service history.
import * as Print from 'expo-print';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Platform, Text, View } from 'react-native';

import { formatDistance, formatDuration } from '@/maps/provider';
import { RouteMap } from '@/maps/RouteMap';
import { draftsFromRows, routeTotals, stopPoint, stopTypeLabel } from '@/maps/stops';
import { Banner, Body, Button, Card, Label, Row, Screen, styles, Title } from '@/ui/components';
import {
  conditionColor, conditionLabel, documentKindLabel, documentStatusLabel, handlingLabel, partyLabel, phaseLabel,
  serviceCategoryLabel, serviceTypesText, type ServiceType, statusLabel, workLabel,
} from '@/ui/labels';
import {
  type AssignmentRecord, type Bucket, loadAssignment, loadReferenceData, type ReferenceData, setStatus, signedUrl,
  type Status, verifyDocument,
} from './api';
import { colors, space } from '@/ui/theme';

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : '—');

/** Yes/no question: the browser's dialog on the web, an alert on the phone. */
function confirmAction(question: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(question));
  return new Promise((resolve) => Alert.alert(question, undefined, [
    { text: 'No', style: 'cancel', onPress: () => resolve(false) },
    { text: 'Yes', onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

/** Private evidence file shown through a short-lived signed link. */
function Evidence({ bucket, path, height = 140 }: { bucket: Bucket; path: string | null; height?: number }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    if (path) signedUrl(bucket, path).then((u) => { if (active) setUrl(u); });
    return () => { active = false; };
  }, [bucket, path]);
  if (!path) return <Body muted>None</Body>;
  if (url === undefined) return <ActivityIndicator />;
  if (!url) return <Body muted>Not on this device (import it from the device that made it)</Body>;
  if (/\.pdf$/i.test(path)) {
    // The phone opens a local PDF in the print preview; the browser in a new tab.
    const open = () => void (Platform.OS === 'web' ? Linking.openURL(url) : Print.printAsync({ uri: url }));
    return <Button title="Open PDF" variant="secondary" onPress={open} />;
  }
  return <Image source={{ uri: url }} style={{ width: height * 1.6, height, borderRadius: 6, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border }} resizeMode="contain" />;
}

function Cond({ value }: { value: string | null | undefined }) {
  return <Text style={{ fontWeight: '700', color: conditionColor(value) }}>{value ? (conditionLabel[value] ?? value) : 'not recorded'}</Text>;
}

export function AssignmentRecordView({ id, admin }: { id: string; admin: boolean }) {
  const router = useRouter();
  const [record, setRecord] = useState<AssignmentRecord | null>(null);
  const [ref, setRef] = useState<ReferenceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([loadAssignment(id), loadReferenceData()])
      .then(([r, d]) => { setRecord(r); setRef(d); })
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useFocusEffect(load);

  if (error) return <Screen><Banner tone="error">{error}</Banner></Screen>;
  if (!record || !ref) return <ActivityIndicator style={{ marginTop: 48 }} />;

  const { assignment: a } = record;
  const loc = (lid: string | null) => ref.locations.find((l) => l.id === lid)?.name ?? '—';
  const person = (pid: string | null) => ref.profiles.find((p) => p.id === pid)?.full_name ?? '—';
  const unitRef = (uid: string | null) => ref.units.find((u) => u.id === uid)?.titan_ref_id ?? '—';
  const component = (cid: string | null) => ref.components.find((c) => c.id === cid)?.name ?? '—';
  const accessory = (aid: string) => ref.accessories.find((x) => x.id === aid)?.name ?? '—';
  const itemName = (eid: string | null) => {
    const e = ref.allEquipment.find((x) => x.id === eid);
    const c = ref.catalog.find((x) => x.id === e?.catalog_id);
    return `${c?.name ?? '?'}${e?.variant ? ` (${e.variant === 'led' ? 'LED' : 'Projector'})` : ''}${e?.label ? ` · ${e.label}` : ''}`;
  };
  const categoryOf = (eid: string) => ref.catalog.find((c) => c.id === ref.allEquipment.find((e) => e.id === eid)?.catalog_id)?.category;
  const photosFor = (col: 'component_check_id' | 'assignment_item_id' | 'handover_id', pid: string) =>
    record.photos.filter((p) => p[col] === pid);

  const change = async (status: Status, question: string) => {
    if (!(await confirmAction(question))) return;
    setBusy(true);
    try { await setStatus(a.id, status); load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  // Where the job's equipment is now (custody view).
  const assetIds = new Set([...record.units.map((u) => u.chair_unit_id), ...record.items.map((i) => i.equipment_id)]);
  const now = ref.custody.filter((c) => c.asset_id && assetIds.has(c.asset_id));

  return (
    <Screen>
      <Card>
        <Title>{loc(a.store_location_id)}</Title>
        <Text style={{ fontWeight: '700', color: a.status === 'in_progress' ? colors.primary : colors.text }}>{statusLabel[a.status]}</Text>
        {a.service_types?.length ? <Text style={styles.body}>Service: {serviceTypesText(a.service_types as ServiceType[])}</Text>
          : a.service_category ? <Text style={styles.body}>Service: {serviceCategoryLabel[a.service_category]}</Text> : null}
        <Body>Scheduled: {a.scheduled_date ?? '—'}</Body>
        <Body>Assigned service engineer: {a.service_engineer_id ? person(a.service_engineer_id) : 'not assigned yet'}</Body>
        {record.technicianIds.filter((t) => t !== a.service_engineer_id).length ? (
          <Body>Also helping: {record.technicianIds.filter((t) => t !== a.service_engineer_id).map(person).join(', ')}</Body>
        ) : null}
        <Body>Created by {person(a.created_by)} · {fmt(a.created_at)}</Body>
        {record.engineerChanges.length > 1 || record.engineerChanges.some((c) => c.from_engineer_id) ? (
          <View>
            <Label>Engineer history</Label>
            {record.engineerChanges.map((c) => (
              <Body key={c.id} muted>{fmt(c.changed_at)}: {c.from_engineer_id ? `${person(c.from_engineer_id)} → ` : ''}{c.to_engineer_id ? person(c.to_engineer_id) : 'nobody'} (by {person(c.changed_by)})</Body>
            ))}
          </View>
        ) : null}
        {a.started_at ? <Body>Started by {person(a.started_by)} · {fmt(a.started_at)}</Body> : null}
        {a.completed_at ? <Body>Completed by {person(a.completed_by)} · {fmt(a.completed_at)}</Body> : null}
        {a.notes ? <Body>{a.notes}</Body> : null}
        {admin ? <Row style={{ flexWrap: 'wrap' }}>
          {a.status === 'draft' || a.status === 'in_progress' ? (
            <Button title="Edit" onPress={() => router.push({ pathname: '/admin/[id]/edit', params: { id: a.id } })} />
          ) : null}
          {a.status === 'draft' || a.status === 'in_progress' ? (
            <Button title="Cancel Service Job" variant="danger" busy={busy} onPress={() => void change('cancelled', 'Cancel this Service Job?')} />
          ) : null}
          {a.status === 'completed' ? (
            <Button title="Reopen (in progress)" variant="secondary" busy={busy} onPress={() => void change('in_progress', 'Reopen this completed Service Job so the engineer can edit it again?')} />
          ) : null}
          {a.status === 'cancelled' ? (
            <Button title="Restore as draft" variant="secondary" busy={busy} onPress={() => void change('draft', 'Restore this Service Job as a draft?')} />
          ) : null}
        </Row> : <Body muted>Read-only record.</Body>}
        {a.status === 'completed' ? (
          <Banner tone="ok">Completed means the work is finished — see “Where is it now” for where each item ended up.</Banner>
        ) : null}
      </Card>

      {record.stops.length ? (() => {
        const stops = draftsFromRows(record.stops, ref.locations);
        const totals = routeTotals(stops);
        const what = (stopId: string, end: 'pickup_stop_id' | 'drop_stop_id') => [
          ...record.units.filter((u) => u[end] === stopId).map((u) => `Chair Unit ${unitRef(u.chair_unit_id)}`),
          ...record.items.filter((i) => i[end] === stopId).map((i) => {
            const e = ref.allEquipment.find((x) => x.id === i.equipment_id);
            return ref.catalog.find((c) => c.id === e?.catalog_id)?.name ?? 'Item';
          }),
        ];
        return (
          <>
            <Text style={styles.title}>Route stops</Text>
            <Card>
              <RouteMap stops={stops.flatMap((st, i) => {
                const p = stopPoint(st);
                return p ? [{ seq: i + 1, title: st.place?.name ?? '', ...p }] : [];
              })} />
              {totals ? <Body>Planned: {formatDistance(totals.distanceM)}, about {formatDuration(totals.durationS)} driving</Body> : null}
              {stops.map((st, i) => {
                const up = what(st.key, 'pickup_stop_id'), down = what(st.key, 'drop_stop_id');
                return (
                  <View key={st.key} style={{ gap: 2 }}>
                    <Text style={styles.navTitle}>{i + 1}. {st.place?.name} · {stopTypeLabel[st.stopType]}</Text>
                    {st.place?.address ? <Body muted>{st.place.address}</Body> : null}
                    {up.length ? <Body>Pick up: {up.join(', ')}</Body> : null}
                    {down.length ? <Body>Drop: {down.join(', ')}</Body> : null}
                  </View>
                );
              })}
              <Body muted>Planned route only; custody changes when handovers are recorded.</Body>
            </Card>
          </>
        );
      })() : null}

      <Text style={styles.title}>A. Chair Unit work</Text>
      {record.units.length === 0 ? <Body muted>No Chair Unit.</Body> : null}
      {record.units.map((u) => (
        <Card key={u.id}>
          <Text style={styles.navTitle}>{unitRef(u.chair_unit_id)} · {workLabel[u.work]}{u.handling ? ` · ${handlingLabel[u.handling]}` : ''}</Text>
          <Body>{loc(u.origin_location_id)} → {loc(u.destination_location_id)}</Body>
          {u.work !== 'install' ? <Body>Dismantled: {fmt(u.dismantled_at)}</Body> : null}
          {u.work !== 'dismantle' ? <Body>Installed: {fmt(u.installed_at)}</Body> : null}
          {(['after_dismantling', 'before_installation'] as const)
            .filter((ph) => (ph === 'after_dismantling' ? u.work !== 'install' : u.work !== 'dismantle'))
            .map((ph) => {
              const checks = u.component_checks.filter((c) => c.phase === ph);
              return (
                <View key={ph} style={{ gap: 4, marginTop: space.sm }}>
                  <Label>Components — {phaseLabel[ph]} ({checks.length}/15)</Label>
                  {ref.components.map((c) => {
                    const check = checks.find((x) => x.component_id === c.id);
                    return (
                      <View key={c.id}>
                        <Text style={styles.body}>{c.sort_order}. {c.name}: <Cond value={check?.condition} />{check?.note ? ` — ${check.note}` : ''}</Text>
                        {check ? (
                          <Row style={{ flexWrap: 'wrap' }}>
                            {photosFor('component_check_id', check.id).map((p) => <Evidence key={p.id} bucket="photos" path={p.storage_path} height={90} />)}
                          </Row>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              );
            })}
        </Card>
      ))}

      {(['optical_item', 'lab_fitting'] as const).map((category) => {
        const items = record.items.filter((i) => categoryOf(i.equipment_id) === category);
        return (
          <View key={category} style={{ gap: space.md }}>
            <Text style={styles.title}>{category === 'optical_item' ? 'B. Optical Items' : 'C. Lab Fittings'}</Text>
            {items.length === 0 ? <Body muted>None selected.</Body> : null}
            {items.map((i) => (
              <Card key={i.id}>
                <Text style={styles.navTitle}>{itemName(i.equipment_id)}</Text>
                <Body>{handlingLabel[i.handling]}: {loc(i.origin_location_id ?? a.store_location_id)} → {loc(i.destination_location_id)}</Body>
                {i.dismantled_at ? <Body>Dismantled: {fmt(i.dismantled_at)}</Body> : null}
                {i.installed_at ? <Body>Installed: {fmt(i.installed_at)}</Body> : null}
                {i.instructions ? <Body muted>Instructions: {i.instructions}</Body> : null}
                <Text style={styles.body}>Condition: <Cond value={i.condition} />{i.condition_note ? ` — ${i.condition_note}` : ''}</Text>
                {i.item_accessory_checks.map((x) => (
                  <Text key={x.id} style={styles.body}>  • {accessory(x.accessory_id)}: <Cond value={x.condition} /></Text>
                ))}
                <Row style={{ flexWrap: 'wrap' }}>
                  {photosFor('assignment_item_id', i.id).map((p) => <Evidence key={p.id} bucket="photos" path={p.storage_path} height={90} />)}
                </Row>
              </Card>
            ))}
          </View>
        );
      })}

      <Text style={styles.title}>D. Handovers</Text>
      {record.handovers.length === 0 ? <Body muted>No handovers recorded.</Body> : null}
      {record.handovers.map((h) => (
        <Card key={h.id}>
          <Text style={styles.navTitle}>{loc(h.from_location_id)} → {loc(h.to_location_id)}</Text>
          <Body muted>{fmt(h.handed_over_at)}</Body>
          {h.handover_lines.map((l) => (
            <Text key={l.id} style={styles.body}>
              • {l.line_type === 'chair_unit' ? `Chair Unit ${unitRef(l.chair_unit_id)}`
                : l.line_type === 'component' ? `   ${component(l.component_id)} (${unitRef(l.chair_unit_id)})`
                : itemName(l.equipment_id)}: <Cond value={l.condition} />{l.note ? ` — ${l.note}` : ''}
            </Text>
          ))}
          {h.notes ? <Body>Notes: {h.notes}</Body> : null}
          <Body>Handed over by {h.giver_name} · {partyLabel[h.giver_party]} · received by {partyLabel[h.receiver_party]}</Body>
          {(() => {
            const docs = record.handoverDocuments.filter((d) => d.handover_id === h.id);
            const photos = photosFor('handover_id', h.id);
            return docs.length || photos.length ? (
              <>
                <Label>Documents</Label>
                <Row style={{ flexWrap: 'wrap' }}>
                  {docs.map((d) => <Evidence key={d.id} bucket="documents" path={d.storage_path} height={120} />)}
                  {photos.map((p) => <Evidence key={p.id} bucket="photos" path={p.storage_path} height={90} />)}
                </Row>
              </>
            ) : <Body muted>No documents attached.</Body>;
          })()}
        </Card>
      ))}

      <Text style={styles.title}>E. Receiving slips</Text>
      {record.documents.length === 0 ? <Body muted>No slips generated yet.</Body> : null}
      {record.documents.map((d) => (
        <Card key={d.id}>
          <Text style={styles.navTitle}>{documentKindLabel[d.kind]} — {loc(d.location_id)}</Text>
          <Body muted>Generated by {person(d.generated_by)} · {fmt(d.generated_at)}</Body>
          <Body>Status: {documentStatusLabel[d.status]}{d.shared_at ? ` · shared ${fmt(d.shared_at)}` : ''}{d.verified_at ? ` · verified by ${person(d.verified_by)}` : ''}</Body>
          <Label>Generated original</Label>
          <Evidence bucket="documents" path={d.pdf_path} />
          <Label>Signed / stamped copy</Label>
          {d.signed_copies.length === 0 ? <Body muted>Not uploaded yet.</Body> : null}
          <Row style={{ flexWrap: 'wrap' }}>
            {d.signed_copies.map((c) => <Evidence key={c.id} bucket="documents" path={c.storage_path} height={160} />)}
          </Row>
          {admin && d.status === 'signed_copy_uploaded' ? (
            <Button title="Mark verified" variant="secondary" busy={busy}
              onPress={() => { setBusy(true); verifyDocument(d.id).then(load).catch((e: Error) => setError(e.message)).finally(() => setBusy(false)); }} />
          ) : null}
        </Card>
      ))}

      <Text style={styles.title}>Planned and actual</Text>
      <Card>
        {[...record.units.map((u) => ({ key: u.id, name: `Chair Unit ${unitRef(u.chair_unit_id)}`, asset: u.chair_unit_id, from: u.origin_location_id, to: u.destination_location_id, line: 'chair_unit_id' as const })),
          ...record.items.map((i) => ({ key: i.id, name: itemName(i.equipment_id), asset: i.equipment_id, from: i.origin_location_id, to: i.destination_location_id, line: 'equipment_id' as const }))]
          .map((r) => {
            const moves = record.handovers.filter((h) => h.handover_lines.some((l) => l[r.line] === r.asset && (r.line === 'equipment_id' || l.line_type === 'chair_unit')));
            return (
              <View key={r.key}>
                <Text style={styles.body}>{r.name}</Text>
                <Body muted>Planned: {loc(r.from)}{r.to !== r.from ? ` → ${loc(r.to)}` : ' (stays)'}</Body>
                <Body muted>Actual: {moves.length ? moves.map((h) => `${loc(h.from_location_id)} → ${loc(h.to_location_id)} (${fmt(h.handed_over_at)})`).join('; ') : 'no handover yet'}</Body>
              </View>
            );
          })}
      </Card>

      {(() => {
        const started = a.started_at ? new Date(a.started_at).getTime() : null;
        const label: Record<string, string> = { assignments: 'Job', assignment_items: 'Item', assignment_chair_units: 'Chair Unit', assignment_stops: 'Stop' };
        const planKeys = ['service_types', 'notes', 'scheduled_date', 'store_location_id', 'handling', 'work', 'origin_location_id',
          'destination_location_id', 'instructions', 'pickup_stop_id', 'drop_stop_id', 'seq', 'stop_type', 'location_id', 'deleted_at'];
        const changes = (record.audit ?? []).filter((e) => started && new Date(e.changed_at).getTime() > started).flatMap((e) => {
          const before = (e.old_data ?? {}) as Record<string, unknown>, after = (e.new_data ?? {}) as Record<string, unknown>;
          const keys = e.operation === 'INSERT' ? ['added'] : planKeys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
          return keys.length ? [{ id: String(e.id), when: e.changed_at, who: e.changed_by, what: `${label[e.table_name] ?? e.table_name}: ${keys.join(', ').replace(/_/g, ' ')}` }] : [];
        });
        return admin && changes.length ? (
          <>
            <Text style={styles.title}>Plan changes after the job started</Text>
            <Card>
              {changes.map((c) => <Body key={c.id}>{fmt(c.when)} · {person(c.who)} · {c.what}</Body>)}
              <Body muted>Full before/after values are kept in the audit log.</Body>
            </Card>
          </>
        ) : null;
      })()}

      <Text style={styles.title}>Where is it now</Text>
      <Card>
        {now.map((c) => (
          <Text key={c.asset_id} style={styles.body}>
            {c.asset_type === 'chair_unit' ? `Chair Unit ${c.asset_ref}` : c.asset_name}: {c.location_name}
            {c.custodian_name ? ` — with ${c.custodian_name}` : ''}{c.since ? ` (since ${fmt(c.since)})` : ''}
          </Text>
        ))}
        <Body muted>Owner of all equipment: Titan Eye+.</Body>
      </Card>
    </Screen>
  );
}
