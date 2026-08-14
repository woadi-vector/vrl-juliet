import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolDefinition } from "./tools.server";

const CATEGORIES = ["proposal", "budget", "contract", "research", "marketing", "other"] as const;

async function signedUrlFor(path: string, expiresInSec = 3600): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage
    .from("documents")
    .createSignedUrl(path, expiresInSec);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export const listDocuments: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "list_documents",
      description:
        "List all of Jason's stored documents, optionally filtered by category. Each item includes a temporary download_url (valid 1 hour) — render filenames as markdown links using that URL.",
      parameters: {
        type: "object",
        properties: {
          category: {
            type: "string",
            enum: [...CATEGORIES],
            description: "Optional category filter.",
          },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ category }: { category?: string }, ctx) => {
    let q = supabaseAdmin
      .from("documents")
      .select("id, filename, category, current_version, updated_at")
      .eq("owner_user_id", ctx.userId)
      .order("updated_at", { ascending: false });
    if (category) q = q.eq("category", category);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const docs = data ?? [];

    // Look up the current version's storage_path for each doc to build signed URLs.
    const ids = docs.map((d) => d.id);
    const pathByDoc = new Map<string, string>();
    if (ids.length) {
      const { data: vers } = await supabaseAdmin
        .from("document_versions")
        .select("document_id, version_number, storage_path")
        .in("document_id", ids);
      for (const d of docs) {
        const v = (vers ?? []).find(
          (x) => x.document_id === d.id && x.version_number === d.current_version,
        );
        if (v?.storage_path) pathByDoc.set(d.id, v.storage_path);
      }
    }

    const enriched = await Promise.all(
      docs.map(async (d) => {
        const path = pathByDoc.get(d.id);
        const download_url = path ? await signedUrlFor(path) : null;
        return {
          filename: d.filename,
          category: d.category,
          version: d.current_version,
          updated_at: d.updated_at,
          download_url,
        };
      }),
    );

    return { documents: enriched, download_expires_in_sec: 3600 };
  },
};


export const getDocument: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "get_document",
      description:
        "Read a document's full extracted text content plus metadata and a temporary download link. Use this whenever the user asks what a document SAYS, to summarize it, quote it, or answer questions about its contents — never answer from the filename alone. Match by case-insensitive filename. Returns the latest version unless version is specified.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string", description: "Filename to look up (case-insensitive)." },
          version: { type: ["number", "null"], description: "Optional specific version number." },
          max_chars: {
            type: ["number", "null"],
            description: "Optional cap on returned text length (default 120000, max 500000).",
          },
        },
        required: ["filename"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { filename, version, max_chars }: { filename: string; version?: number | null; max_chars?: number | null },
    ctx,
  ) => {
    const { data: doc, error: docErr } = await supabaseAdmin
      .from("documents")
      .select("id, filename, category, current_version, updated_at, created_at")
      .eq("owner_user_id", ctx.userId)
      .ilike("filename", filename)
      .maybeSingle();
    if (docErr) throw new Error(docErr.message);
    if (!doc) return { error: `No document found matching "${filename}".` };

    const wanted = version ?? doc.current_version;
    const { data: ver, error: verErr } = await supabaseAdmin
      .from("document_versions")
      .select("id, version_number, storage_path, file_size, content_type, uploaded_at, notes, extracted_text")
      .eq("document_id", doc.id)
      .eq("version_number", wanted)
      .maybeSingle();
    if (verErr) throw new Error(verErr.message);
    if (!ver) return { error: `Version ${wanted} not found for "${doc.filename}".` };

    const download_url = await signedUrlFor(ver.storage_path);
    const cap = Math.max(1000, Math.min(max_chars ?? 120_000, 500_000));
    const fullText = ver.extracted_text ?? "";
    const text = fullText.length > cap ? fullText.slice(0, cap) : fullText;
    return {
      filename: doc.filename,
      category: doc.category,
      version: ver.version_number,
      current_version: doc.current_version,
      uploaded_at: ver.uploaded_at,
      file_size: ver.file_size,
      content_type: ver.content_type,
      notes: ver.notes,
      text,
      text_chars: text.length,
      text_total_chars: fullText.length,
      text_truncated: fullText.length > text.length,
      has_extracted_text: fullText.length > 0,
      download_url,
      download_expires_in_sec: 3600,
    };
  },
};

