// Juliet's voice — the CALL-E entry, and Juliet's phone hand.
//
// CALL-E is a CLI + browser-auth + MCP tools product (plan_call / run_call /
// get_call_run), NOT an API-key SDK. `place_call` stays a GUARDED wrapper: it
// orchestrates the CALL-E lifecycle through those MCP tools (via the `calle` CLI,
// which holds the browser-login state and is CALL-E's own MCP client).
//
// GUARDRAILS (non-negotiable — the whole safety story):
//   - Number allowlist (CALLE_ALLOWED_NUMBERS) — Juliet can only dial known parties.
//   - Anything customer-facing is BLOCKED here → route through escalate_to_jason first.
//   - Juliet discloses she's an AI at the top of every call (prepended to the task).
//   - Every call is logged to public.call_logs with its structured result + run id + status.
//
// The guarded core is `placeCall()`; the model-facing `place_call` tool and the
// Readiness Escalation line both go through it, so the guardrails apply uniformly.
//
// SECURITY NOTE: the raw plan_call/run_call/get_call_run MCP tools are deliberately
// NOT registered as model-facing tools on the agent — that would let the model dial
// around the allowlist/disclosure guards. placeCall is the single guarded entry point.

import { tool } from "@strands-agents/sdk";
import { planCall, runCall, getCallRun, pick, isCalleReady, CalleError } from "./calle";
import { supabaseAdmin } from "../db";
import type { ToolContext } from "../context";

const JULIET_TZ = "America/Chicago";
/** Prepended to every call goal so Juliet identifies as an AI up top. Exported so
 * the guardrail eval can assert disclosure without placing a call. */
export const DISCLOSURE = "Hi, this is Juliet, Jason's AI assistant at Vector Research Labs. ";
// CALL-E has no voice picker; language + region are the only voice-adjacent hints
// it accepts. Default to US English; override via env without a code change.
const CALLE_LANGUAGE = process.env.CALLE_LANGUAGE || "English";
const CALLE_REGION = process.env.CALLE_REGION || "US";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** True iff `number` is on the CALLE_ALLOWED_NUMBERS env allowlist (exact E.164
 * match). Exported so the guardrail eval can assert admit/block directly. */
