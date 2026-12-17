import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { type AssignmentRecord, loadAssignment, loadReferenceData, type ReferenceData, saveAssignment } from '@/admin/api';
import { AssignmentForm } from '@/admin/AssignmentForm';
import { Banner, Screen } from '@/ui/components';

export default function EditAssignment() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<{ refData: ReferenceData; record: AssignmentRecord } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([loadReferenceData(), loadAssignment(id)])
      .then(([refData, record]) => setData({ refData, record }))
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (error) return <Screen><Banner tone="error">{error}</Banner></Screen>;
  if (!data) return <ActivityIndicator style={{ marginTop: 48 }} />;

  const status = data.record.assignment.status;
  if (status === 'completed' || status === 'cancelled') {
    return <Screen><Banner tone="warn">This Service Job is {status}. Reopen it from the record page to make changes.</Banner></Screen>;
  }

  return (
    <Screen>
      {status === 'in_progress' ? (
        <Banner tone="warn">This job is in progress. Changes reach the technician&apos;s phone the next time it has a signal.</Banner>
      ) : null}
      <AssignmentForm
        refData={data.refData}
        existing={data.record}
        onSave={async (draft) => {
          await saveAssignment(draft, data.record);
          router.back();
        }}
      />
    </Screen>
  );
}
