import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolDefinition } from "./tools.server";

const TERMINAL = new Set(["awarded", "won", "declined", "lost", "withdrawn", "no-bid"]);

function fmtMoney(n: number): string {
  if (!n) return "$0";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}k`;
  return `$${Math.round(n)}`;
}

function daysOut(dateStr: string): number {
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 86_400_000);
}

export const strategyMemo: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "strategy_memo",
      description:
        "Generate Jason's strategic Sunday memo: what moved this week, top 3 risks (slipping deadlines, stale contacts on hot proposals, decisions overdue), top 3 opportunities (high-value/high-probability proposals, warm contacts, easy wins), and 3-5 recommended next actions. Aggregates pipeline + deadlines + stale contacts + tasks + last-week interactions, then asks the LLM to synthesize. Call for 'strategy memo', 'sunday memo', 'what should I focus on', 'weekly memo'.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: async (_a, ctx) => {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [propsR, dlR, tasksR, contactsR, intR] = await Promise.all([
      supabaseAdmin
        .from("proposals")
        .select("name, status, amount, win_probability, funder, decided_at, due_date, announcement_date, deliverable_due_date, win_loss_reason, created_at")
        .eq("owner_user_id", ctx.userId),
      supabaseAdmin.from("deadlines").select("name, due_date").eq("owner_user_id", ctx.userId),
      supabaseAdmin
        .from("tasks")
        .select("title, priority, status, due_at, updated_at")
        .eq("owner_user_id", ctx.userId),
      supabaseAdmin
        .from("contacts")
        .select("name, org, role, last_interaction_at")
        .eq("owner_user_id", ctx.userId),
      supabaseAdmin
        .from("contact_interactions")
        .select("contact_name, kind, summary, occurred_at")
        .eq("owner_user_id", ctx.userId)
        .gte("occurred_at", sevenDaysAgo.toISOString())
        .order("occurred_at", { ascending: false })
        .limit(50),
    ]);

    const props = (propsR.data ?? []) as Array<any>;
    const inflight = props.filter((p) => !TERMINAL.has((p.status ?? "").toLowerCase()));
    const decidedThisWeek = props.filter((p) => p.decided_at && new Date(p.decided_at) >= sevenDaysAgo);
    const wins = decidedThisWeek.filter((p) => ["awarded", "won"].includes((p.status ?? "").toLowerCase()));
    const losses = decidedThisWeek.filter((p) => ["declined", "lost", "withdrawn"].includes((p.status ?? "").toLowerCase()));

    const totalPipeline = inflight.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const weighted = inflight.reduce((s, p) => {
      const amt = Number(p.amount) || 0;
      const wp = typeof p.win_probability === "number" ? p.win_probability / 100 : 0.2;
      return s + amt * wp;
    }, 0);

    const slipping = inflight
      .filter((p) => p.due_date && daysOut(p.due_date) >= 0 && daysOut(p.due_date) <= 7)
      .map((p) => ({ name: p.name, due_in_days: daysOut(p.due_date), status: p.status, amount: p.amount }));

    const overdueDecisions = inflight
      .filter((p) => p.announcement_date && daysOut(p.announcement_date) < -7 && (p.status ?? "").toLowerCase() === "submitted")
      .map((p) => ({ name: p.name, expected: p.announcement_date, days_late: -daysOut(p.announcement_date), amount: p.amount, funder: p.funder }));

    const contacts = (contactsR.data ?? []) as Array<any>;
    const staleContacts = contacts
      .filter((c) => !c.last_interaction_at || new Date(c.last_interaction_at) < thirtyDaysAgo)
      .slice(0, 20)
      .map((c) => ({ name: c.name, org: c.org, role: c.role, last: c.last_interaction_at }));

    const tasks = (tasksR.data ?? []) as Array<any>;
    const openTasks = tasks.filter((t) => t.status === "open");
    const highPriorityOpen = openTasks.filter((t) => t.priority === "high").length;
    const overdueTasks = openTasks.filter((t) => t.due_at && new Date(t.due_at) < new Date()).length;

    const topOpportunities = inflight
      .map((p) => {
        const amt = Number(p.amount) || 0;
        const wp = typeof p.win_probability === "number" ? p.win_probability / 100 : 0.2;
        return { name: p.name, funder: p.funder, amount: amt, win_probability: p.win_probability, weighted: amt * wp, status: p.status };
      })
      .sort((a, b) => b.weighted - a.weighted)
      .slice(0, 8);

    const interactions = (intR.data ?? []).slice(0, 30);

    const facts = {
      week_summary: {
        wins: wins.map((p) => ({ name: p.name, amount: p.amount, funder: p.funder })),
        losses: losses.map((p) => ({ name: p.name, amount: p.amount, reason: p.win_loss_reason })),
        interactions_logged: interactions.length,
        pipeline_total: fmtMoney(totalPipeline),
        pipeline_weighted: fmtMoney(weighted),
        inflight_count: inflight.length,
        open_tasks: openTasks.length,
        high_priority_open: highPriorityOpen,
        overdue_tasks: overdueTasks,
      },
      slipping_deadlines: slipping,
      overdue_decisions: overdueDecisions,
      stale_contacts_sample: staleContacts.slice(0, 10),
      stale_contacts_total: staleContacts.length,
      top_opportunities: topOpportunities,
      recent_interactions: interactions,
      upcoming_deadlines: (dlR.data ?? [])
        .map((d: any) => ({ name: d.name, due_date: d.due_date, days: daysOut(d.due_date) }))
        .filter((d) => d.days >= 0 && d.days <= 14),
    };

    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) throw new Error("LOVABLE_API_KEY is not set.");

    const sys = `You are Jason's strategy analyst. Produce a tight Sunday memo from the FACTS JSON. Tone: direct, executive, no filler. Return ONLY JSON with this shape:
{
 "what_moved": ["..."],
 "risks": [{"title":"...","detail":"...","why_it_matters":"..."}],
 "opportunities": [{"title":"...","detail":"...","why_it_matters":"..."}],
 "next_actions": ["..."]
}
- 2-4 what_moved bullets (recap wins/losses/notable interactions).
- EXACTLY 3 risks, EXACTLY 3 opportunities.
- 3-5 next_actions, each a concrete verb-led sentence ("Email Sarah Chen to confirm NV033 oral").
- Reference real names from the FACTS. Never invent.`;

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: sys },
          { role: "user", content: `FACTS:\n${JSON.stringify(facts, null, 2)}` },
        ],
        response_format: { type: "json_object" },
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Strategy memo LLM failed (${res.status}): ${t.slice(0, 300)}`);
    }
    const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    let memo: any = {};
    try {
      memo = JSON.parse(j.choices?.[0]?.message?.content ?? "{}");
    } catch {
      memo = { error: "Failed to parse memo." };
    }
    return { memo, facts: facts.week_summary };
  },
};

export const strategyTools: ToolDefinition[] = [strategyMemo];
