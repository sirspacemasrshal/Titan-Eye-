import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';

import { saveOrAlert } from '@/lib/errors';
import { db } from '@/db/powersync';
import { type ComponentCheckRow, installBlocker, useComponentChecklist, useDeliveries, useJob, useJobChairUnits } from '@/db/queries';
import { useAuth } from '@/lib/auth';
import { newId, nowIso } from '@/lib/ids';
import { Banner, Body, Button, Card, Choice, Label, Screen, styles, Title } from '@/ui/components';
import { type Condition, conditionOptions, handlingLabel, parseServiceTypes, precedes, phaseLabel, workLabel } from '@/ui/labels';
import { PhotoStrip } from '@/ui/PhotoStrip';
import { colors, space } from '@/ui/theme';

type Phase = 'after_dismantling' | 'before_installation';

export default function ChairUnitScreen() {
  const { id, acuId } = useLocalSearchParams<{ id: string; acuId: string }>();
  const { userId } = useAuth();
  const { job } = useJob(id);
  const { data: units } = useJobChairUnits(id);
  const unit = units.find((u) => u.id === acuId);

  const types = parseServiceTypes(job?.service_types);
  const installFirst = precedes(types,'installation','dismantling');
  const phases: Phase[] = !unit ? [] : unit.work === 'install' ? ['before_installation']
    : unit.work === 'dismantle' ? ['after_dismantling'] : installFirst ? ['before_installation','after_dismantling'] : ['after_dismantling', 'before_installation'];
  const [chosenPhase, setPhase] = useState<Phase | null>(null);
  const phase: Phase = chosenPhase && phases.includes(chosenPhase) ? chosenPhase : phases[0] ?? 'after_dismantling';

  const { data: checklist } = useComponentChecklist(acuId, phase);
  const { data: deliveries } = useDeliveries(id);
  const editable = job?.status === 'in_progress';

  if (!unit || !job) return <Screen><Body muted>Loading…</Body></Screen>;

  const waitForInstall = installFirst && unit.work === 'both' && !unit.installed_at;
  const waitForTransport = precedes(types,'transportation','dismantling') && unit.origin_id !== unit.destination_id &&
    !deliveries.some(d=>d.asset_id===unit.chair_unit_id && d.to_location_id===unit.destination_id);
  const dismantleBlocked = waitForInstall ? 'Record installation first.' : waitForTransport ? 'Record delivery first.' : null;
  const blocked = unit.work === 'dismantle' ? null : installBlocker({
    transportFirst: precedes(types,'transportation','installation'), needsDismantling: unit.work === 'both' && !installFirst, dismantledAt: unit.dismantled_at,
    originId: unit.origin_id, destinationId: unit.destination_id, assetId: unit.chair_unit_id, deliveries,
  });
  const phaseEditable = editable && !(phase === 'before_installation' ? blocked : dismantleBlocked);

  const setCondition = async (row: ComponentCheckRow, condition: Condition) => {
    if (row.check_id) {
      await db.execute(
        'UPDATE component_checks SET condition = ?, checked_by = ?, checked_at = ? WHERE id = ?',
        [condition, userId, nowIso(), row.check_id],
      );
    } else {
      await db.execute(
        `INSERT INTO component_checks (id, assignment_chair_unit_id, component_id, phase, condition, checked_by, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [newId(), acuId, row.component_id, phase, condition, userId, nowIso()],
      );
    }
  };

  // Deselect: the check is soft-deleted, so the component counts as not checked again.
  const clearCondition = async (row: ComponentCheckRow) => {
    if (row.check_id) await db.execute('UPDATE component_checks SET deleted_at = ? WHERE id = ?', [nowIso(), row.check_id]);
  };

  const markRemainingPresent = async () => {
    const remaining = checklist.filter((r) => !r.check_id);
    await db.writeTransaction(async (tx) => {
      for (const row of remaining) {
        await tx.execute(
          `INSERT INTO component_checks (id, assignment_chair_unit_id, component_id, phase, condition, checked_by, checked_at)
           VALUES (?, ?, ?, ?, 'present', ?, ?)`,
          [newId(), acuId, row.component_id, phase, userId, nowIso()],
        );
      }
    });
  };

  const stamp = (column: 'dismantled_at' | 'installed_at', what: string) =>
    Alert.alert(`Mark ${what}?`, 'Records the current date and time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: `Mark ${what}`, onPress: () => saveOrAlert(db.execute(`UPDATE assignment_chair_units SET ${column} = ? WHERE id = ?`, [nowIso(), acuId])) },
    ]);

  const done = checklist.filter((r) => r.check_id).length;

  return (
    <Screen>
      <Stack.Screen options={{ title: unit.titan_ref_id }} />
      <Card>
        <Title>{unit.titan_ref_id}</Title>
        <Body>{unit.unit_type === 'doctor' ? 'Doctor' : 'Optical'} Unit · {unit.brand_other ?? cap(unit.brand)}{unit.model ? ` · ${unit.model}` : ''}</Body>
        <Body muted>Owner: Titan Eye+</Body>
        <Body>{workLabel[unit.work]}{unit.handling ? ` · ${handlingLabel[unit.handling]}` : ''}</Body>
        <Body>From {unit.origin_name} → {unit.destination_name}</Body>
        {unit.notes ? <Body muted>{unit.notes}</Body> : null}

        {unit.work !== 'install' ? (
          unit.dismantled_at
            ? <Body>✅ Dismantled {new Date(unit.dismantled_at).toLocaleString()}</Body>
            : editable && dismantleBlocked ? <Banner tone="warn">{dismantleBlocked}</Banner> : editable ? <Button title="Mark dismantled" onPress={() => stamp('dismantled_at', 'dismantled')} /> : null
        ) : null}
        {unit.work !== 'dismantle' ? (
          unit.installed_at
            ? <Body>✅ Installed {new Date(unit.installed_at).toLocaleString()}</Body>
            : editable && !blocked ? <Button title="Mark installed" onPress={() => stamp('installed_at', 'installed')} />
              : editable ? <Banner tone="warn">Installation: {blocked}</Banner> : null
        ) : null}
      </Card>

      <Label>Component checklist</Label>
      {phases.length > 1 ? (
        <Choice options={phases.map((p) => ({ value: p, label: phaseLabel[p] }))} value={phase} onChange={setPhase} />
      ) : <Body muted>{phaseLabel[phase]}</Body>}
      <Body muted>{done} of {checklist.length} checked</Body>
      {phase === 'before_installation' && blocked && editable ? <Banner tone="warn">Locked until the earlier steps are done. {blocked}</Banner> : null}
      {phaseEditable && done < checklist.length ? (
        <Button title="Mark all unchecked as Available" variant="secondary" onPress={markRemainingPresent} />
      ) : null}

      {checklist.map((row) => (
        <ComponentRow key={`${phase}-${row.component_id}`} row={row} editable={phaseEditable} assignmentId={id}
          onCondition={(c) => void setCondition(row, c)} onClear={() => void clearCondition(row)} />
      ))}
    </Screen>
  );
}

function ComponentRow({ row, editable, assignmentId, onCondition, onClear }: {
  row: ComponentCheckRow; editable: boolean; assignmentId: string; onCondition: (c: Condition) => void; onClear: () => void;
}) {
  // While typing, the draft wins; otherwise show the saved (possibly synced) note.
  const [draft, setNote] = useState<string | null>(null);
  const note = draft ?? row.note ?? '';
  const needsDetail = row.condition === 'missing' || row.condition === 'damaged';

  const saveNote = () => {
    if (row.check_id && draft !== null && draft !== (row.note ?? '')) {
      void db.execute('UPDATE component_checks SET note = ? WHERE id = ?', [draft || null, row.check_id]);
    }
    setNote(null);
  };

  return (
    <Card>
      <Text style={styles.navTitle}>{row.sort_order}. {row.name}</Text>
      <Choice options={conditionOptions} value={row.condition as Condition | null} onChange={onCondition} onClear={onClear} disabled={!editable} />
      {row.check_id && (needsDetail || row.note) ? (
        <View style={{ gap: space.sm }}>
          <TextInput
            style={[styles.input, needsDetail && !note && { borderColor: colors.damaged }]}
            placeholder={needsDetail ? 'What was repaired / is damaged?' : 'Note'}
            placeholderTextColor={colors.muted}
            value={note}
            onChangeText={setNote}
            onEndEditing={saveNote}
            editable={editable}
            multiline
          />
          <PhotoStrip parent={{ column: 'component_check_id', id: row.check_id }} assignmentId={assignmentId} editable={editable} />
        </View>
      ) : null}
    </Card>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
