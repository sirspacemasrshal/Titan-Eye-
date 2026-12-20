// Google Maps key for the admin web app. It is visible to anyone who opens
// the site, so it is a separate key restricted to the site's address
// (EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY in .env). Only this variable is read here,
// so the phone key never ends up in the website.
export const MAPS_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY ?? '';
