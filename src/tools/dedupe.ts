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
