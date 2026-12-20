import { Link, Redirect, Stack, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform } from 'react-native';

import { Brand } from '@/admin/Brand';
import { myRole } from '@/admin/api';
import { useAuth } from '@/lib/auth';
import { Banner, Button, Screen } from '@/ui/components';

/** Management area: web only, management role only. */
export default function AdminLayout() {
  const pathname = usePathname();
  const { session, loading, userId, signOut } = useAuth();
  const [role, setRole] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    myRole()
      .then((r) => {
        if (active) setRole(r);
      })
      .catch(() => {
        if (active) setRole(null);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  if (Platform.OS !== 'web') {
    return (
      <Screen>
        <Banner tone="warn">Management screens are used in a web browser.</Banner>
      </Screen>
    );
  }
  if (loading) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (!session) return <Redirect href="/login" />;
  if (role === undefined) return <ActivityIndicator style={{ marginTop: 48 }} />;
  if (role !== 'admin') {
    return (
      <Screen>
        <Banner tone="error">This area is for admin accounts. Service engineers use the Android app.</Banner>
        <Button title="Sign out" variant="secondary" onPress={() => void signOut()} />
      </Screen>
    );
  }

  return (
    <div className="te-shell">
      <header className="te te-header">
        <div>
          <Link href="/admin" className="te-home">
            <Brand />
          </Link>
          <span className="te-context">Service operations</span>
          <div className="te-account" title={session.user.email}>
            <span>{session.user.email?.slice(0, 1).toUpperCase()}</span>
            <strong>Admin</strong>
          </div>
          <button onClick={() => void signOut()}>Sign out</button>
        </div>
      </header>
      {pathname !== '/admin' && (
        <div className="te te-trail">
          <Link href="/admin">Service jobs</Link> <span>›</span>
          {pathname.endsWith('/new')
            ? 'New service job'
            : pathname.endsWith('/edit')
              ? 'Edit service job'
              : 'Job details'}
        </div>
      )}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#f4f7fa' } }}>
        <Stack.Screen name="index" options={{ title: 'Service Jobs' }} />
        <Stack.Screen name="new" options={{ title: 'New Service Job' }} />
        <Stack.Screen name="[id]/index" options={{ title: 'Service Job record' }} />
        <Stack.Screen name="[id]/edit" options={{ title: 'Edit Service Job' }} />
      </Stack>
    </div>
  );
}