export const searchDocuments: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "search_documents",
      description:
        "Search documents by filename and by extracted text content (for text/PDF-like files where extraction was possible). Returns matching documents with a snippet.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search terms." },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ query }: { query: string }, ctx) => {
    const q = query.trim();
    if (!q) return { matches: [] };
    const like = `%${q.replace(/[%_]/g, (m) => "\\" + m)}%`;

    // Match by filename
    const { data: docs, error: docErr } = await supabaseAdmin
      .from("documents")
      .select("id, filename, category, current_version, updated_at")
      .eq("owner_user_id", ctx.userId)
      .ilike("filename", like);
    if (docErr) throw new Error(docErr.message);

    // Match by extracted_text on latest versions
    const { data: vers, error: verErr } = await supabaseAdmin
      .from("document_versions")
      .select("document_id, version_number, extracted_text, uploaded_at")
      .eq("owner_user_id", ctx.userId)
      .ilike("extracted_text", like)
      .limit(50);
    if (verErr) throw new Error(verErr.message);

    type Match = {
      filename: string;
      category: string;
      version: number;
      updated_at: string;
      matched_in: "filename" | "content";
      snippet?: string | null;
    };
    const byId = new Map<string, Match>();
    for (const d of docs ?? []) {
      byId.set(d.id, {
        filename: d.filename,
        category: d.category,
        version: d.current_version,
        updated_at: d.updated_at,
        matched_in: "filename",
      });
    }

    if (vers && vers.length) {
      const docIds = Array.from(new Set(vers.map((v) => v.document_id)));
      const { data: parents } = await supabaseAdmin
        .from("documents")
        .select("id, filename, category, current_version, updated_at")
        .in("id", docIds)
        .eq("owner_user_id", ctx.userId);
      const parentMap = new Map((parents ?? []).map((p) => [p.id, p]));
      for (const v of vers) {
        const parent = parentMap.get(v.document_id);
        if (!parent) continue;
        // Only show latest-version content matches
        if (v.version_number !== parent.current_version) continue;
        const text = v.extracted_text ?? "";
        const idx = text.toLowerCase().indexOf(q.toLowerCase());
        const snippet =
          idx >= 0
            ? text.slice(Math.max(0, idx - 60), Math.min(text.length, idx + q.length + 60))
            : null;
        const existing = byId.get(parent.id);
        if (existing) {
          existing.snippet = snippet;
          existing.matched_in = "content";
        } else {
          byId.set(parent.id, {
            filename: parent.filename,
            category: parent.category,
            version: parent.current_version,
            updated_at: parent.updated_at,
            matched_in: "content",
            snippet,
          });
        }
      }
    }

    return { matches: Array.from(byId.values()) };
  },
};

export const documentVersions: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "document_versions",
      description:
        "Return the full version history of a named document (case-insensitive filename), newest first. Each item includes version_number, uploaded_at, file_size, notes, and a temporary download_url.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string", description: "Filename to look up." },
        },
        required: ["filename"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ filename }: { filename: string }, ctx) => {
    const { data: doc, error: docErr } = await supabaseAdmin
      .from("documents")
      .select("id, filename, category, current_version")
      .eq("owner_user_id", ctx.userId)
      .ilike("filename", filename)
      .maybeSingle();
    if (docErr) throw new Error(docErr.message);
    if (!doc) return { error: `No document found matching "${filename}".` };

    const { data: vers, error: verErr } = await supabaseAdmin
      .from("document_versions")
      .select("version_number, uploaded_at, file_size, content_type, storage_path, notes")
      .eq("document_id", doc.id)
      .order("version_number", { ascending: false });
    if (verErr) throw new Error(verErr.message);

    const versions = await Promise.all(
      (vers ?? []).map(async (v) => ({
        version: v.version_number,
        uploaded_at: v.uploaded_at,
        file_size: v.file_size,
        content_type: v.content_type,
        notes: v.notes,
        download_url: await signedUrlFor(v.storage_path),
      })),
    );

    return {
      filename: doc.filename,
      category: doc.category,
      current_version: doc.current_version,
      versions,
    };
  },
};

export const setDocumentCategory: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "set_document_category",
      description: "Set or change the category of a document by filename.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string" },
          category: { type: "string", enum: [...CATEGORIES] },
        },
        required: ["filename", "category"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ filename, category }: { filename: string; category: string }, ctx) => {
    const { data, error } = await supabaseAdmin
      .from("documents")
      .update({ category })
      .eq("owner_user_id", ctx.userId)
      .ilike("filename", filename)
      .select("id, filename, category")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { error: `No document found matching "${filename}".` };
    return { action: "updated", document: data };
  },
};

export const documentTools: ToolDefinition[] = [
  listDocuments,
  getDocument,
  searchDocuments,
  documentVersions,
  setDocumentCategory,
];
