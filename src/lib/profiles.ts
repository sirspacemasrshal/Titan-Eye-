// The three people who use the app and what each build is for.
//
// One codebase, four builds (APP_PROFILE at build time, see app.config.ts):
//   technician  -> Technician APK
//   admin_tech  -> Admin/Technician APK
//   admin       -> Admin APK, and the Admin web app (same person)
// Everyone can create and work on jobs; only admins assign jobs to others.
// Profile ids are fixed here (not in the local config file) because every
// record on every device refers to them: they must never change.
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type { PasswordHash } from './password';

export type ProfileKey = 'technician' | 'admin_tech' | 'admin';
export type Role = 'service_engineer' | 'admin_engineer' | 'admin';

export const PROFILE_IDS: Record<ProfileKey, string> = {
  technician: '7e0c1a00-0000-4000-8000-000000000001',
  admin_tech: '7e0c1a00-0000-4000-8000-000000000002',
  admin: '7e0c1a00-0000-4000-8000-000000000003',
};

export const PROFILE_ROLES: Record<ProfileKey, Role> = {
  technician: 'service_engineer',
  admin_tech: 'admin_engineer',
  admin: 'admin',
};

export type Person = { key: ProfileKey; id: string; loginId: string; fullName: string; role: Role };

type Extra = {
  appProfile?: ProfileKey;
  people?: { key: ProfileKey; loginId: string; fullName: string }[];
  credential?: PasswordHash | null;
  demoProfiles?: boolean;
};

const extra = (Constants.expoConfig?.extra ?? {}) as Extra;

/** Which profile this build belongs to. */
export const appProfile: ProfileKey = extra.appProfile ?? 'technician';

/** All three people (names and login ids only) so jobs can name each other. */
export const people: Person[] = (extra.people ?? []).map((p) => ({
  ...p,
  id: PROFILE_IDS[p.key],
  role: PROFILE_ROLES[p.key],
}));

export const me: Person | undefined = people.find((p) => p.key === appProfile);

/** Salted hash of this build's password (null = not configured). */
export const credential: PasswordHash | null = extra.credential ?? null;

/** True when built from profiles.example.json (demo logins, not for real use). */
export const demoProfiles = extra.demoProfiles === true;

export const canAssignOthers = (role: Role | undefined) => role === 'admin' || role === 'admin_engineer';

/**
 * Short code of this device, used to keep slip numbers unique across devices
 * that never talk to each other: T, AT, A (Android) and AW (Admin web).
 */
export const deviceCode =
  Platform.OS === 'web' ? 'AW' : appProfile === 'technician' ? 'T' : appProfile === 'admin_tech' ? 'AT' : 'A';
