import { useQuery } from '@powersync/react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { useCallback, useMemo, useState } from 'react';
import { Alert, Text, TextInput } from 'react-native';

import { errorText } from '@/lib/errors';
import { db } from '@/db/powersync';
import { type JobChairUnitRow, type JobItemRow, type LocationRow, useJob, useJobChairUnits, useJobItems, useLocations } from '@/db/queries';
import { useAuth } from '@/lib/auth';
import { newId, nowIso } from '@/lib/ids';
import { Banner, Body, Button, Card, Choice, Field, Label, Screen, styles } from '@/ui/components';
import { type Condition, parseServiceTypes, precedes, conditionLabel, conditionOptions, handlingLabel, type Party, partyLabel } from '@/ui/labels';
import { colors } from '@/ui/theme';

type Preset = 'collect' | 'leave' | 'deliver' | 'storage';

const presetOptions: { value: Preset; label: string }[] = [
  { value: 'collect', label: 'Collect from store' },
  { value: 'leave', label: 'Leave with store staff' },
  { value: 'deliver', label: 'Deliver to destination' },
  { value: 'storage', label: 'Into company storage' },
];

type Line = {
  key: string;
  type: 'chair_unit' | 'component' | 'equipment';
  chairUnitId?: string;
  componentId?: string;
  equipmentId?: string;
  label: string;
  condition: Condition;
  note?: string | null;
};

// Which items a preset normally includes, from management's handling decisions.
function presetWants(preset: Preset, handling: string | null, work: string | null, destinationId: string, toId: string) {
  const moves = work === 'both' || handling === 'transport' || handling === 'company_storage';
  switch (preset) {
    case 'collect': return moves;
    case 'leave': return handling === 'leave_with_store_staff';
    case 'deliver': return (work === 'both' || handling === 'transport') && destinationId === toId;
    case 'storage': return handling === 'company_storage';
  }
}

