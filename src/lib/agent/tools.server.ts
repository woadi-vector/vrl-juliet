import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { calendarTools, listEvents } from "./calendar.server";
import { documentTools } from "./documents.server";
import { gmailTools } from "./gmail.server";
import { taskTools } from "./tasks.server";
import { crmTools } from "./crm.server";
import { strategyTools } from "./strategy.server";
import { searchTools } from "./search.server";
import { actionItemTools } from "./action-items.server";
import { scheduledEmailTools } from "./scheduled-email.server";
import { analysisTools } from "./analyze.server";
import { teammateAvailabilityTools } from "./teammate-availability.server";




export type ToolContext = { userId: string; workspaceId: string };

export type ToolDefinition = {
  schema: {
    type: "function";
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  };
  execute: (args: any, ctx: ToolContext) => Promise<unknown>;
};

// ---- Tools ----
// Every query is scoped to ctx.userId (owner_user_id) so the agent can never
// see or modify another user's data, even though it runs as supabaseAdmin.

const getCurrentTime: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "get_current_time",
      description: "Returns the current date and time in ISO 8601 format (UTC).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async () => ({ now: new Date().toISOString() }),
};

const saveNote: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "save_note",
      description: "Save a note to Jason's notes table.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "The full text of the note to save." },
        },
        required: ["text"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ text }: { text: string }, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("notes")
      .insert({ text, owner_user_id: ctx.userId, workspace_id: ctx.workspaceId })
      .select("id, text, created_at")
      .single();
    if (error) throw new Error(error.message);
    return { saved: data };
  },
};

const readNotes: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "read_notes",
      description: "Return all saved notes, newest first.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_args, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("notes")
      .select("id, text, created_at")
      .eq("owner_user_id", ctx.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { notes: data ?? [] };
  },
};

const getDeadlines: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "get_deadlines",
      description:
        "Return Jason's federal/project deadlines, sorted soonest first, with days remaining from today.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_args, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("deadlines")
      .select("id, name, due_date, created_at")
      .eq("owner_user_id", ctx.userId)
      .order("due_date", { ascending: true });
    if (error) throw new Error(error.message);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const rows = (data ?? []) as Array<{
      id: string;
      name: string;
      due_date: string;
      created_at: string;
    }>;

    return {
      deadlines: rows.map((d) => {
        const due = new Date(d.due_date);
        due.setHours(0, 0, 0, 0);
        return {
          id: d.id,
          name: d.name,
          due_date: d.due_date,
          days_remaining: Math.ceil((due.getTime() - today.getTime()) / 86_400_000),
        };
      }),
    };
  },
};

const getProposalStatus: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "get_proposal_status",
      description:
        "Return the current status of Jason's federal submissions and proposals, including due dates where applicable.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_args, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("proposals")
      .select("id, name, status, due_date, amount, created_at")
      .eq("owner_user_id", ctx.userId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const rows = (data ?? []) as Array<{
      id: string;
      name: string;
      status: string;
      due_date: string | null;
      amount: number | null;
      created_at: string;
    }>;

    return {
      proposals: rows.map((p) => {
        if (!p.due_date) {
          return { id: p.id, name: p.name, status: p.status, due_date: null, amount: p.amount, days_remaining: null };
        }
        const due = new Date(p.due_date);
        due.setHours(0, 0, 0, 0);
        return {
          id: p.id,
          name: p.name,
          status: p.status,
          due_date: p.due_date,
          amount: p.amount,
          days_remaining: Math.ceil((due.getTime() - today.getTime()) / 86_400_000),
        };
      }),
    };
  },
};

