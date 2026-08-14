// Small display helpers. All dates render in the viewer's local timezone.

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const secs = Math.round((Date.now() - then) / 1000);
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Whole days from today (local) to a YYYY-MM-DD date. Negative = already past. */
export function daysUntil(dateYYYYMMDD: string): number {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = dateYYYYMMDD.split("-").map(Number);
  const target = Date.UTC(y, (m ?? 1) - 1, d ?? 1);
  return Math.round((target - today) / 86_400_000);
}

export function closesLabel(dateYYYYMMDD: string | null): string {
  if (!dateYYYYMMDD) return "no close date";
  const n = daysUntil(dateYYYYMMDD);
  if (n < 0) return `closed ${Math.abs(n)}d ago`;
  if (n === 0) return "closes today";
  if (n === 1) return "closes tomorrow";
  return `closes in ${n}d`;
}

export function prettyDate(dateYYYYMMDD: string | null): string {
  if (!dateYYYYMMDD) return "—";
  const [y, m, d] = dateYYYYMMDD.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
