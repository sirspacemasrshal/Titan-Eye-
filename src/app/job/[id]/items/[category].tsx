import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, TextInput } from 'react-native';

import { saveOrAlert } from '@/lib/errors';
import { db } from '@/db/powersync';
import { type DeliveryRow, installBlocker, type JobItemRow, useAccessoryChecks, useDeliveries, useJob, useJobItems } from '@/db/queries';
import { newId, nowIso } from '@/lib/ids';
import { Banner, Body, Button, Card, Choice, Label, Row, Screen, styles } from '@/ui/components';
import { type Condition, conditionOptions, handlingLabel, precedes, parseServiceTypes, type ServiceType } from '@/ui/labels';
import { PhotoStrip } from '@/ui/PhotoStrip';
import { colors } from '@/ui/theme';

const titles: Record<string, string> = { optical_item: 'Optical Items', lab_fitting: 'Lab Fittings' };

export default function ItemsChecklist() {
  const { id, category } = useLocalSearchParams<{ id: string; category: string }>();
  const { job } = useJob(id);
  const { data: items } = useJobItems(id, category);
  const { data: allItems } = useJobItems(id);
  const editable = job?.status === 'in_progress';
  const { data: deliveries } = useDeliveries(id);

  return (
    <Screen>
      <Stack.Screen options={{ title: titles[category] ?? 'Checklist' }} />
      <Body muted>Only the items selected for this job are listed.{category === 'optical_item' ? ' Mark each item dismantled or installed when done: the receiving slips use it.' : ' Lab Fittings are collected and delivered, never dismantled or installed.'}</Body>
      {items.length === 0 ? <Card><Body muted>No {titles[category]} selected for this job.</Body></Card> : null}
      {items.map((item) => {
        const missingPair = item.paired_with_code && !allItems.some((i) => i.code === item.paired_with_code);
        return (
          <ItemCard key={item.id} item={item} editable={editable} assignmentId={id} deliveries={deliveries}
            types={parseServiceTypes(job?.service_types)}
            warning={missingPair ? `A ${item.name} normally comes with a Junction Box, but no Junction Box is selected for this job. Check on site and tell the office.` : null} />
        );
      })}
    </Screen>
  );
}

