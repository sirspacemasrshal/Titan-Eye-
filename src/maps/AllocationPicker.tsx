// Pickup and drop stop of one Chair Unit or item (phone form and web admin).
import { View } from 'react-native';

import { Choice, Label } from '@/ui/components';
import { space } from '@/ui/theme';

import { type Allocation, canDrop, canPickUp, defaultAllocation, NONE, type StopDraft } from './stops';

/** Pickup and drop stop of one Chair Unit or item. */
export function AllocationPicker({ stops, value, onChange, stayLabel }: {
  stops: StopDraft[]; value: Allocation; onChange: (a: Allocation) => void; stayLabel?: string;
}) {
  const label = (st: StopDraft, i: number) => `${i + 1}. ${st.place?.name ?? '(no place yet)'}`;
  const pickIndex = stops.findIndex((x) => x.key === value.pickupKey);
  const staying = !value.pickupKey && !value.dropKey;
  return (
    <View style={{ gap: space.xs }}>
      {stayLabel ? (
        <Choice options={[{ value: 'move', label: 'Transported' }, { value: 'stay', label: stayLabel }]}
          value={staying ? 'stay' : 'move'}
          onChange={(v) => onChange(v === 'stay' ? NONE : defaultAllocation(stops))} />
      ) : null}
      {!staying || !stayLabel ? (
        <>
          <Label>Pick up at</Label>
          <Choice options={stops.map((st, i) => ({ st, i })).filter(({ st }) => canPickUp(st)).map(({ st, i }) => ({ value: st.key, label: label(st, i) }))}
            value={value.pickupKey} onChange={(pickupKey) => onChange({ ...value, pickupKey })} />
          <Label>Drop at</Label>
          <Choice options={stops.map((st, i) => ({ st, i })).filter(({ st, i }) => canDrop(st) && i > pickIndex).map(({ st, i }) => ({ value: st.key, label: label(st, i) }))}
            value={value.dropKey} onChange={(dropKey) => onChange({ ...value, dropKey })} />
        </>
      ) : null}
    </View>
  );
}
