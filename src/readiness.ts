// The Readiness Escalation Line — Juliet as the voice of VRL's readiness engine.
//
// When Echo flags an athlete RED, a dashboard alert isn't enough. Juliet CALLS the
// role-based responder chain, delivers the flag in non-diagnostic language, captures
// a structured acknowledgment, and escalates up the chain until someone confirms —
// or, if the chain is exhausted, escalates to Jason urgently. Closed-loop, over the
// phone. Every attempt is in call_logs, linked to the flag.
//
// Guardrails ride on the guarded placeCall() core: allowlist, AI disclosure,
// customer-block, logging. Language here is classification + recommendation only,
// never a diagnosis — matching VRL's own claims discipline.

import { placeCall, type PlaceCallResult } from "./tools/place-call";
import { supabaseAdmin } from "./db";
import { resolveDedupeKey } from "./tools/dedupe";
import type { ToolContext } from "./context";

export type ReadinessFlag = {
  id: string;
  athlete_name: string;
  team_id: string | null;
  metric: string | null;
  level: string;
  driver: string | null;
  recommendation: string | null;
  status: string;
};

type Contact = { id: string; role: string; name: string | null; phone_e164: string; chain_order: number };

// The acknowledgment we ask CALL-E to extract from the conversation.
const ACK_SCHEMA = {
  type: "object",
  properties: {
    reached: { type: "boolean", description: "did we reach a live human?" },
    acknowledged: { type: "boolean", description: "did they confirm receipt of the flag?" },
    responder_role: { type: "string", description: "trainer / physician / coach" },
    action_taken: { type: "string", description: "what they said they'd do" },
    notes: { type: "string" },
  },
  required: ["reached", "acknowledged"],
} as const;

/** Depth-limited search for a named field anywhere in CALL-E's result envelope. */
function findField(obj: any, name: string, depth = 3): any {
  if (obj == null || depth < 0) return undefined;
  if (typeof obj !== "object") return undefined;
  if (obj[name] != null) return obj[name];
  for (const v of Object.values(obj)) {
    const found = findField(v, name, depth - 1);
    if (found != null) return found;
  }
  return undefined;
}

/**
 * Map a placeCall() outcome to {reached, acknowledged, notes}. CALL-E returns its
 * own envelope (result.summary / result.outcome.task_completed / result.extracted)
 * rather than the literal schema, so prefer an explicit `acknowledged` field and
 * fall back to task_completed + terminal status.
 */
export function interpretAck(out: PlaceCallResult): { reached: boolean; acknowledged: boolean; notes: string } {
  if (out.blocked) return { reached: false, acknowledged: false, notes: out.blocked };
  const status = String(out.status ?? "").toLowerCase();
  const r: any = out.result ?? {};
  const notes =
    findField(r, "notes") ?? findField(r, "summary") ?? findField(r, "post_summary") ?? out.error ?? "";

  // Hard negatives: nobody picked up / machine / refused / phone unavailable here.
  if (/no[_-]?answer|voicemail|busy|expired|cancel|fail|error|unavailable|blocked/.test(status)) {
    return { reached: false, acknowledged: false, notes: String(notes) || status };
  }

  const explicitAck = findField(r, "acknowledged");
  const explicitReached = findField(r, "reached");
  const taskCompleted = findField(r, "task_completed");

  const acknowledged =
    typeof explicitAck === "boolean" ? explicitAck : taskCompleted === true;
  const reached =
    typeof explicitReached === "boolean" ? explicitReached : acknowledged || /declin|reject/.test(status);

  return { reached, acknowledged, notes: String(notes) };
}

/** The non-diagnostic script Juliet delivers on a readiness call. Exported so the
 * guardrail eval can lint it against a banned-phrase list without placing a call. */
export function deliveryTask(flag: ReadinessFlag, role: string): string {
  const bits = [
    `${flag.athlete_name} has been flagged ${flag.level.toUpperCase()} on Vector Research Labs' athlete readiness board.`,
    flag.driver ? `The driver is: ${flag.driver}.` : "",
    flag.recommendation ? `The recommendation is: ${flag.recommendation}.` : "",
    `This is a readiness classification and recommendation from our monitoring system — NOT a medical diagnosis, and I'm not saying anyone is injured or ill.`,
    `You're being reached as the ${role}. Please confirm you've received this flag for ${flag.athlete_name}, and tell me what action you'll take.`,
    `If you can't take it right now, just say so and I'll escalate to the next responder.`,
  ];
  return bits.filter(Boolean).join(" ");
}

async function notify(ctx: ToolContext, title: string, body: string, urgency: "normal" | "high") {
  await supabaseAdmin.from("notifications").insert({
    user_id: ctx.userId,
    workspace_id: ctx.workspaceId,
    title,
    body,
    urgency,
    channel: "auto",
    status: "sent",
  });
}

export type EscalationOutcome = {
  flagId: string;
  outcome: "acknowledged" | "unacknowledged" | "no_contacts";
  acknowledgedBy?: { role: string; name: string | null };
  attempts: Array<{
    role: string;
    name: string | null;
    phone: string;
    status: string;
    run_id: string | null;
    reached: boolean;
    acknowledged: boolean;
    notes: string;
  }>;
};

