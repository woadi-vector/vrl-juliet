// Compatibility shim.
//
// Juliet's re-homed tool modules import the service-role client as
// `@/integrations/supabase/client.server` (its path in the Lovable repo).
// In this service that client lives in `src/db.ts`, so we re-export it here
// to keep those modules byte-for-byte unchanged. The `@/*` -> `src/*` alias in
// tsconfig.json resolves this path.
export { supabaseAdmin } from "../../db";
