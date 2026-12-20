// Offline sign-in. Each build belongs to one profile (see profiles.ts) and
// checks the password against the salted hash built into the app. The
// signed-in state is remembered on the device, so the app opens straight to
// the jobs after the first sign-in, also without a signal.
//
// Signing out never deletes data: jobs live only on this device until they
// are exported.
import 'expo-sqlite/localStorage/install';

import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

import { prepareDatabase } from '@/db/powersync';
import { verifyPassword } from './password';
import { appProfile, credential, me, type Person } from './profiles';

const STORAGE_KEY = 'titan-eye.signed-in';

type Session = { profile: Person };

type AuthState = {
  session: Session | null;
  userId: string | null;
  loading: boolean;
  signIn: (loginId: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

function savedSession(): Session | null {
  try {
    return me && globalThis.localStorage?.getItem(STORAGE_KEY) === me.id ? { profile: me } : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    prepareDatabase()
      .catch((e) => console.error('Could not open the local database', e))
      .finally(() => {
        if (!active) return;
        setSession(savedSession());
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const value: AuthState = {
    session,
    userId: session?.profile.id ?? null,
    loading,
    async signIn(loginId, password) {
      if (!me) return `This app has no ${appProfile} profile configured.`;
      if (!credential) return 'No password is set for this app yet. Ask the admin to set one and rebuild.';
      const idOk = loginId.trim().toLowerCase() === me.loginId.trim().toLowerCase();
      const passwordOk = await verifyPassword(password, credential);
      if (!idOk || !passwordOk) return 'Incorrect ID or password.';
      globalThis.localStorage?.setItem(STORAGE_KEY, me.id);
      setSession({ profile: me });
      return null;
    },
    async signOut() {
      globalThis.localStorage?.removeItem(STORAGE_KEY);
      setSession(null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
