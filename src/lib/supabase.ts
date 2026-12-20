// Web build: browser localStorage.
import { createClient } from '@supabase/supabase-js';

import type { Database } from '@/types/database';
import { config } from './config';

/**
 * Local development: when the page is opened from another device on the
 * network (e.g. http://192.168.1.5:8081), "localhost" in the configured URL
 * would point at that device, so use the address the page came from.
 * A real (non-localhost) Supabase URL is never changed.
 */
function webSupabaseUrl(configured: string): string {
  if (typeof window === 'undefined') return configured;
  const url = new URL(configured);
  const page = window.location.hostname;
  const isLocal = (h: string) => h === 'localhost' || h === '127.0.0.1';
  if (isLocal(url.hostname) && page && !isLocal(page)) url.hostname = page;
  return url.toString().replace(/\/$/, '');
}

export const supabase = createClient<Database>(webSupabaseUrl(config.supabaseUrl), config.supabaseKey);
