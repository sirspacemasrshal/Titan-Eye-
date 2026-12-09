// Web build (management screens arrive in Phase 3): browser localStorage.
import { createClient } from '@supabase/supabase-js';

import type { Database } from '@/types/database';
import { config } from './config';

export const supabase = createClient<Database>(config.supabaseUrl, config.supabaseKey);
