import { makeClient } from "./db";
const c = makeClient();
const t = setTimeout(() => { console.error("TIMEOUT after 20s — host unreachable"); process.exit(2); }, 20000);
try {
  await c.connect();
  const r = await c.query("select version(), current_database(), now()");
  console.log("CONNECTED:", r.rows[0].current_database);
  console.log(String(r.rows[0].version).slice(0, 60));
  await c.end();
  clearTimeout(t);
  process.exit(0);
} catch (e: any) {
  clearTimeout(t);
  console.error("CONNECT FAILED:", e.code || "", e.message);
  process.exit(1);
}
