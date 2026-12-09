import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { loadReferenceData, type ReferenceData, saveAssignment } from '@/admin/api';
import { AssignmentForm } from '@/admin/AssignmentForm';
import { Banner, Screen } from '@/ui/components';

export default function NewAssignment() {
  const router = useRouter();
  const [refData, setRefData] = useState<ReferenceData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadReferenceData().then(setRefData).catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <Screen><Banner tone="error">{error}</Banner></Screen>;
  if (!refData) return <ActivityIndicator style={{ marginTop: 48 }} />;

  return (
    <Screen>
      <AssignmentForm
        refData={refData}
        existing={null}
        onSave={async (draft) => {
          await saveAssignment(draft, null);
          router.replace({ pathname: '/admin/[id]', params: { id: draft.id } });
        }}
      />
    </Screen>
  );
}
