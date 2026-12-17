import { Redirect, useRouter } from 'expo-router';
import { ActivityIndicator, Alert, Platform, Text } from 'react-native';

import { useMyJobs } from '@/db/queries';
import { useAuth } from '@/lib/auth';
import { Body, Button, Card, NavRow, Screen } from '@/ui/components';
import { statusLabel } from '@/ui/labels';
import { SyncBanner } from '@/ui/SyncBanner';
import { colors } from '@/ui/theme';

function MyJobs() {
  const { session, loading, userId, signOut } = useAuth();
  const router = useRouter();
  const { data: jobs, isLoading } = useMyJobs(userId);

  if (loading) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (!session) return <Redirect href="/login" />;

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'Work not yet uploaded will be lost from this phone. Only sign out when everything is uploaded.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);

  return (
    <Screen>
      <SyncBanner />
      <Button title="+ New Service Job" onPress={() => router.push('/new-service-job')} />
      <Button title="Previous Service Jobs (all records)" variant="secondary" onPress={() => router.push('/history')} />
      {isLoading ? <ActivityIndicator /> : null}
      {!isLoading && jobs.length === 0 ? (
        <Card><Body muted>No jobs assigned to you yet. They appear here once you create one or the office assigns you (needs a signal once).</Body></Card>
      ) : null}
      {jobs.map((job) => (
        <NavRow
          key={job.id}
          title={job.store_name}
          subtitle={[job.store_code, job.city, job.scheduled_date].filter(Boolean).join(' · ')}
          onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.id } })}
          right={<Text style={{ color: job.status === 'in_progress' ? colors.primary : colors.muted, fontWeight: '700' }}>{statusLabel[job.status]}</Text>}
        />
      ))}
      <Button title="Sign out" variant="secondary" onPress={confirmSignOut} />
    </Screen>
  );
}

// Web is the management area; the job list needs the phone's offline database.
function WebHome() {
  return <Redirect href="/admin" />;
}

export default Platform.OS === 'web' ? WebHome : MyJobs;
