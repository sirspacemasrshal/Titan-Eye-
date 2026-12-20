import { useQuery } from '@powersync/react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { errorText } from '@/lib/errors';
import { db } from '@/db/powersync';
import { useHandovers, useJob, useJobChairUnits, useJobItems } from '@/db/queries';
import { Banner, Body, Button, Card, Label, Screen } from '@/ui/components';
import { handlingLabel } from '@/ui/labels';

export default function CompleteJob() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { job } = useJob(id);
  const { data: units } = useJobChairUnits(id);
  const { data: items } = useJobItems(id);
  const { data: handovers } = useHandovers(id);
  const { data: checks } = useQuery<{ acu_id: string; phase: string; n: number }>(
    `SELECT cc.assignment_chair_unit_id AS acu_id, cc.phase, count(*) AS n
     FROM component_checks cc JOIN assignment_chair_units acu ON acu.id = cc.assignment_chair_unit_id
     WHERE acu.assignment_id = ? AND cc.deleted_at IS NULL GROUP BY 1, 2`,
    [id],
  );
  const { data: handedOver } = useQuery<{ chair_unit_id: string | null; equipment_id: string | null }>(
    `SELECT DISTINCT hl.chair_unit_id, hl.equipment_id FROM handover_lines hl
     JOIN handovers h ON h.id = hl.handover_id
     WHERE h.assignment_id = ? AND hl.deleted_at IS NULL AND h.deleted_at IS NULL AND hl.line_type <> 'component'`,
    [id],
  );
  const [busy, setBusy] = useState(false);

  if (!job) return <Screen><Body muted>Loading…</Body></Screen>;

  const warnings: string[] = [];
  for (const u of units) {
    const count = (phase: string) => checks.find((c) => c.acu_id === u.id && c.phase === phase)?.n ?? 0;
    if (u.work !== 'install' && count('after_dismantling') < 15) warnings.push(`${u.titan_ref_id}: component check after dismantling is incomplete (${count('after_dismantling')}/15).`);
    if (u.work !== 'dismantle' && count('before_installation') < 15) warnings.push(`${u.titan_ref_id}: component check before installation is incomplete (${count('before_installation')}/15).`);
    if (u.work !== 'install' && !u.dismantled_at) warnings.push(`${u.titan_ref_id}: not marked as dismantled.`);
    if (u.work !== 'dismantle' && !u.installed_at) warnings.push(`${u.titan_ref_id}: not marked as installed.`);
    const needsHandover = u.work === 'both' || (u.handling && u.handling !== 'packed_at_store');
    if (needsHandover && !handedOver.some((h) => h.chair_unit_id === u.chair_unit_id)) warnings.push(`${u.titan_ref_id}: no handover recorded.`);
  }
  for (const i of items) {
    if (!i.condition) warnings.push(`${i.name}: condition not recorded.`);
    if (i.handling !== 'packed_at_store' && !handedOver.some((h) => h.equipment_id === i.equipment_id)) {
      warnings.push(`${i.name}: ${handlingLabel[i.handling].toLowerCase()} — no handover recorded.`);
    }
  }

  const complete = () =>
    Alert.alert('Complete this job?', 'After this the job is read-only on your phone. Only the office can reopen it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Complete job',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await db.execute(`UPDATE assignments SET status = 'completed' WHERE id = ?`, [id]);
          } catch (e) {
            setBusy(false);
            Alert.alert('Job not completed', errorText(e));
            return;
          }
          setBusy(false);
          router.dismissTo({ pathname: '/job/[id]', params: { id } });
        },
      },
    ]);

  return (
    <Screen>
      <Card>
        <Label>Summary</Label>
        <Body>Chair Units: {units.length}</Body>
        <Body>Optical Items: {items.filter((i) => i.category === 'optical_item').length} · Lab Fittings: {items.filter((i) => i.category === 'lab_fitting').length}</Body>
        <Body>Handovers: {handovers.length}</Body>
      </Card>

      {warnings.length ? (
        <Card>
          <Label>Please check ({warnings.length})</Label>
          {warnings.map((w) => <Body key={w}>• {w}</Body>)}
        </Card>
      ) : <Banner tone="ok">Everything looks recorded.</Banner>}

      <Banner tone="warn">
        Completing the job records that your work is finished. It does not mean every item was installed or returned to a store — items in company storage or with store staff stay recorded where they are.
      </Banner>

      {job.status === 'in_progress'
        ? <Button title={warnings.length ? 'Complete job anyway' : 'Complete job'} onPress={complete} busy={busy} />
        : <Banner tone="ok">This job is {job.status}.</Banner>}
    </Screen>
  );
}
