import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolDefinition } from "./tools.server";

const STATUS = ["open", "done"] as const;

async function llmExtract(text: string, filename: string): Promise<
  Array<{ title: string; owner_label?: string | null; due_date?: string | null; details?: string | null }>
> {
  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) return [];
  const sys =
    'You extract committed action items from meeting notes / transcripts. Return ONLY JSON: {"items":[{"title":"...","owner_label":"LOCAL|REMOTE|name|null","due_date":"YYYY-MM-DD or null","details":"short context, optional"}]}. Rules: (1) Only real commitments by a clearly identified person — skip vague hopes / open questions / FYI. (2) Prefer LOCAL (the user) when the speaker tag is LOCAL; REMOTE otherwise. (3) Only include due_date if explicitly stated. (4) Title must be a concrete imperative ("Send Acme the term sheet"), <= 140 chars. (5) Return [] if nothing concrete. Source filename: ' +
    filename;
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-2.5-flash",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: sys },
        { role: "user", content: text.slice(0, 80_000) },
      ],
    }),
  });
  if (!res.ok) return [];
  try {
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? "{}");
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

export const extractActionItemsFromDocument: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "extract_action_items_from_document",
      description:
        "Read a saved document (meeting notes / transcript / Lima summary) by filename, extract concrete committed action items, and insert them into the action_items table. Returns the items created plus how many were already present. Use whenever the user asks to 'pull action items from <doc>' or after ingesting a new meeting.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string", description: "Filename to extract from (case-insensitive)." },
          dry_run: {
            type: "boolean",
            description: "If true, returns the extracted items without inserting them.",
          },
        },
        required: ["filename"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ filename, dry_run }: { filename: string; dry_run?: boolean }, ctx) => {
    const { data: doc, error: dErr } = await supabaseAdmin
      .from("documents")
      .select("id, filename, current_version, workspace_id")
      .eq("workspace_id", ctx.workspaceId)
      .ilike("filename", filename)
      .maybeSingle();
    if (dErr) throw new Error(dErr.message);
    if (!doc) return { error: `No document found matching "${filename}".` };

    const { data: ver } = await supabaseAdmin
      .from("document_versions")
      .select("extracted_text")
      .eq("document_id", doc.id)
      .eq("version_number", doc.current_version)
      .maybeSingle();
    const text = ver?.extracted_text ?? "";
    if (!text.trim()) {
      return { error: `Document "${doc.filename}" has no extracted text. Try re-indexing first.` };
    }

    const extracted = await llmExtract(text, doc.filename);
    if (!extracted.length) {
      return { filename: doc.filename, extracted: 0, items: [] };
    }

    if (dry_run) {
      return { filename: doc.filename, extracted: extracted.length, items: extracted, dry_run: true };
    }

    // Dedupe against existing items already linked to this document
    const { data: existing } = await supabaseAdmin
      .from("action_items")
      .select("title")
      .eq("workspace_id", ctx.workspaceId)
      .eq("source_document_id", doc.id);
    const seen = new Set((existing ?? []).map((e) => e.title.toLowerCase().trim()));

    const toInsert = extracted
      .filter((e) => e.title && !seen.has(e.title.toLowerCase().trim()))
      .map((e) => ({
        workspace_id: ctx.workspaceId,
        owner_user_id: ctx.userId,
        title: e.title.slice(0, 500),
        details: e.details ?? null,
        owner_label: e.owner_label ?? null,
        due_date: e.due_date && /^\d{4}-\d{2}-\d{2}$/.test(e.due_date) ? e.due_date : null,
        status: "open",
        source: `document:${doc.filename}`,
        source_document_id: doc.id,
      }));

    if (!toInsert.length) {
      return { filename: doc.filename, extracted: extracted.length, inserted: 0, skipped_duplicates: extracted.length };
    }

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("action_items")
      .insert(toInsert)
      .select("id, title, owner_label, due_date");
    if (insErr) throw new Error(insErr.message);

    return {
      filename: doc.filename,
      extracted: extracted.length,
      inserted: inserted?.length ?? 0,
      skipped_duplicates: extracted.length - (inserted?.length ?? 0),
      items: inserted,
    };
  },
};

export const listActionItems: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "list_action_items",
      description:
        "List action items captured from meetings, emails, or added manually. Defaults to open items, soonest due first.",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", enum: [...STATUS, "all"], description: "Filter by status (default open)." },
          source_document_filename: {
            type: ["string", "null"],
            description: "Optional: only items extracted from a specific document.",
          },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { status, source_document_filename }: { status?: string; source_document_filename?: string | null },
    ctx,
  ) => {
    let q = supabaseAdmin
      .from("action_items")
      .select("id, title, details, owner_label, due_date, status, source, created_at, completed_at")
      .eq("workspace_id", ctx.workspaceId);
    if (!status || status === "open") q = q.eq("status", "open");
    else if (status === "done") q = q.eq("status", "done");

    if (source_document_filename) {
      const { data: doc } = await supabaseAdmin
        .from("documents")
        .select("id")
        .eq("workspace_id", ctx.workspaceId)
        .ilike("filename", source_document_filename)
        .maybeSingle();
      if (doc) q = q.eq("source_document_id", doc.id);
      else return { items: [], note: `No document matched "${source_document_filename}".` };
    }

    q = q.order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { count: data?.length ?? 0, items: data ?? [] };
  },
};

export const addActionItem: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "add_action_item",
      description: "Manually add a new action item.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          details: { type: ["string", "null"] },
          owner_label: { type: ["string", "null"] },
          due_date: { type: ["string", "null"], description: "YYYY-MM-DD" },
        },
        required: ["title"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    args: { title: string; details?: string | null; owner_label?: string | null; due_date?: string | null },
    ctx,
  ) => {
    const { data, error } = await supabaseAdmin
      .from("action_items")
      .insert({
        workspace_id: ctx.workspaceId,
        owner_user_id: ctx.userId,
        title: args.title.slice(0, 500),
        details: args.details ?? null,
        owner_label: args.owner_label ?? null,
        due_date: args.due_date && /^\d{4}-\d{2}-\d{2}$/.test(args.due_date) ? args.due_date : null,
        status: "open",
        source: "manual",
      })
      .select("id, title, due_date, owner_label")
      .single();
    if (error) throw new Error(error.message);
    return { item: data };
  },
};

export const completeActionItem: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "complete_action_item",
      description: "Mark an action item as done by id (or reopen with status='open').",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          status: { type: "string", enum: [...STATUS] },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ id, status }: { id: string; status?: string }, ctx) => {
    const next = status === "open" ? "open" : "done";
    const { data, error } = await supabaseAdmin
      .from("action_items")
      .update({ status: next, completed_at: next === "done" ? new Date().toISOString() : null })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId)
      .select("id, title, status")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { error: "Action item not found." };
    return { item: data };
  },
};

export const actionItemTools: ToolDefinition[] = [
  extractActionItemsFromDocument,
  listActionItems,
  addActionItem,
  completeActionItem,
];
