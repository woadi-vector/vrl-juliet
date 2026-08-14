import type { ToolDefinition } from "./tools.server";
import { googleFetch } from "@/lib/google-access.server";

async function gmail<T>(userId: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await googleFetch(userId, "google_mail", `/gmail/v1${path}`, { ...init, headers });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gmail ${res.status}: ${text.slice(0, 500)}`);
  }
  return (await res.json()) as T;
}

type GmailHeader = { name: string; value: string };
type GmailPart = {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
};
type GmailMessage = {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: { headers?: GmailHeader[]; parts?: GmailPart[]; body?: { data?: string }; mimeType?: string };
};

function header(msg: GmailMessage, name: string): string {
  const h = msg.payload?.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value ?? "";
}

function decodeB64Url(data: string): string {
  try {
    const norm = data.replace(/-/g, "+").replace(/_/g, "/");
    // atob exists in workerd
    return typeof atob === "function" ? atob(norm) : Buffer.from(norm, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function extractPlainText(payload: GmailMessage["payload"]): string {
  if (!payload) return "";
  const stack: GmailPart[] = [payload as GmailPart];
  let html = "";
  while (stack.length) {
    const p = stack.pop()!;
    if (p.parts?.length) {
      for (const sub of p.parts) stack.push(sub);
      continue;
    }
    if (!p.body?.data) continue;
    const text = decodeB64Url(p.body.data);
    if (p.mimeType === "text/plain") return text;
    if (p.mimeType === "text/html" && !html) html = text;
  }
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function summarize(msg: GmailMessage) {
  const body = extractPlainText(msg.payload).slice(0, 1500);
  return {
    id: msg.id,
    thread_id: msg.threadId,
    from: header(msg, "From"),
    to: header(msg, "To"),
    subject: header(msg, "Subject") || "(no subject)",
    date: header(msg, "Date"),
    unread: (msg.labelIds ?? []).includes("UNREAD"),
    snippet: msg.snippet ?? "",
    body_excerpt: body,
  };
}

export const gmailList: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_list",
      description:
        "List recent Gmail messages. Use Gmail search syntax in `query` (e.g. 'is:unread', 'newer_than:2d in:inbox', 'from:foo@bar.com'). Returns metadata + snippet only; call gmail_get for full body.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Gmail search query. Defaults to 'in:inbox newer_than:1d'." },
          max: { type: "number", description: "Max results (default 15, cap 50)." },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ query, max }: { query?: string; max?: number }, ctx) => {
    const q = query?.trim() || "in:inbox newer_than:1d";
    const cap = Math.min(Math.max(max ?? 15, 1), 50);
    const list = await gmail<{ messages?: Array<{ id: string }> }>(
      ctx.userId,
      `/users/me/messages?maxResults=${cap}&q=${encodeURIComponent(q)}`,
    );
    const ids = (list.messages ?? []).map((m) => m.id);
    const details = await Promise.all(
      ids.map((id) =>
        gmail<GmailMessage>(
          ctx.userId,
          `/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
        ).catch(() => null),
      ),
    );
    return {
      query: q,
      count: details.filter(Boolean).length,
      messages: details.filter((m): m is GmailMessage => !!m).map((m) => ({
        id: m.id,
        thread_id: m.threadId,
        from: header(m, "From"),
        subject: header(m, "Subject") || "(no subject)",
        date: header(m, "Date"),
        unread: (m.labelIds ?? []).includes("UNREAD"),
        snippet: m.snippet ?? "",
      })),
    };
  },
};

export const gmailGet: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_get",
      description: "Fetch the full body of a single Gmail message by id.",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "Gmail message id." } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ id }: { id: string }, ctx) => {
    const msg = await gmail<GmailMessage>(ctx.userId, `/users/me/messages/${id}?format=full`);
    return summarize(msg);
  },
};

