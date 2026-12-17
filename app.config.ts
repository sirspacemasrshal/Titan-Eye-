// Extends app.json with the Google Maps key for the Android map (read from
// .env at build time; never committed). Without a key a placeholder is used so
// the app never crashes: the map stays blank and the screens say
// "Maps not configured". After adding a key, rebuild the app once.
import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    config: {
      ...config.android?.config,
      googleMaps: { apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || 'NO_KEY_SET' },
    },
  },
});
