import { useQuery } from '@powersync/react';
import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { useHandovers, useJob } from '@/db/queries';
import { Body, Card, Label, Screen, styles, Title } from '@/ui/components';
import { conditionColor, conditionLabel, partyLabel } from '@/ui/labels';
import { HandoverDocuments } from '@/ui/HandoverDocuments';
import { PhotoStrip } from '@/ui/PhotoStrip';
import { space } from '@/ui/theme';

type LineRow = { id: string; line_type: string; condition: string; note: string | null; label: string };

export default function HandoverDetail() {
  const { id, handoverId } = useLocalSearchParams<{ id: string; handoverId: string }>();
  const { job } = useJob(id);
  const { data: handovers } = useHandovers(id);
  const h = handovers.find((x) => x.id === handoverId);
  const { data: lines } = useQuery<LineRow>(
    `SELECT hl.id, hl.line_type, hl.condition, hl.note,
            CASE hl.line_type
              WHEN 'chair_unit' THEN 'Chair Unit ' || cu.titan_ref_id
              WHEN 'component'  THEN '   ' || c.name || ' (' || cu.titan_ref_id || ')'
              ELSE ec.name || COALESCE(' (' || e.variant || ')', '')
            END AS label
     FROM handover_lines hl
     LEFT JOIN chair_units cu ON cu.id = hl.chair_unit_id
     LEFT JOIN component_catalog c ON c.id = hl.component_id
     LEFT JOIN equipment e ON e.id = hl.equipment_id
     LEFT JOIN equipment_catalog ec ON ec.id = e.catalog_id
     WHERE hl.handover_id = ? AND hl.deleted_at IS NULL
     ORDER BY hl.line_type, label`,
    [handoverId],
  );

  if (!h) return <Screen><Body muted>Loading…</Body></Screen>;
  const canDocument = job?.status === 'in_progress' || job?.status === 'completed';

  return (
    <Screen>
      <Card>
        <Title>{h.from_name} → {h.to_name}</Title>
        <Body muted>{new Date(h.handed_over_at).toLocaleString()}</Body>
        {h.notes ? <Body>{h.notes}</Body> : null}
      </Card>

      <Card>
        <Label>Items ({lines.length})</Label>
        {lines.map((l) => (
          <Text key={l.id} style={styles.body}>
            {l.label} — <Text style={{ color: conditionColor(l.condition), fontWeight: '700' }}>{conditionLabel[l.condition] ?? l.condition}</Text>
            {l.note ? ` · ${l.note}` : ''}
          </Text>
        ))}
      </Card>

      <Card>
        <Body>Handed over by {h.giver_name} · {partyLabel[h.giver_party]}</Body>
        <Body>Received by: {partyLabel[h.receiver_party]}</Body>
      </Card>

      <Card>
        <HandoverDocuments assignmentId={id} handoverId={h.id} editable={canDocument} />
      </Card>

      <Card>
        <Label>Photos taken earlier</Label>
        <View style={{ gap: space.sm }}>
          <PhotoStrip parent={{ column: 'handover_id', id: h.id }} assignmentId={id} editable={false} />
        </View>
      </Card>
    </Screen>
  );
}