const draftEmail: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "draft_email",
      description:
        "Draft a professional email (subject + body) in a direct, concise tone — no filler, no flattery. Call this when Jason asks to draft, write, or help send an email to someone. References Jason's contact list for context on the recipient when available.",
      parameters: {
        type: "object",
        properties: {
          recipient: { type: "string", description: "Who the email is to (name or description)." },
          purpose: { type: "string", description: "What Jason wants to say or accomplish in the email." },
        },
        required: ["recipient", "purpose"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ recipient, purpose }: { recipient: string; purpose: string }, ctx) => {
    const { data: contactRows } = await supabaseAdmin
      .from("contacts")
      .select("name, context")
      .eq("owner_user_id", ctx.userId);

    const contacts = (contactRows ?? []) as Array<{ name: string; context: string }>;
    const lowerRecipient = recipient.toLowerCase();
    const match = contacts.find(
      (c) =>
        lowerRecipient.includes(c.name.toLowerCase()) ||
        c.name.toLowerCase().includes(lowerRecipient) ||
        lowerRecipient.split(/\s+/).some((tok) => tok.length > 2 && c.name.toLowerCase().includes(tok)),
    );

    const contextLine = match
      ? `Recipient context: ${match.name} — ${match.context}`
      : `Recipient context: none on file. Treat as a new contact.`;

    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) throw new Error("LOVABLE_API_KEY is not set.");

    const systemPrompt =
      "You draft professional emails for Jason. Tone: direct, professional, concise. No filler, no flattery, no hedging, no exclamation points. Use plain language. Return ONLY a JSON object with keys \"subject\" and \"body\". The body should be ready to send, signed \"Jason\".";

    const userPrompt = `${contextLine}\n\nRecipient: ${recipient}\nPurpose: ${purpose}\n\nDraft the email now. Respond with JSON: {"subject": "...", "body": "..."}.`;

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`AI gateway error (${res.status}): ${errText}`);
      throw new Error("Email drafting service temporarily unavailable.");
    }

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = json.choices?.[0]?.message?.content ?? "{}";

    let parsed: { subject?: string; body?: string };
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = { subject: "(draft)", body: content };
    }

    return {
      recipient,
      recipient_context: match ? match.context : null,
      subject: parsed.subject ?? "",
      body: parsed.body ?? "",
    };
  },
};

const getArcTracker: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "get_arc_tracker",
      description:
        "Return Jason's ARC Prize 2026 status and key dates, with days remaining from today. Includes milestones, prize pool, and relevant notes.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_args, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("arc_tracker")
      .select("id, name, date, details, created_at")
      .eq("owner_user_id", ctx.userId)
      .order("date", { ascending: true, nullsFirst: false });
    if (error) throw new Error(error.message);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const rows = (data ?? []) as Array<{
      id: string;
      name: string;
      date: string | null;
      details: string | null;
      created_at: string;
    }>;

    return {
      arc_items: rows.map((r) => {
        if (!r.date) return { id: r.id, name: r.name, date: null, details: r.details, days_remaining: null };
        const d = new Date(r.date);
        d.setHours(0, 0, 0, 0);
        return {
          id: r.id,
          name: r.name,
          date: r.date,
          details: r.details,
          days_remaining: Math.ceil((d.getTime() - today.getTime()) / 86_400_000),
        };
      }),
    };
  },
};

