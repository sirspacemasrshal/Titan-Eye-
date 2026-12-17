// Previous assignment records, read-only, for service engineers (both roles
// may view every record). Online: read straight from Supabase.
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';

import { type AssignmentListRow, listAssignments } from '@/admin/api';
import { Banner, Body, Choice, NavRow, Screen } from '@/ui/components';
import { statusLabel } from '@/ui/labels';
import { colors } from '@/ui/theme';

const filters = [
  { value: 'completed', label: 'Completed' },
  { value: 'open', label: 'Open' },
  { value: 'all', label: 'All' },
] as const;
type Filter = (typeof filters)[number]['value'];

export default function History() {
  const router = useRouter();
  const [rows, setRows] = useState<AssignmentListRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('completed');

  useFocusEffect(
    useCallback(() => {
      setError(null);
      listAssignments().then(setRows).catch((e: Error) => setError(`Needs a signal: ${e.message}`));
    }, []),
  );

  const shown = (rows ?? []).filter((r) =>
    filter === 'all' ? true : filter === 'completed' ? r.status === 'completed' : r.status === 'draft' || r.status === 'in_progress');

  return (
    <Screen>
      <Body muted>All Service Job records, read-only. Your own jobs are on the home screen.</Body>
      <Choice options={[...filters]} value={filter} onChange={setFilter} />
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {!rows && !error ? <ActivityIndicator /> : null}
      {rows && shown.length === 0 ? <Body muted>No Service Jobs here.</Body> : null}
      {shown.map((r) => (
        <NavRow
          key={r.id}
          title={r.store?.name ?? 'Store'}
          subtitle={[r.scheduled_date, r.engineer?.full_name].filter(Boolean).join(' · ')}
          right={<Text style={{ fontWeight: '700', color: colors.muted }}>{statusLabel[r.status]}</Text>}
          onPress={() => router.push({ pathname: '/history/[id]', params: { id: r.id } })}
        />
      ))}
    </Screen>
  );
}
