// Provision the test tenant + seed VRL-flavored TEST data in the new
// self-owned Supabase project. Idempotent: safe to re-run.
//
//   tsx --env-file=.env scripts/seed.ts
//
// Steps:
//  1. Find-or-create ONE test auth user via the admin API (service_role).
//     Its INSERT fires the schema triggers: handle_new_user_workspace (auto
//     workspace) + claim_legacy_rows (stamps the schema's reference proposals/
//     deadlines/contacts/arc_tracker onto this first user).
//  2. Insert the FIXED workspace + owner membership + user_settings (Chicago).
//  3. Seed ~5 tasks, ~3 proposals, ~2 deadlines (owner-scoped, near-term).

import { supabaseAdmin } from "../src/db";

// Credentials come from the environment — never hard-code them here.
const TEST_EMAIL = process.env.TEST_USER_EMAIL || "juliet-test@example.com";
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD;
if (!TEST_PASSWORD) throw new Error("Set TEST_USER_PASSWORD in the environment (never commit a literal).");
const WORKSPACE_ID = "11111111-1111-1111-1111-111111111111";
const TODAY = "2026-08-12"; // fixed reference; seed dates are relative to this

function iso(dateYYYYMMDD: string, hour = 17): string {
  return new Date(`${dateYYYYMMDD}T${String(hour).padStart(2, "0")}:00:00-05:00`).toISOString();
}

async function findOrCreateUser(): Promise<string> {
  const { data: list, error: listErr } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listErr) throw new Error(`listUsers: ${listErr.message}`);
  const existing = list.users.find((u) => (u.email ?? "").toLowerCase() === TEST_EMAIL);
  if (existing) {
    console.log(`Reusing existing test user: ${existing.email} (${existing.id})`);
    return existing.id;
  }
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: TEST_EMAIL,
    password: TEST_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: "Jason (test)", seeded: true },
  });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  console.log(`Created test user: ${data.user.email} (${data.user.id})`);
  console.log(`  (login for the Command Center UI if wanted: ${TEST_EMAIL} / ${TEST_PASSWORD})`);
  return data.user.id;
}

async function upsertTenant(userId: string) {
  // Fixed workspace
  const { error: wErr } = await supabaseAdmin
    .from("workspaces")
    .upsert({ id: WORKSPACE_ID, name: "Vector Research Labs", created_by: userId }, { onConflict: "id" });
  if (wErr) throw new Error(`workspaces: ${wErr.message}`);

  const { error: mErr } = await supabaseAdmin
    .from("workspace_members")
    .upsert({ workspace_id: WORKSPACE_ID, user_id: userId, role: "owner" }, { onConflict: "workspace_id,user_id" });
  if (mErr) throw new Error(`workspace_members: ${mErr.message}`);

  const { error: sErr } = await supabaseAdmin
    .from("user_settings")
    .upsert({ user_id: userId, email: TEST_EMAIL, timezone: "America/Chicago" }, { onConflict: "user_id" });
  if (sErr) throw new Error(`user_settings: ${sErr.message}`);

  console.log(`Tenant ready: workspace ${WORKSPACE_ID}, owner membership, settings (America/Chicago).`);
}

async function seedTasks(userId: string) {
  await supabaseAdmin.from("tasks").delete().eq("owner_user_id", userId).eq("source", "seed_demo");
  const tasks = [
    { title: "Finalize NV033 Phase II cost volume", priority: "high", due_at: iso("2026-08-14"), notes: "Navy SBIR — SF-1408 numbers need PM sign-off." },
    { title: "Email AFWERX 26.1 TPOC re: kickoff date", priority: "med", due_at: iso("2026-08-13") },
    { title: "Review AFRL CHEERS technical narrative", priority: "high", due_at: iso("2026-08-18") },
    { title: "Submit MHSRS travel request", priority: "low", due_at: iso("2026-08-11"), notes: "Overdue — conference in September." },
    { title: "Prep NSF I-Corps customer interviews", priority: "med", due_at: iso("2026-08-20") },
  ].map((t) => ({ ...t, owner_user_id: userId, workspace_id: WORKSPACE_ID, status: "open", source: "seed_demo" }));
  const { error } = await supabaseAdmin.from("tasks").insert(tasks);
  if (error) throw new Error(`tasks: ${error.message}`);
  console.log(`Seeded ${tasks.length} tasks.`);
}

async function seedProposals(userId: string) {
  const rows = [
    { name: "SOCOM Directed Energy SBIR", status: "drafting", due_date: "2026-08-21" },
    { name: "DHA SBIR Phase I", status: "in review", due_date: "2026-09-05" },
    { name: "ARPA-H BAA concept paper", status: "pre-proposal", due_date: "2026-08-28" },
  ];
  for (const r of rows) {
    const { data: exists } = await supabaseAdmin
      .from("proposals").select("id").eq("owner_user_id", userId).eq("name", r.name).maybeSingle();
    if (exists) continue;
    const { error } = await supabaseAdmin.from("proposals").insert({ ...r, owner_user_id: userId, workspace_id: WORKSPACE_ID });
    if (error) throw new Error(`proposals(${r.name}): ${error.message}`);
  }
  console.log(`Seeded ${rows.length} proposals (with due dates).`);
}

async function seedDeadlines(userId: string) {
  const rows = [
    { name: "NV033 Phase II proposal submission", due_date: "2026-08-15" },
    { name: "USSOCOM BAA full proposal", due_date: "2026-08-19" },
  ];
  for (const r of rows) {
    const { data: exists } = await supabaseAdmin
      .from("deadlines").select("id").eq("owner_user_id", userId).eq("name", r.name).maybeSingle();
    if (exists) continue;
    const { error } = await supabaseAdmin.from("deadlines").insert({ ...r, owner_user_id: userId, workspace_id: WORKSPACE_ID });
    if (error) throw new Error(`deadlines(${r.name}): ${error.message}`);
  }
  console.log(`Seeded ${rows.length} near-term deadlines.`);
}

async function seedContacts(userId: string) {
  const rows = [
    { name: "LT Brittany Neilson", org: "NAWCAD (US Navy)", role: "Government sponsor", context: "PhD — key Navy technical POC on NV033; genuinely wants to collaborate." },
    { name: "Galen Longo", org: "TSBDC / MTSU", role: "Advisor", context: "Reviews investor materials and proposal narratives." },
  ];
  for (const r of rows) {
    const { data: exists } = await supabaseAdmin
      .from("contacts").select("id").eq("owner_user_id", userId).eq("name", r.name).maybeSingle();
    if (exists) continue;
    const { error } = await supabaseAdmin.from("contacts").insert({ ...r, owner_user_id: userId, workspace_id: WORKSPACE_ID });
    if (error) throw new Error(`contacts(${r.name}): ${error.message}`);
  }
  console.log(`Seeded ${rows.length} contacts.`);
}

async function main() {
  console.log(`Reference date for seed: ${TODAY}\n`);
  const userId = await findOrCreateUser();
  await upsertTenant(userId);
  await seedTasks(userId);
  await seedProposals(userId);
  await seedDeadlines(userId);
  await seedContacts(userId);
  console.log(`\n=== DONE ===`);
  console.log(`JULIET_USER_ID=${userId}`);
  console.log(`JULIET_WORKSPACE_ID=${WORKSPACE_ID}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("SEED FAILED:", e.message ?? e); process.exit(1); });
