import { useLocalSearchParams } from 'expo-router';

import { AssignmentRecordView } from '@/admin/RecordView';

/** Read-only record for service engineers (online). */
export default function HistoryRecord() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AssignmentRecordView id={id} admin={false} />;
}
