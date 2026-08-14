import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";

// Public, no-login demo entry. Auto-authenticates the ISOLATED judge-demo account
// (its own tenant, demo data only — see scripts/seed-judge-demo.ts) and drops
// straight into the Command Center. Credentials come from build-time env
// (VITE_DEMO_EMAIL / VITE_DEMO_PASSWORD, set in Amplify / .env.local) — embedding
// them in the public bundle is fine: the account can only ever reach demo data
// (RLS-scoped Command Center; per-tenant-scoped Ask).
const EMAIL = import.meta.env.VITE_DEMO_EMAIL as string | undefined;
const PASSWORD = import.meta.env.VITE_DEMO_PASSWORD as string | undefined;

export function Demo() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      // Already signed in AS the demo account? Go straight in. Any other session
      // (a real user on this browser) is replaced by the demo sign-in below.
      const { data: sess } = await supabase.auth.getSession();
      if (sess.session?.user?.email?.toLowerCase() === EMAIL?.toLowerCase()) {
        navigate("/today", { replace: true });
        return;
      }
      if (!EMAIL || !PASSWORD) {
        setError("Demo isn't configured (VITE_DEMO_EMAIL / VITE_DEMO_PASSWORD).");
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
      if (error) {
        setError(error.message);
        return;
      }
      navigate("/today", { replace: true });
    })();
  }, [navigate]);

  return (
    <div className="auth-wrap" style={{ color: "var(--muted)", fontSize: 14 }}>
      {error ? `Couldn't open the demo: ${error}` : "Opening the Juliet demo…"}
    </div>
  );
}
