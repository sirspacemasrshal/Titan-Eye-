import { Redirect, useRouter } from 'expo-router';
import { ActivityIndicator, Alert, Platform, Pressable, Text, View } from 'react-native';

import { useMyJobs } from '@/db/queries';
import { useAuth } from '@/lib/auth';
import { canAssignOthers, me } from '@/lib/profiles';
import { Glyph, kit, navy, ServiceHero, StatusBadge } from '@/ui/FieldKit';
import { Body, Card, Screen, styles } from '@/ui/components';
import { parseServiceTypes, serviceTypesText } from '@/ui/labels';
import { WorkBanner } from '@/ui/WorkBanner';
import { colors } from '@/ui/theme';

function MyJobs() {
  const { session, loading, userId, signOut } = useAuth();
  const router = useRouter();
  const { data: jobs, isLoading } = useMyJobs(userId);

  if (loading) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (!session) return <Redirect href="/login" />;
  // The Admin app is the management area; the Admin/Technician app has both.
  if (me?.role === 'admin') return <Redirect href="/admin" />;

  const confirmSignOut = () =>
    Alert.alert(
      'Sign out?',
      'Your jobs stay saved on this device. You will need your ID and password to sign in again.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', onPress: () => void signOut() },
      ],
    );

  return (
    <Screen>
      <WorkBanner />
      <ServiceHero>
        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [kit.action, pressed && { opacity: 0.8 }]}
          onPress={() => router.push('/new-service-job')}
        >
          <Glyph name="add" color={navy} />
          <Text style={kit.actionText}>New service job</Text>
        </Pressable>
      </ServiceHero>
      {canAssignOthers(me?.role) ? (
        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [styles.card, kit.inline, pressed && { backgroundColor: '#e1f4ff' }]}
          onPress={() => router.push('/admin')}
        >
          <Glyph name="engineer" size={22} />
          <View style={{ flex: 1 }}>
            <Text style={styles.navTitle}>Manage &amp; assign jobs</Text>
            <Body muted>All jobs on this device; plan jobs for any engineer.</Body>
          </View>
          <Glyph name="arrow" size={18} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [styles.card, kit.inline, pressed && { backgroundColor: '#e1f4ff' }]}
        onPress={() => router.push('/transfer')}
      >
        <Glyph name="transfer" size={22} />
        <View style={{ flex: 1 }}>
          <Text style={styles.navTitle}>Send &amp; receive jobs</Text>
          <Body muted>Send chosen jobs as a file, or open a job file sent to you.</Body>
        </View>
        <Glyph name="arrow" size={18} />
      </Pressable>
      <View style={[kit.inline, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Text style={styles.title}>Assigned jobs{!isLoading && jobs.length ? ` (${jobs.length})` : ''}</Text>
        <Pressable
          accessibilityRole="button"
          style={[kit.inline, { minHeight: 48 }]}
          onPress={() => router.push('/history')}
        >
          <Glyph name="history" size={18} />
          <Text style={{ fontWeight: '600', color: colors.primary }}>Service history</Text>
        </Pressable>
      </View>
      {isLoading ? <ActivityIndicator /> : null}
      {!isLoading && jobs.length === 0 ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
          <Glyph name="document" size={30} />
          <Text style={styles.navTitle}>No jobs yet</Text>
          <Body muted>Create a new service job, or import jobs sent to you.</Body>
        </Card>
      ) : null}
      {jobs.map((job) => (
        <Pressable
          key={job.id}
          accessibilityRole="button"
          style={({ pressed }) => [styles.card, pressed && { backgroundColor: '#e1f4ff' }]}
          onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.id } })}
        >
          <View style={[kit.inline, { justifyContent: 'space-between' }]}>
            <StatusBadge status={job.status} />
            <Glyph name="arrow" size={18} />
          </View>
          <Text style={styles.navTitle}>{job.store_name}</Text>
          {job.store_code || job.city ? (
            <Body muted>{[job.store_code, job.city].filter(Boolean).join(' · ')}</Body>
          ) : null}
          {job.service_types ? <Body>{serviceTypesText(parseServiceTypes(job.service_types))}</Body> : null}
          <View style={[kit.inline, { borderTopWidth: 1, borderColor: colors.border, paddingTop: 10 }]}>
            <Glyph name="calendar" size={17} color={colors.muted} />
            <Body muted>{job.scheduled_date ?? 'Unscheduled'}</Body>
          </View>
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={confirmSignOut}
        style={[kit.inline, { minHeight: 48, justifyContent: 'center' }]}
      >
        <Glyph name="signout" size={18} color={colors.muted} />
        <Body muted>Sign out</Body>
      </Pressable>
    </Screen>
  );
}

// Web is the management area; the job list needs the phone's offline database.
function WebHome() {
  return <Redirect href="/admin" />;
}

export default Platform.OS === 'web' ? WebHome : MyJobs;
