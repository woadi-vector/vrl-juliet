import type { ToolDefinition } from "./tools.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const gmailScheduleSend: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_schedule_send",
      description:
        "Schedule a Gmail message to be sent later from Jason's connected Google account. ONLY call after Jason has explicitly confirmed the exact draft (recipient, subject, body) AND the send time. For a threaded reply, pass thread_id, in_reply_to, and references from gmail_draft_reply. The cron job sends due messages roughly every 5 minutes.",
      parameters: {
        type: "object",
        properties: {
          to: { type: "string" },
          subject: { type: "string" },
          body: { type: "string" },
          send_at: {
            type: "string",
            description: "ISO 8601 timestamp for when to send (UTC or with offset).",
          },
          cc: { type: ["string", "null"] },
          thread_id: { type: ["string", "null"] },
          in_reply_to: { type: ["string", "null"] },
          references: { type: ["string", "null"] },
        },
        required: ["to", "subject", "body", "send_at"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    args: {
      to: string;
      subject: string;
      body: string;
      send_at: string;
      cc?: string | null;
      thread_id?: string | null;
      in_reply_to?: string | null;
      references?: string | null;
    },
    ctx,
  ) => {
    const when = new Date(args.send_at);
    if (isNaN(when.getTime())) throw new Error(`Invalid send_at: ${args.send_at}`);
    if (when.getTime() <= Date.now() + 30_000) {
      throw new Error("send_at must be at least ~30 seconds in the future.");
    }
    const { data, error } = await supabaseAdmin
      .from("scheduled_emails")
      .insert({
        owner_user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
        to_address: args.to,
        cc: args.cc ?? null,
        subject: args.subject,
        body: args.body,
        thread_id: args.thread_id ?? null,
        in_reply_to: args.in_reply_to ?? null,
        references_header: args.references ?? null,
        send_at: when.toISOString(),
      })
      .select("id, to_address, subject, send_at, status")
      .single();
    if (error) throw new Error(error.message);
    return { scheduled: data };
  },
};

export const gmailListScheduled: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_list_scheduled",
      description:
        "List Jason's scheduled outbound emails (still pending, plus recent sent/failed).",
      parameters: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: ["scheduled", "sent", "failed", "canceled", "all"],
          },
          limit: { type: "number" },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ status, limit }: { status?: string; limit?: number }, ctx) => {
    let q = supabaseAdmin
      .from("scheduled_emails")
      .select(
        "id, to_address, subject, send_at, status, sent_at, last_error, attempts, created_at",
      )
      .eq("owner_user_id", ctx.userId)
      .order("send_at", { ascending: true })
      .limit(Math.min(Math.max(limit ?? 25, 1), 100));
    if (status && status !== "all") q = q.eq("status", status);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { emails: data ?? [] };
  },
};

export const gmailCancelScheduled: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_cancel_scheduled",
      description:
        "Cancel a scheduled email that hasn't been sent yet. Pass the scheduled_emails row id.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ id }: { id: string }, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("scheduled_emails")
      .update({ status: "canceled" })
      .eq("id", id)
      .eq("owner_user_id", ctx.userId)
      .eq("status", "scheduled")
      .select("id, to_address, subject, send_at, status")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { ok: false, note: "No pending scheduled email matched that id." };
    return { ok: true, canceled: data };
  },
};

export const scheduledEmailTools: ToolDefinition[] = [
  gmailScheduleSend,
  gmailListScheduled,
  gmailCancelScheduled,
];