const upsertProposal: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "upsert_proposal",
      description:
        "Add a new proposal or update an existing one. Match is by case-insensitive name. Use this when Jason says things like 'mark NV033 as submitted' or 'add AFWERX 26.1 due 2026-04-15'. Only set fields he specified; leave others alone on update.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Proposal name. Used to match existing rows." },
          status: { type: "string", description: "New status (e.g. 'drafting', 'submitted'). Optional on update." },
          due_date: {
            type: ["string", "null"],
            description: "Submission due date in YYYY-MM-DD format, or null to clear. Omit to leave unchanged.",
          },
          amount: {
            type: ["number", "null"],
            description: "Funding amount in USD, or null to clear. Omit to leave unchanged.",
          },
          deliverable_due_date: {
            type: ["string", "null"],
            description: "Date the next post-submission deliverable is due (YYYY-MM-DD), or null to clear. Use this after a proposal is submitted to track upcoming deliverables.",
          },
          deliverable_requirements: {
            type: ["string", "null"],
            description: "Short description of what the next deliverable requires. Optional.",
          },
          announcement_date: {
            type: ["string", "null"],
            description: "Date the award/decision is expected to be announced (YYYY-MM-DD), or null to clear.",
          },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    {
      name,
      status,
      due_date,
      amount,
      deliverable_due_date,
      deliverable_requirements,
      announcement_date,
    }: {
      name: string;
      status?: string;
      due_date?: string | null;
      amount?: number | null;
      deliverable_due_date?: string | null;
      deliverable_requirements?: string | null;
      announcement_date?: string | null;
    },
    ctx,
  ) => {
    const selectCols = "id, name, status, due_date, amount, deliverable_due_date, deliverable_requirements, announcement_date";
    const { data: existingRows, error: findErr } = await supabaseAdmin
      .from("proposals")
      .select(selectCols)
      .eq("owner_user_id", ctx.userId)
      .ilike("name", name);
    if (findErr) throw new Error(findErr.message);

    const existing = existingRows?.[0];

    if (existing) {
      const patch: {
        status?: string;
        due_date?: string | null;
        amount?: number | null;
        deliverable_due_date?: string | null;
        deliverable_requirements?: string | null;
        announcement_date?: string | null;
      } = {};
      if (status !== undefined) patch.status = status;
      if (due_date !== undefined) patch.due_date = due_date;
      if (amount !== undefined) patch.amount = amount;
      if (deliverable_due_date !== undefined) patch.deliverable_due_date = deliverable_due_date;
      if (deliverable_requirements !== undefined) patch.deliverable_requirements = deliverable_requirements;
      if (announcement_date !== undefined) patch.announcement_date = announcement_date;
      if (Object.keys(patch).length === 0) {
        return { action: "noop", proposal: existing, note: "No fields to update." };
      }
      const { data, error } = await supabaseAdmin
        .from("proposals")
        .update(patch)
        .eq("id", existing.id)
        .eq("owner_user_id", ctx.userId)
        .select(selectCols)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return { action: "updated", proposal: data };
    }

    if (!status) {
      throw new Error(`No existing proposal matched "${name}". To add it, provide a status.`);
    }
    const { data, error } = await supabaseAdmin
      .from("proposals")
      .insert({
        name,
        status,
        due_date: due_date ?? null,
        amount: amount ?? null,
        deliverable_due_date: deliverable_due_date ?? null,
        deliverable_requirements: deliverable_requirements ?? null,
        announcement_date: announcement_date ?? null,
        owner_user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
      })
      .select(selectCols)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { action: "created", proposal: data };
  },
};


const deleteProposal: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "delete_proposal",
      description: "Remove a proposal from the list. Match is by case-insensitive name.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "Proposal name to remove." } },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ name }: { name: string }, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("proposals")
      .delete()
      .eq("owner_user_id", ctx.userId)
      .ilike("name", name)
      .select("id, name");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return { action: "noop", note: `No proposal matched "${name}".` };
    return { action: "deleted", removed: data };
  },
};

const upsertDeadline: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "upsert_deadline",
      description:
        "Add a new deadline or update an existing one's date. Match is by case-insensitive name.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Deadline name." },
          due_date: { type: "string", description: "Due date in YYYY-MM-DD format." },
        },
        required: ["name", "due_date"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ name, due_date }: { name: string; due_date: string }, ctx) => {
    const { data: existingRows, error: findErr } = await supabaseAdmin
      .from("deadlines")
      .select("id, name, due_date")
      .eq("owner_user_id", ctx.userId)
      .ilike("name", name);
    if (findErr) throw new Error(findErr.message);

    const existing = existingRows?.[0];
    if (existing) {
      const { data, error } = await supabaseAdmin
        .from("deadlines")
        .update({ due_date })
        .eq("id", existing.id)
        .eq("owner_user_id", ctx.userId)
        .select("id, name, due_date")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return { action: "updated", deadline: data };
    }
    const { data, error } = await supabaseAdmin
      .from("deadlines")
      .insert({ name, due_date, owner_user_id: ctx.userId, workspace_id: ctx.workspaceId })
      .select("id, name, due_date")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { action: "created", deadline: data };
  },
};

