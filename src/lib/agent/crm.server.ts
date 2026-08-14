import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolDefinition } from "./tools.server";

const TERMINAL = new Set(["awarded", "won", "submitted-won", "declined", "lost", "withdrawn", "no-bid"]);

function daysBetween(a: Date, b: Date) {
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

const pipelineSummary: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "pipeline_summary",
      description:
        "Return Jason's proposal pipeline grouped by status with total $ value, weighted $ (sum of amount × win_probability/100), counts, and win/loss stats over the last 90 days (win_rate, wins, losses, avg cycle days from created_at to decided_at). Call for 'pipeline', 'win rate', 'how's my pipeline', 'forecast'.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_a, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("proposals")
      .select("id, name, status, amount, win_probability, win_loss_reason, decided_at, created_at, funder")
      .eq("owner_user_id", ctx.userId);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Array<any>;

    const byStatus = new Map<string, { count: number; total: number; weighted: number }>();
    let pipelineTotal = 0;
    let pipelineWeighted = 0;

    for (const p of rows) {
      const status = (p.status ?? "unknown").toLowerCase();
      const amt = Number(p.amount ?? 0) || 0;
      const wp = typeof p.win_probability === "number" ? p.win_probability : null;
      const weighted = wp !== null ? amt * (wp / 100) : amt * 0.2;
      const bucket = byStatus.get(status) ?? { count: 0, total: 0, weighted: 0 };
      bucket.count++;
      bucket.total += amt;
      bucket.weighted += weighted;
      byStatus.set(status, bucket);
      if (!TERMINAL.has(status)) {
        pipelineTotal += amt;
        pipelineWeighted += weighted;
      }
    }

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);
    const decided = rows.filter((p) => p.decided_at && new Date(p.decided_at) >= cutoff);
    const wins = decided.filter((p) => ["awarded", "won"].includes((p.status ?? "").toLowerCase()));
    const losses = decided.filter((p) => ["declined", "lost", "withdrawn"].includes((p.status ?? "").toLowerCase()));
    const cycleDays = decided
      .filter((p) => p.created_at && p.decided_at)
      .map((p) => daysBetween(new Date(p.decided_at), new Date(p.created_at)));
    const avgCycle = cycleDays.length ? Math.round(cycleDays.reduce((a, b) => a + b, 0) / cycleDays.length) : null;

    return {
      by_status: Array.from(byStatus.entries()).map(([status, v]) => ({ status, ...v })),
      pipeline_total: Math.round(pipelineTotal),
      pipeline_weighted: Math.round(pipelineWeighted),
      last_90_days: {
        decided: decided.length,
        wins: wins.length,
        losses: losses.length,
        win_rate: decided.length ? Math.round((wins.length / decided.length) * 100) : null,
        avg_cycle_days: avgCycle,
        wins_list: wins.map((p) => ({ name: p.name, amount: p.amount, funder: p.funder })),
        losses_list: losses.map((p) => ({ name: p.name, amount: p.amount, funder: p.funder, reason: p.win_loss_reason })),
      },
    };
  },
};

