import { randomUUID } from 'expo-crypto';

/** Client-generated uuid: records are created offline, so ids never come from the server. */
export const newId = (): string => randomUUID();

export const nowIso = (): string => new Date().toISOString();
