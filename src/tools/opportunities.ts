// Proactive opportunity discovery — the VRL-specific hero capability.
//
// Juliet watches SAM.gov / SBIR / Grants.gov for solicitations that fit an SDVOSB
// doing autonomic-regulation work, scores them, and stores fresh ones. In the
// background loop she surfaces the best via notify() and can escalate a call to
// the POC via place_call. This is what makes her non-obvious.

import { tool } from "@strands-agents/sdk";
import { searchAllSources, SamAuthError, type OppQuery } from "../sources/opportunities";
import { supabaseAdmin } from "../db";
import { resolveDedupeKey } from "./dedupe";
import type { ToolContext } from "../context";

// SAM.gov keys live ~90 days. We remind Jason 7 days before expiry so he can
// rotate without a gap. The reminder is a real task in his queue (the sweep
// already reviews tasks), created from SAM_API_KEY_ISSUED.
const SAM_KEY_TTL_DAYS = 90;
const SAM_KEY_REMIND_LEAD_DAYS = 7;
const SAM_KEY_ROTATION_SOURCE = "sam_key_rotation";

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86400_000);
}

/**
 * Keep a "rotate the SAM key" reminder task in sync with SAM_API_KEY_ISSUED.
 * Idempotent: updates the existing open reminder in place, or creates one.
 * Best-effort — never allowed to break the sweep.
 */
async function ensureSamKeyRotationReminder(ctx: ToolContext): Promise<void> {
  try {
    const issuedStr = process.env.SAM_API_KEY_ISSUED;
    if (!issuedStr) return; // no issue date on record → nothing to schedule
    const issued = new Date(`${issuedStr}T00:00:00Z`);
    if (Number.isNaN(issued.getTime())) {
      console.warn(`[sam-key-reminder] SAM_API_KEY_ISSUED is not a valid date: ${issuedStr}`);
      return;
    }
    const expiry = addDays(issued, SAM_KEY_TTL_DAYS);
    const remindOn = addDays(expiry, -SAM_KEY_REMIND_LEAD_DAYS);
    const dueAt = new Date(`${remindOn.toISOString().slice(0, 10)}T09:00:00-05:00`).toISOString();
    const expiryLabel = expiry.toISOString().slice(0, 10);
    const title = `Rotate SAM_API_KEY — expires ~${expiryLabel} (90-day key)`;
    const notes = `SAM.gov API key issued ${issuedStr}; ~90-day TTL. Reminder set ${SAM_KEY_REMIND_LEAD_DAYS}d before expiry. Rotate at sam.gov and update SAM_API_KEY + SAM_API_KEY_ISSUED in .env.`;

    const { data: existing } = await supabaseAdmin
      .from("tasks")
      .select("id, due_at")
      .eq("owner_user_id", ctx.userId)
      .eq("source", SAM_KEY_ROTATION_SOURCE)
      .neq("status", "done")
      .maybeSingle();

    if (existing) {
      // Only rewrite if the issue date moved the reminder.
      if (String(existing.due_at).slice(0, 10) !== dueAt.slice(0, 10)) {
        await supabaseAdmin.from("tasks").update({ title, due_at: dueAt, notes }).eq("id", existing.id);
      }
      return;
    }
    await supabaseAdmin.from("tasks").insert({
      owner_user_id: ctx.userId,
      workspace_id: ctx.workspaceId,
      title,
      priority: "high",
      status: "open",
      due_at: dueAt,
      source: SAM_KEY_ROTATION_SOURCE,
      notes,
    });
  } catch (e: any) {
    console.warn(`[sam-key-reminder] skipped: ${e?.message ?? e}`);
  }
}

/**
 * Deterministically escalate a dead/expired SAM key. We write the decision +
 * notification directly (not via the model) so a bad key is ALWAYS surfaced,
 * regardless of what the agent chooses to do with the tool's return value.
 */
