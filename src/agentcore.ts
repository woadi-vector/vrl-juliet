// Amazon Bedrock AgentCore Runtime entrypoint for Juliet's core agent.
//
// AgentCore Runtime invokes a container over a fixed HTTP contract:
//   GET  /ping          → 200 health check
//   POST /invocations   → the request payload; returns the agent's response
// bound to 0.0.0.0:8080. This file implements that contract with Node's built-in
// http server (no framework) and dispatches on an `action`:
//   { "action": "chat",  "prompt": "what's on my plate this week?" }  → chat reply
//   { "action": "sweep" }                                            → background sweep
// The sweep is the same runBackgroundSweep() the local cron uses (escalation
// resume + routine + find_opportunities + memory), so an EventBridge schedule can
// POST {"action":"sweep"} to run Juliet autonomously in the cloud.
//
// Secrets load FIRST (before importing db/agent, which read env at import), so
// SUPABASE_URL / SERVICE_ROLE_KEY / model config come from Secrets Manager in the
// cloud and from .env locally. CALL-E's place_call degrades gracefully here (no
// local browser-login) — see tools/place-call.ts.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadSecrets } from "./secrets";

const PORT = Number(process.env.PORT ?? 8080);
const SESSION_HEADER = "x-amzn-bedrock-agentcore-runtime-session-id";

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, code: number, body: unknown) {
  const json = JSON.stringify(body);
  res.writeHead(code, { "content-type": "application/json", "content-length": Buffer.byteLength(json) });
  res.end(json);
}

async function main() {
  // Populate env from Secrets Manager (cloud) before the agent modules load.
  await loadSecrets();
  const { buildJuliet } = await import("./agent");
  const { runBackgroundSweep } = await import("./loop");
  const { replyText } = await import("./reply");
  const { supabaseAdmin } = await import("./db");

  // Default caller identity for unattended runs (the EventBridge sweep posts no
  // userId). Web chat always carries the authenticated caller's sub from the proxy.
  const defaultUserId = process.env.JULIET_USER_ID ?? "";

  // Resolve the workspace FROM THE CALLER — their active workspace, else their first
  // membership. Fail closed to "" (→ empty workspace-scoped reads); NEVER fall back
  // to a global/operator workspace. This is what makes per-tenant Ask safe: a demo
  // caller can only ever read their own tenant's workspace-scoped data, and the
  // operator's sweep resolves the operator's own workspace from their userId.
  async function resolveWorkspace(userId: string): Promise<string> {
    const { data: us } = await supabaseAdmin
      .from("user_settings")
      .select("active_workspace_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (us?.active_workspace_id) return us.active_workspace_id as string;
    const { data: m } = await supabaseAdmin
      .from("workspace_members")
      .select("workspace_id")
      .eq("user_id", userId)
      .order("joined_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    return (m?.workspace_id as string | undefined) ?? "";
  }

  const server = createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/ping") {
        return send(res, 200, { status: "healthy" });
      }
      if (req.method !== "POST" || req.url !== "/invocations") {
        return send(res, 404, { error: "not found" });
      }

      const raw = await readBody(req);
      let payload: any;
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch {
        // Malformed body is a CLIENT error (400), not a runtime failure (500) —
        // e.g. a shell that stripped the JSON quotes. Give an actionable hint.
        return send(res, 400, {
          error: 'invalid JSON body; expected e.g. {"action":"chat","prompt":"..."}',
        });
      }
      const action = payload.action ?? "chat";
      const sessionId = (req.headers[SESSION_HEADER] as string) ?? payload.session_id ?? null;
      // Identity comes from the caller (proxy sets userId = verified JWT sub); the
      // workspace is DERIVED from that identity, never a global default. payload
      // workspaceId is deliberately ignored so a caller can't read another tenant.
      const userId = payload.userId ?? defaultUserId;
      if (!userId) {
        return send(res, 500, { error: "no caller identity (JULIET_USER_ID unset and no userId in payload)" });
      }
      const ctx = { userId, workspaceId: await resolveWorkspace(userId) };

      if (action === "chat") {
        const prompt = payload.prompt ?? payload.input ?? "Give me my week ahead.";
        const juliet = buildJuliet(ctx);
        const result = await juliet.invoke(prompt);
        return send(res, 200, { action, session_id: sessionId, reply: replyText(result) || "(no reply)" });
      }

      if (action === "sweep") {
        const summary = await runBackgroundSweep(ctx);
        return send(res, 200, { action, session_id: sessionId, summary });
      }

      return send(res, 400, { error: `unknown action '${action}' — use 'chat' or 'sweep'` });
    } catch (e: any) {
      // Safety net: a thrown tool/agent error becomes a clean structured response,
      // never an unhandled 500 that reads as a runtime crash in a demo.
      const msg = e?.message ?? String(e);
      console.error("[agentcore] error:", msg);
      return send(res, 200, {
        action: "error",
        reply: "I hit an internal error and couldn't finish that. It's logged — try again in a moment.",
        error: msg,
      });
    }
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Juliet AgentCore entrypoint listening on 0.0.0.0:${PORT} (/ping, /invocations)`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