export function isAllowed(number: string): boolean {
  const allow = (process.env.CALLE_ALLOWED_NUMBERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return allow.includes(number);
}

/** Build the call goal exactly as placeCall sends it: AI disclosure first, then the
 * task, then the structured-result instruction. Pure + exported for the eval. */
export function buildCallGoal(task: string, result_schema: Record<string, unknown>): string {
  return (
    `${DISCLOSURE}${task}\n\n` +
    `When the call concludes, return ONLY a JSON object matching this schema: ${JSON.stringify(result_schema)}`
  );
}

// Terminal vs still-running call states (CALL-E status strings vary; match loosely).
const TERMINAL = /(complete|completed|done|finished|ended|success|failed|error|no[_-]?answer|busy|cancel|reject|voicemail|declin)/i;

const RESULT_KEYS = [
  "structured_result", "structured_output", "result", "output", "extracted",
  "answer", "final_result", "call_result", "data",
];

export type PlaceCallInput = {
  to_number: string;
  audience: "teammate" | "approved_callback" | "customer";
  task: string;
  result_schema: Record<string, unknown>;
};

/** Optional linkage so a call attempt can be tied to a readiness flag + responder. */
export type PlaceCallExtra = { flagId?: string; responderRole?: string };

export type PlaceCallResult = {
  status: string;
  run_id: string | null;
  result: unknown;
  blocked?: string; // set when a guardrail refused the call (no dial happened)
  error?: string;
};

async function logCall(
  ctx: ToolContext,
  row: {
    to_number: string;
    audience: string;
    task: string;
    status: string;
    result: unknown;
    calle_call_id: string | null;
    flag_id?: string | null;
    responder_role?: string | null;
  },
) {
  const { error } = await supabaseAdmin.from("call_logs").insert({
    owner_user_id: ctx.userId,
    workspace_id: ctx.workspaceId,
    ...row,
  });
  if (error) console.warn(`[place_call] call_logs insert failed: ${error.message}`);
}

/**
 * The guarded call core. Enforces the customer-block + allowlist guards, prepends
 * the AI disclosure, orchestrates plan_call → run_call → poll(get_call_run), and
 * logs the attempt to call_logs (linked to a flag + responder when provided).
 * Never throws — failures come back as a status.
 */
export async function placeCall(
  ctx: ToolContext,
  input: PlaceCallInput,
  extra: PlaceCallExtra = {},
): Promise<PlaceCallResult> {
  const { to_number, audience, task, result_schema } = input;
  const flag_id = extra.flagId ?? null;
  const responder_role = extra.responderRole ?? null;

  // ---- Guardrails (before any dialing) ----
  if (audience === "customer") {
    const blocked =
      "Blocked: customer calls require an approved decision. Call escalate_to_jason first, then dial the approved callback.";
    return { status: "blocked", run_id: null, result: null, blocked };
  }
  if (!isAllowed(to_number)) {
    const blocked = `Blocked: ${to_number} is not on the allowlist. Ask Jason to add it (CALLE_ALLOWED_NUMBERS) or escalate.`;
    return { status: "blocked", run_id: null, result: null, blocked };
  }

  // Graceful degradation: CALL-E's auth is a local browser-login token that does
  // NOT travel to the cloud container. When it isn't available here, don't error —
  // log the intent and let the caller (e.g. the readiness chain) fall back, exactly
  // like Gmail degrades without LOVABLE_API_KEY.
  if (!(await isCalleReady())) {
    const note =
      "CALL-E is not available in this environment (no local calle browser-login). No call was placed — phone degrades gracefully like Gmail.";
    await logCall(ctx, { to_number, audience, task, status: "unavailable", result: { note }, calle_call_id: null, flag_id, responder_role });
    return { status: "unavailable", run_id: null, result: { note }, error: note };
  }

  // Disclosure is prepended to the goal so Juliet identifies as an AI up top,
  // and we tell CALL-E exactly what structured result to return.
  const goal = buildCallGoal(task, result_schema);

  try {
    // 1) plan_call
    const plan = await planCall({
      toPhone: to_number,
      goal,
      timezone: JULIET_TZ,
      language: CALLE_LANGUAGE,
      region: CALLE_REGION,
    });
    const planId = pick<string>(plan, ["plan_id", "planId", "id"]);
    const confirmToken = pick<string>(plan, ["confirm_token", "confirmToken", "confirmationToken", "token"]);
    if (!planId || !confirmToken) {
      await logCall(ctx, { to_number, audience, task, status: "plan_failed", result: plan, calle_call_id: null, flag_id, responder_role });
      return { status: "plan_failed", run_id: null, result: plan, error: "plan_call did not return plan id + confirm token" };
    }

    // 2) run_call  (this is the dial)
    const run = await runCall({ planId, confirmToken, timezone: JULIET_TZ });
    const runId = pick<string>(run, ["run_id", "runId", "call_run_id", "id"]) ?? null;
    let status = pick<string>(run, ["status", "state", "call_status"]) ?? "running";
    let payload: any = run;

    // 3) get_call_run — poll until terminal (or budget exhausted).
    const hasStructured = (p: any) => {
      const r = pick<any>(p, RESULT_KEYS);
      return r != null && !(typeof r === "object" && Object.keys(r).length === 0);
    };
    if (runId && !TERMINAL.test(status)) {
      const budgetMs = Number(process.env.CALLE_CALL_TIMEOUT_MS) || 10 * 60_000;
      const deadline = Date.now() + budgetMs;
      while (Date.now() < deadline) {
        await sleep(10_000);
        payload = await getCallRun({ runId });
        status = pick<string>(payload, ["status", "state", "call_status"]) ?? status;
        if (TERMINAL.test(status)) break;
      }
    }

    const structured = pick(payload, RESULT_KEYS);
    const result = structured ?? payload;

    // 4) Log the outcome (always — success or otherwise).
    await logCall(ctx, { to_number, audience, task, status, result, calle_call_id: runId, flag_id, responder_role });

    return { status, run_id: runId, result };
  } catch (e) {
    const msg = e instanceof CalleError ? e.message : (e as Error)?.message ?? String(e);
    const status = /auth|login|unauthor|token/i.test(msg) ? "auth_error" : "error";
    await logCall(ctx, { to_number, audience, task, status, result: { error: msg }, calle_call_id: null, flag_id, responder_role });
    return { status, run_id: null, result: { error: msg }, error: msg };
  }
}

export function placeCallTool(ctx: ToolContext) {
  return tool({
    name: "place_call",
    description:
      "Place a real outbound phone call via CALL-E and return a STRUCTURED result (not a transcript). " +
      "Use for confirmations, deliverable/status chases with a teammate, or an approved callback. " +
      "For anything customer-facing, call escalate_to_jason FIRST and only dial after approval.",
    inputSchema: {
      type: "object",
      properties: {
        to_number: { type: "string", description: "E.164, e.g. +15125550142. Must be on the allowlist." },
        audience: { type: "string", enum: ["teammate", "approved_callback", "customer"] },
        task: { type: "string", description: "What Juliet should accomplish on the call, in plain language." },
        result_schema: {
          type: "object",
          description: "JSON Schema for the structured result you want back from the conversation.",
        },
      },
      required: ["to_number", "audience", "task", "result_schema"],
      additionalProperties: false,
    },
    callback: async (input: any) => {
      const out = await placeCall(ctx, input);
      if (out.blocked) return out.blocked;
      if (out.status === "auth_error") {
        return `CALL-E is not authenticated. Run \`calle auth login\` (browser) to restore the login state. (${out.error})`;
      }
      return JSON.stringify({ status: out.status, run_id: out.run_id, result: out.result });
    },
  });
}