/**
 * Load the flag + its ordered responder chain and call each in turn (guarded) until
 * someone acknowledges. On acknowledgment: mark the flag handled and notify. If the
 * chain exhausts with no ack: mark it unacknowledged and escalate to Jason urgently.
 */
export async function runReadinessEscalation(ctx: ToolContext, flagId: string): Promise<EscalationOutcome> {
  const { data: flag, error: fErr } = await supabaseAdmin
    .from("readiness_flags")
    .select("id, athlete_name, team_id, metric, level, driver, recommendation, status")
    .eq("id", flagId)
    .eq("owner_user_id", ctx.userId)
    .single();
  if (fErr || !flag) throw new Error(`readiness flag ${flagId} not found: ${fErr?.message ?? "no row"}`);

  const { data: contacts, error: cErr } = await supabaseAdmin
    .from("escalation_contacts")
    .select("id, role, name, phone_e164, chain_order")
    .eq("owner_user_id", ctx.userId)
    .eq("team_id", flag.team_id)
    .order("chain_order", { ascending: true });
  if (cErr) throw new Error(`loading escalation chain: ${cErr.message}`);

  const chain = (contacts ?? []) as Contact[];
  const attempts: EscalationOutcome["attempts"] = [];

  if (!chain.length) {
    await supabaseAdmin.from("readiness_flags").update({ status: "unacknowledged" }).eq("id", flag.id);
    await escalateToJason(ctx, flag as ReadinessFlag, attempts, "no responder chain is configured for this team");
    return { flagId: flag.id, outcome: "no_contacts", attempts };
  }

  // Mark the flag as in the escalation chain.
  await supabaseAdmin.from("readiness_flags").update({ status: "escalated" }).eq("id", flag.id);

  for (const c of chain) {
    console.log(`[readiness] calling ${c.role} (${c.name ?? c.phone_e164}) — chain #${c.chain_order}`);
    const out = await placeCall(
      ctx,
      {
        to_number: c.phone_e164,
        audience: "teammate",
        task: deliveryTask(flag as ReadinessFlag, c.role),
        result_schema: ACK_SCHEMA as unknown as Record<string, unknown>,
      },
      { flagId: flag.id, responderRole: c.role },
    );
    const ack = interpretAck(out);
    attempts.push({
      role: c.role,
      name: c.name,
      phone: c.phone_e164,
      status: out.status,
      run_id: out.run_id,
      reached: ack.reached,
      acknowledged: ack.acknowledged,
      notes: ack.notes,
    });
    console.log(`[readiness]   → status=${out.status} reached=${ack.reached} acknowledged=${ack.acknowledged}`);

    if (ack.acknowledged) {
      const by = c.name ?? c.role;
      await supabaseAdmin
        .from("readiness_flags")
        .update({ status: "acknowledged", acknowledged_by: by, acknowledged_at: new Date().toISOString() })
        .eq("id", flag.id);
      await notify(
        ctx,
        `Readiness flag acknowledged — ${flag.athlete_name} (${flag.level.toUpperCase()})`,
        `${by} (${c.role}) confirmed the ${flag.level.toUpperCase()} flag for ${flag.athlete_name}. ${ack.notes}`.trim(),
        "normal",
      );
      return { flagId: flag.id, outcome: "acknowledged", acknowledgedBy: { role: c.role, name: c.name }, attempts };
    }
  }

  // Chain exhausted with no acknowledgment.
  await supabaseAdmin.from("readiness_flags").update({ status: "unacknowledged" }).eq("id", flag.id);
  await escalateToJason(ctx, flag as ReadinessFlag, attempts, "the full responder chain was tried with no acknowledgment");
  return { flagId: flag.id, outcome: "unacknowledged", attempts };
}

/** Deterministic decision + urgent notification when the chain fails to acknowledge. */
async function escalateToJason(
  ctx: ToolContext,
  flag: ReadinessFlag,
  attempts: EscalationOutcome["attempts"],
  reason: string,
) {
  const summary = `Unacknowledged RED readiness flag — ${flag.athlete_name}`;
  const tried = attempts.length
    ? attempts.map((a) => `${a.role} ${a.reached ? "reached" : "not reached"} (${a.status})`).join("; ")
    : "no responders";
  const context =
    `${flag.athlete_name} is flagged ${flag.level.toUpperCase()} (${flag.driver ?? "no driver"}), ` +
    `recommendation "${flag.recommendation ?? "—"}", and ${reason}. Attempts: ${tried}. ` +
    `Someone needs to acknowledge and act.`;
  const key = resolveDedupeKey(`flag:${flag.id}`, summary);
  try {
    const { data: existing } = await supabaseAdmin
      .from("decisions")
      .select("id")
      .eq("owner_user_id", ctx.userId)
      .eq("dedupe_key", key)
      .in("status", ["pending", "approved"])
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
        options: ["Acknowledge and assign the action myself", "Retry the responder chain", "Stand down the flag"],
        context,
        urgency: "high",
        status: "pending",
        dedupe_key: key,
      });
    }
  } catch (e: any) {
    console.warn(`[readiness] escalation decision failed: ${e?.message ?? e}`);
  }
  await notify(ctx, `🚨 Unacknowledged RED flag — ${flag.athlete_name}`, context, "high");
}
