// Sets the login ID, name and password of one profile in profiles.local.json
// (git-ignored). The password is typed here, hidden, and only its salted hash
// is stored. Rebuild that profile's app afterwards.
//
//   npm run profile:set
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { hashPassword } from '../src/lib/password';

type ProfileKey = 'technician' | 'admin_tech' | 'admin';
const KEYS: ProfileKey[] = ['technician', 'admin_tech', 'admin'];
const LABEL: Record<ProfileKey, string> = { technician: 'Technician', admin_tech: 'Admin/Technician', admin: 'Admin' };

// The people this app is built for. Used as the defaults the first time;
// after that profiles.local.json is the source.
const PEOPLE: Record<ProfileKey, { loginId: string; fullName: string }> = {
  technician: { loginId: 'AE/DL/01', fullName: 'Jugesh Kumar Gautam' },
  admin_tech: { loginId: 'AE/DL/07', fullName: 'Tarun Parvish' },
  admin: { loginId: 'viswanathan', fullName: 'Viswanathan' },
};

const root = join(__dirname, '..');
const target = join(root, 'profiles.local.json');

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = (q: string) => new Promise<string>((resolve) => rl.question(q, (a) => resolve(a.trim())));

/** Reads a line without echoing it. */
function askHidden(q: string): Promise<string> {
  return new Promise((resolve) => {
    const out = process.stdout;
    out.write(q);
    const write = (rl as unknown as { _writeToOutput: (s: string) => void });
    const original = write._writeToOutput;
    write._writeToOutput = () => {};
    rl.question('', (answer) => {
      write._writeToOutput = original;
      out.write('\n');
      resolve(answer);
    });
  });
}

async function main() {
  const file = JSON.parse(readFileSync(existsSync(target) ? target : join(root, 'profiles.example.json'), 'utf8'));
  if (!existsSync(target)) {
    // Start from the real people, never carrying demo passwords over.
    for (const key of KEYS) file[key] = { ...PEOPLE[key], password: null };
  }

  console.log('Profiles:');
  KEYS.forEach((k, i) => console.log(`  ${i + 1}. ${LABEL[k]} (now: ${file[k].loginId} · ${file[k].fullName}${file[k].password ? '' : ' · no password'})`));
  const pick = Number(await ask('Which profile (1-3)? '));
  const key = KEYS[pick - 1];
  if (!key) throw new Error('Choose 1, 2 or 3.');

  const loginId = (await ask(`Login ID [${file[key].loginId}]: `)) || file[key].loginId;
  const fullName = (await ask(`Full name [${file[key].fullName}]: `)) || file[key].fullName;
  const password = await askHidden('New password (min 8 characters, hidden): ');
  if (password.length < 8) throw new Error('Password must be at least 8 characters.');
  if ((await askHidden('Repeat password: ')) !== password) throw new Error('Passwords do not match.');

  file[key] = { loginId, fullName, password: await hashPassword(password, randomBytes(16)) };
  writeFileSync(target, JSON.stringify(file, null, 2) + '\n');
  console.log(`Saved ${LABEL[key]} to profiles.local.json. Keep a backup of this file; rebuild the ${LABEL[key]} app.`);
}

main()
  .catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