const updatePipelineStage: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "update_pipeline_stage",
      description:
        "Update a proposal's pipeline stage (status), win_probability (0-100), funder, win/loss reason, or decided_at. Match by case-insensitive name. Use for 'we won NV033', 'mark AFWERX as declined because cost', 'set ARC odds to 60%', 'set funder for X to DARPA'. If status moves to a terminal stage (awarded/won/declined/lost/withdrawn) and decided_at is not provided, set it to today.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          status: { type: "string" },
          win_probability: { type: ["number", "null"] },
          funder: { type: ["string", "null"] },
          win_loss_reason: { type: ["string", "null"] },
          decided_at: { type: ["string", "null"], description: "YYYY-MM-DD" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  execute: async (args: any, ctx) => {
    const { data: existing, error: findErr } = await supabaseAdmin
      .from("proposals")
      .select("id, name, status, amount, win_probability, funder, decided_at, win_loss_reason")
      .eq("owner_user_id", ctx.userId)
      .ilike("name", args.name);
    if (findErr) throw new Error(findErr.message);
    if (!existing || existing.length === 0) {
      return { error: `No proposal found matching "${args.name}".` };
    }
    const row = existing[0];
    const patch: {
      status?: string;
      win_probability?: number | null;
      funder?: string | null;
      win_loss_reason?: string | null;
      decided_at?: string | null;
    } = {};
    if (args.status !== undefined) patch.status = args.status;
    if (args.win_probability !== undefined) patch.win_probability = args.win_probability;
    if (args.funder !== undefined) patch.funder = args.funder;
    if (args.win_loss_reason !== undefined) patch.win_loss_reason = args.win_loss_reason;
    if (args.decided_at !== undefined) patch.decided_at = args.decided_at;

    if (args.status && TERMINAL.has(String(args.status).toLowerCase()) && args.decided_at === undefined && !row.decided_at) {
      patch.decided_at = new Date().toISOString().slice(0, 10);
    }

    if (Object.keys(patch).length === 0) return { action: "noop", proposal: row };

    const { data: updated, error } = await supabaseAdmin
      .from("proposals")
      .update(patch)
      .eq("id", row.id)
      .eq("owner_user_id", ctx.userId)
      .select("id, name, status, amount, win_probability, funder, decided_at, win_loss_reason")
      .single();
    if (error) throw new Error(error.message);
    return { action: "updated", proposal: updated };
  },
};

const upsertContact: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "upsert_contact",
      description:
        "Add or update a contact (CRM). Match by case-insensitive name. Use for 'add contact Sarah Chen, CTO at Acme, sarah@acme.com', or 'update Sarah's role to VP Eng'.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          email: { type: ["string", "null"] },
          org: { type: ["string", "null"] },
          role: { type: ["string", "null"] },
          context: { type: ["string", "null"], description: "Free-text background / why they matter." },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  execute: async (args: any, ctx) => {
    const { data: existing } = await supabaseAdmin
      .from("contacts")
      .select("id, name, email, org, role, context, last_interaction_at")
      .eq("owner_user_id", ctx.userId)
      .ilike("name", args.name);
    const patch: { email?: string | null; org?: string | null; role?: string | null; context?: string } = {};
    if (args.email !== undefined) patch.email = args.email;
    if (args.org !== undefined) patch.org = args.org;
    if (args.role !== undefined) patch.role = args.role;
    if (args.context !== undefined && args.context !== null) patch.context = args.context;

    if (existing && existing.length > 0) {
      if (Object.keys(patch).length === 0) return { action: "noop", contact: existing[0] };
      const { data, error } = await supabaseAdmin
        .from("contacts")
        .update(patch)
        .eq("id", existing[0].id)
        .eq("owner_user_id", ctx.userId)
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      return { action: "updated", contact: data };
    }
    const { data, error } = await supabaseAdmin
      .from("contacts")
      .insert({
        name: args.name,
        context: args.context ?? "",
        email: args.email ?? null,
        org: args.org ?? null,
        role: args.role ?? null,
        owner_user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { action: "created", contact: data };
  },
};

const listContacts: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "list_contacts",
      description:
        "List Jason's contacts with org, role, email, and last interaction date. Optional query filters by name/org substring. Use for 'show my contacts', 'who do I know at Acme', 'contacts at DARPA'.",
      parameters: {
        type: "object",
        properties: { query: { type: ["string", "null"] } },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ query }: { query?: string | null }, ctx) => {
    let q = supabaseAdmin
      .from("contacts")
      .select("id, name, email, org, role, context, last_interaction_at")
      .eq("owner_user_id", ctx.userId)
      .order("last_interaction_at", { ascending: false, nullsFirst: false });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    let rows = data ?? [];
    if (query) {
      const ql = query.toLowerCase();
      rows = rows.filter(
        (c: any) =>
          c.name?.toLowerCase().includes(ql) ||
          c.org?.toLowerCase().includes(ql) ||
          c.role?.toLowerCase().includes(ql),
      );
    }
    return { contacts: rows };
  },
};