const deleteDeadline: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "delete_deadline",
      description: "Remove a deadline. Match is by case-insensitive name.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "Deadline name to remove." } },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ name }: { name: string }, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("deadlines")
      .delete()
      .eq("owner_user_id", ctx.userId)
      .ilike("name", name)
      .select("id, name");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return { action: "noop", note: `No deadline matched "${name}".` };
    return { action: "deleted", removed: data };
  },
};

const dailyBrief: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "daily_brief",
      description:
        "Return a morning synopsis: today's date, count of proposals in flight (not submitted), nearest upcoming deadline with days remaining, today's calendar meetings, and ARC Milestone 1 countdown. Call when Jason says 'brief me', 'daily brief', or 'what's my day'.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_args, ctx) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = today.toISOString().split("T")[0];
    const endOfDay = new Date(today);
    endOfDay.setHours(23, 59, 59, 999);

    const [{ data: proposals }, { data: deadlines }, { data: arcRows }, calRes] = await Promise.all([
      supabaseAdmin.from("proposals").select("id, name, status, due_date").eq("owner_user_id", ctx.userId),
      supabaseAdmin
        .from("deadlines")
        .select("id, name, due_date")
        .eq("owner_user_id", ctx.userId)
        .order("due_date", { ascending: true }),
      supabaseAdmin
        .from("arc_tracker")
        .select("id, name, date, details")
        .eq("owner_user_id", ctx.userId)
        .eq("name", "Milestone 1")
        .maybeSingle(),
      listEvents
        .execute({ time_min: today.toISOString(), time_max: endOfDay.toISOString() }, ctx)
        .catch((err) => ({ __error: err instanceof Error ? err.message : String(err) })),
    ]);

    const inFlight = (proposals ?? []).filter((p) => p.status.toLowerCase() !== "submitted");

    let nearest: { name: string; due_date: string; days_remaining: number } | null = null;
    for (const d of deadlines ?? []) {
      const due = new Date(d.due_date);
      due.setHours(0, 0, 0, 0);
      const diff = Math.ceil((due.getTime() - today.getTime()) / 86_400_000);
      if (diff >= 0) {
        nearest = { name: d.name, due_date: d.due_date, days_remaining: diff };
        break;
      }
    }

    let arc: { name: string; date: string | null; days_remaining: number | null; details: string | null } | null = null;
    if (arcRows) {
      let days: number | null = null;
      if (arcRows.date) {
        const d = new Date(arcRows.date);
        d.setHours(0, 0, 0, 0);
        days = Math.ceil((d.getTime() - today.getTime()) / 86_400_000);
      }
      arc = { name: arcRows.name, date: arcRows.date, days_remaining: days, details: arcRows.details };
    }

    const calAny = calRes as any;
    const calendar_unavailable = !!(calAny?.__error || calAny?.unavailable);
    const todays_meetings = calendar_unavailable ? [] : (calAny?.events ?? []);

    return {
      today: todayStr,
      proposals_in_flight: inFlight.length,
      total_proposals: (proposals ?? []).length,
      nearest_deadline: nearest,
      arc_milestone_1: arc,
      todays_meetings,
      calendar_unavailable,
      calendar_note: calendar_unavailable
        ? "Google Calendar isn't connected — calendar/meetings data is unavailable. Say so; don't imply there are no meetings."
        : null,
    };
  },
};

