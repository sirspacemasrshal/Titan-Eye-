// Extends app.json per build. One codebase makes four builds, chosen with
// APP_PROFILE at build time:
//   APP_PROFILE=technician  Technician APK        (app.titaneyeservice.field)
//   APP_PROFILE=admin_tech  Admin/Technician APK  (app.titaneyeservice.field.admintech)
//   APP_PROFILE=admin       Admin APK             (app.titaneyeservice.field.admin)
//                           and the Admin web app (expo export --platform web)
// Each Android build has its own package, so the three can sit side by side.
// After changing APP_PROFILE for Android, regenerate native code:
//   APP_PROFILE=admin npx expo prebuild --clean
//
// Logins come from profiles.local.json (git-ignored; create it with
// `npm run profile:set`). Without it, profiles.example.json (demo logins) is
// used and the app shows a "demo logins" warning. Only this build's own
// password hash is put into the app.
//
// Google Maps key: read from .env at build time (never committed). Without a
// key a placeholder is used so the app never crashes: the map stays blank and
// the screens say "Maps not configured". After adding a key, rebuild once.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ConfigContext, ExpoConfig } from 'expo/config';

type ProfileKey = 'technician' | 'admin_tech' | 'admin';
type Entry = { loginId: string; fullName: string; password: { salt: string; hash: string; iterations: number } | null };
type ProfilesFile = Record<ProfileKey, Entry>;

const KEYS: ProfileKey[] = ['technician', 'admin_tech', 'admin'];

const VARIANTS: Record<ProfileKey, { name: string; packageSuffix: string }> = {
  technician: { name: 'Titan Eye+ Technician', packageSuffix: '' },
  admin_tech: { name: 'Titan Eye+ Admin Tech', packageSuffix: '.admintech' },
  admin: { name: 'Titan Eye+ Admin', packageSuffix: '.admin' },
};

function loadProfiles(root: string): { file: ProfilesFile; demo: boolean } {
  const local = join(root, 'profiles.local.json');
  // APP_DEMO=1 forces the demo logins (for testing without the real passwords).
  const demo = process.env.APP_DEMO === '1' || !existsSync(local);
  const file = JSON.parse(readFileSync(demo ? join(root, 'profiles.example.json') : local, 'utf8')) as ProfilesFile;
  for (const key of KEYS) {
    if (!file[key]?.loginId || !file[key]?.fullName) throw new Error(`profiles: "${key}" needs loginId and fullName`);
  }
  return { file, demo };
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const appProfile = (process.env.APP_PROFILE ?? 'technician') as ProfileKey;
  if (!KEYS.includes(appProfile)) throw new Error(`APP_PROFILE must be one of ${KEYS.join(', ')}`);

  const { file, demo } = loadProfiles(__dirname);
  const variant = VARIANTS[appProfile];
  const basePackage = config.android?.package ?? 'app.titaneyeservice.field';

  return {
    ...(config as ExpoConfig),
    name: demo ? `${variant.name} (demo)` : variant.name,
    android: {
      ...config.android,
      package: basePackage + variant.packageSuffix,
      config: {
        ...config.android?.config,
        // Not in the website build (APP_WEB=1): the app settings are readable there.
        googleMaps: { apiKey: (process.env.APP_WEB !== '1' && process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY) || 'NO_KEY_SET' },
      },
    },
    extra: {
      ...config.extra,
      appProfile,
      demoProfiles: demo,
      people: KEYS.map((key) => ({ key, loginId: file[key].loginId, fullName: file[key].fullName })),
      credential: file[appProfile].password,
    },
  };
};
