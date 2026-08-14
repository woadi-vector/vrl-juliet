// Read-only helper: find your JULIET_USER_ID and JULIET_WORKSPACE_ID.
//
// Uses the service-role client to list auth users and their workspace
// memberships. Nothing is written. Run:  npm run whoami
//
// Optionally filter by email substring:  npm run whoami -- vectorresearchlabs

import { supabaseAdmin } from "../src/db";

const filter = (process.argv[2] ?? "").toLowerCase();

async function main() {
  // 1. List auth users (service role only).
  const { data: usersPage, error: usersErr } = await supabaseAdmin.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (usersErr) throw new Error(`listUsers failed: ${usersErr.message}`);

  const users = (usersPage?.users ?? []).filter(
    (u) => !filter || (u.email ?? "").toLowerCase().includes(filter),
  );

  if (!users.length) {
    console.log(filter ? `No users match "${filter}".` : "No users found.");
    return;
  }

  console.log(`Found ${users.length} user(s)${filter ? ` matching "${filter}"` : ""}:\n`);

  for (const u of users) {
    console.log(`USER  ${u.email ?? "(no email)"}`);
    console.log(`      JULIET_USER_ID=${u.id}`);

    // active workspace from user_settings
    const { data: settings } = await supabaseAdmin
      .from("user_settings")
      .select("active_workspace_id, timezone")
      .eq("user_id", u.id)
      .maybeSingle();
    if (settings?.active_workspace_id) {
      console.log(`      active_workspace_id (from user_settings): ${settings.active_workspace_id}`);
    }
    if (settings?.timezone) console.log(`      timezone: ${settings.timezone}`);

    // all memberships
    const { data: memberships } = await supabaseAdmin
      .from("workspace_members")
      .select("workspace_id, role, joined_at, workspaces(name)")
      .eq("user_id", u.id)
      .order("joined_at", { ascending: true });

    if (memberships?.length) {
      console.log(`      workspaces:`);
      for (const m of memberships as any[]) {
        const name = m.workspaces?.name ?? "(unnamed)";
        console.log(`        JULIET_WORKSPACE_ID=${m.workspace_id}  — "${name}" (${m.role})`);
      }
    } else {
      console.log(`      workspaces: none`);
    }
    console.log("");
  }

  console.log(
    "Copy the JULIET_USER_ID and the JULIET_WORKSPACE_ID you want into .env " +
      "(the active_workspace_id is usually the right one).",
  );
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message ?? e);
    process.exit(1);
  });