export default function NewHandover() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { userId } = useAuth();
  const { job } = useJob(id);
  const { data: units } = useJobChairUnits(id);
  const { data: items } = useJobItems(id);
  const { data: locations } = useLocations();
  const { data: me } = useQuery<{ full_name: string }>('SELECT full_name FROM profiles WHERE id = ?', [userId]);
  // Latest missing/damaged finding per component, to carry into the handover.
  const { data: findings } = useQuery<{ acu_id: string; chair_unit_id: string; component_id: string; name: string; condition: string; note: string | null }>(
    `SELECT cc.assignment_chair_unit_id AS acu_id, acu.chair_unit_id, cc.component_id, c.name, cc.condition, cc.note
     FROM component_checks cc
     JOIN assignment_chair_units acu ON acu.id = cc.assignment_chair_unit_id
     JOIN component_catalog c ON c.id = cc.component_id
     WHERE acu.assignment_id = ? AND cc.deleted_at IS NULL AND cc.condition IN ('missing', 'damaged')
       AND cc.checked_at = (SELECT max(c2.checked_at) FROM component_checks c2
                            WHERE c2.assignment_chair_unit_id = cc.assignment_chair_unit_id
                              AND c2.component_id = cc.component_id AND c2.deleted_at IS NULL)`,
    [id],
  );

  const myName = me[0]?.full_name ?? '';
  const store = locations.find((l) => l.id === job?.store_id);
  const vehicle = locations.find((l) => l.type === 'company_vehicle');
  const office = locations.find((l) => l.type === 'company_office');

  const [preset, setPreset] = useState<Preset>('collect');
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [giverName, setGiverName] = useState('');
  const [giverParty, setGiverParty] = useState<Party>('titan_eye');
  const [receiverParty, setReceiverParty] = useState<Party>('company');
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const firstDeliveryTarget = useMemo(() => {
    const target = units.find((u) => u.work === 'both' || u.handling === 'transport')?.destination_id
      ?? items.find((i) => i.handling === 'transport')?.destination_id;
    return target ?? null;
  }, [units, items]);

  const unitLabel = (u: JobChairUnitRow) => `Chair Unit ${u.titan_ref_id}`;
  const itemLabel = (i: JobItemRow) => i.name + (i.variant ? ` (${i.variant})` : '');

  const buildLines = useCallback((p: Preset, to: string | null) => {
    const next: Record<string, Line> = {};
    for (const u of units) {
      if (!presetWants(p, u.handling, u.work, u.destination_id, to ?? '')) continue;
      next[`cu:${u.chair_unit_id}`] = { key: `cu:${u.chair_unit_id}`, type: 'chair_unit', chairUnitId: u.chair_unit_id, label: unitLabel(u), condition: 'present' };
      for (const f of findings.filter((x) => x.acu_id === u.id)) {
        next[`cc:${u.chair_unit_id}:${f.component_id}`] = {
          key: `cc:${u.chair_unit_id}:${f.component_id}`, type: 'component', chairUnitId: u.chair_unit_id,
          componentId: f.component_id, label: `  └ ${f.name}`, condition: f.condition as Condition, note: f.note,
        };
      }
    }
    for (const i of items) {
      if (!presetWants(p, i.handling, null, i.destination_id, to ?? '')) continue;
      next[`eq:${i.equipment_id}`] = {
        key: `eq:${i.equipment_id}`, type: 'equipment', equipmentId: i.equipment_id, label: itemLabel(i),
        condition: (i.condition as Condition | null) ?? 'present', note: i.condition_note,
      };
    }
    return next;
  }, [units, items, findings]);

  // Apply a preset: locations, people and the items it normally covers.
  const applyPreset = useCallback((p: Preset) => {
    if (!store) return;
    setPreset(p);
    const us = { name: myName, party: 'company' as Party };
    const staffOf = (l: LocationRow | undefined, party: Party) => ({ name: l?.contact_name ?? '', party });
    const plan: Record<Preset, { from?: LocationRow; to?: LocationRow; giver: { name: string; party: Party }; receiver: { name: string; party: Party } }> = {
      collect: { from: store, to: vehicle, giver: staffOf(store, 'titan_eye'), receiver: us },
      leave: { from: store, to: store, giver: us, receiver: staffOf(store, 'titan_eye') },
      deliver: { from: vehicle, to: locations.find((l) => l.id === firstDeliveryTarget), giver: us,
        receiver: staffOf(locations.find((l) => l.id === firstDeliveryTarget), 'titan_eye') },
      storage: { from: vehicle, to: office, giver: us, receiver: staffOf(office, 'company') },
    };
    const chosen = plan[p];
    setFromId(chosen.from?.id ?? null);
    setToId(chosen.to?.id ?? null);
    setGiverName(chosen.giver.name);
    setGiverParty(chosen.giver.party);
    setReceiverParty(chosen.receiver.party);
    setLines(buildLines(p, chosen.to?.id ?? null));
  }, [store, vehicle, office, locations, myName, firstDeliveryTarget, buildLines]);

  // Initialise once the data has loaded.
  const ready = !!job && !!store && locations.length > 0 && !!myName;
  // Apply the first preset once, as soon as the data is there (render-time
  // initialisation; React re-renders immediately with the new state).
  const [initialised, setInitialised] = useState(false);
  if (ready && !initialised) {
    setInitialised(true);
    applyPreset('collect');
  }

  if (!job || !ready) return <Screen><Body muted>Loading…</Body></Screen>;
  if (job.status !== 'in_progress') return <Screen><Banner tone="warn">Handovers can only be added while the job is in progress.</Banner></Screen>;

  const candidates: Line[] = [
    ...units.map((u): Line => ({ key: `cu:${u.chair_unit_id}`, type: 'chair_unit', chairUnitId: u.chair_unit_id, label: unitLabel(u), condition: 'present' })),
    ...items.map((i): Line => ({ key: `eq:${i.equipment_id}`, type: 'equipment', equipmentId: i.equipment_id, label: itemLabel(i), condition: (i.condition as Condition | null) ?? 'present' })),
  ];
  const handlingFor = (l: Line) => l.type === 'equipment'
    ? handlingLabel[items.find((i) => i.equipment_id === l.equipmentId)?.handling ?? '']
    : (() => { const u = units.find((x) => x.chair_unit_id === l.chairUnitId); return u?.handling ? handlingLabel[u.handling] : u ? `Install at ${u.destination_name}` : ''; })();

  const toggle = (line: Line) => setLines((prev) => {
    const next = { ...prev };
    if (next[line.key]) {
      delete next[line.key];
      if (line.type === 'chair_unit') for (const k of Object.keys(next)) if (k.startsWith(`cc:${line.chairUnitId}:`)) delete next[k];
    } else {
      next[line.key] = line;
      if (line.type === 'chair_unit') {
        for (const f of findings.filter((x) => x.chair_unit_id === line.chairUnitId)) {
          const key = `cc:${f.chair_unit_id}:${f.component_id}`;
          next[key] = { key, type: 'component', chairUnitId: f.chair_unit_id, componentId: f.component_id,
            label: `  └ ${f.name}`, condition: f.condition as Condition, note: f.note };
        }
      }
    }
    return next;
  });

  const setLineCondition = (key: string, condition: Condition) =>
    setLines((prev) => ({ ...prev, [key]: { ...prev[key], condition } }));

  // 2026-12-17: no receiver name, signatures or stamp. The recipient signs and
  // stamps the printed receiving slip; its photo/scan and any other papers are
  // attached as documents (next screen).
  const save = async () => {
    const chosen = Object.values(lines);
    const order = parseServiceTypes(job.service_types);
    const pending = chosen.flatMap(line => {
      if (line.type === 'component' || !order.includes('transportation')) return [];
      const unit = line.chairUnitId ? units.find(u=>u.chair_unit_id===line.chairUnitId) : undefined;
      const item = line.equipmentId ? items.find(i=>i.equipment_id===line.equipmentId) : undefined;
      const asset = unit ?? item;
      if (!asset || asset.origin_id === asset.destination_id || item?.category==='lab_fitting') return [];
      if (order.includes('dismantling') && precedes(order,'dismantling','transportation') &&
          unit?.work !== 'install' && !asset.dismantled_at) return [line.label+': record dismantling first.'];
      if (precedes(order,'installation','transportation') && unit?.work !== 'dismantle' &&
          (!item || item.handling==='transport' || item.handling==='install') && !asset.installed_at) return [line.label+': record installation first.'];
      return [];
    });
    const problems = [
      ...pending,
      !fromId && 'Choose where the items are handed over from.',
      !toId && 'Choose where the receiver will hold the items.',
      !giverName.trim() && 'Enter the name of the person handing over.',
      chosen.length === 0 && 'Select at least one item.',
    ].filter(Boolean);
    if (problems.length) {
      Alert.alert('Not ready to save', problems.join('\n'));
      return;
    }

    setSaving(true);
    try {
      const handoverId = newId();

      await db.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO handovers (id, assignment_id, from_location_id, to_location_id, handed_over_at,
             giver_name, giver_party, giver_profile_id, receiver_party, receiver_profile_id, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [handoverId, id, fromId, toId, nowIso(),
            giverName.trim(), giverParty, giverParty === 'company' && giverName.trim() === myName ? userId : null,
            // Into the company vehicle with our party: the engineer recording it is the receiver.
            receiverParty, receiverParty === 'company' && toId === vehicle?.id ? userId : null, notes.trim() || null],
        );
        for (const l of chosen) {
          await tx.execute(
            `INSERT INTO handover_lines (id, handover_id, line_type, chair_unit_id, component_id, equipment_id, condition, note)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [newId(), handoverId, l.type, l.chairUnitId ?? null, l.componentId ?? null, l.equipmentId ?? null, l.condition, l.note ?? null],
          );
        }
      });
      router.replace({ pathname: '/job/[id]/handover/[handoverId]', params: { id, handoverId } });
    } catch (e) {
      Alert.alert('Handover not saved', errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const locationOptions = locations
    .filter(l => l.type !== 'company_office' && !['munirka godown', 'company place'].includes(l.name.trim().toLowerCase()))
    .map(l => ({ value: l.id, label: l.name }));
  const partyOptions = (Object.keys(partyLabel) as Party[]).map((p) => ({ value: p, label: partyLabel[p] }));
  const componentLines = Object.values(lines).filter((l) => l.type === 'component');

  return (
    <Screen>
      <Label>Type of handover</Label>
      <Choice options={presetOptions.filter(p => p.value !== 'storage' ||
        [...units,...items].some(a => a.handling === 'company_storage'))} value={preset} onChange={applyPreset} />

      <Card>
        <Label>From (where the giver had the items)</Label>
        {fromId && !locationOptions.some(l => l.value === fromId) ? <Body>{locations.find(l => l.id === fromId)?.name}</Body> : null}
        <Choice options={locationOptions} value={fromId} onChange={setFromId} />
        <Label>To (where the receiver will hold them)</Label>
        {toId && !locationOptions.some(l => l.value === toId) ? <Body>{locations.find(l => l.id === toId)?.name}</Body> : null}
        <Choice options={locationOptions} value={toId} onChange={(v) => { setToId(v); if (preset === 'deliver') setLines(buildLines('deliver', v)); }} />
      </Card>

      <Card>
        <Field label="Handed over by" value={giverName} onChangeText={setGiverName} />
        <Choice options={partyOptions} value={giverParty} onChange={setGiverParty} />
        <Label>Received by</Label>
        <Choice options={partyOptions} value={receiverParty} onChange={setReceiverParty} />
      </Card>

      <Label>Items in this handover</Label>
      {candidates.map((c) => {
        const line = lines[c.key];
        return (
          <Card key={c.key} style={line ? { borderColor: colors.primary, borderWidth: 2 } : undefined}>
            <Text style={styles.navTitle}>{c.label}</Text>
            <Body muted>{handlingFor(c)}</Body>
            <Button title={line ? '✓ Included — tap to remove' : 'Include'} variant={line ? 'primary' : 'secondary'} onPress={() => toggle(c)} />
            {line ? <Choice options={conditionOptions} value={line.condition} onChange={(v) => setLineCondition(c.key, v)} /> : null}
          </Card>
        );
      })}
      {componentLines.length > 0 ? (
        <Card>
          <Label>Missing / damaged components (from checklist)</Label>
          {componentLines.map((l) => (
            <Body key={l.key}>{l.label.trim()} — {conditionLabel[l.condition]}{l.note ? `: ${l.note}` : ''}</Body>
          ))}
        </Card>
      ) : null}

      <Card>
        <Label>Notes</Label>
        <TextInput style={styles.input} value={notes} onChangeText={setNotes} multiline placeholder="Optional" placeholderTextColor={colors.muted} />
      </Card>

      <Body muted>After saving you can attach documents: the signed and stamped receiving slip, a delivery note or photos.</Body>
      <Button title="Save handover" onPress={() => void save()} busy={saving} />
    </Screen>
  );
}
