import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ToolDefinition } from "./tools.server";

const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

type FirecrawlHit = { url?: string; title?: string; description?: string; markdown?: string };

async function firecrawlSearch(query: string, limit = 5): Promise<FirecrawlHit[]> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return [];
  try {
    const res = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, limit }),
    });
    if (!res.ok) {
      console.error(`firecrawl search ${res.status}: ${await res.text().catch(() => "")}`);
      return [];
    }
    const json = (await res.json()) as { data?: { web?: FirecrawlHit[] } | FirecrawlHit[] };
    const arr = Array.isArray(json.data) ? json.data : json.data?.web ?? [];
    return arr.slice(0, limit);
  } catch (err) {
    console.error("firecrawl search failed:", err);
    return [];
  }
}

export const analyzeDocument: ToolDefinition = {
  schema: {
    type: "function",
    function: {
      name: "analyze_document",
      description:
        "Deep-read one of Jason's documents and produce an executive analysis: summary, strengths, weaknesses, and (for proposals) a realistic win-probability estimate benchmarked against publicly available comparable proposals/guidance found via web search. Use this whenever Jason asks to 'review', 'analyze', 'critique', 'grade', 'compare', or 'rate the chances of' a document. Match by case-insensitive filename.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string", description: "Document filename (case-insensitive)." },
          focus: {
            type: ["string", "null"],
            description:
              "Optional. What Jason wants the review to focus on (e.g. 'technical volume', 'budget realism', 'win probability vs SBIR Phase II norms').",
          },
          comparison_query: {
            type: ["string", "null"],
            description:
              "Optional web-search query for benchmarking. If omitted, one is inferred from the doc + focus. Pass empty string '' to skip web research entirely.",
          },
        },
        required: ["filename"],
        additionalProperties: false,
      },
    },
  },
  execute: async (
    { filename, focus, comparison_query }: { filename: string; focus?: string | null; comparison_query?: string | null },
    ctx,
  ) => {
    // 1. Load doc text
    const { data: doc, error: docErr } = await supabaseAdmin
      .from("documents")
      .select("id, filename, category, current_version")
      .eq("owner_user_id", ctx.userId)
      .ilike("filename", filename)
      .maybeSingle();
    if (docErr) throw new Error(docErr.message);
    if (!doc) return { error: `No document found matching "${filename}".` };

    const { data: ver, error: verErr } = await supabaseAdmin
      .from("document_versions")
      .select("version_number, extracted_text, uploaded_at")
      .eq("document_id", doc.id)
      .eq("version_number", doc.current_version)
      .maybeSingle();
    if (verErr) throw new Error(verErr.message);
    if (!ver?.extracted_text) {
      return { error: `No extracted text for "${doc.filename}". Try reindexing the document.` };
    }

    const text = ver.extracted_text.slice(0, 80_000);

    // 2. Web research (skip if explicitly disabled)
    let webHits: FirecrawlHit[] = [];
    let usedQuery: string | null = null;
    if (comparison_query !== "") {
      const inferred =
        comparison_query ||
        `${doc.category === "proposal" ? "winning grant proposal examples evaluation criteria" : "best practices"} ${doc.filename.replace(/\.[^.]+$/, "")}${focus ? " " + focus : ""}`;
      usedQuery = inferred.slice(0, 200);
      webHits = await firecrawlSearch(usedQuery, 5);
    }

    const webContext = webHits.length
      ? webHits
          .map(
            (h, i) =>
              `[${i + 1}] ${h.title ?? "(untitled)"} — ${h.url ?? ""}\n${(h.description ?? h.markdown ?? "").slice(0, 600)}`,
          )
          .join("\n\n")
      : "(no external benchmarks retrieved)";

    // 3. LLM analysis
    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) throw new Error("LOVABLE_API_KEY is not set.");

    const system = `You are Jason's executive reviewer. You give blunt, specific, useful critique — no flattery, no hedging. When asked to estimate win probability for a grant/proposal, give a numeric range (e.g. "25-35%") with reasoning grounded in the document AND the external benchmarks provided. Cite benchmark numbers like [1], [2] when you use them. Output sections with these exact bold labels, each followed by a blank line then bullets:

**Summary**
**Strengths**
**Weaknesses**
**Compared to typical ${doc.category === "proposal" ? "proposals in this space" : "documents of this type"}**
**Win probability** (only for proposals — single sentence with a % range and the key drivers)
**Recommended next moves**

Keep it tight. Bullets, not paragraphs.`;

    const user = `Document: ${doc.filename} (category: ${doc.category})
Focus: ${focus ?? "general review"}

--- DOCUMENT TEXT (truncated to 80k chars) ---
${text}

--- EXTERNAL BENCHMARKS (web search: "${usedQuery ?? "skipped"}") ---
${webContext}`;

    const res = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-pro",
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`AI gateway ${res.status}: ${errText}`);
      if (res.status === 429) throw new Error("Analysis is rate-limited. Try again in a moment.");
      if (res.status === 402) throw new Error("Lovable AI credits exhausted. Add credits in Settings → Workspace → Usage.");
      throw new Error("Analysis service temporarily unavailable.");
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const analysis = json.choices?.[0]?.message?.content ?? "(no analysis returned)";

    return {
      filename: doc.filename,
      category: doc.category,
      version: ver.version_number,
      doc_chars: ver.extracted_text.length,
      web_query: usedQuery,
      web_sources: webHits.map((h, i) => ({ n: i + 1, title: h.title ?? null, url: h.url ?? null })),
      analysis,
    };
  },
};

export const analysisTools: ToolDefinition[] = [analyzeDocument];
