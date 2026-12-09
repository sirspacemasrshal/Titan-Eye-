import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, TextInput } from 'react-native';

import { db } from '@/db/powersync';
import { type JobItemRow, useAccessoryChecks, useJob, useJobItems } from '@/db/queries';
import { newId } from '@/lib/ids';
import { Banner, Body, Card, Choice, Label, Screen, styles } from '@/ui/components';
import { type Condition, conditionOptions, handlingLabel } from '@/ui/labels';
import { PhotoStrip } from '@/ui/PhotoStrip';
import { colors } from '@/ui/theme';

const titles: Record<string, string> = { optical_item: 'Optical Items', lab_fitting: 'Lab Fittings' };

export default function ItemsChecklist() {
  const { id, category } = useLocalSearchParams<{ id: string; category: string }>();
  const { job } = useJob(id);
  const { data: items } = useJobItems(id, category);
  const { data: allItems } = useJobItems(id);
  const editable = job?.status === 'in_progress';

  return (
    <Screen>
      <Stack.Screen options={{ title: titles[category] ?? 'Checklist' }} />
      <Body muted>Only the items the office selected for this job are listed. Destinations are decided by management.</Body>
      {items.length === 0 ? <Card><Body muted>No {titles[category]} selected for this job.</Body></Card> : null}
      {items.map((item) => {
        const missingPair = item.paired_with_code && !allItems.some((i) => i.code === item.paired_with_code);
        return (
          <ItemCard key={item.id} item={item} editable={editable} assignmentId={id}
            warning={missingPair ? `A ${item.name} normally comes with a Junction Box, but no Junction Box is selected for this job. Check on site and tell the office.` : null} />
        );
      })}
    </Screen>
  );
}

function ItemCard({ item, editable, assignmentId, warning }: {
  item: JobItemRow; editable: boolean; assignmentId: string; warning: string | null;
}) {
  // While typing, the draft wins; otherwise show the saved (possibly synced) note.
  const [draft, setNote] = useState<string | null>(null);
  const note = draft ?? item.condition_note ?? '';
  const { data: accessories } = useAccessoryChecks(item.id, item.catalog_id);

  const setCondition = (c: Condition) =>
    void db.execute('UPDATE assignment_items SET condition = ? WHERE id = ?', [c, item.id]);

  const saveNote = () => {
    if (draft !== null && draft !== (item.condition_note ?? '')) {
      void db.execute('UPDATE assignment_items SET condition_note = ? WHERE id = ?', [draft || null, item.id]);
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

  const name = item.name + (item.variant ? ` (${item.variant === 'led' ? 'LED' : 'Projector'})` : '') + (item.label ? ` · ${item.label}` : '');

  return (
    <Card>
      <Text style={styles.navTitle}>{name}</Text>
      <Body>{handlingLabel[item.handling]}</Body>
      <Body muted>Destination: {item.destination_name}</Body>
      {item.instructions ? <Banner tone="warn">{item.instructions}</Banner> : null}
      {warning ? <Banner tone="warn">{warning}</Banner> : null}

      <Label>Condition</Label>
      <Choice options={conditionOptions} value={item.condition as Condition | null} onChange={setCondition} disabled={!editable} />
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
            onChange={(c) => setAccessory(a.accessory_id, a.check_id, c)} disabled={!editable} />
        </Card>
      ))}

      <PhotoStrip parent={{ column: 'assignment_item_id', id: item.id }} assignmentId={assignmentId} editable={editable} />
    </Card>
  );
}
