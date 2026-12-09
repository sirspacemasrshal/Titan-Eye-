import { useQuery } from '@powersync/react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { db } from '@/db/powersync';
import { useHandovers, useJob, useJobChairUnits, useJobItems } from '@/db/queries';
import { Banner, Body, Button, Card, Label, NavRow, Screen, Title } from '@/ui/components';
import { statusLabel, workLabel } from '@/ui/labels';
import { SyncBanner } from '@/ui/SyncBanner';
import { colors } from '@/ui/theme';

export default function JobOverview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { job } = useJob(id);
  const { data: chairUnits } = useJobChairUnits(id);
  const { data: items } = useJobItems(id);
  const { data: handovers } = useHandovers(id);
  const { data: checkCounts } = useQuery<{ acu_id: string; n: number }>(
    `SELECT cc.assignment_chair_unit_id AS acu_id, count(*) AS n
     FROM component_checks cc JOIN assignment_chair_units acu ON acu.id = cc.assignment_chair_unit_id
     WHERE acu.assignment_id = ? AND cc.deleted_at IS NULL GROUP BY cc.assignment_chair_unit_id`,
    [id],
  );
  const [starting, setStarting] = useState(false);

  if (!job) return <Screen><Body muted>Loading job…</Body></Screen>;

  const editable = job.status === 'in_progress';
  const optical = items.filter((i) => i.category === 'optical_item');
  const lab = items.filter((i) => i.category === 'lab_fitting');
  const recorded = (list: typeof items) => list.filter((i) => i.condition).length;

  const start = () =>
    Alert.alert('Start this job?', 'You will then be able to record checklists, photos and handovers.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start job',
        onPress: async () => {
          setStarting(true);
          await db.execute(`UPDATE assignments SET status = 'in_progress' WHERE id = ?`, [id]);
          setStarting(false);
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: job.store_name }} />
      <SyncBanner />

      <Card>
        <Title>{job.store_name}</Title>
        <Body muted>{[job.store_code, job.city, job.scheduled_date].filter(Boolean).join(' · ')}</Body>
        <Text style={{ fontWeight: '700', color: editable ? colors.primary : colors.muted }}>{statusLabel[job.status]}</Text>
        {job.notes ? <Body>{job.notes}</Body> : null}
        {job.status === 'draft' ? <Button title="Start job" onPress={start} busy={starting} /> : null}
        {job.status === 'completed' ? <Banner tone="ok">This job is completed. Records are read-only.</Banner> : null}
      </Card>

      <Label>A. Chair Unit work</Label>
      {chairUnits.length === 0 ? <Body muted>No Chair Unit in this job.</Body> : null}
      {chairUnits.map((cu) => {
        const n = checkCounts.find((c) => c.acu_id === cu.id)?.n ?? 0;
        const expected = cu.work === 'both' ? 30 : 15;
        return (
          <NavRow
            key={cu.id}
            title={`${cu.titan_ref_id} · ${cu.unit_type === 'doctor' ? 'Doctor' : 'Optical'} Unit`}
            subtitle={`${workLabel[cu.work]} · ${cu.origin_name} → ${cu.destination_name}`}
            right={<Text style={{ color: n >= expected ? colors.present : colors.muted }}>{n}/{expected}</Text>}
            onPress={() => router.push({ pathname: '/job/[id]/chair/[acuId]', params: { id, acuId: cu.id } })}
          />
        );
      })}

      <Label>B. Optical Items</Label>
      <NavRow
        title="Optical Items checklist"
        subtitle={optical.length ? `${optical.length} selected · ${recorded(optical)} recorded` : 'None selected for this job'}
        onPress={() => router.push({ pathname: '/job/[id]/items/[category]', params: { id, category: 'optical_item' } })}
      />

      <Label>C. Lab Fittings</Label>
      <NavRow
        title="Lab Fittings checklist"
        subtitle={lab.length ? `${lab.length} selected · ${recorded(lab)} recorded` : 'None selected for this job'}
        onPress={() => router.push({ pathname: '/job/[id]/items/[category]', params: { id, category: 'lab_fitting' } })}
      />

      <Label>D. Handovers</Label>
      {handovers.map((h) => (
        <NavRow
          key={h.id}
          title={`${h.giver_name} → ${h.receiver_name}`}
          subtitle={`${h.from_name} → ${h.to_name} · ${new Date(h.handed_over_at).toLocaleString()} · ${h.line_count} item(s)`}
          onPress={() => router.push({ pathname: '/job/[id]/handover/[handoverId]', params: { id, handoverId: h.id } })}
        />
      ))}
      {editable ? (
        <Button title="+ New handover" variant="secondary"
          onPress={() => router.push({ pathname: '/job/[id]/handover/new', params: { id } })} />
      ) : handovers.length === 0 ? <Body muted>No handovers recorded.</Body> : null}

      {editable ? (
        <>
          <Label>Finish</Label>
          <Button title="Review & complete job" onPress={() => router.push({ pathname: '/job/[id]/complete', params: { id } })} />
        </>
      ) : null}
    </Screen>
  );
}