export const gmailTriage: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_triage",
      description:
        "Auto-triage recent inbox mail. Fetches recent messages, classifies each as 'urgent', 'reply_needed', 'fyi', or 'ignore', and returns a structured summary with a one-line action per message. Use for 'triage my inbox', 'what new email needs my attention', 'summarize my inbox'. Read-only — does not mark anything.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Optional Gmail query filter. Default 'is:unread in:inbox newer_than:2d'.",
          },
          max: { type: "number", description: "Max messages to triage (default 15, cap 30)." },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async ({ query, max }: { query?: string; max?: number }, ctx) => {
    const q = query?.trim() || "is:unread in:inbox newer_than:2d";
    const cap = Math.min(Math.max(max ?? 15, 1), 30);
    const list = await gmail<{ messages?: Array<{ id: string }> }>(
      ctx.userId,
      `/users/me/messages?maxResults=${cap}&q=${encodeURIComponent(q)}`,
    );
    const ids = (list.messages ?? []).map((m) => m.id);
    if (ids.length === 0) return { query: q, count: 0, triaged: [] };

    const messages = (
      await Promise.all(
        ids.map((id) => gmail<GmailMessage>(ctx.userId, `/users/me/messages/${id}?format=full`).catch(() => null)),
      )
    )
      .filter((m): m is GmailMessage => !!m)
      .map(summarize);

    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) {
      // Fall back to raw list without classification
      return { query: q, count: messages.length, triaged: messages.map((m) => ({ ...m, category: "unknown", action: "" })) };
    }

    const condensed = messages.map((m, i) => ({
      i,
      from: m.from,
      subject: m.subject,
      snippet: m.snippet || m.body_excerpt.slice(0, 400),
    }));

    const sys =
      "You triage email for Jason (CEO, Vector Research Labs — federal R&D, SDVOSB). For EACH message return a JSON object {i, category, action} where category is one of: 'urgent' (real deadline / blocking ask, today), 'reply_needed' (needs a personal response within a few days), 'fyi' (informational, no action), 'ignore' (newsletter, marketing, automated). action is one short imperative sentence (<= 20 words) describing what Jason should do, or '' for fyi/ignore. Return ONLY {\"items\": [...]} valid JSON.";

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: sys },
          { role: "user", content: JSON.stringify(condensed) },
        ],
      }),
    });

    let classifications: Array<{ i: number; category: string; action: string }> = [];
    if (res.ok) {
      try {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? "{}");
        classifications = Array.isArray(parsed.items) ? parsed.items : [];
      } catch {
        // ignore
      }
    }
    const byIdx = new Map(classifications.map((c) => [c.i, c]));

    const triaged = messages.map((m, i) => {
      const c = byIdx.get(i);
      return {
        id: m.id,
        thread_id: m.thread_id,
        from: m.from,
        subject: m.subject,
        date: m.date,
        snippet: m.snippet,
        category: c?.category ?? "unknown",
        action: c?.action ?? "",
      };
    });

    // Sort: urgent → reply_needed → fyi → ignore → unknown
    const order: Record<string, number> = { urgent: 0, reply_needed: 1, fyi: 2, ignore: 3, unknown: 4 };
    triaged.sort((a, b) => (order[a.category] ?? 99) - (order[b.category] ?? 99));

    const counts = triaged.reduce<Record<string, number>>((acc, m) => {
      acc[m.category] = (acc[m.category] ?? 0) + 1;
      return acc;
    }, {});

    return { query: q, count: triaged.length, counts, triaged };
  },
};

export const gmailMarkRead: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_mark_read",
      description: "Mark a Gmail message as read (removes UNREAD label).",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ id }: { id: string }, ctx) => {
    await gmail(ctx.userId, `/users/me/messages/${id}/modify`, {
      method: "POST",
      body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
    });
    return { ok: true, id, action: "marked_read" };
  },
};

export const gmailArchive: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_archive",
      description: "Archive a Gmail message (removes INBOX label).",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ id }: { id: string }, ctx) => {
    await gmail(ctx.userId, `/users/me/messages/${id}/modify`, {
      method: "POST",
      body: JSON.stringify({ removeLabelIds: ["INBOX"] }),
    });
    return { ok: true, id, action: "archived" };
  },
};

// ---------- Send / draft reply / task from message ----------

function b64UrlEncode(s: string): string {
  const b = typeof btoa === "function" ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, "utf8").toString("base64");
  return b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function buildRawEmail(opts: {
  to: string;
  subject: string;
  body: string;
  cc?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
}): string {
  const lines = [`To: ${opts.to}`];
  if (opts.cc) lines.push(`Cc: ${opts.cc}`);
  lines.push(`Subject: ${opts.subject}`);
  if (opts.inReplyTo) lines.push(`In-Reply-To: ${opts.inReplyTo}`);
  if (opts.references) lines.push(`References: ${opts.references}`);
  lines.push('Content-Type: text/plain; charset="UTF-8"', "", opts.body);
  return b64UrlEncode(lines.join("\r\n"));
}

