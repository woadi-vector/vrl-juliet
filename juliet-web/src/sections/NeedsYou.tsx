import { useCallback, useEffect, useState, type ReactNode } from "react";
import { supabase } from "../lib/supabase";
import type { Decision, ReadinessFlag } from "../lib/types";
import { Section, Card, EmptyState } from "../components/ui";
import { DecisionCard } from "../components/cards/DecisionCard";
import { ReadinessCard } from "../components/cards/ReadinessCard";
import { decisionTint, flagActionable, flagTint, tierOf } from "../lib/guide-status";

/**
 * NeedsYou — the Command Center home. One merged, prioritized queue of only the
 * items that need action, across sections: urgent (red flags + red decisions) →
 * at-risk (amber) → other pending decisions. Reference/FYI lives in the domain tabs.
 * Reuses the exact section cards (DecisionCard / ReadinessCard) — no duplicate markup.
 * Read-only: it just gathers + orders; approve/decline still lives in DecisionCard.
 */
type FeedItem = { key: string; tier: number; created: number; node: ReactNode };

export function NeedsYou() {
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const [flags, setFlags] = useState<ReadinessFlag[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [d, f] = await Promise.all([
      supabase
        .from("decisions")
        .select("id, summary, options, context, urgency, status, created_at, resolved_at")
        .eq("status", "pending")
        .order("created_at", { ascending: false }),
      supabase
        .from("readiness_flags")
        .select(
          "id, athlete_name, team_id, metric, level, driver, recommendation, status, acknowledged_by, acknowledged_at, created_at",
        )
        .neq("status", "closed")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    if (d.error || f.error) {
      setError(d.error?.message ?? f.error?.message ?? "load failed");
      return;
    }
    setError(null);
    setDecisions(d.data as Decision[]);
    setFlags(f.data as ReadinessFlag[]);
  }, []);

  useEffect(() => {
    load();
    // Live: a resolved decision or acknowledged flag should drop out of Home, and a
    // new urgent should appear — reuse the same realtime the sections use.
    const channel = supabase
      .channel("needs-you-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "decisions" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "readiness_flags" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  const removeDecision = useCallback(
    (id: string) => setDecisions((r) => (r ? r.filter((d) => d.id !== id) : r)),
    [],
  );

  const loading = decisions === null || flags === null;

  // Build the one prioritized queue: every pending decision + every actionable flag,
  // ordered urgent → at-risk → other pending, newest first within a tier.
  const items: FeedItem[] = [];
  (decisions ?? []).forEach((d) => {
    items.push({
      key: `d-${d.id}`,
      tier: tierOf(decisionTint(d)),
      created: Date.parse(d.created_at),
      node: <DecisionCard d={d} onResolved={removeDecision} onError={load} />,
    });
  });
  (flags ?? []).filter(flagActionable).forEach((f) => {
    items.push({
      key: `f-${f.id}`,
      tier: tierOf(flagTint(f)),
      created: Date.parse(f.created_at),
      node: <ReadinessCard f={f} />,
    });
  });
  items.sort((a, b) => a.tier - b.tier || b.created - a.created);

  return (
    <Section title="Needs you" count={items.length}>
      {error && <Card className="err">Couldn’t load your queue: {error}</Card>}
      {loading && !error && <EmptyState>Loading…</EmptyState>}
      {!loading && items.length === 0 && (
        <EmptyState>You’re all clear — nothing needs you right now.</EmptyState>
      )}
      {items.map((it) => (
        <div key={it.key}>{it.node}</div>
      ))}
    </Section>
  );
}
