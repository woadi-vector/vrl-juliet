// Apply a .sql file statement-by-statement (autocommit, continue-on-error) so
// every failure is reported at once and non-transactional statements (e.g.
// CREATE EXTENSION) don't roll back the rest. Dollar-quote / comment aware.
//
//   tsx --env-file=.env scripts/apply-sql.ts supabase/vrl-juliet-schema.sql
//   tsx --env-file=.env scripts/apply-sql.ts <file> --stop-on-error

import { readFileSync } from "node:fs";
import { makeClient } from "./db";

/** Split SQL into statements, respecting '…' strings, $tag$…$tag$ bodies, and comments. */
function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let buf = "";
  let i = 0;
  const n = sql.length;
  let inSingle = false;
  let dollarTag: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      buf += c;
      if (c === "\n") inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      buf += c;
      if (c === "*" && next === "/") { buf += next; i += 2; inBlockComment = false; continue; }
      i++;
      continue;
    }
    if (inSingle) {
      buf += c;
      if (c === "'") { if (next === "'") { buf += next; i += 2; continue; } inSingle = false; }
      i++;
      continue;
    }
    if (dollarTag) {
      if (c === "$" && sql.startsWith(dollarTag, i)) { buf += dollarTag; i += dollarTag.length; dollarTag = null; continue; }
      buf += c;
      i++;
      continue;
    }
    // normal state
    if (c === "-" && next === "-") { inLineComment = true; buf += c; i++; continue; }
    if (c === "/" && next === "*") { inBlockComment = true; buf += c; i++; continue; }
    if (c === "'") { inSingle = true; buf += c; i++; continue; }
    if (c === "$") {
      const m = sql.slice(i).match(/^\$[A-Za-z_0-9]*\$/);
      if (m) { dollarTag = m[0]; buf += m[0]; i += m[0].length; continue; }
    }
    if (c === ";") { out.push(buf.trim()); buf = ""; i++; continue; }
    buf += c;
    i++;
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter((s) => s.length > 0);
}

function label(stmt: string): string {
  return stmt.replace(/\s+/g, " ").slice(0, 90);
}

async function main() {
  const file = process.argv[2];
  const stopOnError = process.argv.includes("--stop-on-error");
  if (!file) throw new Error("usage: apply-sql.ts <file> [--stop-on-error]");

  const sql = readFileSync(file, "utf8");
  const statements = splitStatements(sql);
  console.log(`Parsed ${statements.length} statements from ${file}\n`);

  const client = makeClient();
  await client.connect();

  let ok = 0;
  const failures: { i: number; label: string; error: string }[] = [];
  for (let idx = 0; idx < statements.length; idx++) {
    const stmt = statements[idx];
    try {
      await client.query(stmt);
      ok++;
    } catch (e: any) {
      failures.push({ i: idx + 1, label: label(stmt), error: `${e.code ?? ""} ${e.message}`.trim() });
      if (stopOnError) break;
    }
  }
  await client.end();

  console.log(`\n=== RESULT: ${ok}/${statements.length} statements succeeded, ${failures.length} failed ===`);
  for (const f of failures) {
    console.log(`\n[stmt #${f.i}] ${f.label}`);
    console.log(`   ERROR: ${f.error}`);
  }
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