async function llmDraft(systemPrompt: string, userPrompt: string): Promise<{ subject: string; body: string }> {
  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) throw new Error("LOVABLE_API_KEY is not set.");
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-2.5-flash",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) throw new Error(`AI draft failed (${res.status}).`);
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = json.choices?.[0]?.message?.content ?? "{}";
  try {
    const p = JSON.parse(content);
    return { subject: String(p.subject ?? ""), body: String(p.body ?? "") };
  } catch {
    return { subject: "(draft)", body: content };
  }
}

export const gmailDraftReply: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_draft_reply",
      description:
        "Draft a reply to a specific Gmail message. Pulls the original thread for context, drafts in Jason's voice (direct, concise, no flattery), and returns subject + body + recipient + thread metadata. Does NOT send — Jason must confirm, then call gmail_send.",
      parameters: {
        type: "object",
        properties: {
          message_id: { type: "string", description: "Gmail message id to reply to." },
          intent: { type: "string", description: "What Jason wants to say in the reply." },
        },
        required: ["message_id", "intent"],
        additionalProperties: false,
      },
    },
  },
  execute: async ({ message_id, intent }: { message_id: string; intent: string }, ctx) => {
    const msg = await gmail<GmailMessage>(ctx.userId, `/users/me/messages/${message_id}?format=full`);
    const from = header(msg, "From");
    const subjectOrig = header(msg, "Subject");
    const messageIdHdr = header(msg, "Message-ID") || header(msg, "Message-Id");
    const referencesHdr = header(msg, "References");
    const body = extractPlainText(msg.payload).slice(0, 4000);
    const replySubject = subjectOrig.toLowerCase().startsWith("re:") ? subjectOrig : `Re: ${subjectOrig}`;

    const draft = await llmDraft(
      'You draft email replies for Jason. Tone: direct, professional, concise. No filler, flattery, or hedging. Mirror what the original sender asked. Return ONLY JSON: {"subject":"...","body":"..."}. Sign "Jason".',
      `Original from: ${from}\nOriginal subject: ${subjectOrig}\n\nOriginal body:\n${body}\n\nJason's intent: ${intent}\n\nDraft the reply now.`,
    );

    return {
      to: from,
      subject: draft.subject || replySubject,
      body: draft.body,
      thread_id: msg.threadId,
      in_reply_to: messageIdHdr || null,
      references: referencesHdr ? `${referencesHdr} ${messageIdHdr}`.trim() : messageIdHdr || null,
      confirm_required: true,
      hint: "Show Jason the draft. If he approves, call gmail_send with the same to/subject/body and pass thread_id, in_reply_to, references.",
    };
  },
};

export const gmailSend: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_send",
      description:
        "Send a Gmail message on Jason's behalf. ONLY call after Jason has explicitly confirmed the exact draft (subject and body). To send a reply on a thread, pass thread_id, in_reply_to, and references from gmail_draft_reply.",
      parameters: {
        type: "object",
        properties: {
          to: { type: "string" },
          subject: { type: "string" },
          body: { type: "string" },
          cc: { type: ["string", "null"] },
          thread_id: { type: ["string", "null"] },
          in_reply_to: { type: ["string", "null"] },
          references: { type: ["string", "null"] },
        },
        required: ["to", "subject", "body"],
        additionalProperties: false,
      },
    },
  },
  execute: async (args: {
    to: string;
    subject: string;
    body: string;
    cc?: string | null;
    thread_id?: string | null;
    in_reply_to?: string | null;
    references?: string | null;
  }, ctx) => {
    const raw = buildRawEmail({
      to: args.to,
      subject: args.subject,
      body: args.body,
      cc: args.cc ?? null,
      inReplyTo: args.in_reply_to ?? null,
      references: args.references ?? null,
    });
    const payload: { raw: string; threadId?: string } = { raw };
    if (args.thread_id) payload.threadId = args.thread_id;
    const sent = await gmail<{ id: string; threadId: string }>(ctx.userId, `/users/me/messages/send`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return { ok: true, sent_id: sent.id, thread_id: sent.threadId, to: args.to, subject: args.subject };
  },
};

