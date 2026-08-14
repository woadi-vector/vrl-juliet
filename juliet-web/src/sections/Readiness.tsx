import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { ReadinessFlag } from "../lib/types";
import { Section, Card, EmptyState } from "../components/ui";
import { ReadinessCard } from "../components/cards/ReadinessCard";
import { flagTint, tierOf } from "../lib/guide-status";

export function Readiness() {
  const [rows, setRows] = useState<ReadinessFlag[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("readiness_flags")
      .select(
        "id, athlete_name, team_id, metric, level, driver, recommendation, status, acknowledged_by, acknowledged_at, created_at",
      )
      .neq("status", "closed")
      .order("created_at", { ascending: false })
      .limit(10);
    if (error) setError(error.message);
    else {
      setError(null);
      setRows(data as ReadinessFlag[]);
    }
  }, []);

  useEffect(() => {
    load();
    // Realtime: the flag flips open → escalated → acknowledged as Juliet works the
    // chain; reflect that live.
    const channel = supabase
      .channel("readiness-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "readiness_flags" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Hide the panel entirely when there's nothing to show (it's a focused surface).
  if (rows !== null && rows.length === 0 && !error) return null;

  // Red first: level (red → amber → green), then most recent within a level.
  const ordered = rows
    ? [...rows].sort(
        (a, b) =>
          tierOf(flagTint(a)) - tierOf(flagTint(b)) ||
          Date.parse(b.created_at) - Date.parse(a.created_at),
      )
    : rows;

  return (
    <Section title="Readiness" count={rows?.length}>
      {error && <Card className="err">Couldn’t load readiness flags: {error}</Card>}
      {rows === null && !error && <EmptyState>Loading…</EmptyState>}
      {ordered?.map((f) => (
        <ReadinessCard key={f.id} f={f} />
      ))}
    </Section>
  );
}
