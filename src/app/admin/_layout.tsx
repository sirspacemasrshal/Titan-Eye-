import { Redirect, Stack } from 'expo-router';
import { ActivityIndicator } from 'react-native';

import { useAuth } from '@/lib/auth';
import { canAssignOthers, me } from '@/lib/profiles';
import { Banner, Button, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

/** Management area: the Admin and Admin/Technician apps (and the admin web app). */
export default function AdminLayout() {
  const { session, loading, signOut } = useAuth();

  if (loading) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (!session) return <Redirect href="/login" />;
  if (!canAssignOthers(me?.role)) {
    return (
      <Screen>
        <Banner tone="error">This area is for the Admin and Admin/Technician apps.</Banner>
        <Button title="Sign out" variant="secondary" onPress={() => void signOut()} />
      </Screen>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: colors.primaryText,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: colors.bg },
      }}>
      <Stack.Screen name="index" options={{ title: 'Service Jobs' }} />
      <Stack.Screen name="new" options={{ title: 'New Service Job' }} />
      <Stack.Screen name="[id]/index" options={{ title: 'Service Job record' }} />
      <Stack.Screen name="[id]/edit" options={{ title: 'Edit Service Job' }} />
    </Stack>
  );
}
