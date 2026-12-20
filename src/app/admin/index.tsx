import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text } from 'react-native';

import { type AssignmentListRow, listAssignments } from '@/admin/api';
import { useAuth } from '@/lib/auth';
import { me } from '@/lib/profiles';
import { Banner, Body, Button, Choice, NavRow, Row, Screen } from '@/ui/components';
import { statusLabel } from '@/ui/labels';
import { colors } from '@/ui/theme';
import { WorkBanner } from '@/ui/WorkBanner';

const filters = [
  { value: 'open', label: 'Open' },
  { value: 'completed', label: 'Completed' },
  { value: 'all', label: 'All' },
] as const;
type Filter = (typeof filters)[number]['value'];

export default function AssignmentList() {
  const router = useRouter();
  const { signOut } = useAuth();
  const [rows, setRows] = useState<AssignmentListRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('open');

  useFocusEffect(
    useCallback(() => {
      listAssignments().then(setRows).catch((e: Error) => setError(e.message));
    }, []),
  );

  const shown = (rows ?? []).filter((r) =>
    filter === 'all' ? true : filter === 'completed' ? r.status === 'completed' : r.status === 'draft' || r.status === 'in_progress');

  return (
    <Screen>
      <WorkBanner />
      <Row style={{ justifyContent: 'space-between' }}>
        <Row>
          <Button title="+ New Service Job" onPress={() => router.push('/admin/new')} />
          <Button title="Send & receive jobs" variant="secondary" onPress={() => router.push('/transfer')} />
        </Row>
        {me?.role === 'admin' ? <Button title="Sign out" variant="secondary" onPress={() => void signOut()} /> : null}
      </Row>
      <Choice options={[...filters]} value={filter} onChange={setFilter} />
      {error ? <Banner tone="error">{error}</Banner> : null}
      {rows && shown.length === 0 ? <Body muted>No Service Jobs here.</Body> : null}
      {shown.map((r) => (
        <NavRow
          key={r.id}
          title={r.store?.name ?? 'Store'}
          subtitle={[r.store?.store_code, r.scheduled_date, r.engineer ? `Engineer: ${r.engineer.full_name}` : 'No engineer assigned', r.notes].filter(Boolean).join(' · ')}
          right={<Text style={{ fontWeight: '700', color: r.status === 'in_progress' ? colors.primary : colors.muted }}>{statusLabel[r.status]}</Text>}
          onPress={() => router.push({ pathname: '/admin/[id]', params: { id: r.id } })}
        />
      ))}
    </Screen>
  );
}
