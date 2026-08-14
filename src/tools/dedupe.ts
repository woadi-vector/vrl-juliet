// One canonical way to turn an escalation's "source" into a stable dedupe_key,
// shared by escalate_to_jason and the backfill script so keys always match.
//
// A dedupe_key groups re-escalations of the SAME underlying issue. Prefer a key
// tied to the source record — "task:<id>", "deadline:<id>", "proposal:<id>",
// "sam:auth" — because those are stable across sweeps even as the wording of the
// summary drifts ("due in 2 days" → "due tomorrow" → "due TODAY"). When no source
// id is available, fall back to a normalized subject slug.

/** Slugify any raw source string into a stable key: lowercase, alnum-hyphen. */
export function normalizeDedupeKey(raw: string): string {
  return raw
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

/**
 * Resolve the dedupe_key for an escalation: use the caller-supplied key if given,
 * otherwise derive a subject slug from the summary. Always returns a non-empty key.
 */
export function resolveDedupeKey(dedupeKey: string | undefined | null, summary: string): string {
  const explicit = dedupeKey?.trim();
  if (explicit) return normalizeDedupeKey(explicit);
  return normalizeDedupeKey(`subject:${summary}`);
}

// ---------------------------------------------------------------------------
// Content-similarity fallback. Exact-key de-dup misses the common case where the
// SAME real issue is surfaced under different keys across sweeps — the source
// record differs ("task:X" one sweep, "deadline:Y" the next, "subject:…" a third)
// or the summary is just re-worded. These helpers catch "same issue, worded
// differently" by comparing the decision text itself.

const STOPWORDS = new Set(
  ("a an the is are was were be been being to of and or for on in at by it its this that with as from " +
    "has have had no not but you your i we our will would can could should due more most just about into " +
    "over under than then them they he she his her needs need still both two one — - via per").split(" "),
);

/** Meaningful lowercase tokens from a summary: drops stopwords, punctuation, and bare numbers/dates. */
export function contentTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/)) {
    const t = raw.replace(/^-+|-+$/g, "");
    if (t.length < 2 || STOPWORDS.has(t) || /^\d+$/.test(t)) continue;
    out.add(t);
  }
  return out;
}

/** Jaccard overlap of two token sets, 0..1. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/** How many *distinctive* tokens two sets share — codes (nv033, sf-1408) or long names (neilson, ussocom). */
function sharedStrong(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const t of a) if (b.has(t) && (/\d/.test(t) || t.length >= 6)) n++;
  return n;
}

/**
 * Conservative "same underlying issue" test for two decision summaries. Tuned to
 * catch clear rewordings without merging genuinely distinct decisions (a false
 * merge would hide a real decision — worse than a missed merge). Optionally weigh
 * the longer context too.
 */
export function sameIssue(aSummary: string, bSummary: string, opts: { loose?: boolean } = {}): boolean {
  const at = contentTokens(aSummary);
  const bt = contentTokens(bSummary);
  const j = jaccard(at, bt);
  const strong = sharedStrong(at, bt);
  if (opts.loose) return j >= 0.45 || (strong >= 1 && j >= 0.3) || strong >= 3;
  return j >= 0.6 || (strong >= 2 && j >= 0.45);
}
