// Standalone port of the one function Juliet's tools import from the Lovable
// `google-connect.functions` module. The original file wraps several
// TanStack `createServerFn` endpoints (connect/disconnect/save) that only make
// sense inside the Lovable app; the agent runtime only needs this resolver.

import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** Resolve a user's Google connector connection id, or throw if not connected. */
export async function getUserGoogleConnectionId(userId: string): Promise<string> {
  const { data } = await supabaseAdmin
    .from("user_google_connections")
    .select("connection_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data?.connection_id) {
    throw new Error("Google account is not connected. Open Settings → Connect Google.");
  }
  return data.connection_id;
}
