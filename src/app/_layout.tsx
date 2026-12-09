import { PowerSyncContext } from '@powersync/react';
import { Stack } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { db } from '@/db/powersync';
import { AuthProvider } from '@/lib/auth';
import { colors } from '@/ui/theme';

function WebNotice() {
  return (
    <View style={styles.center}>
      <Text style={styles.title}>Titan Eye+ Chair Unit Service</Text>
      <Text>The technician app runs on Android. Management web screens arrive in Phase 3.</Text>
    </View>
  );
}

export default function RootLayout() {
  if (Platform.OS === 'web') return <WebNotice />;

  return (
    <PowerSyncContext.Provider value={db}>
      <AuthProvider>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.primary },
            headerTintColor: colors.primaryText,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: colors.bg },
          }}>
          <Stack.Screen name="index" options={{ title: 'My jobs' }} />
          <Stack.Screen name="login" options={{ title: 'Sign in', headerBackVisible: false }} />
          <Stack.Screen name="job/[id]/index" options={{ title: 'Job' }} />
          <Stack.Screen name="job/[id]/chair/[acuId]" options={{ title: 'Chair Unit' }} />
          <Stack.Screen name="job/[id]/items/[category]" options={{ title: 'Checklist' }} />
          <Stack.Screen name="job/[id]/handover/new" options={{ title: 'New handover' }} />
          <Stack.Screen name="job/[id]/handover/[handoverId]" options={{ title: 'Handover' }} />
          <Stack.Screen name="job/[id]/complete" options={{ title: 'Review & complete' }} />
        </Stack>
      </AuthProvider>
    </PowerSyncContext.Provider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  title: { fontSize: 20, fontWeight: '600' },
});