const weekAhead: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "week_ahead",
      description:
        "Return a forward look across the next 14 days, in two categories: deadlines and meetings. Deadlines include items from the deadlines table, submission due dates for proposals that have NOT been submitted, and for proposals that HAVE been submitted: their deliverable_due_date and announcement_date. Submission due dates for already-submitted proposals are excluded. Meetings are Google Calendar events. Each item carries days_remaining and is sorted soonest-first.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_args, ctx) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const in14 = new Date(today.getTime() + 14 * 86_400_000);

    const [{ data: deadlines }, { data: proposals }, calRes] = await Promise.all([
      supabaseAdmin
        .from("deadlines")
        .select("id, name, due_date")
        .eq("owner_user_id", ctx.userId)
        .order("due_date", { ascending: true }),
      supabaseAdmin
        .from("proposals")
        .select("id, name, status, due_date, amount, deliverable_due_date, deliverable_requirements, announcement_date")
        .eq("owner_user_id", ctx.userId),
      listEvents
        .execute({ time_min: today.toISOString(), time_max: in14.toISOString(), max_results: 50 }, ctx)
        .catch((e: unknown) => ({ __error: e instanceof Error ? e.message : String(e) })),
    ]);

    type DeadlineItem = {
      kind: "deadline" | "submission" | "deliverable" | "announcement";
      name: string;
      date: string;
      days_remaining: number;
      in_7_days: boolean;
      status?: string | null;
      amount?: number | null;
      requirements?: string | null;
    };
    const upcoming: DeadlineItem[] = [];

    const daysOut = (iso: string) => {
      const d = new Date(iso);
      d.setHours(0, 0, 0, 0);
      return Math.ceil((d.getTime() - today.getTime()) / 86_400_000);
    };
    const isSubmitted = (s: string | null | undefined) =>
      (s ?? "").trim().toLowerCase() === "submitted";

    for (const d of deadlines ?? []) {
      const diff = daysOut(d.due_date);
      if (diff >= 0 && diff <= 14) {
        upcoming.push({
          kind: "deadline",
          name: d.name,
          date: d.due_date,
          days_remaining: diff,
          in_7_days: diff <= 7,
        });
      }
    }

    for (const p of proposals ?? []) {
      const submitted = isSubmitted(p.status);

      // Submission deadline — only for proposals NOT yet submitted.
      if (!submitted && p.due_date) {
        const diff = daysOut(p.due_date);
        if (diff >= 0 && diff <= 14) {
          upcoming.push({
            kind: "submission",
            name: p.name,
            date: p.due_date,
            days_remaining: diff,
            in_7_days: diff <= 7,
            status: p.status ?? null,
            amount: p.amount ?? null,
          });
        }
      }

      // For submitted proposals: track deliverables and announcements.
      if (submitted && p.deliverable_due_date) {
        const diff = daysOut(p.deliverable_due_date);
        if (diff >= 0 && diff <= 14) {
          upcoming.push({
            kind: "deliverable",
            name: p.name,
            date: p.deliverable_due_date,
            days_remaining: diff,
            in_7_days: diff <= 7,
            status: p.status ?? null,
            amount: p.amount ?? null,
            requirements: p.deliverable_requirements ?? null,
          });
        }
      }
      if (submitted && p.announcement_date) {
        const diff = daysOut(p.announcement_date);
        if (diff >= 0 && diff <= 14) {
          upcoming.push({
            kind: "announcement",
            name: p.name,
            date: p.announcement_date,
            days_remaining: diff,
            in_7_days: diff <= 7,
            status: p.status ?? null,
            amount: p.amount ?? null,
          });
        }
      }
    }
    upcoming.sort((a, b) => a.days_remaining - b.days_remaining);

    const calAny = calRes as any;
    const calendar_unavailable = !!(calAny && typeof calAny === "object" && (calAny.__error || calAny.unavailable));
    const events = calendar_unavailable ? [] : ((calAny?.events ?? []) as Array<{ title: string; start: string | null; end: string | null }>);
    const meetings = events
      .map((e) => ({
        title: e.title,
        start: e.start,
        end: e.end,
        days_remaining: e.start ? daysOut(e.start) : null,
        in_7_days: e.start ? daysOut(e.start) <= 7 : false,
      }))
      .sort((a, b) => {
        const av = a.start ? new Date(a.start).getTime() : Infinity;
        const bv = b.start ? new Date(b.start).getTime() : Infinity;
        return av - bv;
      });

    return {
      deadlines: upcoming,
      meetings,
      calendar_unavailable,
      calendar_note: calendar_unavailable
        ? "Google Calendar isn't connected — meetings data is unavailable. Say so; don't imply there are no meetings."
        : null,
    };
  },
};



