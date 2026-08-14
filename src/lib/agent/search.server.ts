import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolDefinition } from "./tools.server";

function snippet(text: string | null | undefined, q: string, len = 200): string {
  if (!text) return "";
  const lower = text.toLowerCase();
  const idx = lower.indexOf(q.toLowerCase());
  if (idx < 0) return text.slice(0, len).trim();
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + q.length + 140);
  return (start > 0 ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}

export const unifiedSearch: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "unified_search",
      description:
        "Cross-source search across Jason's documents (extracted text + filename), gmail (recent messages), contacts (name/org/role/context), interaction history (summary), tasks (title/notes), and notes. Returns grouped hits with snippets. Use for 'find anything about X', 'what did Sarah say about Y', 'everything we have on NV033', 'where did I see that budget number'.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search terms (substring match, case-insensitive)." },
          limit_per_source: { type: ["number", "null"], description: "Default 5, max 10 per source." },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ query, limit_per_source }: { query: string; limit_per_source?: number | null }, ctx) => {
    const q = query.trim();
    if (!q) return { error: "Empty query." };
    const lim = Math.min(limit_per_source ?? 5, 10);
    const like = `%${q}%`;

    const [docsR, contactsR, intR, tasksR, notesR, propsR] = await Promise.all([
      supabaseAdmin
        .from("document_versions")
        .select("id, document_id, version_number, extracted_text, uploaded_at, storage_path")
        .eq("owner_user_id", ctx.userId)
        .ilike("extracted_text", like)
        .order("uploaded_at", { ascending: false })
        .limit(lim),
      supabaseAdmin
        .from("contacts")
        .select("id, name, org, role, context, email")
        .eq("owner_user_id", ctx.userId)
        .or(`name.ilike.${like},org.ilike.${like},role.ilike.${like},context.ilike.${like}`)
        .limit(lim),
      supabaseAdmin
        .from("contact_interactions")
        .select("id, contact_name, kind, summary, occurred_at")
        .eq("owner_user_id", ctx.userId)
        .or(`contact_name.ilike.${like},summary.ilike.${like}`)
        .order("occurred_at", { ascending: false })
        .limit(lim),
      supabaseAdmin
        .from("tasks")
        .select("id, title, notes, status, priority, due_at")
        .eq("owner_user_id", ctx.userId)
        .or(`title.ilike.${like},notes.ilike.${like}`)
        .limit(lim),
      supabaseAdmin
        .from("notes")
        .select("id, text, created_at")
        .eq("owner_user_id", ctx.userId)
        .ilike("text", like)
        .order("created_at", { ascending: false })
        .limit(lim),
      supabaseAdmin
        .from("proposals")
        .select("id, name, status, amount, funder, win_loss_reason, due_date")
        .eq("owner_user_id", ctx.userId)
        .or(`name.ilike.${like},funder.ilike.${like},deliverable_requirements.ilike.${like},win_loss_reason.ilike.${like}`)
        .limit(lim),
    ]);

    // Hydrate doc filenames
    const docIds = Array.from(new Set((docsR.data ?? []).map((d: any) => d.document_id)));
    let docMap = new Map<string, { filename: string; category: string }>();
    if (docIds.length) {
      const { data: docRows } = await supabaseAdmin
        .from("documents")
        .select("id, filename, category")
        .in("id", docIds);
      for (const r of docRows ?? []) docMap.set(r.id, { filename: r.filename, category: r.category });
    }

    const documents = await Promise.all(
      (docsR.data ?? []).map(async (v: any) => {
        const meta = docMap.get(v.document_id);
        let download_url: string | null = null;
        try {
          const { data: signed } = await supabaseAdmin.storage
            .from("documents")
            .createSignedUrl(v.storage_path, 3600);
          download_url = signed?.signedUrl ?? null;
        } catch {}
        return {
          filename: meta?.filename ?? "(unknown)",
          category: meta?.category ?? null,
          version: v.version_number,
          snippet: snippet(v.extracted_text, q),
          download_url,
        };
      }),
    );

    // Gmail (best-effort; may fail if user hasn't connected Google yet)
    let gmailHits: Array<{ id: string; from: string; subject: string; snippet: string; date: string | null }> = [];
    try {
      const { getUserGoogleConnectionId } = await import("@/lib/google-connect.functions");
      const { callAsAppUser } = await import("@/integrations/lovable/appUserConnector");
      let connectionId: string | null = null;
      try { connectionId = await getUserGoogleConnectionId(ctx.userId); } catch { connectionId = null; }
      if (connectionId) {
        const listRes = await callAsAppUser({
          connectionId,
          connectorId: "google_mail",
          path: `/gmail/v1/users/me/messages?maxResults=${lim}&q=${encodeURIComponent(q)}`,
        });
        if (listRes.ok) {
          const listJson = (await listRes.json()) as { messages?: Array<{ id: string }> };
          const ids = (listJson.messages ?? []).slice(0, lim).map((m) => m.id);
          const details = await Promise.all(
            ids.map(async (id) => {
              const r = await callAsAppUser({
                connectionId: connectionId!,
                connectorId: "google_mail",
                path: `/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
              });
              if (!r.ok) return null;
              const m = (await r.json()) as any;
              const hdrs = m.payload?.headers ?? [];
              const get = (n: string) => hdrs.find((h: any) => h.name?.toLowerCase() === n.toLowerCase())?.value ?? "";
              return {
                id: m.id,
                from: get("From"),
                subject: get("Subject"),
                snippet: m.snippet ?? "",
                date: get("Date") || null,
              };
            }),
          );
          gmailHits = details.filter(Boolean) as typeof gmailHits;
        }
      }
    } catch {
      // ignore — show others
    }

    return {
      query: q,
      documents,
      gmail: gmailHits,
      contacts: (contactsR.data ?? []).map((c: any) => ({
        name: c.name,
        org: c.org,
        role: c.role,
        email: c.email,
        snippet: snippet(c.context, q),
      })),
      interactions: (intR.data ?? []).map((i: any) => ({
        contact_name: i.contact_name,
        kind: i.kind,
        occurred_at: i.occurred_at,
        snippet: snippet(i.summary, q),
      })),
      tasks: (tasksR.data ?? []).map((t: any) => ({
        title: t.title,
        status: t.status,
        priority: t.priority,
        due_at: t.due_at,
        snippet: snippet(t.notes, q),
      })),
      notes: (notesR.data ?? []).map((n: any) => ({ created_at: n.created_at, snippet: snippet(n.text, q) })),
      proposals: (propsR.data ?? []).map((p: any) => ({
        name: p.name,
        status: p.status,
        funder: p.funder,
        amount: p.amount,
        due_date: p.due_date,
      })),
      total_hits:
        documents.length +
        gmailHits.length +
        (contactsR.data?.length ?? 0) +
        (intR.data?.length ?? 0) +
        (tasksR.data?.length ?? 0) +
        (notesR.data?.length ?? 0) +
        (propsR.data?.length ?? 0),
    };
  },
};

export const searchTools: ToolDefinition[] = [unifiedSearch];
