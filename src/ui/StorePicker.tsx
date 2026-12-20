import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { registerAssignedStore } from '@/db/stores';
import { useAuth } from '@/lib/auth';
import { areaQuery, registration, searchStores } from '@/maps/assignedStore';
import { Icon } from '@/maps/PlaceSearch';
import { newSessionToken, placeDetails, type PlaceSuggestion } from '@/maps/provider';
import type { Tables } from '@/types/database';
import { colors } from './theme';

type Store = Pick<Tables<'locations'>, 'id' | 'name' | 'address' | 'area' | 'district' | 'pin_code' | 'place_id'>;
type Props = {
  stores: Store[];
  value: string | null;
  onChange: (id: string | null, selected?: Tables<'locations'>) => void;
};

export function StorePicker({ stores, value, onChange }: Props) {
  const { userId } = useAuth();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<PlaceSuggestion[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState(newSessionToken);
  const query = areaQuery(text);
  const saved = stores.filter(s => s.place_id && s.area && s.district && s.pin_code);
  const words = query.toLowerCase().split(/[\s,]+/);
  const local = saved.filter(s => words.every(w => (s.name + ' ' + (s.address ?? '')).toLowerCase().includes(w))).slice(0, 5);
  const remote = hits.filter(h => !local.some(s => s.place_id === h.placeId));

  useEffect(() => {
    if (!open || !text.trim() || busy || hits.length) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const matches = await searchStores(text, token);
        if (!active) return;
        setHits(matches);
        setMessage(matches.length ? '' : 'No matching stores found.');
      } catch {
        if (active) setMessage('Store search unavailable. Try again when connected.');
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [text, open, busy, token, hits.length]);

  function change(next: string) {
    setText(next);
    setHits([]);
    setMessage(next.trim() ? 'Searching…' : '');
    setOpen(true);
  }

  function confirm(id: string, row?: Tables<'locations'>) {
    Keyboard.dismiss();
    setOpen(false);
    setText('');
    setHits([]);
    setMessage('');
    setToken(newSessionToken());
    onChange(id, row);
  }

  async function choose(hit: PlaceSuggestion) {
    setBusy(true);
    setMessage('');
    const session = token; setToken(newSessionToken());
    try {
      const place = await placeDetails(hit.placeId, session, true);
      const args = registration(hit.placeId, place);
      if (!args) {
        setMessage('Could not verify this branch’s area, district and PIN. Select another result.');
        return;
      }
      if (!userId) throw new Error('Not signed in');
      const store = await registerAssignedStore(args, userId);
      confirm(store.id, store);
    } catch {
      setMessage('Could not save this store. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (value) return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Icon name="pin" />
        <Text style={styles.main}>{stores.find(s => s.id === value)?.name ?? '…'}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Change assigned store" hitSlop={10} onPress={() => onChange(null)}>
          <Icon name="clear" />
        </Pressable>
      </View>
    </View>
  );

  function option(id: string, title: string, address: string | null, select: () => void) {
    return <Pressable key={id} accessibilityRole="button" onPress={select}
      style={({ pressed }) => [styles.row, styles.option, pressed && { backgroundColor: colors.bg }]}>
      <Icon name="pin" />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        {!!address && <Text style={styles.detail}>{address}</Text>}
      </View>
    </Pressable>;
  }

  return (
    <View style={[styles.box, open && { borderColor: colors.primary }]}>
      <View style={styles.row}>
        <Icon name="search" />
        <TextInput accessibilityLabel="Assigned Store" placeholder="Search Titan Eye+ stores" placeholderTextColor={colors.muted}
          style={styles.main} value={text} onChangeText={change} editable={!busy} autoCorrect={false}
          onFocus={() => setOpen(true)} returnKeyType="search" />
        {busy ? <ActivityIndicator /> : !!text && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => change('')}>
            <Icon name="clear" />
          </Pressable>
        )}
      </View>
      {open && !busy && <>
        {local.map(s => option(s.id, s.name, s.address, () => confirm(s.id)))}
        {remote.map(h => option(h.placeId, h.title, h.subtitle, () => choose(h)))}
        {!!remote.length && <Text style={styles.credit}>Google Maps</Text>}
        {!!message && !(local.length && message === 'No matching stores found.') &&
          <Text style={styles.message}>{message}</Text>}
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: 26, borderWidth: 1, borderColor: colors.border, elevation: 2 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  main: { flex: 1, fontSize: 16, color: colors.text, padding: 0, minHeight: 24 },
  option: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingVertical: 12 },
  title: { fontSize: 16, color: colors.text, fontWeight: '500' },
  detail: { fontSize: 13, color: colors.muted, marginTop: 3 },
  credit: { color: colors.muted, fontSize: 12, textAlign: 'right', marginRight: 18, marginBottom: 12 },
  message: { marginHorizontal: 16, marginBottom: 14, color: colors.muted },
});
