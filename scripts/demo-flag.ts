// Demo trigger for the Readiness Escalation Line.
//   npm run demo:flag
//
// 1) Ensures the responder chain (from CALLE_ALLOWED_NUMBERS: first = trainer,
//    second, if present = physician) — phones MUST be allowlisted.
// 2) Inserts the T. Fuller RED flag (the APEX-board demo athlete).
// 3) Runs the escalation: Juliet CALLS the chain until someone acknowledges.
//
// NOTE: this PLACES A REAL CALL to the trainer's (your) phone. Answer as the
// trainer and confirm to see the flag flip to 'acknowledged'; don't answer to see
// it escalate down the chain / to Jason.

import { supabaseAdmin } from "../src/db";
import { runReadinessEscalation } from "../src/readiness";
import type { ToolContext } from "../src/context";

const TEAM_ID = "apex";

async function ensureChain(ctx: ToolContext): Promise<number> {
  const allow = (process.env.CALLE_ALLOWED_NUMBERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!allow.length) throw new Error("CALLE_ALLOWED_NUMBERS is empty — add your allowlisted number first.");

  const rows = [
    { role: "trainer", name: "Athletic Trainer (you)", phone_e164: allow[0], chain_order: 1 },
    ...(allow[1] ? [{ role: "physician", name: "Team Physician", phone_e164: allow[1], chain_order: 2 }] : []),
  ].map((r) => ({ ...r, owner_user_id: ctx.userId, workspace_id: ctx.workspaceId, team_id: TEAM_ID }));

  const { error } = await supabaseAdmin
    .from("escalation_contacts")
    .upsert(rows, { onConflict: "owner_user_id,team_id,chain_order" });
  if (error) throw new Error(`seeding escalation_contacts: ${error.message}`);
  console.log(`Responder chain (${TEAM_ID}): ${rows.map((r) => `${r.chain_order}. ${r.role} ${r.phone_e164}`).join("  ")}`);
  return rows.length;
}

async function insertFlag(ctx: ToolContext): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from("readiness_flags")
    .insert({
      owner_user_id: ctx.userId,
      workspace_id: ctx.workspaceId,
      athlete_name: "T. Fuller",
      team_id: TEAM_ID,
      metric: "composite readiness (78% risk)",
      level: "red",
      driver: "3-day strain, asymmetry, HRV 33, load +54%",
      recommendation: "Hold / recovery",
      status: "open",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`inserting flag: ${error?.message}`);
  console.log(`Inserted RED flag for T. Fuller: ${data.id}`);
  return data.id;
}

async function main() {
  const ctx: ToolContext = {
    userId: process.env.JULIET_USER_ID!,
    workspaceId: process.env.JULIET_WORKSPACE_ID!,
  };
  await ensureChain(ctx);
  const flagId = await insertFlag(ctx);
  console.log("\nStarting escalation — the trainer's phone will ring…\n");
  const outcome = await runReadinessEscalation(ctx, flagId);
  console.log("\n=== escalation outcome ===");
  console.log(JSON.stringify(outcome, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("DEMO FAILED:", e?.message ?? e);
    process.exit(1);
  });
