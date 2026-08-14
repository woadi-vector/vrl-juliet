// On-demand chat with Juliet's core agent running on Bedrock AgentCore Runtime.
//
// Browsers can't SigV4-sign bedrock-agentcore calls, so VITE_AGENT_ENDPOINT points
// at a tiny signed proxy (Lambda Function URL / API Gateway) that forwards {prompt}
// to InvokeAgentRuntime {"action":"chat"} and returns the runtime's JSON. When the
// endpoint isn't configured, the UI shows a "connect the agent" hint instead — the
// rest of the Command Center (RLS reads, realtime) works regardless.

import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export const agentConfigured = (): boolean => !!import.meta.env.VITE_AGENT_ENDPOINT;

// Ask Juliet is DISABLED for demo/judge accounts. The AgentCore runtime scopes
// user-owned reads to the caller's JWT sub, but falls back to the operator's
// workspace id for workspace-scoped reads — so a demo account's Ask could surface
// the real workspace's opportunities/knowledge. Until the runtime derives the
// workspace from the caller too, we hard-disable Ask for demo users. The Command
// Center itself is fully RLS-scoped to the demo tenant and stays operable.
export const isDemoUser = (user: User | null): boolean => user?.user_metadata?.demo === true;

export async function chatWithJuliet(prompt: string): Promise<string> {
  const endpoint = import.meta.env.VITE_AGENT_ENDPOINT;
  if (!endpoint) throw new Error("Agent endpoint not configured (set VITE_AGENT_ENDPOINT).");
  // The proxy gates on the Supabase JWT — send the signed-in user's access token.
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;
  if (!token) throw new Error("Not signed in.");
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: "chat", prompt }),
  });
  if (res.status === 401) throw new Error("Session expired — sign in again.");
  if (!res.ok) throw new Error(`Agent error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return data.reply ?? data.summary ?? JSON.stringify(data);
}
