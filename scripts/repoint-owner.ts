// Repoint all seeded + agent-written rows from the seeded test user to YOUR real
// auth user, so the background agent and the Command Center UI share one scope.
//
// Run AFTER you've signed up once in the web app (that creates your auth user).
//
//   Dry run (default — shows what would move, changes nothing):
//     tsx --env-file=.env scripts/repoint-owner.ts --email you@vectorresearchlabs.com
//   Apply (transactional; also rewrites JULIET_USER_ID in .env):
//     tsx --env-file=.env scripts/repoint-owner.ts --email you@vectorresearchlabs.com --apply
//
// You can pass --new-id <uuid> instead of --email, and --old-id <uuid> to override
// the source id (defaults to JULIET_USER_ID from .env). Nothing is ever deleted.

import { readFileSync, writeFileSync } from "node:fs";
import { makeClient } from "./db";

// Tables whose user_id column is real DATA the agent/UI share. We deliberately do
// NOT touch per-user infra (user_settings, workspace_members, connected_calendars,
// user_google_connections, scheduled_jobs_log) — your signup already provisioned
// those for the new user.
const USER_ID_DATA_TABLES = ["notifications", "user_memory"];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const email = arg("--email");
  const newIdArg = arg("--new-id");
  const oldId = arg("--old-id") ?? process.env.JULIET_USER_ID;
  const workspaceId = process.env.JULIET_WORKSPACE_ID;

  if (!oldId) throw new Error("No source id: set JULIET_USER_ID in .env or pass --old-id.");
  if (!email && !newIdArg) throw new Error("Pass --email <addr> or --new-id <uuid>.");

  const c = makeClient();
  await c.connect();
  try {
    // Resolve the new (real) auth user.
    let newId = newIdArg;
    if (!newId && email) {
      const r = await c.query(`select id, email from auth.users where lower(email) = lower($1) limit 1`, [email]);
      if (!r.rowCount) {
        throw new Error(
          `No auth user with email ${email}. Sign up once in the web app first, then re-run.`,
        );
      }
      newId = r.rows[0].id;
      console.log(`Resolved ${email} -> ${newId}`);
    }
    if (newId === oldId) {
      console.log("New id equals old id — nothing to repoint.");
      return;
    }

    // Discover every public table with an owner_user_id column (all agent data
    // tables use it), plus the vetted user_id data tables.
    const owned = await c.query(`
      select table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'owner_user_id'
      order by table_name`);
    const plan: { table: string; col: string; n: number }[] = [];
    for (const row of owned.rows) {
      const t = row.table_name as string;
      const cnt = await c.query(`select count(*)::int n from public.${t} where owner_user_id = $1`, [oldId]);
      plan.push({ table: t, col: "owner_user_id", n: cnt.rows[0].n });
    }
    for (const t of USER_ID_DATA_TABLES) {
      const cnt = await c.query(`select count(*)::int n from public.${t} where user_id = $1`, [oldId]);
      plan.push({ table: t, col: "user_id", n: cnt.rows[0].n });
    }

    const total = plan.reduce((s, p) => s + p.n, 0);
    console.log(`\nRows currently owned by ${oldId}:`);
    for (const p of plan.filter((p) => p.n > 0)) console.log(`  ${p.table}.${p.col}: ${p.n}`);
    console.log(`  ----\n  total: ${total}`);

    // Opportunities are workspace-scoped; the UI reads them via workspace
    // membership. Make sure the new user is a member of the seeded workspace.
    let oppCount = 0;
    if (workspaceId) {
      const o = await c.query(`select count(*)::int n from public.opportunities where workspace_id = $1`, [workspaceId]);
      oppCount = o.rows[0].n;
      console.log(`\nWorkspace ${workspaceId}: ${oppCount} opportunities (visible to the new user once they're a member).`);
    }

    if (!apply) {
      console.log("\nDRY RUN — nothing changed. Re-run with --apply to repoint and update .env.");
      return;
    }

    // Apply, all-or-nothing.
    await c.query("begin");
    for (const p of plan) {
      if (p.n > 0) await c.query(`update public.${p.table} set ${p.col} = $1 where ${p.col} = $2`, [newId, oldId]);
    }
    if (workspaceId) {
      await c.query(
        `insert into public.workspace_members (workspace_id, user_id, role)
         values ($1, $2, 'owner')
         on conflict (workspace_id, user_id) do nothing`,
        [workspaceId, newId],
      );
    }
    await c.query("commit");
    console.log(`\nRepointed ${total} rows to ${newId} and ensured workspace membership.`);

    // Update JULIET_USER_ID in .env so the agent now acts as the same user.
    try {
      const path = ".env";
      const env = readFileSync(path, "utf8");
      const next = env.match(/^JULIET_USER_ID=.*$/m)
        ? env.replace(/^JULIET_USER_ID=.*$/m, `JULIET_USER_ID=${newId}`)
        : env + `\nJULIET_USER_ID=${newId}\n`;
      writeFileSync(path, next);
      console.log(`Updated JULIET_USER_ID in .env -> ${newId}`);
    } catch (e: any) {
      console.warn(`Could not update .env automatically (${e.message}). Set JULIET_USER_ID=${newId} yourself.`);
    }
  } catch (e) {
    try {
      await c.query("rollback");
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    await c.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("REPOINT FAILED:", e.message ?? e);
    process.exit(1);
  });
