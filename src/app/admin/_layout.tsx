import { Redirect, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform } from 'react-native';

import { myRole } from '@/admin/api';
import { useAuth } from '@/lib/auth';
import { Banner, Button, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

/** Management area: web only, management role only. */
export default function AdminLayout() {
  const { session, loading, userId, signOut } = useAuth();
  const [role, setRole] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    myRole().then((r) => { if (active) setRole(r); }).catch(() => { if (active) setRole(null); });
    return () => { active = false; };
  }, [userId]);

  if (Platform.OS !== 'web') {
    return <Screen><Banner tone="warn">Management screens are used in a web browser.</Banner></Screen>;
  }
  if (loading) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (!session) return <Redirect href="/login" />;
  if (role === undefined) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (role !== 'management') {
    return (
      <Screen>
        <Banner tone="error">This area is for management accounts. Technicians use the Android app.</Banner>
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
      <Stack.Screen name="index" options={{ title: 'Assignments' }} />
      <Stack.Screen name="new" options={{ title: 'New assignment' }} />
      <Stack.Screen name="[id]/index" options={{ title: 'Assignment record' }} />
      <Stack.Screen name="[id]/edit" options={{ title: 'Edit assignment' }} />
    </Stack>
  );
}
