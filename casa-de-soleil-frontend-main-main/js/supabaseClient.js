import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL =
  'https://udysxstofsiosiqbqclp.supabase.co';

const SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_J9TaF_CnM_vwjBWcq7ymTQ_fWsIe-AM';

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);