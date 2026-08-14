// The escalation resume half — the piece that closes the loop.
//
// escalate_to_jason writes a decisions row (status='pending'); the Command
// Center renders it; Jason approves (status='approved', with his chosen
// `resolution`). This module is what happens next: Juliet picks up every
// approved decision and CARRIES IT OUT with her existing tools, then flips it to
// 'resolved'. It runs at the start of every background sweep, and standalone via
// `npm run resume`.
//
// Idempotent: only 'approved' rows are handled, and each is flipped to
// 'resolved' (guarded on still being 'approved'), so re-runs never double-act.

import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { buildJuliet } from "./agent";
import { supabaseAdmin } from "./db";
import { replyText } from "./reply";
import type { ToolContext } from "./context";

/** True when this module is the process entry point (cross-platform, incl. Windows). */
function isMain(url: string): boolean {
  return !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(url);
}

type ApprovedDecision = {
  id: string;
  summary: string;
  context: string | null;
  options: unknown;
  resolution: string | null;
  urgency: string | null;
};

function carryOutPrompt(d: ApprovedDecision): string {
  const opts = Array.isArray(d.options) && d.options.length ? `Options you offered: ${JSON.stringify(d.options)}\n` : "";
  const choice = d.resolution?.trim()
    ? `Jason's approved choice: ${d.resolution.trim()}`
    : `Jason approved this. Pick the best option and proceed.`;
  return `A decision you escalated to Jason has been APPROVED. Carry it out NOW using your tools — do not escalate it again.

Decision: ${d.summary}
${d.context ? `Context: ${d.context}\n` : ""}${opts}${choice}

Take the concrete action his approval authorizes (e.g. create/snooze a task, draft or send an email per your email rules, log the interaction, schedule the event). Then reply with ONE line stating exactly what you did.`;
}

/**
 * Handle every approved-but-unresolved decision for this user: carry it out,
 * then mark it resolved. Returns a one-line summary per decision.
 */
export async function resolveApprovedDecisions(ctx: ToolContext): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("decisions")
    .select("id, summary, context, options, resolution, urgency")
    .eq("owner_user_id", ctx.userId)
    .eq("status", "approved")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);

  const decisions = (data ?? []) as ApprovedDecision[];
  const results: string[] = [];

  for (const d of decisions) {
    let did: string;
    try {
      const juliet = buildJuliet(ctx);
      const res = await juliet.invoke(carryOutPrompt(d));
      did = replyText(res) || "(acted — no summary returned)";
    } catch (e: any) {
      // Leave it 'approved' so a later run retries.
      results.push(`decision ${d.id}: NOT resolved — agent error: ${e.message ?? e}`);
      continue;
    }

    const stamped = `Carried out ${new Date().toISOString()}: ${did}`;
    const newResolution = [d.resolution?.trim(), stamped].filter(Boolean).join("\n");

    const { data: updated, error: upErr } = await supabaseAdmin
      .from("decisions")
      .update({ status: "resolved", resolution: newResolution, resolved_at: new Date().toISOString() })
      .eq("id", d.id)
      .eq("owner_user_id", ctx.userId)
      .eq("status", "approved") // idempotency guard: only flip if still approved
      .select("id");
    if (upErr || !updated?.length) {
      results.push(`decision ${d.id}: acted (${did}) but could not flip to resolved${upErr ? ` — ${upErr.message}` : ""}`);
      continue;
    }

    // Best-effort nudge so Jason knows it's handled (mirrors the notify tool).
    try {
      await supabaseAdmin.from("notifications").insert({
        user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
        title: "Decision handled",
        body: `${d.summary} — ${did}`,
        urgency: d.urgency ?? "normal",
        channel: "auto",
        status: "sent",
      });
    } catch {
      /* notifications are non-critical */
    }

    results.push(`decision ${d.id}: ${did}`);
  }

  return results;
}

// Standalone entry: `npm run resume` (mirrors loop.ts).
if (isMain(import.meta.url)) {
  const ctx: ToolContext = {
    userId: process.env.JULIET_USER_ID!,
    workspaceId: process.env.JULIET_WORKSPACE_ID!,
  };
  resolveApprovedDecisions(ctx)
    .then((results) => {
      if (!results.length) console.log("No approved decisions to carry out.");
      else results.forEach((r) => console.log("- " + r));
      process.exit(0);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
