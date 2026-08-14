import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolDefinition } from "./tools.server";

const PRIORITY = ["low", "med", "high"] as const;
const STATUS = ["open", "done", "snoozed"] as const;

function effectiveDueLabel(t: { due_at: string | null; snooze_until: string | null; status: string }) {
  if (t.status === "done") return "done";
  if (t.status === "snoozed" && t.snooze_until) return `snoozed until ${t.snooze_until}`;
  if (t.due_at) {
    const d = new Date(t.due_at);
    const today = new Date();
    const diffMs = d.getTime() - today.getTime();
    const days = Math.round(diffMs / 86_400_000);
    if (diffMs < 0) return `${Math.abs(days)}d overdue`;
    if (days === 0) return "today";
    if (days === 1) return "tomorrow";
    return `in ${days}d`;
  }
  return "no due date";
}

export const listTasks: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "list_tasks",
      description:
        "List Jason's tasks. Defaults to open + currently-due (excludes snoozed-in-the-future and done). Use include_done or include_snoozed to widen.",
      parameters: {
        type: "object",
        properties: {
          include_done: { type: "boolean" },
          include_snoozed: { type: "boolean" },
          priority: { type: "string", enum: [...PRIORITY] },
          overdue_only: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async (
    {
      include_done,
      include_snoozed,
      priority,
      overdue_only,
    }: { include_done?: boolean; include_snoozed?: boolean; priority?: string; overdue_only?: boolean },
    ctx,
  ) => {
    let q = supabaseAdmin
      .from("tasks")
      .select("id, title, notes, priority, status, due_at, snooze_until, source, created_at")
      .eq("owner_user_id", ctx.userId);
    const statuses: string[] = ["open"];
    if (include_done) statuses.push("done");
    if (include_snoozed) statuses.push("snoozed");
    q = q.in("status", statuses);
    if (priority) q = q.eq("priority", priority);
    q = q.order("priority", { ascending: false }).order("due_at", { ascending: true, nullsFirst: false });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    let rows = (data ?? []) as Array<{
      id: string; title: string; notes: string | null; priority: string; status: string;
      due_at: string | null; snooze_until: string | null; source: string | null; created_at: string;
    }>;
    // Hide future-snoozed unless asked.
    if (!include_snoozed) {
      const now = Date.now();
      rows = rows.filter((r) => !(r.status === "snoozed" && r.snooze_until && new Date(r.snooze_until).getTime() > now));
    }
    if (overdue_only) {
      const now = Date.now();
      rows = rows.filter((r) => r.due_at && new Date(r.due_at).getTime() < now && r.status !== "done");
    }
    return {
      tasks: rows.map((r) => ({ ...r, due_label: effectiveDueLabel(r) })),
    };
  },
};

export const createTask: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "create_task",
      description:
        "Create a new task. Use when Jason says 'remind me to…', 'add a task…', 'I need to…', or extracts a follow-up from email/meeting.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          notes: { type: ["string", "null"] },
          priority: { type: "string", enum: [...PRIORITY] },
          due_at: { type: ["string", "null"], description: "ISO 8601 timestamp (with TZ offset) for when it's due. Optional." },
          source: { type: ["string", "null"], description: "Where it came from (e.g. 'chat', 'gmail:<id>', 'meeting:<title>')." },
        },
        required: ["title"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { title, notes, priority, due_at, source }:
      { title: string; notes?: string | null; priority?: string; due_at?: string | null; source?: string | null },
    ctx,
  ) => {
    const { data, error } = await supabaseAdmin
      .from("tasks")
      .insert({
        owner_user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
        title,
        notes: notes ?? null,
        priority: priority ?? "med",
        due_at: due_at ?? null,
        source: source ?? "chat",
      })
      .select("id, title, priority, due_at, status")
      .single();
    if (error) throw new Error(error.message);
    return { action: "created", task: data };
  },
};

