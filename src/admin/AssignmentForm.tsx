// Create / edit an assignment (management). Plain UI on purpose: it will be
// restyled later. All business rules mirror the database triggers so a save
// is not rejected half-way.
import { useState } from 'react';
import { Text, View } from 'react-native';

import { newId } from '@/lib/ids';
import { AssignedPlacePicker, type PlaceLocation } from '@/ui/AssignedPlacePicker';
import { visiblePlace } from '@/maps/locationIdentity';
import { AllocationPicker } from '@/maps/AllocationPicker';
import {
  type Allocation, allocationProblem, defaultAllocation, endpoints, draftsFromRows, newStop, type StopDraft, stopProblems,
} from '@/maps/stops';
import { StopsEditor } from '@/maps/StopsEditor';
import { Banner, Body, Button, Card, Choice, Field, Label, Row, styles } from '@/ui/components';
import { handlingLabel, type ServiceType, operationButtons, serviceTypeLabel, toggleService, workLabel } from '@/ui/labels';
import { colors, space } from '@/ui/theme';
import type {
  AssignmentDraft, AssignmentRecord, Handling, ItemDraft, NewChairUnit, NewEquipment, ReferenceData, UnitDraft, Work,
} from './api';

const handlingOptions = (['transport', 'company_storage', 'packed_at_store', 'leave_with_store_staff'] as Handling[])
  .map((h) => ({ value: h, label: handlingLabel[h] }));
// Optical Items can also be installed at the store (review R5); a Chair Unit's
// install is its "work". Lab Fittings are never installed.
const itemHandlingOptions = (category: string | undefined) =>
  category === 'lab_fitting' ? handlingOptions : [...handlingOptions, { value: 'install' as Handling, label: handlingLabel.install }];
const workOptions = (['dismantle', 'install', 'both'] as Work[]).map((w) => ({ value: w, label: workLabel[w] }));

type Props = {
  refData: ReferenceData;
  existing: AssignmentRecord | null;
  onSave: (draft: AssignmentDraft) => Promise<void>;
};