async function escalateSamAuth(ctx: ToolContext, err: SamAuthError): Promise<void> {
  const summary = "SAM_API_KEY expired — rotate it";
  const context =
    `SAM.gov rejected the API key (${err.message}). Opportunity discovery is blind until it's rotated. ` +
    `Rotate at sam.gov → Account Details → API Key, then update SAM_API_KEY (and SAM_API_KEY_ISSUED) in .env.`;
  const key = resolveDedupeKey("sam:auth", summary);
  try {
    // Dedup: one "rotate the key" card, refreshed — not one per failed sweep.
    const { data: existing } = await supabaseAdmin
      .from("decisions")
      .select("id")
      .eq("owner_user_id", ctx.userId)
      .eq("dedupe_key", key)
      .in("status", ["pending", "approved"])
      .limit(1)
      .maybeSingle();
    if (existing) {
      await supabaseAdmin
        .from("decisions")
        .update({ summary, context, urgency: "high", created_at: new Date().toISOString() })
        .eq("id", existing.id);
    } else {
      await supabaseAdmin.from("decisions").insert({
        owner_user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
        summary,
        options: ["Rotate the SAM_API_KEY now", "Snooze — accept no opportunity scans until rotated"],
        context,
        urgency: "high",
        status: "pending",
        dedupe_key: key,
      });
    }
    await supabaseAdmin.from("notifications").insert({
      user_id: ctx.userId,
      workspace_id: ctx.workspaceId,
      title: "🔑 SAM_API_KEY rejected — rotate it",
      body: context,
      urgency: "high",
      channel: "auto",
      status: "sent",
    });
  } catch (e: any) {
    console.warn(`[escalateSamAuth] failed to record escalation: ${e?.message ?? e}`);
  }
}

export function findOpportunitiesTool(ctx: ToolContext) {
  return tool({
    name: "find_opportunities",
    description:
      "Search federal opportunity sources (SAM.gov live; SBIR/STTR + Grants.gov stubbed) for " +
      "SDVOSB solicitations that fit VRL (autonomic/human-performance/readiness/neuro/wearable/" +
      "physiological/cognitive). Stores new ones in public.opportunities (deduped by " +
      "source+external_id) and returns fresh matches, best fit first. Use in the background sweep " +
      "and on request. If the SAM key is expired it escalates rather than returning nothing.",
    inputSchema: {
      type: "object",
      properties: {
        keywords: { type: "string", description: "e.g. 'autonomic regulation' or a topic area." },
        naics: { type: "string" },
        set_aside: { type: "string", description: "e.g. 'SDVOSB' (default)." },
        posted_from: { type: "string", description: "MM/dd/yyyy (SAM window start; default 90d ago)." },
        posted_to: { type: "string", description: "MM/dd/yyyy (SAM window end; default today)." },
      },
      additionalProperties: false,
    },
    callback: async (input: any) => {
      const q: OppQuery = input;

      // Keep the key-rotation reminder current whenever discovery runs.
      await ensureSamKeyRotationReminder(ctx);

      let found;
      try {
        found = await searchAllSources(q);
      } catch (e) {
        if (e instanceof SamAuthError) {
          await escalateSamAuth(ctx, e);
          return JSON.stringify({
            error: "sam_auth",
            escalated: true,
            message: "SAM_API_KEY was rejected by SAM.gov. Escalated to Jason to rotate it — did NOT return empty as if nothing was found.",
          });
        }
        throw e;
      }

      const fresh: any[] = [];
      for (const o of found) {
        const { data, error } = await supabaseAdmin
          .from("opportunities")
          .upsert(
            {
              workspace_id: ctx.workspaceId,
              source: o.source,
              external_id: o.external_id,
              title: o.title,
              agency: o.agency,
              url: o.url,
              close_date: o.close_date,
              set_aside: o.set_aside,
              naics: o.naics,
              summary: o.summary,
              fit_score: o.fit_score,
              status: "new",
            },
            { onConflict: "workspace_id,source,external_id", ignoreDuplicates: true },
          )
          .select("id, title, agency, close_date, url, set_aside, fit_score");
        if (error) throw new Error(error.message);
        if (data && data.length) fresh.push(...data);
      }

      // Best fit first, then soonest deadline.
      fresh.sort((a, b) => {
        const fs = Number(b.fit_score ?? 0) - Number(a.fit_score ?? 0);
        if (fs !== 0) return fs;
        return String(a.close_date ?? "9999").localeCompare(String(b.close_date ?? "9999"));
      });
      return JSON.stringify({ scanned: found.length, new: fresh.length, opportunities: fresh });
    },
  });
}
