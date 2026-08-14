// The nudge channel — how Juliet reaches a teammate out-of-band.
//
// Without this, "she only surfaces when there's a real decision" is half-true:
// the decision sits in a dashboard no one is looking at. notify() logs to
// public.notifications (the UI shows it) AND dispatches over a real channel.
//
// Channels are pluggable. Email is easy (Juliet already sends email). SMS via a
// provider (Twilio, etc.); push via the app. Scaffold logs + no-ops the external
// send until a provider is wired — see the dispatch() TODOs.

import { tool } from "@strands-agents/sdk";
import { supabaseAdmin } from "../db";
import { sameIssue } from "./dedupe";
import type { ToolContext } from "../context";

type Channel = "auto" | "sms" | "push" | "email";

async function dispatch(channel: Channel, toUserId: string, title: string, body: string) {
  // TODO wire real providers:
  //   sms   -> Twilio / provider REST call to the teammate's phone
  //   push  -> the Lovable app's push (web push / FCM)
  //   email -> reuse Juliet's existing Gmail send tool
  // "auto" should pick by urgency + teammate settings (user_settings).
  console.log(`[notify:${channel}] -> ${toUserId}: ${title} — ${body}`);
}

export function notifyTool(ctx: ToolContext) {
  return tool({
    name: "notify",
    description:
      "Reach a teammate out-of-band (SMS / push / email) — use for a real decision that needs " +
      "them, or a hard deadline. Don't over-notify: routine work you handled silently doesn't " +
      "warrant a ping. Defaults to notifying Jason; set to_user_id for a teammate.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        body: { type: "string" },
        urgency: { type: "string", enum: ["low", "normal", "high"] },
        channel: { type: "string", enum: ["auto", "sms", "push", "email"] },
        to_user_id: { type: "string", description: "Defaults to the current teammate (Jason)." },
      },
      required: ["title", "body"],
      additionalProperties: false,
    },
    callback: async (input: any) => {
      const { title, body, urgency = "normal", channel = "auto", to_user_id } = input;
      const target = to_user_id ?? ctx.userId;

      // Collapse repeat nudges: if there's already an UNREAD notification for the
      // same issue, refresh it instead of stacking another (this is what let the
      // feed pile up with the same "NV033 due today" every sweep). Once Jason reads
      // it, a later sweep is free to nudge again.
      const { data: unread } = await supabaseAdmin
        .from("notifications")
        .select("id, title")
        .eq("user_id", target)
        .is("read_at", null)
        .order("created_at", { ascending: false })
        .limit(50);
      const twin = (unread ?? []).find((n) => sameIssue(title, n.title));
      if (twin) {
        const { error: upErr } = await supabaseAdmin
          .from("notifications")
          .update({ title, body, urgency, channel, created_at: new Date().toISOString() })
          .eq("id", twin.id);
        if (upErr) throw new Error(upErr.message);
        await dispatch(channel, target, title, body);
        return `Refreshed existing unread notification (${twin.id}) for this issue — no duplicate.`;
      }

      const { data, error } = await supabaseAdmin
        .from("notifications")
        .insert({
          user_id: target,
          workspace_id: ctx.workspaceId,
          title,
          body,
          urgency,
          channel,
          status: "sent",
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);

      await dispatch(channel, target, title, body);
      return `Notified (${data.id}) via ${channel}.`;
    },
  });
}