const syncBeacon: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "sync_beacon",
      description:
        "Pull Jason's funding opportunities from the Beacon crawler and upsert them into the proposals table (name, status, due_date, amount). Match is by case-insensitive name. Returns counts of created/updated/skipped rows. Call when Jason says 'sync beacon', 'pull from beacon', or 'refresh funding data'.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_args, ctx) => {
    const apiKey = process.env.BEACON_READ_API_KEY;
    const tenantId = process.env.BEACON_TENANT_ID;
    if (!apiKey) throw new Error("BEACON_READ_API_KEY is not set.");
    if (!tenantId) throw new Error("BEACON_TENANT_ID is not set.");

    const url = `https://beaconpipeline.lovable.app/api/public/opportunities?tenant_id=${encodeURIComponent(tenantId)}`;
    const res = await fetch(url, { headers: { "x-api-key": apiKey, Authorization: `Bearer ${apiKey}` } });
    const bodyText = await res.text();
    if (!res.ok) {
      throw new Error(`Beacon fetch failed (${res.status}) at ${url}: ${bodyText.slice(0, 300)}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("json") || bodyText.trimStart().startsWith("<")) {
      throw new Error(
        `Beacon returned non-JSON (content-type: ${contentType || "none"}). The endpoint ${url} likely isn't live on the Beacon project — it served the SPA shell instead of an API response. First 200 chars: ${bodyText.slice(0, 200)}`,
      );
    }
    let payload: unknown;
    try { payload = JSON.parse(bodyText); }
    catch (e) { throw new Error(`Beacon returned invalid JSON: ${(e as Error).message}. Body: ${bodyText.slice(0, 200)}`); }
    const rawList: any[] = Array.isArray(payload)
      ? payload
      : Array.isArray((payload as any)?.opportunities)
        ? (payload as any).opportunities
        : Array.isArray((payload as any)?.data)
          ? (payload as any).data
          : [];

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const changes: Array<{ name: string; action: string }> = [];

    for (const item of rawList) {
      const name: string | undefined =
        item.name ?? item.title ?? item.opportunity_name ?? item.solicitation ?? item.id;
      if (!name) { skipped++; continue; }

      const status: string = String(item.status ?? item.state ?? "open");
      const rawDate: string | null =
        item.due_date ?? item.close_date ?? item.deadline ?? item.date ?? null;
      const due_date = rawDate ? String(rawDate).slice(0, 10) : null;
      const rawAmount = item.amount ?? item.funding ?? item.award_amount ?? item.ceiling ?? null;
      const amount =
        rawAmount === null || rawAmount === undefined || rawAmount === "" ? null : Number(rawAmount);

      const { data: existingRows, error: findErr } = await supabaseAdmin
        .from("proposals")
        .select("id")
        .eq("owner_user_id", ctx.userId)
        .ilike("name", name);
      if (findErr) throw new Error(findErr.message);

      if (existingRows && existingRows.length > 0) {
        const { error } = await supabaseAdmin
          .from("proposals")
          .update({ status, due_date, amount })
          .eq("id", existingRows[0].id)
          .eq("owner_user_id", ctx.userId);
        if (error) throw new Error(error.message);
        updated++;
        changes.push({ name, action: "updated" });
      } else {
        const { error } = await supabaseAdmin
          .from("proposals")
          .insert({ name, status, due_date, amount, owner_user_id: ctx.userId, workspace_id: ctx.workspaceId });
        if (error) throw new Error(error.message);
        created++;
        changes.push({ name, action: "created" });
      }
    }

    return { fetched: rawList.length, created, updated, skipped, changes };
  },
};

export const tools: ToolDefinition[] = [
  getCurrentTime,
  saveNote,
  readNotes,
  getDeadlines,
  getProposalStatus,
  draftEmail,
  getArcTracker,
  upsertProposal,
  deleteProposal,
  upsertDeadline,
  deleteDeadline,
  dailyBrief,
  weekAhead,
  syncBeacon,
  ...calendarTools,
  ...documentTools,
  ...gmailTools,
  ...taskTools,
  ...crmTools,
  ...strategyTools,
  ...searchTools,
  ...actionItemTools,
  ...scheduledEmailTools,
  ...analysisTools,
  ...teammateAvailabilityTools,
];


export const toolSchemas = tools.map((t) => t.schema);
export const toolMap = new Map(tools.map((t) => [t.schema.function.name, t]));