export const updateTask: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "update_task",
      description:
        "Update a task by id (preferred) or case-insensitive title match. Use to retitle, repriority, or reschedule. Only set fields you want to change.",
      parameters: {
        type: "object",
        properties: {
          id: { type: ["string", "null"] },
          title_match: { type: ["string", "null"] },
          new_title: { type: ["string", "null"] },
          notes: { type: ["string", "null"] },
          priority: { type: "string", enum: [...PRIORITY] },
          due_at: { type: ["string", "null"] },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async (args: {
    id?: string | null; title_match?: string | null; new_title?: string | null;
    notes?: string | null; priority?: string; due_at?: string | null;
  }, ctx) => {
    const target = await resolveTask(args.id, args.title_match, ctx.userId);
    if ("error" in target) return target;
    const patch: {
      title?: string;
      notes?: string | null;
      priority?: string;
      due_at?: string | null;
    } = {};
    if (args.new_title !== undefined && args.new_title !== null) patch.title = args.new_title;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.due_at !== undefined) patch.due_at = args.due_at;
    if (!Object.keys(patch).length) return { action: "noop", task: target.task };
    const { data, error } = await supabaseAdmin
      .from("tasks")
      .update(patch)
      .eq("id", target.task.id)
      .eq("owner_user_id", ctx.userId)
      .select("id, title, priority, due_at, status")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { action: "updated", task: data };
  },
};

export const completeTask: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "complete_task",
      description: "Mark a task done. Match by id (preferred) or case-insensitive title.",
      parameters: {
        type: "object",
        properties: {
          id: { type: ["string", "null"] },
          title_match: { type: ["string", "null"] },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ id, title_match }: { id?: string | null; title_match?: string | null }, ctx) => {
    const target = await resolveTask(id, title_match, ctx.userId);
    if ("error" in target) return target;
    const { data, error } = await supabaseAdmin
      .from("tasks")
      .update({ status: "done" })
      .eq("id", target.task.id)
      .eq("owner_user_id", ctx.userId)
      .select("id, title, status")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { action: "completed", task: data };
  },
};

export const snoozeTask: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "snooze_task",
      description:
        "Snooze a task until a future timestamp. Match by id (preferred) or case-insensitive title.",
      parameters: {
        type: "object",
        properties: {
          id: { type: ["string", "null"] },
          title_match: { type: ["string", "null"] },
          until: { type: "string", description: "ISO 8601 timestamp to snooze until." },
        },
        required: ["until"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { id, title_match, until }: { id?: string | null; title_match?: string | null; until: string },
    ctx,
  ) => {
    const target = await resolveTask(id, title_match, ctx.userId);
    if ("error" in target) return target;
    const { data, error } = await supabaseAdmin
      .from("tasks")
      .update({ status: "snoozed", snooze_until: until })
      .eq("id", target.task.id)
      .eq("owner_user_id", ctx.userId)
      .select("id, title, status, snooze_until")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { action: "snoozed", task: data };
  },
};

export const deleteTask: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "delete_task",
      description: "Permanently delete a task. Match by id (preferred) or case-insensitive title.",
      parameters: {
        type: "object",
        properties: {
          id: { type: ["string", "null"] },
          title_match: { type: ["string", "null"] },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ id, title_match }: { id?: string | null; title_match?: string | null }, ctx) => {
    const target = await resolveTask(id, title_match, ctx.userId);
    if ("error" in target) return target;
    const { error } = await supabaseAdmin
      .from("tasks")
      .delete()
      .eq("id", target.task.id)
      .eq("owner_user_id", ctx.userId);
    if (error) throw new Error(error.message);
    return { action: "deleted", task: { id: target.task.id, title: target.task.title } };
  },
};

async function resolveTask(
  id: string | null | undefined,
  titleMatch: string | null | undefined,
  userId: string,
): Promise<{ task: { id: string; title: string } } | { error: string }> {
  if (id) {
    const { data } = await supabaseAdmin
      .from("tasks")
      .select("id, title")
      .eq("id", id)
      .eq("owner_user_id", userId)
      .maybeSingle();
    if (!data) return { error: `No task with id ${id}.` };
    return { task: data };
  }
  if (!titleMatch) return { error: "Provide id or title_match." };
  const { data } = await supabaseAdmin
    .from("tasks")
    .select("id, title")
    .eq("owner_user_id", userId)
    .ilike("title", `%${titleMatch}%`)
    .limit(2);
  if (!data || data.length === 0) return { error: `No task matched "${titleMatch}".` };
  if (data.length > 1) return { error: `Multiple tasks matched "${titleMatch}". Use the id.` };
  return { task: data[0] };
}

export const taskTools: ToolDefinition[] = [listTasks, createTask, updateTask, completeTask, snoozeTask, deleteTask];
