// Cleanup: backfill dedupe_key on existing decisions and collapse the duplicate
// cards that piled up — including SEMANTIC duplicates (the same issue surfaced
// under different keys or just worded differently across sweeps).
//
//   Dry run (default — shows the collapse plan, changes nothing):
//     tsx --env-file=.env scripts/dedupe-decisions.ts
//   Apply (transactional; deletes redundant duplicate rows, keeps one per issue):
//     tsx --env-file=.env scripts/dedupe-decisions.ts --apply
//   Scope to one owner:  add  --owner=<uuid>
//
// Two cards collapse together when they share a derived dedupe_key OR their
// summaries are the "same issue" by content similarity (see src/tools/dedupe.ts).
// Survivor per cluster: an 'approved' card (Jason already acted) else the newest.

import { makeClient } from "./db";
import { normalizeDedupeKey, sameIssue } from "../src/tools/dedupe";

const APPLY = process.argv.includes("--apply");
const OWNER = process.argv.find((a) => a.startsWith("--owner="))?.split("=")[1];

type Row = {
  id: string;
  owner_user_id: string;
  status: string;
  urgency: string | null;
  created_at: Date;
  summary: string;
  context: string | null;
};
type Keyed = Row & { key: string };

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
         from public.decisions
        ${OWNER ? "where owner_user_id = $1" : ""}
        order by created_at`,
      OWNER ? [OWNER] : [],
    );

    // 1) Derive keys for every row (backfilled on --apply).
    const keyed: Keyed[] = [];
    for (const r of rows) keyed.push({ ...r, key: await deriveKey(c, r) });

    // 2) Cluster the OPEN (pending/approved) cards, per owner, by exact key OR the
    //    CONSERVATIVE "same issue" test. Greedy single-assignment: each card joins
    //    the FIRST cluster it matches, so a card that mentions two entities (e.g.
    //    "Neilson (NV033 POC)") can't bridge two distinct clusters into one. A false
    //    merge would delete a genuinely distinct decision, so we under-merge on
    //    purpose — anything left is a safe near-dup you can dismiss in one click.
    const active = keyed.filter((r) => r.status === "pending" || r.status === "approved");
    const clusterList: Keyed[][] = [];
    for (const r of active) {
      const cl = clusterList.find(
        (group) =>
          group[0].owner_user_id === r.owner_user_id &&
          group.some((m) => m.key === r.key || sameIssue(r.summary, m.summary)),
      );
      if (cl) cl.push(r);
      else clusterList.push([r]);
    }

    const toDelete: string[] = [];
    console.log("Collapse plan (open groups with duplicates):\n");
    let anyDup = false;
    for (const group of clusterList) {
      if (group.length < 2) continue;
      anyDup = true;
      const sorted = [...group].sort((a, b) => {
        if (a.status !== b.status) return a.status === "approved" ? -1 : 1;
        return b.created_at.getTime() - a.created_at.getTime();
      });
      const survivor = sorted[0];
      const losers = sorted.slice(1);
      toDelete.push(...losers.map((l) => l.id));
      console.log(`  keep  ${survivor.id.slice(0, 8)} [${survivor.status}] ${survivor.summary.slice(0, 66)}`);
      for (const l of losers) console.log(`  drop  ${l.id.slice(0, 8)} [${l.status}] ${l.summary.slice(0, 66)}`);
      console.log("");
    }
    if (!anyDup) console.log("  (no duplicate clusters found)\n");

    const openCount = active.length;
    console.log(
      `${openCount} open decision(s) → ${openCount - toDelete.length} after collapse ` +
        `(remove ${toDelete.length} duplicate row(s); backfill ${keyed.length} keys).`,
    );

    if (!APPLY) {
      console.log("\nDRY RUN — nothing changed. Re-run with --apply to collapse.");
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
    try { await c.query("rollback"); } catch { /* ignore */ }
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
