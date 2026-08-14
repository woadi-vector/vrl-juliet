import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { Decision } from "../lib/types";
import { timeAgo } from "../lib/format";
import { Section, Card, EmptyState, UrgencyPill } from "../components/ui";

/** Return a copy of the map without one key (for toggling a selection off). */
function omit(map: Record<string, number>, key: string): Record<string, number> {
  const next = { ...map };
  delete next[key];
  return next;
}

export function Decisions() {
  const [rows, setRows] = useState<Decision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  // Which option (index) Jason picked per decision. Optional — Approve works
  // without a pick; when set, it's written to `resolution` so the resume flow
  // carries out exactly that choice.
  const [choice, setChoice] = useState<Record<string, number>>({});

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

  async function act(id: string, status: "approved" | "declined", resolution?: string) {
    setBusy((b) => ({ ...b, [id]: true }));
    // Optimistically remove — the card is no longer pending.
    setRows((r) => (r ? r.filter((d) => d.id !== id) : r));
    const patch: { status: string; resolved_at: string; resolution?: string } = {
      status,
      resolved_at: new Date().toISOString(),
    };
    if (resolution) patch.resolution = resolution;
    const { error } = await supabase.from("decisions").update(patch).eq("id", id);
    if (error) {
      setError(error.message);
      load(); // put it back if the write failed
    }
    setBusy((b) => ({ ...b, [id]: false }));
  }

  return (
    <Section title="Decisions" count={rows?.length}>
      {error && <Card className="err">Couldn’t load decisions: {error}</Card>}
      {rows === null && !error && <EmptyState>Loading…</EmptyState>}
      {rows !== null && rows.length === 0 && (
        <EmptyState>Nothing needs your call right now.</EmptyState>
      )}
      {rows?.map((d) => {
        const hasOptions = Array.isArray(d.options) && d.options.length > 0;
        const picked = choice[d.id];
        const resolution = hasOptions && picked != null ? d.options![picked] : undefined;
        return (
          <div
            className="card"
            key={d.id}
            data-guide-id={d.id}
            data-guide-kind="decision"
            data-guide-status={d.urgency === "high" ? "red" : d.urgency === "normal" ? "amber" : "green"}
            // A pending decision needs an approve/decline/snooze — actionable; she parks.
            data-guide-actionable={d.status === "pending" ? "true" : "false"}
            tabIndex={0}
          >
            <div className="d-head">
              <div className="d-title">{d.summary}</div>
              <UrgencyPill urgency={d.urgency} />
            </div>
            {d.context && <div className="d-ctx">{d.context}</div>}
            {hasOptions && (
              <div className="opts">
                {d.options!.map((o, i) => (
                  <button
                    type="button"
                    key={i}
                    className={`opt ${picked === i ? "selected" : ""}`.trim()}
                    aria-pressed={picked === i}
                    onClick={() =>
                      setChoice((c) => (c[d.id] === i ? omit(c, d.id) : { ...c, [d.id]: i }))
                    }
                  >
                    {o}
                  </button>
                ))}
              </div>
            )}
            <div className="d-foot">
              <span className="ts">{timeAgo(d.created_at)}</span>
              <div className="actions">
                <button className="btn decline" disabled={busy[d.id]} onClick={() => act(d.id, "declined")}>
                  Decline
                </button>
                <button
                  className="btn approve"
                  disabled={busy[d.id]}
                  onClick={() => act(d.id, "approved", resolution)}
                >
                  Approve
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </Section>
  );
}
