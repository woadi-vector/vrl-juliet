// The "only surfaces when there's a real decision" surface.
//
// When Juliet can't act safely on her own, she calls this instead of guessing.
// It writes a row to public.decisions; the Lovable dashboard renders it in
// realtime and Jason approves/declines. That approve/decline is the AWS thesis
// in one loop.

import { tool } from "@strands-agents/sdk";
import { supabaseAdmin } from "../db";
import { resolveDedupeKey, sameIssue } from "./dedupe";
import type { ToolContext } from "../context";

export function escalateTool(ctx: ToolContext) {
  return tool({
    name: "escalate_to_jason",
    description:
      "Surface a decision that needs Jason. Use ONLY when you cannot safely act autonomously: " +
      "irreversible or external side effects, ambiguity you can't resolve from tools, anything " +
      "customer-facing, or spending/commitments. Prefer acting on the routine; escalate the judgment calls. " +
      "ALWAYS pass dedupe_key so re-escalating the same issue on a later sweep updates the one existing " +
      "card instead of stacking duplicates.",
    inputSchema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "One line: the decision Jason needs to make." },
        options: {
          type: "array",
          items: { type: "string" },
          description: "Concrete choices, if applicable (e.g. ['Reschedule to Thu 3pm', 'Decline']).",
        },
        context: { type: "string", description: "The minimum background Jason needs to decide." },
        urgency: { type: "string", enum: ["low", "normal", "high"] },
        dedupe_key: {
          type: "string",
          description:
            "STABLE identifier for the underlying issue, tied to its source so re-escalations collapse " +
            "onto one card. Use the source record's id: 'task:<id>' for an open task, 'deadline:<id>' for " +
            "a deadline, 'proposal:<id>' for a proposal. Only if there is no source record, use a normalized " +
            "subject like 'subject:nv033-cost-volume'. Keep it identical across sweeps for the same issue.",
        },
      },
      required: ["summary"],
      additionalProperties: false,
    },
    callback: async (input: any) => {
      const { summary, options = [], context = null, urgency = "normal", dedupe_key } = input;
      const key = resolveDedupeKey(dedupe_key, summary);

      // De-dup: if an open (pending) or already-approved-but-not-yet-carried-out
      // card exists for this issue, refresh it in place instead of stacking a new
      // row. resolved/declined cards are done, so they don't block a fresh escalation.
      const { data: existing } = await supabaseAdmin
        .from("decisions")
        .select("id, status")
        .eq("owner_user_id", ctx.userId)
        .eq("dedupe_key", key)
        .in("status", ["pending", "approved"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existing) {
        // Refresh summary/context/options/urgency and bump the timestamp so the
        // single card reflects the latest read. Status is left untouched (an
        // approved card stays approved for the resume flow to carry out).
        const { error: upErr } = await supabaseAdmin
          .from("decisions")
          .update({ summary, options, context, urgency, created_at: new Date().toISOString() })
          .eq("id", existing.id);
        if (upErr) throw new Error(upErr.message);
        return `Refreshed existing ${existing.status} decision ${existing.id} for this issue (dedupe_key=${key}) — no duplicate created.`;
      }

      // Content-similarity fallback: the SAME issue often re-surfaces under a
      // DIFFERENT key across sweeps (task:… one sweep, deadline:… or subject:… the
      // next) or just re-worded — the exact-key check above misses those. Compare
      // the decision text against open cards and collapse onto a clear match instead
      // of stacking a near-duplicate. Conservative by design (a false merge would
      // hide a real decision), so only obvious rewordings collapse here.
      const { data: open } = await supabaseAdmin
        .from("decisions")
        .select("id, status, summary, dedupe_key")
        .eq("owner_user_id", ctx.userId)
        .in("status", ["pending", "approved"])
        .order("created_at", { ascending: false })
        .limit(50);
      const twin = (open ?? []).find((d) => sameIssue(summary, d.summary));
      if (twin) {
        const { error: upErr } = await supabaseAdmin
          .from("decisions")
          .update({ summary, options, context, urgency, created_at: new Date().toISOString() })
          .eq("id", twin.id);
        if (upErr) throw new Error(upErr.message);
        return `Merged onto existing ${twin.status} decision ${twin.id} — same issue as "${twin.summary.slice(0, 48)}…" (kept dedupe_key=${twin.dedupe_key}). No duplicate created.`;
      }

      const { data, error } = await supabaseAdmin
        .from("decisions")
        .insert({
          owner_user_id: ctx.userId,
          workspace_id: ctx.workspaceId,
          summary,
          options,
          context,
          urgency,
          status: "pending",
          dedupe_key: key,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return `Escalated to Jason (decision ${data.id}, dedupe_key=${key}). Waiting on his call — do not proceed on this item.`;
    },
  });
}
