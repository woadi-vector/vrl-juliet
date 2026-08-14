// Signed proxy for Juliet's AgentCore runtime — with a Supabase JWT gate.
//
// The "Ask Juliet" bar in juliet-web sends the signed-in user's Supabase access
// token (Authorization: Bearer <jwt>). This Lambda verifies that JWT against the
// vrl-juliet project's JWKS (asymmetric ES256 keys) BEFORE it ever calls
// InvokeAgentRuntime — anything unauthenticated gets a 401. If the token is valid,
// the Lambda (via its IAM role) makes the SigV4-signed InvokeAgentRuntime call.
//
// Order: CORS/OPTIONS → 401 auth gate → 400 edge validation → runtime → 502 on upstream.

import { randomUUID } from "node:crypto";
import { BedrockAgentCoreClient, InvokeAgentRuntimeCommand } from "@aws-sdk/client-bedrock-agentcore";
import { createRemoteJWKSet, jwtVerify } from "jose";

const client = new BedrockAgentCoreClient({ region: process.env.AWS_REGION });
const ARN = process.env.AGENT_RUNTIME_ARN;
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || "*";
const ISSUER = process.env.SUPABASE_ISSUER; // https://<ref>.supabase.co/auth/v1
const JWKS = process.env.SUPABASE_JWKS_URL
  ? createRemoteJWKSet(new URL(process.env.SUPABASE_JWKS_URL)) // cached across invocations
  : null;

const cors = {
  "access-control-allow-origin": ALLOW_ORIGIN,
  "access-control-allow-headers": "content-type, authorization",
  "access-control-allow-methods": "POST, OPTIONS",
  "content-type": "application/json",
};
const reply = (statusCode, obj) => ({ statusCode, headers: cors, body: JSON.stringify(obj) });

function bearerToken(event) {
  const h = event?.headers || {};
  const raw = h.authorization || h.Authorization || "";
  const m = /^Bearer\s+(.+)$/i.exec(String(raw).trim());
  return m ? m[1] : null;
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method ?? "POST";
  if (method === "OPTIONS") return { statusCode: 204, headers: cors }; // preflight: no auth
  if (method !== "POST") return reply(405, { error: "POST only" });

  // ---- Supabase JWT gate (BEFORE any runtime call) ----
  if (!JWKS || !ISSUER) return reply(500, { error: "auth not configured" });
  const token = bearerToken(event);
  if (!token) return reply(401, { error: "missing bearer token" });
  let sub;
  try {
    const { payload } = await jwtVerify(token, JWKS, { issuer: ISSUER, audience: "authenticated" });
    sub = payload.sub; // the signed-in user's id — the runtime scopes to it
  } catch {
    return reply(401, { error: "invalid or expired token" });
  }

  // ---- edge validation (unchanged) ----
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return reply(400, { error: 'invalid JSON body; expected {"prompt":"..."}' });
  }
  const prompt = String(body.prompt ?? "").trim();
  if (!prompt) return reply(400, { error: "missing 'prompt'" });
  if (prompt.length > 2000) return reply(400, { error: "prompt too long (max 2000 chars)" });

  try {
    const res = await client.send(
      new InvokeAgentRuntimeCommand({
        agentRuntimeArn: ARN,
        runtimeSessionId: `web-${randomUUID()}`,
        payload: new TextEncoder().encode(JSON.stringify({ action: "chat", prompt, userId: sub })),
      }),
    );
    const raw = res.response;
    const text =
      typeof raw?.transformToString === "function"
        ? await raw.transformToString()
        : raw instanceof Uint8Array
          ? new TextDecoder().decode(raw)
          : String(raw ?? "");
    let out = text;
    try {
      out = JSON.parse(text).reply ?? text;
    } catch {
      /* pass through non-JSON */
    }
    return reply(200, { reply: out });
  } catch (e) {
    return reply(502, { error: "agent invocation failed", detail: String(e?.message ?? e).slice(0, 300) });
  }
};
