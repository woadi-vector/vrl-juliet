// One-off: find tasks whose due_at landed in 2025 (wrong-year bug) and, when
// run with `--apply`, bump each to the same date in 2026.
//   tsx --env-file=.env scripts/_fix2025.ts          (dry run: list only)
//   tsx --env-file=.env scripts/_fix2025.ts --apply   (correct 2025 -> 2026)
import { makeClient } from "./db";

const APPLY = process.argv.includes("--apply");

async function main() {
  const c = makeClient();
  await c.connect();
  try {
    const { rows } = await c.query(
      `select id, title, status, due_at, source
         from tasks
        where extract(year from due_at) = 2025
        order by due_at`
    );
    if (!rows.length) {
      console.log("No tasks with a 2025 due_at. Nothing to fix.");
      return;
    }
    console.log(`Found ${rows.length} task(s) with a 2025 due_at:`);
    for (const r of rows) {
      console.log(`  - [${r.status}] ${r.title}  due_at=${r.due_at?.toISOString?.() ?? r.due_at}  (source=${r.source})`);
    }
    if (!APPLY) {
      console.log("\nDry run. Re-run with --apply to bump 2025 -> 2026.");
      return;
    }
    const upd = await c.query(
      `update tasks
          set due_at = due_at + interval '1 year'
        where extract(year from due_at) = 2025
      returning id, title, due_at`
    );
    console.log(`\nCorrected ${upd.rowCount} task(s):`);
    for (const r of upd.rows) {
      console.log(`  - ${r.title}  -> ${r.due_at?.toISOString?.() ?? r.due_at}`);
    }
  } finally {
    await c.end();
  }
}

main().catch((e) => {
  console.error("FAILED:", e.message ?? e);
  process.exit(1);
});