export function AssignmentForm({ refData, existing, onSave }: Props) {
  const { units, engineers, catalog, equipment, custody } = refData;
  const [addedStores, setAddedStores] = useState<typeof refData.locations>([]);
  const locations = [...addedStores, ...refData.locations.filter(l => !addedStores.some(row => row.id === l.id))];
  const office = locations.find((l) => l.type === 'company_office');
  // "Company storage" needs a company place; none is built in, so it is offered only if one exists.
  const storageDefault: Handling = office ? 'company_storage' : 'packed_at_store';
  const offered = <O extends { value: Handling }>(options: O[], current: Handling | null) =>
    options.filter((o) => o.value !== 'company_storage' || !!office || o.value === current);
  const locName = (id: string | null | undefined) => locations.find((l) => l.id === id)?.name ?? '—';
  const whereIs = (assetId: string) => custody.find((c) => c.asset_id === assetId);

  const [id] = useState(existing?.assignment.id ?? newId());
  const [storeId, setStoreId] = useState<string | null>(existing?.assignment.store_location_id ?? null);
  const [scheduledDate, setScheduledDate] = useState(existing?.assignment.scheduled_date ?? '');
  const [notes, setNotes] = useState(existing?.assignment.notes ?? '');
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>((existing?.assignment.service_types as ServiceType[] | null) ?? []);
  const [serviceEngineerId, setServiceEngineerId] = useState<string | null>(existing?.assignment.service_engineer_id ?? null);
  // Helpers: the rest of the team (the responsible engineer is always on it).
  const [technicianIds, setTechnicianIds] = useState<string[]>(
    (existing?.technicianIds ?? []).filter((t) => t !== existing?.assignment.service_engineer_id));
  const [showElsewhere, setShowElsewhere] = useState(false);
  const [unitDrafts, setUnitDrafts] = useState<UnitDraft[]>(
    existing?.units.map((u) => ({
      rowId: u.id, chairUnitId: u.chair_unit_id, work: u.work, handling: u.handling,
      originId: u.origin_location_id, destinationId: u.destination_location_id,
      pickupStopId: u.pickup_stop_id, dropStopId: u.drop_stop_id,
    })) ?? [],
  );
  const [itemDrafts, setItemDrafts] = useState<ItemDraft[]>(
    existing?.items.map((i) => ({
      rowId: i.id, equipmentId: i.equipment_id, handling: i.handling,
      originId: i.origin_location_id ?? i.destination_location_id, destinationId: i.destination_location_id,
      instructions: i.instructions ?? '',
      pickupStopId: i.pickup_stop_id, dropStopId: i.drop_stop_id,
    })) ?? [],
  );
  const [stops, setStops] = useState<StopDraft[]>(() => (existing?.stops.length
    ? endpoints(draftsFromRows(existing.stops, locations))
    : [newStop(newId(), 'pickup'), newStop(newId(), 'drop')]));
  const [newEquipment, setNewEquipment] = useState<NewEquipment[]>([]);
  const [newUnits, setNewUnits] = useState<NewChairUnit[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Equipment on offer: whatever is currently at the store (or, when asked,
  // anywhere else: a second pickup location), anything newly registered here,
  // and anything already selected.
  const selectedEquipmentIds = new Set(itemDrafts.map((i) => i.equipmentId));
  const equipmentHere = [
    ...equipment.filter((e) => showElsewhere || whereIs(e.id)?.location_id === storeId || selectedEquipmentIds.has(e.id)),
    ...newEquipment.map((n) => ({ id: n.id, catalog_id: n.catalogId, variant: n.variant, label: n.label })),
  ];

  const allUnits = [
    ...units.map((u) => ({ id: u.id, ref: u.titan_ref_id, type: u.unit_type, brand: u.brand_other ?? u.brand })),
    ...newUnits.map((u) => ({ id: u.id, ref: u.titanRefId, type: u.unitType, brand: u.brandOther ?? u.brand })),
  ];
  const unitLocation = (unitId: string) => whereIs(unitId)?.location_id ?? (newUnits.some((n) => n.id === unitId) ? storeId : null);

  // Destination rules (same as the database).
  const fixedDestination = (handling: Handling | null, work: Work): string | null => {
    if (work === 'install') return storeId;
    if (work === 'both') return null;
    if (handling === 'company_storage') return office?.id ?? null;
    if (handling === 'packed_at_store' || handling === 'leave_with_store_staff' || handling === 'install') return storeId;
    return null;
  };
  const transportTargets = locations.filter((l) => l.id !== storeId && (l.type === 'titan_store' || l.type === 'other'));

  // ---------------- Route stops ----------------
  const T = serviceTypes.includes('transportation');
  const stopPlaces = locations.filter(visiblePlace);
  const placeOf = (key: string | null) => stops.find((st) => st.key === key)?.place ?? null;
  const placeName = (id: string) => locName(id) !== '—' ? locName(id) : stops.find((st) => st.place?.locationId === id)?.place?.name ?? '—';
  // Rows that travel (and so are allocated to stops when the job has Transportation).
  // An installation at the original store stays on-site when that store changes.
  const onsiteInstall = (d: UnitDraft | ItemDraft) =>
    !d.pickupStopId && !d.dropStopId && d.originId === d.destinationId &&
    (d.originId === storeId || d.originId === existing?.assignment.store_location_id);
  const unitTravels = (u: UnitDraft) => u.work === 'both'
    || (u.work === 'dismantle' && (u.handling === 'transport' || u.handling === 'company_storage'))
    || (u.work === 'install' && !onsiteInstall(u));
  const itemTravels = (i: ItemDraft) => i.handling === 'transport' || i.handling === 'company_storage'
    || (i.handling === 'install' && !onsiteInstall(i));
  const alloc = (d: { pickupStopId: string | null; dropStopId: string | null }): Allocation =>
    ({ pickupKey: d.pickupStopId, dropKey: d.dropStopId });
  // Origin/destination follow the stops for travelling rows (as in the database).
  const effective = <D extends UnitDraft | ItemDraft>(d: D, travels: boolean): D => {
    if (!T || !travels) {
      const oldStore = existing?.assignment.store_location_id;
      const updated = { ...d, pickupStopId: null, dropStopId: null };
      if (oldStore && storeId && oldStore !== storeId) {
        if (d.originId === oldStore) updated.originId = storeId;
        if (d.destinationId === oldStore) updated.destinationId = storeId;
      }
      return updated;
    }
    const from = placeOf(d.pickupStopId), to = placeOf(d.dropStopId);
    return { ...d, originId: from?.locationId ?? d.originId, destinationId: to?.locationId ?? '' };
  };
  const unitsOut = unitDrafts.map((u) => effective(u, unitTravels(u)));
  const itemsOut = itemDrafts.map((i) => effective(i, itemTravels(i)));
  const changeStops = (next: StopDraft[]) => {
    setStops(next);
    const keep = (k: string | null) => (k && next.some((st) => st.key === k) ? k : null);
    setUnitDrafts((p) => p.map((u) => ({ ...u, pickupStopId: keep(u.pickupStopId), dropStopId: keep(u.dropStopId) })));
    setItemDrafts((p) => p.map((i) => ({ ...i, pickupStopId: keep(i.pickupStopId), dropStopId: keep(i.dropStopId) })));
  };
  const firstAlloc = () => {
    const a = defaultAllocation(stops);
    return { pickupStopId: a.pickupKey, dropStopId: a.dropKey };
  };
  const allocatedKeys = new Set([...unitsOut, ...itemsOut].flatMap((d) => [d.pickupStopId, d.dropStopId]).filter((k): k is string => !!k));

  // ---------------- Chair Units ----------------
  const addUnit = (chairUnitId: string) => {
    const atStore = unitLocation(chairUnitId) === storeId;
    const work: Work = atStore ? 'dismantle' : 'install';
    const handling: Handling | null = atStore ? (T ? 'transport' : storageDefault) : null;
    setUnitDrafts((prev) => [...prev, {
      rowId: newId(), chairUnitId, work, handling,
      originId: atStore ? storeId! : unitLocation(chairUnitId) ?? office?.id ?? storeId!,
      destinationId: fixedDestination(handling, work) ?? '',
      ...firstAlloc(),
    }]);
  };
  const updateUnit = (rowId: string, patch: Partial<UnitDraft>) =>
    setUnitDrafts((prev) => prev.map((u) => {
      if (u.rowId !== rowId) return u;
      const next = { ...u, ...patch };
      if (patch.work) {
        next.handling = patch.work === 'dismantle' ? (u.handling ?? (T ? 'transport' : storageDefault)) : null;
        next.originId = patch.work === 'install' ? (unitLocation(u.chairUnitId) ?? office?.id ?? storeId!) : storeId!;
      }
      const fixed = fixedDestination(next.handling, next.work);
      if (fixed) next.destinationId = fixed;
      else if (patch.work || patch.handling) next.destinationId = '';
      return next;
    }));

  // ---------------- Items ----------------
  // An item is picked up where it is now (its origin).
  const itemOrigin = (equipmentId: string) => whereIs(equipmentId)?.location_id ?? storeId!;
  const itemDestination = (handling: Handling, originId: string): string => {
    if (handling === 'company_storage') return office?.id ?? '';
    if (handling === 'packed_at_store' || handling === 'leave_with_store_staff') return originId;
    if (handling === 'install') return storeId!;
    return '';
  };
  const toggleItem = (equipmentId: string) => {
    if (itemDrafts.some((i) => i.equipmentId === equipmentId)) {
      setItemDrafts((prev) => prev.filter((i) => i.equipmentId !== equipmentId));
      // Unselecting an item added in this form also drops its registration.
      setNewEquipment((prev) => prev.filter((n) => n.id !== equipmentId));
    } else {
      const originId = itemOrigin(equipmentId);
      setItemDrafts((prev) => [...prev, {
        rowId: newId(), equipmentId, handling: 'transport', originId,
        destinationId: originId === storeId ? '' : storeId!, instructions: '',
        ...firstAlloc(),
      }]);
    }
  };
  const updateItem = (equipmentId: string, patch: Partial<ItemDraft>) =>
    setItemDrafts((prev) => prev.map((i) => {
      if (i.equipmentId !== equipmentId) return i;
      const next = { ...i, ...patch };
      if (patch.handling) next.destinationId = itemDestination(patch.handling, i.originId);
      return next;
    }));
  const itemTargets = (originId: string) =>
    locations.filter((l) => l.id !== originId && (l.type === 'titan_store' || l.type === 'other'));

  const catalogOf = (catalogId: string) => catalog.find((c) => c.id === catalogId);
  const describe = (e: { catalog_id: string; variant: string | null; label: string | null }) =>
    `${catalogOf(e.catalog_id)?.name ?? '?'}${e.variant ? ` (${e.variant === 'led' ? 'LED' : 'Projector'})` : ''}${e.label ? ` · ${e.label}` : ''}`;

  // ---------------- Validation + save ----------------
  const problems: string[] = [];
  if (serviceTypes.length === 0) problems.push('Choose at least one Service Category.');
  if (!storeId) problems.push('Choose the assigned store.');
  if (scheduledDate && !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) problems.push('Scheduled date must look like 2026-12-31.');
  if (unitDrafts.length === 0 && itemDrafts.length === 0) problems.push('Add a Chair Unit or select at least one item.');
  if (T) problems.push(...stopProblems(stops));
  const dropType = (id: string) => locations.find((l) => l.id === id)?.type ?? stops.find((st) => st.place?.locationId === id)?.place?.type;
  const routeProblem = (d: UnitDraft | ItemDraft, travels: boolean, handling: Handling | null, installs: boolean): string | null => {
    if (!T || !travels) return null;
    const p = allocationProblem(stops, alloc(d), true);
    if (p) return p;
    if (handling === 'company_storage' && dropType(d.destinationId) !== 'company_office') return 'company storage must be dropped at a company place';
    if (handling === 'transport' && dropType(d.destinationId) === 'company_office') return 'choose "Company storage" to drop it at a company place';
    if (installs && dropType(d.destinationId) === 'company_office') return 'it is installed, so it must be dropped at a store or site';
    return null;
  };
  unitsOut.forEach((u) => {
    const ref = allUnits.find((x) => x.id === u.chairUnitId)?.ref;
    const rp = routeProblem(u, unitTravels(u), u.work === 'dismantle' ? u.handling : null, u.work !== 'dismantle');
    if (rp) problems.push(`Chair Unit ${ref}: ${rp}.`);
    else if (!u.destinationId) problems.push(`Chair Unit ${ref}: choose the destination.`);
    if (u.work === 'dismantle' && !u.handling) problems.push(`Chair Unit ${ref}: choose what happens after dismantling.`);
  });
  itemsOut.forEach((i) => {
    const e = equipmentHere.find((x) => x.id === i.equipmentId);
    const rp = routeProblem(i, itemTravels(i), i.handling, i.handling === 'install');
    if (rp) problems.push(`${e ? describe(e) : 'Item'}: ${rp}.`);
    else if (!i.destinationId) problems.push(`${e ? describe(e) : 'Item'}: choose the destination.`);
  });
  for (const n of newUnits) {
    if (!n.titanRefId.trim()) problems.push('New Chair Unit: enter the Titan Eye+ reference ID.');
    if (units.some((u) => u.titan_ref_id === n.titanRefId.trim())) problems.push(`Chair Unit ${n.titanRefId} already exists.`);
  }
  const phoropter = itemDrafts.some((i) => catalogOf(equipmentHere.find((e) => e.id === i.equipmentId)?.catalog_id ?? '')?.code === 'phoropter');
  const junctionBox = itemDrafts.some((i) => catalogOf(equipmentHere.find((e) => e.id === i.equipmentId)?.catalog_id ?? '')?.code === 'junction_box');

  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({
        id, storeId: storeId!, scheduledDate: scheduledDate || null, notes, serviceTypes, serviceEngineerId, technicianIds,
        units: unitsOut, items: itemsOut, stops: T ? stops : [],
        newEquipment: newEquipment.filter((n) => selectedEquipmentIds.has(n.id)),
        newUnits: newUnits.filter((n) => unitDrafts.some((u) => u.chairUnitId === n.id)),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  // One selected/selectable equipment record (Optical Items and Lab Fittings).
  const itemCard = (e: { id: string; catalog_id: string; variant: string | null; label: string | null }, category: string) => {
    const draft = itemDrafts.find((i) => i.equipmentId === e.id);
    const at = draft?.originId ?? itemOrigin(e.id);
    return (
      <Card key={e.id} style={draft ? { borderColor: colors.primary, borderWidth: 2 } : undefined}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.navTitle}>{describe(e)}</Text>
            {at !== storeId ? <Body muted>At: {locName(at)}</Body> : null}
          </View>
          <Button title={draft ? '✓ Selected' : 'Select'} variant={draft ? 'primary' : 'secondary'} onPress={() => toggleItem(e.id)} />
        </Row>
        {draft ? (
          <>
            <Choice options={offered(itemHandlingOptions(category), draft.handling).filter(o => !T || o.value !== 'company_storage' || o.value === draft.handling)} value={draft.handling} onChange={(handling) => updateItem(e.id, { handling })} />
            {T && itemTravels(draft) ? (
              <AllocationPicker stops={stops} value={alloc(draft)}
                onChange={(a) => updateItem(e.id, { pickupStopId: a.pickupKey, dropStopId: a.dropKey })} />
            ) : draft.handling === 'transport' ? (
              <>
                <Label>Transport to</Label>
                <Choice options={itemTargets(draft.originId).map((l) => ({ value: l.id, label: l.name }))} value={draft.destinationId}
                  onChange={(destinationId) => updateItem(e.id, { destinationId })} />
              </>
            ) : <Body muted>Destination: {locName(draft.destinationId)}</Body>}
            <Field label="Instructions (optional)" value={draft.instructions} onChangeText={(instructions) => updateItem(e.id, { instructions })} />
          </>
        ) : null}
      </Card>
    );
  };

  return (
    <View style={{ gap: space.md }}>
      <Card>
        <Label>Service Category (select in execution order)</Label>
        <View style={styles.choiceRow}>
          {operationButtons(serviceTypes).map((t, i) => {
            const on = serviceTypes.includes(t);
            return (
              <Button key={t} title={`${on ? (i + 1) + '. ' : ''}${serviceTypeLabel[t]}`} variant={on ? 'primary' : 'secondary'}
                onPress={() => setServiceTypes((prev) => toggleService(prev, t))} />
            );
          })}
        </View>
        <Label>Assigned Store</Label>
        <AssignedPlacePicker places={locations.filter(visiblePlace) as PlaceLocation[]} value={storeId}
          onChange={(v, picked) => {
            const selected = picked as unknown as (typeof refData.locations)[number] | undefined;
            if (selected) setAddedStores(prev => [...prev.filter(l => l.id !== selected.id), selected]);
            setStoreId(v);
            if (!existing) {
              setUnitDrafts([]);
              setItemDrafts([]);
            }
          }} />
        <Field label="Scheduled date (YYYY-MM-DD)" value={scheduledDate} onChangeText={setScheduledDate} placeholder="2026-12-31" />
        <Field label="Notes for the service engineers" value={notes} onChangeText={setNotes} multiline />
        <Label>Assigned service engineer (responsible)</Label>
        <Choice options={engineers.map((t) => ({ value: t.id, label: t.full_name }))} value={serviceEngineerId}
          onChange={(v) => { setServiceEngineerId(v); setTechnicianIds((prev) => prev.filter((x) => x !== v)); }} />
        {!serviceEngineerId ? <Body muted>Not assigned yet — the job cannot be started until it is.</Body> : null}
        <Label>Other engineers helping (optional)</Label>
        <View style={styles.choiceRow}>
          {engineers.filter((t) => t.id !== serviceEngineerId).map((t) => {
            const on = technicianIds.includes(t.id);
            return (
              <Button key={t.id} title={`${on ? '✓ ' : ''}${t.full_name}`} variant={on ? 'primary' : 'secondary'}
                onPress={() => setTechnicianIds((prev) => on ? prev.filter((x) => x !== t.id) : [...prev, t.id])} />
            );
          })}
        </View>
      </Card>

      {storeId ? (
        <>
          {T ? (
            <>
              <Text style={styles.title}>Transportation stops</Text>
              <Body muted>Pickups and drops in the order the vehicle goes. Planning does not move custody; only a recorded handover does.</Body>
              <StopsEditor stops={stops} onChange={changeStops} places={stopPlaces} allocatedKeys={allocatedKeys} newId={newId} />
            </>
          ) : null}

          {/* A. Chair Unit work */}
          <Text style={styles.title}>A. Chair Unit work</Text>
          {unitDrafts.map((u) => {
            const unit = allUnits.find((x) => x.id === u.chairUnitId);
            const destOptions = u.work === 'both'
              ? transportTargets
              : u.handling === 'transport' ? transportTargets : [];
            return (
              <Card key={u.rowId}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={styles.navTitle}>{unit?.ref} · {unit?.type === 'doctor' ? 'Doctor' : 'Optical'} Unit · {unit?.brand}</Text>
                  <Button title="Remove" variant="secondary" onPress={() => setUnitDrafts((p) => p.filter((x) => x.rowId !== u.rowId))} />
                </Row>
                <Body muted>Currently at: {locName(unitLocation(u.chairUnitId))}</Body>
                <Label>Work</Label>
                <Choice options={workOptions} value={u.work} onChange={(work) => updateUnit(u.rowId, { work })} />
                {u.work === 'dismantle' ? (
                  <>
                    <Label>After dismantling</Label>
                    <Choice options={offered(handlingOptions, u.handling).filter(o => !T || o.value !== 'company_storage' || o.value === u.handling)} value={u.handling} onChange={(handling) => updateUnit(u.rowId, { handling })} />
                  </>
                ) : null}
                {T && unitTravels(u) ? (
                  <>
                    <AllocationPicker stops={stops} value={alloc(u)}
                      onChange={(a) => updateUnit(u.rowId, { pickupStopId: a.pickupKey, dropStopId: a.dropKey })} />
                    <Body>Route: {placeName(unitsOut.find((x) => x.rowId === u.rowId)!.originId)} → {placeName(unitsOut.find((x) => x.rowId === u.rowId)!.destinationId)}</Body>
                  </>
                ) : <Body>From: {locName(u.originId)}</Body>}
                {T && unitTravels(u) ? null : destOptions.length ? (
                  <>
                    <Label>{u.work === 'both' ? 'Install at' : 'Transport to'}</Label>
                    <Choice options={destOptions.map((l) => ({ value: l.id, label: l.name }))} value={u.destinationId}
                      onChange={(destinationId) => updateUnit(u.rowId, { destinationId })} />
                  </>
                ) : <Body>Destination: {locName(u.destinationId)}</Body>}
              </Card>
            );
          })}
          <AddChairUnit
            options={allUnits.filter((x) => !unitDrafts.some((u) => u.chairUnitId === x.id))
              .map((x) => ({ value: x.id, label: `${x.ref} (${locName(unitLocation(x.id))})` }))}
            onAdd={addUnit}
            onRegister={(n) => { setNewUnits((p) => [...p, n]); addUnit(n.id); }}
          />

          {/* B / C. Separate checklists */}
          {(['optical_item', 'lab_fitting'] as const).map((category) => {
            const here = equipmentHere.filter((e) => catalogOf(e.catalog_id)?.category === category);
            // Every catalog type is listed (review R3). Types with nothing
            // recorded at this store yet are registered here when selected.
            const types = catalog
              .filter((c) => c.category === category && !c.handled_separately)
              .sort((a, b) => a.sort_order - b.sort_order);
            return (
              <View key={category} style={{ gap: space.md }}>
                <Text style={styles.title}>{category === 'optical_item' ? 'B. Optical Items' : 'C. Lab Fittings'}</Text>
                {types.flatMap((t) => {
                  const ofType = here.filter((e) => e.catalog_id === t.id);
                  if (ofType.length) return ofType;
                  return [{ id: `type:${t.id}`, catalog_id: t.id, variant: null, label: null, unregistered: true }];
                }).map((e) => {
                  if ('unregistered' in e) {
                    const t = catalogOf(e.catalog_id)!;
                    const variants = t.variant_options ?? [];
                    const pick = (variant: string | null) => {
                      const n: NewEquipment = { id: newId(), catalogId: t.id, variant, label: null };
                      setNewEquipment((p) => [...p, n]);
                      toggleItem(n.id);
                    };
                    return (
                      <Card key={e.id}>
                        <Row style={{ justifyContent: 'space-between' }}>
                          <View style={{ flexShrink: 1 }}>
                            <Text style={styles.navTitle}>{t.name}</Text>
                            <Body muted>Not recorded at this store yet — selecting it records it here.</Body>
                          </View>
                          <Row>
                            {variants.length
                              ? variants.map((v) => (
                                <Button key={v} title={`Select (${v === 'led' ? 'LED' : v === 'projector' ? 'Projector' : v})`} variant="secondary" onPress={() => pick(v)} />
                              ))
                              : <Button title="Select" variant="secondary" onPress={() => pick(null)} />}
                          </Row>
                        </Row>
                      </Card>
                    );
                  }
                  return itemCard(e, category);
                })}
                <RegisterItem
                  catalog={catalog.filter((c) => c.category === category && !c.handled_separately)}
                  onAdd={(n) => { setNewEquipment((p) => [...p, n]); toggleItem(n.id); }}
                />
              </View>
            );
          })}
          <Button title={showElsewhere ? 'Show only items at this store' : 'Also show items at other locations (second pickup)'}
            variant="secondary" onPress={() => setShowElsewhere((v) => !v)} />

          {phoropter && !junctionBox ? <Banner tone="warn">A Phoropter is selected without a Junction Box. A Phoropter always has one — select it too, or check on site.</Banner> : null}
        </>
      ) : null}

      {problems.length ? <Banner tone="warn">{problems.join('\n')}</Banner> : null}
      {error ? <Banner tone="error">Not saved: {error}</Banner> : null}
      <Button title={existing ? 'Save changes' : 'Create Service Job (draft)'} onPress={save} busy={saving} disabled={problems.length > 0} />
    </View>
  );
}

function AddChairUnit({ options, onAdd, onRegister }: {
  options: { value: string; label: string }[];
  onAdd: (id: string) => void;
  onRegister: (n: NewChairUnit) => void;
}) {
  const [open, setOpen] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [ref, setRef] = useState('');
  const [unitType, setUnitType] = useState<NewChairUnit['unitType']>('optical');
  const [brand, setBrand] = useState<NewChairUnit['brand']>('apasamy');
  const [brandOther, setBrandOther] = useState('');
  const [model, setModel] = useState('');

  if (!open) return <Button title="+ Add Chair Unit" variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <Card>
      {options.length ? (
        <>
          <Label>Choose a Chair Unit (current location)</Label>
          <Choice options={options} value={null} onChange={(v) => { onAdd(v); setOpen(false); }} />
        </>
      ) : null}
      {registering ? (
        <>
          <Field label="Titan Eye+ reference ID" value={ref} onChangeText={setRef} />
          <Choice options={[{ value: 'optical', label: 'Optical Unit' }, { value: 'doctor', label: 'Doctor Unit' }]} value={unitType} onChange={setUnitType} />
          <Choice options={[{ value: 'apasamy', label: 'Apasamy' }, { value: 'plantech', label: 'Plantech' }, { value: 'other', label: 'Other brand' }]} value={brand} onChange={setBrand} />
          {brand === 'other' ? <Field label="Brand name" value={brandOther} onChangeText={setBrandOther} /> : null}
          <Field label="Model (optional)" value={model} onChangeText={setModel} />
          <Button title="Register at this store and add" disabled={!ref.trim() || (brand === 'other' && !brandOther.trim())}
            onPress={() => {
              onRegister({ id: newId(), titanRefId: ref.trim(), unitType, brand, brandOther: brand === 'other' ? brandOther.trim() : null, model: model.trim() || null });
              setOpen(false); setRegistering(false); setRef(''); setModel(''); setBrandOther('');
            }} />
        </>
      ) : <Button title="Register a new Chair Unit" variant="secondary" onPress={() => setRegistering(true)} />}
      <Button title="Cancel" variant="secondary" onPress={() => { setOpen(false); setRegistering(false); }} />
    </Card>
  );
}

function RegisterItem({ catalog, onAdd }: {
  catalog: ReferenceData['catalog'];
  onAdd: (n: NewEquipment) => void;
}) {
  const [open, setOpen] = useState(false);
  const [catalogId, setCatalogId] = useState<string | null>(null);
  const [variant, setVariant] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const chosen = catalog.find((c) => c.id === catalogId);

  if (!open) return <Button title="+ Register an item at this store" variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Label>Item type</Label>
      <Choice options={catalog.map((c) => ({ value: c.id, label: c.name }))} value={catalogId} onChange={(v) => { setCatalogId(v); setVariant(null); }} />
      {chosen?.variant_options?.length ? (
        <>
          <Label>Type</Label>
          <Choice options={chosen.variant_options.map((v) => ({ value: v, label: v === 'led' ? 'LED' : v === 'projector' ? 'Projector' : v }))} value={variant} onChange={setVariant} />
        </>
      ) : null}
      <Field label="Label (optional, to tell two of the same apart)" value={label} onChangeText={setLabel} />
      <Button title="Register and select"
        disabled={!chosen || (!!chosen.variant_options?.length && !variant)}
        onPress={() => {
          onAdd({ id: newId(), catalogId: chosen!.id, variant, label: label.trim() || null });
          setOpen(false); setCatalogId(null); setVariant(null); setLabel('');
        }} />
      <Button title="Cancel" variant="secondary" onPress={() => setOpen(false)} />
    </Card>
  );
}
