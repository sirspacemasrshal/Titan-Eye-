import { PowerSyncContext } from '@powersync/react';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import '@/admin/webStyles';
import { db } from '@/db/powersync';
import { AuthProvider } from '@/lib/auth';
import { navy } from '@/ui/FieldKit';
import { colors } from '@/ui/theme';

const screenOptions = {
  headerStyle: { backgroundColor: Platform.OS === 'web' ? colors.primary : navy },
  headerShadowVisible: false,
  headerTintColor: colors.primaryText,
  headerTitleStyle: { fontWeight: '700' as const },
  contentStyle: { backgroundColor: colors.bg },
};

export default function RootLayout() {
  // Web = management screens (online, Supabase directly).
  if (Platform.OS === 'web') {
    return (
      <AuthProvider>
        <Stack screenOptions={screenOptions}>
          <Stack.Screen name="admin" options={{ headerShown: false }} />
          <Stack.Screen name="login" options={{ title: 'Sign in', headerShown: false }} />
        </Stack>
      </AuthProvider>
    );
  }

  // Android = technician app (offline-first via PowerSync).
  return (
    <PowerSyncContext.Provider value={db}>
      <AuthProvider>
        <Stack screenOptions={screenOptions}>
          <Stack.Screen name="index" options={{ title: 'My jobs' }} />
          <Stack.Screen name="login" options={{ title: 'Sign in', headerBackVisible: false }} />
          <Stack.Screen name="new-service-job" options={{ title: 'New Service Job' }} />
          <Stack.Screen name="job/[id]/index" options={{ title: 'Job' }} />
          <Stack.Screen name="job/[id]/chair/[acuId]" options={{ title: 'Chair Unit' }} />
          <Stack.Screen name="job/[id]/items/[category]" options={{ title: 'Checklist' }} />
          <Stack.Screen name="job/[id]/handover/new" options={{ title: 'New handover' }} />
          <Stack.Screen name="job/[id]/handover/[handoverId]" options={{ title: 'Handover' }} />
          <Stack.Screen name="job/[id]/complete" options={{ title: 'Review & complete' }} />
          <Stack.Screen name="job/[id]/documents" options={{ title: 'Receiving slips' }} />
          <Stack.Screen name="job/[id]/route" options={{ title: 'Route' }} />
          <Stack.Screen name="history/index" options={{ title: 'Service History' }} />
          <Stack.Screen name="history/[id]" options={{ title: 'Service Job record' }} />
          <Stack.Screen name="admin" options={{ headerShown: false }} />
        </Stack>
      </AuthProvider>
    </PowerSyncContext.Provider>
  );
}
