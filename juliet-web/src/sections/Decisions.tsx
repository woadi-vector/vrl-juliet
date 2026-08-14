import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { Decision } from "../lib/types";
import { Section, Card, EmptyState } from "../components/ui";
import { DecisionCard } from "../components/cards/DecisionCard";

export function Decisions() {
  const [rows, setRows] = useState<Decision[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("decisions")
      .select("id, summary, options, context, urgency, status, created_at, resolved_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) setError(error.message);
    else {
      setError(null);
      setRows(data as Decision[]);
    }
  }, []);

  useEffect(() => {
    load();
    // Realtime: when any decision changes (e.g. the agent resolves one, or another
    // tab acts), refetch so approved/declined cards vanish live.
    const channel = supabase
      .channel("decisions-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "decisions" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  const removeRow = useCallback(
    (id: string) => setRows((r) => (r ? r.filter((d) => d.id !== id) : r)),
    [],
  );

  return (
    <Section title="Decisions" count={rows?.length}>
      {error && <Card className="err">Couldn’t load decisions: {error}</Card>}
      {rows === null && !error && <EmptyState>Loading…</EmptyState>}
      {rows !== null && rows.length === 0 && (
        <EmptyState>Nothing needs your call right now.</EmptyState>
      )}
      {rows?.map((d) => (
        <DecisionCard key={d.id} d={d} onResolved={removeRow} onError={load} />
      ))}
    </Section>
  );
}