const logInteraction: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "log_interaction",
      description:
        "Log a CRM interaction with a contact (call, email, meeting, or note). Also bumps the contact's last_interaction_at. Use for 'log a call with Sarah about the demo', 'note: emailed Greg the budget', 'met with DARPA PM today'.",
      parameters: {
        type: "object",
        properties: {
          contact_name: { type: "string" },
          kind: { type: "string", enum: ["call", "email", "meeting", "note"] },
          summary: { type: "string" },
          occurred_at: { type: ["string", "null"], description: "ISO timestamp; defaults to now." },
          source: { type: ["string", "null"], description: "Optional source ref e.g. 'gmail:<id>' or 'calendar:<id>'." },
        },
        required: ["contact_name", "kind", "summary"],
        additionalProperties: false,
      },
    },
  },
  execute: async (args: any, ctx) => {
    const { data: contact } = await supabaseAdmin
      .from("contacts")
      .select("id, name")
      .eq("owner_user_id", ctx.userId)
      .ilike("name", args.contact_name)
      .maybeSingle();

    const occurred_at = args.occurred_at ?? new Date().toISOString();

    const { data, error } = await supabaseAdmin
      .from("contact_interactions")
      .insert({
        owner_user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
        contact_id: contact?.id ?? null,
        contact_name: contact?.name ?? args.contact_name,
        kind: args.kind,
        summary: args.summary,
        occurred_at,
        source: args.source ?? null,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    if (contact?.id) {
      await supabaseAdmin
        .from("contacts")
        .update({ last_interaction_at: occurred_at })
        .eq("id", contact.id)
        .eq("owner_user_id", ctx.userId);
    }
    return { logged: data, linked_contact: contact ?? null };
  },
};

const listInteractions: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "list_interactions",
      description:
        "List recent CRM interactions, newest first. Optional contact_name filter. Use for 'history with Sarah', 'what have we discussed with DARPA', 'recent interactions'.",
      parameters: {
        type: "object",
        properties: {
          contact_name: { type: ["string", "null"] },
          limit: { type: ["number", "null"], description: "Default 20, max 100." },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ contact_name, limit }: { contact_name?: string | null; limit?: number | null }, ctx) => {
    let q = supabaseAdmin
      .from("contact_interactions")
      .select("id, contact_name, kind, summary, occurred_at, source")
      .eq("owner_user_id", ctx.userId)
      .order("occurred_at", { ascending: false })
      .limit(Math.min(limit ?? 20, 100));
    if (contact_name) q = q.ilike("contact_name", `%${contact_name}%`);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { interactions: data ?? [] };
  },
};

const staleContacts: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "stale_contacts",
      description:
        "Find contacts not interacted with in the last N days (default 30). Use for 'who haven't I talked to lately', 'stale contacts', 'who should I reach out to'.",
      parameters: {
        type: "object",
        properties: { days: { type: ["number", "null"] } },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ days }: { days?: number | null }, ctx) => {
    const cutoffDays = days ?? 30;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - cutoffDays);
    const { data, error } = await supabaseAdmin
      .from("contacts")
      .select("id, name, org, role, email, last_interaction_at")
      .eq("owner_user_id", ctx.userId);
    if (error) throw new Error(error.message);
    const stale = (data ?? []).filter(
      (c: any) => !c.last_interaction_at || new Date(c.last_interaction_at) < cutoff,
    );
    return { cutoff_days: cutoffDays, stale };
  },
};

export const crmTools: ToolDefinition[] = [
  pipelineSummary,
  updatePipelineStage,
  upsertContact,
  listContacts,
  logInteraction,
  listInteractions,
  staleContacts,
];
