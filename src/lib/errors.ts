// Readable messages for failed saves (e.g. a rule in src/db/rules.ts said no).
import { Alert } from 'react-native';

/** The message without the database driver's prefix. */
export function errorText(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  return text.replace(/^\[op-sqlite\] statement execution error:\s*/i, '').replace(/^Error:\s*/, '');
}

/** Saves in the background; if the save is refused, says why. */
export function saveOrAlert(save: Promise<unknown>, title = 'Not saved'): void {
  save.catch((e: unknown) => Alert.alert(title, errorText(e)));
}