function ItemCard({ item, editable, assignmentId, warning, deliveries, types }: {
  item: JobItemRow; editable: boolean; assignmentId: string; warning: string | null; deliveries: DeliveryRow[];
  types: ServiceType[];
}) {
  // While typing, the draft wins; otherwise show the saved (possibly synced) note.
  const [draft, setNote] = useState<string | null>(null);
  const note = draft ?? item.condition_note ?? '';
  const { data: accessories } = useAccessoryChecks(item.id, item.catalog_id);

  const setCondition = (c: Condition) =>
    saveOrAlert(db.execute('UPDATE assignment_items SET condition = ? WHERE id = ?', [c, item.id]));

  // Deselect: back to "not recorded"; any note is kept.
  const clearCondition = () =>
    saveOrAlert(db.execute('UPDATE assignment_items SET condition = NULL WHERE id = ?', [item.id]));

  const saveNote = () => {
    if (draft !== null && draft !== (item.condition_note ?? '')) {
      saveOrAlert(db.execute('UPDATE assignment_items SET condition_note = ? WHERE id = ?', [draft || null, item.id]));
    }
    setNote(null);
  };

  const setAccessory = (accessoryId: string, checkId: string | null, c: Condition) =>
    void (checkId
      ? db.execute('UPDATE item_accessory_checks SET condition = ? WHERE id = ?', [c, checkId])
      : db.execute(
          'INSERT INTO item_accessory_checks (id, assignment_item_id, accessory_id, condition) VALUES (?, ?, ?, ?)',
          [newId(), item.id, accessoryId, c],
        ));

  // Deselect: the accessory check is soft-deleted (not recorded again).
  const clearAccessory = (checkId: string | null) =>
    void (checkId && db.execute('UPDATE item_accessory_checks SET deleted_at = ? WHERE id = ?', [nowIso(), checkId]));

  // Actual work (Optical Items only), used for the receiving-slip wording.
  // Tapping again clears it.
  const toggleWork = (column: 'dismantled_at' | 'installed_at', current: string | null) =>
    saveOrAlert(db.execute(`UPDATE assignment_items SET ${column} = ? WHERE id = ?`, [current ? null : nowIso(), item.id]));
  const isOptical = item.category === 'optical_item';
  const canDismantle = isOptical && (item.handling !== 'install' || types.includes('dismantling'));
  const canInstall = isOptical && (item.handling === 'install' || item.handling === 'transport');
  const both = canInstall && canDismantle && types.includes('dismantling') && types.includes('installation');
  const installFirst = precedes(types,'installation','dismantling');
  const needsDismantle = both && !installFirst;
  const dismantleBlocked = item.dismantled_at ? needsDismantle && !!item.installed_at :
    (both && installFirst && !item.installed_at) || (precedes(types,'transportation','dismantling') &&
    item.origin_id && item.origin_id !== item.destination_id &&
    !deliveries.some(d=>d.asset_id===item.equipment_id && d.to_location_id===item.destination_id));
  const installBlocked = canInstall && !item.installed_at ? installBlocker({
    transportFirst: precedes(types,'transportation','installation'),
    needsDismantling: needsDismantle, dismantledAt: item.dismantled_at, originId: item.origin_id,
    destinationId: item.destination_id, assetId: item.equipment_id, deliveries,
  }) : null;

  const name = item.name + (item.variant ? ` (${item.variant === 'led' ? 'LED' : 'Projector'})` : '') + (item.label ? ` · ${item.label}` : '');

  return (
    <Card>
      <Text style={styles.navTitle}>{name}</Text>
      <Body>{handlingLabel[item.handling]}</Body>
      <Body muted>Destination: {item.destination_name}</Body>
      {canDismantle || canInstall ? (
        <Row style={{ flexWrap: "wrap" }}>
          {canDismantle ? (
            <Button title={item.dismantled_at ? '✓ Dismantled' : 'Mark dismantled'} variant={item.dismantled_at ? 'primary' : 'secondary'}
              disabled={!editable || !!dismantleBlocked} onPress={() => toggleWork('dismantled_at', item.dismantled_at)} />
          ) : null}
          {canInstall ? (
            <Button title={item.installed_at ? `✓ Installed at ${item.destination_name}` : `Mark installed at ${item.destination_name}`}
              variant={item.installed_at ? 'primary' : 'secondary'}
              disabled={!editable || !!installBlocked || (both && installFirst && !!item.dismantled_at)} onPress={() => toggleWork('installed_at', item.installed_at)} />
          ) : null}
        </Row>
      ) : null}
      {dismantleBlocked && editable ? <Body muted>{item.dismantled_at ? 'Clear installation before clearing dismantling.' : 'Complete earlier operations before dismantling.'}</Body> : null}
      {installBlocked && editable ? <Body muted>Installation: {installBlocked}</Body> : null}
      {item.instructions ? <Banner tone="warn">{item.instructions}</Banner> : null}
      {warning ? <Banner tone="warn">{warning}</Banner> : null}

      <Label>Condition</Label>
      <Choice options={conditionOptions} value={item.condition as Condition | null} onChange={setCondition} onClear={clearCondition} disabled={!editable} />
      <TextInput
        style={styles.input}
        placeholder="Condition notes"
        placeholderTextColor={colors.muted}
        value={note}
        onChangeText={setNote}
        onEndEditing={saveNote}
        editable={editable}
        multiline
      />

      {accessories.length > 0 ? <Label>Included with this item</Label> : null}
      {accessories.map((a) => (
        <Card key={a.accessory_id} style={{ padding: 10 }}>
          <Body>{a.name}</Body>
          <Choice options={conditionOptions} value={a.condition as Condition | null}
            onChange={(c) => setAccessory(a.accessory_id, a.check_id, c)} onClear={() => clearAccessory(a.check_id)} disabled={!editable} />
        </Card>
      ))}

      <PhotoStrip parent={{ column: 'assignment_item_id', id: item.id }} assignmentId={assignmentId} editable={editable} />
    </Card>
  );
}
