// Fails the website build if the phone Maps key ended up in it (the website
// is public; it must only contain EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const phone = env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY, web = env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY;
if (!web) { console.error('EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY is not set in .env: the website has no map search.'); process.exit(1); }
if (phone && phone === web) { console.error('The website key is the same as the phone key. Create a separate key restricted to the website.'); process.exit(1); }
const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
const leaks = phone ? files('dist/web').filter((f) => readFileSync(f, 'utf8').includes(phone)) : [];
if (leaks.length) { console.error('The phone Maps key is in the website files:', leaks.join(', ')); process.exit(1); }
console.log('Website keys OK: only the website key is included.');
