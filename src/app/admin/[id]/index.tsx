import { useLocalSearchParams } from 'expo-router';

import { AssignmentRecordView } from '@/admin/RecordView';

export default function AssignmentRecordPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AssignmentRecordView id={id} admin />;
}
