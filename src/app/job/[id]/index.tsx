import { useQuery } from '@powersync/react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { errorText } from '@/lib/errors';
import { db } from '@/db/powersync';
import { useDeliveries, useHandovers, useJob, useJobChairUnits, useJobItems } from '@/db/queries';
import { Banner, Body, Button, Card, Label, NavRow, Screen, Title } from '@/ui/components';
import { parseServiceTypes, serviceCategoryLabel, shortId, serviceTypeLabel, serviceTypesText, workLabel } from '@/ui/labels';
import { Glyph, kit, StatusBadge } from '@/ui/FieldKit';
import { WorkBanner } from '@/ui/WorkBanner';
import { colors } from '@/ui/theme';

export default function JobOverview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { job } = useJob(id);
  const { data: chairUnits } = useJobChairUnits(id);
  const { data: items } = useJobItems(id);
  const { data: handovers } = useHandovers(id);
  const { data: deliveries } = useDeliveries(id);
  const { data: stopCount } = useQuery<{ n: number }>(
    'SELECT COUNT(*) AS n FROM assignment_stops WHERE assignment_id = ? AND deleted_at IS NULL', [id]);
  const { data: checkCounts } = useQuery<{ acu_id: string; n: number }>(
    `SELECT cc.assignment_chair_unit_id AS acu_id, count(*) AS n
     FROM component_checks cc JOIN assignment_chair_units acu ON acu.id = cc.assignment_chair_unit_id
     WHERE acu.assignment_id = ? AND cc.deleted_at IS NULL GROUP BY cc.assignment_chair_unit_id`,
    [id],
  );
  const { data: people } = useQuery<{ creator_name: string | null; creator_role: string | null; engineer_name: string | null; engineer_id: string | null }>(
    `SELECT c.full_name AS creator_name, c.role AS creator_role, e.full_name AS engineer_name, a.service_engineer_id AS engineer_id
     FROM assignments a LEFT JOIN profiles c ON c.id = a.created_by LEFT JOIN profiles e ON e.id = a.service_engineer_id
     WHERE a.id = ?`, [id]);
  const { data: engineerChanges } = useQuery<{ id: string; changed_at: string; from_name: string | null; to_name: string | null; by_name: string | null }>(
    `SELECT x.id, x.changed_at, f.full_name AS from_name, t.full_name AS to_name, b.full_name AS by_name
     FROM assignment_engineer_changes x
     LEFT JOIN profiles f ON f.id = x.from_engineer_id LEFT JOIN profiles t ON t.id = x.to_engineer_id
     LEFT JOIN profiles b ON b.id = x.changed_by
     WHERE x.assignment_id = ? AND x.deleted_at IS NULL ORDER BY x.changed_at`, [id]);
  const [starting, setStarting] = useState(false);

  if (!job) return <Screen><Body muted>Loading job…</Body></Screen>;

  const editable = job.status === 'in_progress';
  const types = parseServiceTypes(job.service_types);

  // Progress follows the order saved on the job.
  const toDismantle = [
    ...chairUnits.filter((u) => u.work !== 'install').map((u) => !!u.dismantled_at),
    ...items.filter((i) => i.category === 'optical_item' && (types.includes('dismantling') || i.dismantled_at)).map(i => !!i.dismantled_at),
  ];
  const moving = [
    ...chairUnits.filter((u) => u.origin_id !== u.destination_id).map((u) => ({ asset: u.chair_unit_id, dest: u.destination_id })),
    ...items.filter((i) => i.origin_id && i.origin_id !== i.destination_id && i.condition !== 'not_available')
      .map((i) => ({ asset: i.equipment_id, dest: i.destination_id })),
  ];
  const delivered = moving.filter((m) => deliveries.some((d) => d.asset_id === m.asset && d.to_location_id === m.dest)).length;
  const toInstall = [
    ...chairUnits.filter((u) => u.work !== 'dismantle').map((u) => !!u.installed_at),
    ...items.filter((i) => i.category === 'optical_item' && (i.handling === 'install' || (i.handling === 'transport' && types.includes('installation')) || i.installed_at)).map((i) => !!i.installed_at),
  ];
  const progress = {
    dismantling: { done: toDismantle.filter(Boolean).length, total: toDismantle.length, verb: 'dismantled' },
    transportation: { done: delivered, total: moving.length, verb: 'delivered' },
    installation: { done: toInstall.filter(Boolean).length, total: toInstall.length, verb: 'installed' },
  };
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
          try {
            await db.execute(`UPDATE assignments SET status = 'in_progress' WHERE id = ?`, [id]);
          } catch (e) {
            Alert.alert('Job not started', errorText(e));
          }
          setStarting(false);
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Job details' }} />
      <WorkBanner />

      <Card>
        <StatusBadge status={job.status} />
        <Title>{job.store_name}</Title>
        <Body muted>{[job.store_code, job.city, job.scheduled_date].filter(Boolean).join(' · ')}</Body>
        {types.length ? <Body>Service: {serviceTypesText(types)}</Body>
          : job.service_category ? <Body>Service: {serviceCategoryLabel[job.service_category]}</Body> : null}
        {people[0] ? (
          <>
            <Body>Service Engineer: {people[0].engineer_name ?? '—'}{people[0].engineer_id ? ` (ID ${shortId(people[0].engineer_id)})` : ''}</Body>
            <Body muted>Created by {people[0].creator_name ?? '—'}{people[0].creator_role === 'admin' ? ' (admin)' : ''}</Body>
          </>
        ) : null}
        {job.notes ? <Body>{job.notes}</Body> : null}
        {job.status === 'draft' || job.status === 'in_progress' ? (
          <Button title="Edit plan" variant="secondary"
            onPress={() => router.push({ pathname: '/new-service-job', params: { jobId: id } })} />
        ) : null}
        {job.status === 'draft' ? <Button title="Start job" onPress={start} busy={starting} /> : null}
        {job.status === 'completed' ? <Banner tone="ok">This job is completed. Records are read-only.</Banner> : null}
      </Card>

      {types.length ? (
        <Card>
          <Title>Service progress</Title>
          {types.map((t, i) => {
            const { done, total, verb } = progress[t];
            return (
              <View key={t} style={kit.inline}>
                <View style={kit.iconBox}><Glyph name={t} /></View>
                <View style={{ flex: 1, gap: 5 }}>
                  <Label>{i + 1}. {serviceTypeLabel[t]}</Label>
                  <Body muted>{total ? `${done} of ${total} ${verb}` : 'No items assigned'}</Body>
                  {total > 0 && (
                    <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.bg }}>
                      <View style={{ height: 5, borderRadius: 3, width: `${100 * done / total}%`, backgroundColor: done === total ? colors.present : colors.primary }} />
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}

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

      {stopCount[0]?.n ? (
        <NavRow
          title={`Route · ${stopCount[0].n} stops`}
          subtitle="Pickup and drop stops, map, and what goes where"
          onPress={() => router.push({ pathname: '/job/[id]/route', params: { id } })}
        />
      ) : null}

      <Label>D. Handovers</Label>
      {handovers.map((h) => (
        <NavRow
          key={h.id}
          title={`Handed over by ${h.giver_name}`}
          subtitle={`${h.from_name} → ${h.to_name} · ${new Date(h.handed_over_at).toLocaleString()} · ${h.line_count} item(s)`}
          onPress={() => router.push({ pathname: '/job/[id]/handover/[handoverId]', params: { id, handoverId: h.id } })}
        />
      ))}
      {editable ? (
        <Button title="+ New handover" variant="secondary"
          onPress={() => router.push({ pathname: '/job/[id]/handover/new', params: { id } })} />
      ) : handovers.length === 0 ? <Body muted>No handovers recorded.</Body> : null}

      {job.status === 'in_progress' || job.status === 'completed' ? (
        <>
          <Label>E. Receiving slips</Label>
          <NavRow
            title="Receiving slips"
            subtitle="Generate, share and upload the signed copy"
            onPress={() => router.push({ pathname: '/job/[id]/documents', params: { id } })}
          />
        </>
      ) : null}

      {engineerChanges.length > 1 ? (
        <Card>
          <Label>Service Engineer history</Label>
          {engineerChanges.map((c) => (
            <Body key={c.id} muted>
              {new Date(c.changed_at).toLocaleString()}: {c.from_name ? `${c.from_name} → ` : ''}{c.to_name ?? 'nobody'}{c.by_name ? ` (by ${c.by_name})` : ''}
            </Body>
          ))}
        </Card>
      ) : null}

      {editable ? (
        <>
          <Label>Finish</Label>
          <Button title="Review & complete job" onPress={() => router.push({ pathname: '/job/[id]/complete', params: { id } })} />
        </>
      ) : null}
    </Screen>
  );
}
