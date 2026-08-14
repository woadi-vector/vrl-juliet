// Two-layer memory: personal (per-teammate) + org (VRL institutional).
//
// Personal memory is scoped to ctx.userId — how THIS teammate works.
// Org knowledge is scoped to ctx.workspaceId — shared across everyone's Juliet.
// The promotion path (personal insight -> proposed org knowledge -> approved)
// is what turns per-teammate learning into one institutional brain.
//
// Scaffold uses text (ilike) matching for recall. Swap in pgvector embeddings
// later for semantic recall — see CLAUDE.md.

import { supabaseAdmin } from "./db";
import type { ToolContext } from "./context";

export type MemoryKind = "preference" | "fact" | "decision" | "pattern";

export async function rememberPersonal(
  ctx: ToolContext,
  content: string,
  kind: MemoryKind = "fact",
) {
  const { data, error } = await supabaseAdmin
    .from("user_memory")
    .insert({ user_id: ctx.userId, workspace_id: ctx.workspaceId, kind, content })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Propose a personal learning for promotion to org knowledge (needs approval). */
export async function proposeOrgKnowledge(
  ctx: ToolContext,
  content: string,
  kind: MemoryKind = "fact",
) {
  const { data, error } = await supabaseAdmin
    .from("org_knowledge")
    .insert({
      workspace_id: ctx.workspaceId,
      source_user_id: ctx.userId,
      kind,
      content,
      status: "pending",
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Recall relevant memory: this teammate's personal + the org's APPROVED knowledge. */
export async function recallMemory(ctx: ToolContext, query: string) {
  const like = `%${query}%`;

  const personal = await supabaseAdmin
    .from("user_memory")
    .select("kind, content, created_at")
    .eq("user_id", ctx.userId)
    .ilike("content", like)
    .order("created_at", { ascending: false })
    .limit(10);

  const org = await supabaseAdmin
    .from("org_knowledge")
    .select("kind, content, created_at")
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "approved")
    .ilike("content", like)
    .order("created_at", { ascending: false })
    .limit(10);

  if (personal.error) throw new Error(personal.error.message);
  if (org.error) throw new Error(org.error.message);

  return { personal: personal.data ?? [], org: org.data ?? [] };
}
