import { PowerSyncContext } from '@powersync/react';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { db } from '@/db/powersync';
import { AuthProvider } from '@/lib/auth';
import { colors } from '@/ui/theme';

const screenOptions = {
  headerStyle: { backgroundColor: colors.primary },
  headerTintColor: colors.primaryText,
  headerTitleStyle: { fontWeight: '700' as const },
  contentStyle: { backgroundColor: colors.bg },
};

export default function RootLayout() {
  // Web = the Admin's management screens, on a database kept in the browser.
  if (Platform.OS === 'web') {
    return (
      <PowerSyncContext.Provider value={db}>
        <AuthProvider>
          <Stack screenOptions={screenOptions}>
            <Stack.Screen name="admin" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ title: 'Sign in' }} />
            <Stack.Screen name="transfer" options={{ title: 'Send & receive jobs' }} />
          </Stack>
        </AuthProvider>
      </PowerSyncContext.Provider>
    );
  }

  // Android = the three phone apps, on a database kept on the device.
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
          <Stack.Screen name="transfer" options={{ title: 'Send & receive jobs' }} />
          <Stack.Screen name="admin" options={{ headerShown: false }} />
        </Stack>
      </AuthProvider>
    </PowerSyncContext.Provider>
  );
}
