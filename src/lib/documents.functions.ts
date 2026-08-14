// Standalone port of `registerDocumentVersion` — the one function Juliet's
// gmail tool imports from the Lovable `documents.functions` module (used by the
// "Lima Listening Post" attachment-ingest path).
//
// The Lovable original is a TanStack `createServerFn` whose auth middleware
// injected `userId`, and which auto-classified via an LLM and ran server-side
// PDF/DOCX/XLSX parsers. The ingest tool only ever feeds it text/markdown, so
// this port keeps the real document + document_versions bookkeeping and reads
// the just-uploaded text back for `extracted_text`, but drops the LLM
// auto-classification (category defaults to "other" unless supplied). Scope
// comes from the caller's ToolContext instead of middleware.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolContext } from "@/context";

type RegisterInput = {
  filename: string;
  storage_path: string;
  file_size: number;
  content_type?: string | null;
  category?: string | null;
  notes?: string | null;
};

async function downloadTextFromStorage(path: string): Promise<string> {
  const { data, error } = await supabaseAdmin.storage.from("documents").download(path);
  if (error || !data) return "";
  try {
    return await data.text();
  } catch {
    return "";
  }
}

/**
 * Register a newly-uploaded file as a new version of a document, scoped to the
 * agent's ToolContext. Matches the call shape used by gmail.server.ts:
 *   registerDocumentVersion({ data, ctx })
 */
export async function registerDocumentVersion({
  data,
  ctx,
}: {
  data: RegisterInput;
  ctx: ToolContext;
}) {
  const { userId, workspaceId } = ctx;
  const category = data.category ?? "other";

  // These attachments are always text/markdown, so text extraction is a read-back.
  const extractedText = await downloadTextFromStorage(data.storage_path);

  // Find existing doc (case-insensitive), scoped to the owner.
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("documents")
    .select("id, filename, category, current_version")
    .eq("owner_user_id", userId)
    .ilike("filename", data.filename)
    .maybeSingle();
  if (findErr) throw new Error(findErr.message);

  let documentId: string;
  let nextVersion: number;

  if (existing) {
    documentId = existing.id;
    nextVersion = (existing.current_version ?? 0) + 1;
    const { error: upErr } = await supabaseAdmin
      .from("documents")
      .update({ current_version: nextVersion, category, updated_at: new Date().toISOString() })
      .eq("id", documentId)
      .eq("owner_user_id", userId);
    if (upErr) throw new Error(upErr.message);
  } else {
    nextVersion = 1;
    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("documents")
      .insert({
        filename: data.filename,
        category,
        current_version: 1,
        owner_user_id: userId,
        workspace_id: workspaceId,
      })
      .select("id")
      .single();
    if (insErr) throw new Error(insErr.message);
    documentId = inserted.id;
  }

  const { data: version, error: verErr } = await supabaseAdmin
    .from("document_versions")
    .insert({
      document_id: documentId,
      owner_user_id: userId,
      workspace_id: workspaceId,
      version_number: nextVersion,
      storage_path: data.storage_path,
      file_size: data.file_size,
      content_type: data.content_type ?? null,
      extracted_text: extractedText || null,
      notes: data.notes ?? null,
    })
    .select("id, version_number, uploaded_at, file_size")
    .single();
  if (verErr) throw new Error(verErr.message);

  return {
    document_id: documentId,
    filename: data.filename,
    category,
    version: version.version_number,
    uploaded_at: version.uploaded_at,
    file_size: version.file_size,
    extracted_chars: extractedText.length,
  };
}