export const gmailTaskFromMessage: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_task_from_message",
      description:
        "Create a task from a Gmail message. Pulls the message, derives a short title and notes, and inserts into tasks with source='gmail:<id>'. Use for 'turn that email into a task', 'remind me to follow up on that'.",
      parameters: {
        type: "object",
        properties: {
          message_id: { type: "string" },
          priority: { type: "string", enum: ["low", "med", "high"] },
          due_at: { type: ["string", "null"], description: "ISO timestamp; optional." },
        },
        required: ["message_id"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { message_id, priority, due_at }: { message_id: string; priority?: string; due_at?: string | null },
    ctx,
  ) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const msg = await gmail<GmailMessage>(ctx.userId, `/users/me/messages/${message_id}?format=full`);
    const from = header(msg, "From");
    const subject = header(msg, "Subject") || "(no subject)";
    const title = `Follow up: ${subject}`.slice(0, 180);
    const snippet = (msg.snippet ?? extractPlainText(msg.payload).slice(0, 300)).trim();
    const notes = `From: ${from}\n\n${snippet}`;

    const { data, error } = await supabaseAdmin
      .from("tasks")
      .insert({
        owner_user_id: ctx.userId,
        workspace_id: ctx.workspaceId,
        title,
        notes,
        priority: priority ?? "med",
        due_at: due_at ?? null,
        source: `gmail:${message_id}`,
      })
      .select("id, title, priority, due_at")
      .single();
    if (error) throw new Error(error.message);
    return { task: data, from, subject };
  },
};

// ---------- Lima Listening Post ingest ----------
// Lima produces markdown meeting summaries with a recognizable YAML
// frontmatter (`mode: meeting`, session_id) and section headings. Detect
// those in Gmail attachments or inline body, register them as documents,
// and auto-extract action items.

const LIMA_SIGNATURES = [
  /^---\s*[\r\n]+session_id:\s*[a-f0-9]{16,}/im,
  /mode:\s*meeting/i,
  /Lima Listening Post/i,
  /## Action Items/i,
  /## Full Transcript/i,
];

function looksLikeLimaSummary(text: string): boolean {
  if (!text || text.length < 100) return false;
  let hits = 0;
  for (const re of LIMA_SIGNATURES) if (re.test(text)) hits++;
  return hits >= 2;
}

type GmailAttachmentPart = GmailPart & { filename?: string; body?: { data?: string; size?: number; attachmentId?: string } };

function collectAttachmentParts(payload: GmailMessage["payload"]): GmailAttachmentPart[] {
  if (!payload) return [];
  const out: GmailAttachmentPart[] = [];
  const stack: GmailAttachmentPart[] = [payload as GmailAttachmentPart];
  while (stack.length) {
    const p = stack.pop()!;
    if (p.parts?.length) for (const sub of p.parts) stack.push(sub as GmailAttachmentPart);
    if (p.filename && p.filename.length > 0) out.push(p);
  }
  return out;
}

async function fetchAttachment(userId: string, messageId: string, attachmentId: string): Promise<string> {
  const r = await gmail<{ data?: string }>(
    userId,
    `/users/me/messages/${messageId}/attachments/${attachmentId}`,
  );
  return r.data ? decodeB64Url(r.data) : "";
}

