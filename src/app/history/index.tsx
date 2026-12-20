// Previous service jobs on this device, read-only (both engineer roles may view
// every record here, including ones imported from other devices).
import { useQuery } from '@powersync/react';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Body, Choice, NavRow, Screen } from '@/ui/components';
import { StatusBadge } from '@/ui/FieldKit';

const filters = [
  { value: 'completed', label: 'Completed' },
  { value: 'open', label: 'Open' },
  { value: 'all', label: 'All' },
] as const;
type Filter = (typeof filters)[number]['value'];

type Row = { id: string; status: string; scheduled_date: string | null; store_name: string | null; engineer: string | null };

export default function History() {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('completed');
  const { data: rows, isLoading } = useQuery<Row>(
    `SELECT a.id, a.status, a.scheduled_date, l.name AS store_name, p.full_name AS engineer
       FROM assignments a
       LEFT JOIN locations l ON l.id = a.store_location_id
       LEFT JOIN profiles p ON p.id = a.service_engineer_id
      WHERE a.deleted_at IS NULL
      ORDER BY a.scheduled_date IS NOT NULL, a.scheduled_date DESC, a.created_at DESC`,
  );

  const shown = rows.filter((r) =>
    filter === 'all' ? true : filter === 'completed' ? r.status === 'completed' : r.status === 'draft' || r.status === 'in_progress');

  return (
    <Screen>
      <Body muted>Service jobs saved on this device, across all engineers. Records here are read-only.</Body>
      <Choice options={[...filters]} value={filter} onChange={setFilter} />
      {!isLoading && shown.length === 0 ? <Body muted>No Service Jobs here.</Body> : null}
      {shown.map((r) => (
        <NavRow
          key={r.id}
          title={r.store_name ?? 'Store'}
          subtitle={[r.scheduled_date, r.engineer].filter(Boolean).join(' · ')}
          right={<StatusBadge status={r.status} />}
          onPress={() => router.push({ pathname: '/history/[id]', params: { id: r.id } })}
        />
      ))}
    </Screen>
  );
}
