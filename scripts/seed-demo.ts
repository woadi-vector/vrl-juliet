// Seed a public DEMO account so hackathon judges can sign in and see a populated
// Command Center + use "Ask Juliet". Idempotent: the demo account is dedicated, so
// we wipe ALL of its owned rows and re-insert. It joins workspace 11111111 so it
// shares the (public) discovered opportunities.
//
//   DEMO_EMAIL=... DEMO_PASSWORD=... tsx --env-file=.env scripts/seed-demo.ts
//
// Credentials come from the environment — never hard-code them here. Share the
// demo login with judges via the submission form, not this repo.

import { supabaseAdmin } from "../src/db";

const EMAIL = process.env.DEMO_EMAIL || "demo@example.com";
const PASSWORD = process.env.DEMO_PASSWORD;
if (!PASSWORD) throw new Error("Set DEMO_PASSWORD in the environment (never commit a literal).");
const WORKSPACE_ID = "11111111-1111-1111-1111-111111111111";

function iso(dateYYYYMMDD: string, hour = 17): string {
  return new Date(`${dateYYYYMMDD}T${String(hour).padStart(2, "0")}:00:00-05:00`).toISOString();
}

async function findOrCreateUser(): Promise<string> {
  const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const existing = list.users.find((u) => (u.email ?? "").toLowerCase() === EMAIL);
  if (existing) {
    console.log(`Reusing demo user ${EMAIL} (${existing.id})`);
    return existing.id;
  }
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: "Judge Demo", demo: true },
  });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  console.log(`Created demo user ${EMAIL} (${data.user.id})`);
  return data.user.id;
}

async function main() {
  const uid = await findOrCreateUser();
  const base = { owner_user_id: uid, workspace_id: WORKSPACE_ID };

  await supabaseAdmin
    .from("workspace_members")
    .upsert({ workspace_id: WORKSPACE_ID, user_id: uid, role: "member" }, { onConflict: "workspace_id,user_id" });
  await supabaseAdmin
    .from("user_settings")
    .upsert({ user_id: uid, email: EMAIL, timezone: "America/Chicago" }, { onConflict: "user_id" });

  // Wipe this dedicated demo account's owned rows, then reseed.
  for (const t of ["tasks", "proposals", "deadlines", "contacts", "decisions", "readiness_flags", "call_logs"]) {
    await supabaseAdmin.from(t).delete().eq("owner_user_id", uid);
  }
  await supabaseAdmin.from("notifications").delete().eq("user_id", uid);

  await supabaseAdmin.from("tasks").insert([
    { ...base, title: "Finalize NV033 Phase II cost volume", priority: "high", status: "open", due_at: iso("2026-08-14"), notes: "Navy SBIR — SF-1408 numbers need PM sign-off.", source: "demo_seed" },
    { ...base, title: "Email AFWERX 26.1 TPOC re: kickoff date", priority: "med", status: "open", due_at: iso("2026-08-13"), source: "demo_seed" },
    { ...base, title: "Prep NSF I-Corps customer interviews", priority: "med", status: "open", due_at: iso("2026-08-20"), source: "demo_seed" },
  ]);

  await supabaseAdmin.from("proposals").insert([
    { ...base, name: "SOCOM Directed Energy SBIR", status: "drafting", due_date: "2026-08-21" },
    { ...base, name: "DHA SBIR Phase I", status: "in review", due_date: "2026-09-05" },
    { ...base, name: "ARPA-H BAA concept paper", status: "pre-proposal", due_date: "2026-08-28" },
  ]);

  await supabaseAdmin.from("deadlines").insert([
    { ...base, name: "NV033 Phase II proposal submission", due_date: "2026-08-15" },
    { ...base, name: "USSOCOM BAA full proposal", due_date: "2026-08-19" },
  ]);

  await supabaseAdmin.from("contacts").insert([
    { ...base, name: "LT Brittany Neilson", org: "NAWCAD (US Navy)", role: "Government sponsor", context: "Key Navy technical POC on NV033." },
    { ...base, name: "Galen Longo", org: "TSBDC / MTSU", role: "Advisor", context: "Reviews investor materials and proposal narratives." },
  ]);

  await supabaseAdmin.from("decisions").insert([
    { ...base, summary: "NV033 Phase II cost volume due tomorrow (Aug 14) — SF-1408 needs PM sign-off.", options: ["Chase PM sign-off now — draft an email", "Confirm it's already in progress", "Flag as at-risk with a contingency"], context: 'Task "Finalize NV033 Phase II cost volume" is high priority, due Aug 14. Submission deadline Aug 15 — 1 day out.', urgency: "high", status: "pending", dedupe_key: "demo-nv033-cost-volume" },
    { ...base, summary: "Two proposals due within 7 days (USSOCOM BAA Aug 19, SOCOM SBIR Aug 21) have no tracking tasks.", options: ["Add submission-prep tasks for both", "You're already on it", "Flag in the next sync"], context: "USSOCOM BAA full proposal due Aug 19; SOCOM Directed Energy SBIR in drafting, due Aug 21.", urgency: "normal", status: "pending", dedupe_key: "demo-two-proposals" },
  ]);

  await supabaseAdmin.from("notifications").insert([
    { user_id: uid, workspace_id: WORKSPACE_ID, title: "🚨 NV033 due TOMORROW — cost volume open", body: "NV033 Phase II submission is due Aug 15. The cost volume task is still open — SF-1408 needs PM sign-off.", urgency: "high", channel: "sms", status: "sent" },
    { user_id: uid, workspace_id: WORKSPACE_ID, title: "Decision handled — NAWCAD reschedule", body: "Snoozed the NAWCAD sync with LT Neilson until Mon Aug 18.", urgency: "normal", channel: "auto", status: "sent", read_at: new Date().toISOString() },
  ]);

  await supabaseAdmin.from("readiness_flags").insert([
    { ...base, athlete_name: "T. Fuller", team_id: "apex", metric: "composite readiness (78% risk)", level: "red", driver: "3-day strain, asymmetry, HRV 33, load +54%", recommendation: "Hold / recovery", status: "acknowledged", acknowledged_by: "Team Physician", acknowledged_at: new Date().toISOString() },
  ]);

  await supabaseAdmin.from("call_logs").insert([
    { ...base, to_number: "+15550101234", audience: "teammate", task: "Confirm availability for the AFWERX kickoff Tue Aug 18 at 2pm.", status: "COMPLETED", calle_call_id: "demo-run-0001", result: { summary: "Availability confirmed: available for the AFWERX kickoff Tuesday Aug 18 at 2:00 PM." } },
  ]);

  console.log("\n=== DEMO SEEDED ===");
  console.log(`login: ${EMAIL} / ${PASSWORD}`);
  console.log(`user id: ${uid}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("SEED FAILED:", e.message ?? e); process.exit(1); });
