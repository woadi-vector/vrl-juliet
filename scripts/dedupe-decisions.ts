// One-time cleanup: backfill dedupe_key on existing decisions and collapse the
// duplicate cards that piled up before de-dup existed.
//
//   Dry run (default — shows derived keys + what would collapse, changes nothing):
//     tsx --env-file=.env scripts/dedupe-decisions.ts
//   Apply (transactional; deletes redundant duplicate rows, keeps one per issue):
//     tsx --env-file=.env scripts/dedupe-decisions.ts --apply
//
// Key derivation matches escalate_to_jason exactly (normalizeDedupeKey): we pull
// the source record out of the card — the quoted task title in the context/summary
// → its task id → "task:<id>" — so it lines up with the "task:<id>" keys the agent
// will send on future sweeps. No source record → "subject:<summary slug>".

import { makeClient } from "./db";
import { normalizeDedupeKey } from "../src/tools/dedupe";

const APPLY = process.argv.includes("--apply");

type Row = {
  id: string;
  owner_user_id: string;
  status: string;
  urgency: string | null;
  created_at: Date;
  summary: string;
  context: string | null;
};

/** First double-quoted phrase (>=4 chars) in context, then summary. */
function firstQuoted(...texts: (string | null)[]): string | null {
  for (const t of texts) {
    const m = t?.match(/"([^"]{4,})"/);
    if (m) return m[1];
  }
  return null;
}

/** Trim a quoted title down to its stem (drop an " — detail" / " - detail" tail). */
function titleStem(s: string): string {
  return s.split(/\s+[—–-]\s+/)[0].trim();
}

async function deriveKey(c: import("pg").Client, r: Row): Promise<string> {
  const quoted = firstQuoted(r.context, r.summary);
  if (quoted) {
    const stem = titleStem(quoted);
    // Bidirectional match: the card may quote a prefix of the task title, or the
    // full title plus a detail tail. Prefer the shortest matching title.
    const t = await c.query(
      `select id from public.tasks
        where owner_user_id = $1
          and (title ilike '%' || $2 || '%' or $2 ilike '%' || title || '%')
        order by length(title) asc
        limit 1`,
      [r.owner_user_id, stem],
    );
    if (t.rowCount) return normalizeDedupeKey(`task:${t.rows[0].id}`);
  }
  return normalizeDedupeKey(`subject:${r.summary}`);
}

async function main() {
  const c = makeClient();
  await c.connect();
  try {
    const { rows } = await c.query<Row>(
      `select id, owner_user_id, status, urgency, created_at, summary, context
         from public.decisions order by created_at`,
    );

    // 1) Derive + (optionally) backfill keys for every row.
    const keyed: (Row & { key: string })[] = [];
    for (const r of rows) keyed.push({ ...r, key: await deriveKey(c, r) });

    console.log("Derived dedupe_key per decision:");
    for (const r of keyed) {
      console.log(`  ${r.id.slice(0, 8)} [${r.status.padEnd(8)}] ${r.key}`);
      console.log(`           ${r.summary.slice(0, 78)}`);
    }

    // 2) Find collapse groups: >1 row with the same key among pending/approved.
    const active = keyed.filter((r) => r.status === "pending" || r.status === "approved");
    const byKey = new Map<string, (Row & { key: string })[]>();
    for (const r of active) {
      const arr = byKey.get(r.key) ?? [];
      arr.push(r);
      byKey.set(r.key, arr);
    }

    const toDelete: string[] = [];
    console.log("\nCollapse plan (pending/approved groups with duplicates):");
    let anyDup = false;
    for (const [key, group] of byKey) {
      if (group.length < 2) continue;
      anyDup = true;
      // Survivor: prefer an 'approved' card (Jason already acted), else the newest.
      const sorted = [...group].sort((a, b) => {
        if (a.status !== b.status) return a.status === "approved" ? -1 : 1;
        return b.created_at.getTime() - a.created_at.getTime();
      });
      const survivor = sorted[0];
      const losers = sorted.slice(1);
      toDelete.push(...losers.map((l) => l.id));
      console.log(`  ${key}`);
      console.log(`    keep   ${survivor.id.slice(0, 8)} [${survivor.status}] ${survivor.summary.slice(0, 60)}`);
      for (const l of losers)
        console.log(`    drop   ${l.id.slice(0, 8)} [${l.status}] ${l.summary.slice(0, 60)}`);
    }
    if (!anyDup) console.log("  (none)");
    console.log(`\nWould backfill ${keyed.length} keys; delete ${toDelete.length} duplicate row(s).`);

    if (!APPLY) {
      console.log("\nDRY RUN — nothing changed. Re-run with --apply.");
      return;
    }

    await c.query("begin");
    for (const r of keyed) {
      await c.query(`update public.decisions set dedupe_key = $1 where id = $2`, [r.key, r.id]);
    }
    if (toDelete.length) {
      await c.query(`delete from public.decisions where id = any($1::uuid[])`, [toDelete]);
    }
    await c.query("commit");
    console.log(`\nDone. Backfilled ${keyed.length} keys, removed ${toDelete.length} duplicate(s).`);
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
    console.error("DEDUPE FAILED:", e.message ?? e);
    process.exit(1);
  });
