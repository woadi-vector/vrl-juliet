// Service-role Supabase client for the agent runtime.
// Same database Lovable/Juliet already uses — this service reads the task
// queue etc. and writes decisions + call_logs back for the UI to surface.

import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  // Fail loud at startup rather than on first query.
  throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (see .env.example).");
}

export const supabaseAdmin = createClient(url, serviceKey, {
  auth: { persistSession: false },
});