export const gmailIngestLimaSummaries: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "gmail_ingest_lima_summaries",
      description:
        "Scan recent Gmail for Lima Listening Post meeting summaries (markdown with session_id / 'mode: meeting' / 'Lima Listening Post' signatures, either as .md/.txt attachments or inline body text), save each one as a document in Jason's library (skipping ones already saved), and extract action items into the action_items table. Use when Jason says 'check email for meeting notes', 'pull any Lima summaries from my inbox', or after he uploads new audio to Lima.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Optional Gmail search query. Default 'has:attachment (filename:md OR filename:txt OR \"Lima\") newer_than:30d'.",
          },
          max: { type: "number", description: "Max messages to scan (default 25, cap 50)." },
          extract_action_items: {
            type: "boolean",
            description: "Also run action-item extraction on newly-ingested summaries (default true).",
          },
        },
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { query, max, extract_action_items }: { query?: string; max?: number; extract_action_items?: boolean },
    ctx,
  ) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { registerDocumentVersion } = await import("@/lib/documents.functions");
    const { extractActionItemsFromDocument } = await import("./action-items.server");

    const q =
      query?.trim() ||
      'has:attachment (filename:md OR filename:txt OR "Lima Listening Post" OR "session_id") newer_than:30d';
    const cap = Math.min(Math.max(max ?? 25, 1), 50);
    const list = await gmail<{ messages?: Array<{ id: string }> }>(
      ctx.userId,
      `/users/me/messages?maxResults=${cap}&q=${encodeURIComponent(q)}`,
    );
    const ids = (list.messages ?? []).map((m) => m.id);
    if (!ids.length) return { query: q, scanned: 0, ingested: 0, items: [] };

    const ingested: Array<{
      filename: string;
      message_id: string;
      from: string;
      action_items: number | null;
    }> = [];
    const skipped: Array<{ filename: string; reason: string }> = [];
    let scanned = 0;

    for (const id of ids) {
      scanned++;
      const msg = await gmail<GmailMessage>(ctx.userId, `/users/me/messages/${id}?format=full`).catch(() => null);
      if (!msg) continue;
      const from = header(msg, "From");
      const subject = header(msg, "Subject") || "(no subject)";
      const dateHdr = header(msg, "Date");
      const candidates: Array<{ filename: string; text: string }> = [];

      // 1. .md / .txt attachments
      const attachments = collectAttachmentParts(msg.payload);
      for (const a of attachments) {
        const fname = a.filename || "";
        if (!/\.(md|markdown|txt)$/i.test(fname)) continue;
        const aid = a.body?.attachmentId;
        if (!aid) continue;
        try {
          const text = await fetchAttachment(ctx.userId, id, aid);
          if (looksLikeLimaSummary(text)) candidates.push({ filename: fname, text });
        } catch {
          /* ignore */
        }
      }

      // 2. inline body fallback
      if (!candidates.length) {
        const body = extractPlainText(msg.payload);
        if (looksLikeLimaSummary(body)) {
          const safeSubject = subject.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "meeting";
          const stamp = new Date(Number(msg.internalDate ?? Date.now())).toISOString().slice(0, 10);
          candidates.push({ filename: `${stamp}_${safeSubject}.md`, text: body });
        }
      }

      for (const c of candidates) {
        // Skip if already ingested (same filename in workspace)
        const { data: existing } = await supabaseAdmin
          .from("documents")
          .select("id, filename")
          .eq("workspace_id", ctx.workspaceId)
          .ilike("filename", c.filename)
          .maybeSingle();
        if (existing) {
          skipped.push({ filename: c.filename, reason: "already in library" });
          continue;
        }

        // Upload the markdown into the documents storage bucket
        const path = `${ctx.userId}/gmail-lima/${Date.now()}-${c.filename}`;
        const { error: upErr } = await supabaseAdmin.storage
          .from("documents")
          .upload(path, new Blob([c.text], { type: "text/markdown" }), {
            contentType: "text/markdown",
            upsert: false,
          });
        if (upErr) {
          skipped.push({ filename: c.filename, reason: `upload failed: ${upErr.message}` });
          continue;
        }

        // Register as a document version (this auto-classifies + stores extracted_text)
        await registerDocumentVersion({
          data: {
            filename: c.filename,
            storage_path: path,
            file_size: c.text.length,
            content_type: "text/markdown",
            notes: `from gmail:${id} • ${from} • ${dateHdr}`,
          },
          ctx, // standalone port takes scope from ToolContext (Lovable used auth middleware)
        });

        let aiCount: number | null = null;
        if (extract_action_items !== false) {
          try {
            const r = (await extractActionItemsFromDocument.execute(
              { filename: c.filename },
              ctx,
            )) as { inserted?: number };
            aiCount = r?.inserted ?? 0;
          } catch {
            aiCount = null;
          }
        }
        ingested.push({ filename: c.filename, message_id: id, from, action_items: aiCount });
      }
    }

    return {
      query: q,
      scanned,
      ingested: ingested.length,
      action_items_total: ingested.reduce((s, i) => s + (i.action_items ?? 0), 0),
      items: ingested,
      skipped,
    };
  },
};

export const gmailTools: ToolDefinition[] = [
  gmailList,
  gmailGet,
  gmailTriage,
  gmailMarkRead,
  gmailArchive,
  gmailDraftReply,
  gmailSend,
  gmailTaskFromMessage,
  gmailIngestLimaSummaries,
];

