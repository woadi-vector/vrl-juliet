import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { ReadinessFlag } from "../lib/types";
import { timeAgo } from "../lib/format";
import { Section, Card, EmptyState } from "../components/ui";

// level → urgency pill class + label (dot + word, never color alone).
const LEVEL_PILL: Record<ReadinessFlag["level"], [string, string]> = {
  red: ["urgent", "RED"],
  amber: ["review", "AMBER"],
  green: ["low", "GREEN"],
};

// status → status-chip class + label.
const STATUS_TAG: Record<ReadinessFlag["status"], [string, string]> = {
  open: ["muted", "open"],
  escalated: ["warn", "escalating"],
  acknowledged: ["ok", "acknowledged"],
  unacknowledged: ["bad", "unacknowledged"],
  closed: ["muted", "closed"],
};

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

  return (
    <Section title="Readiness" count={rows?.length}>
      {error && <Card className="err">Couldn’t load readiness flags: {error}</Card>}
      {rows === null && !error && <EmptyState>Loading…</EmptyState>}
      {rows?.map((f) => {
        const [pillCls, pillLabel] = LEVEL_PILL[f.level];
        const [tagCls, tagLabel] = STATUS_TAG[f.status];
        // Actionable while it still needs a human: a non-green flag that's open/
        // escalating/unacknowledged. Once acknowledged/closed (or green), it's reference.
        const actionable =
          f.level !== "green" && ["open", "escalated", "unacknowledged"].includes(f.status);
        return (
          <div
            className="card"
            key={f.id}
            data-guide-id={f.id}
            data-guide-kind="readiness"
            data-guide-status={f.level}
            data-guide-actionable={actionable ? "true" : "false"}
            tabIndex={0}
          >
            <div className="d-head">
              <div className="d-title">{f.athlete_name}</div>
              <span className={`pill ${pillCls}`}>
                <span className="dot" />
                {pillLabel}
              </span>
            </div>
            {f.driver && <div className="d-ctx" style={{ marginBottom: 6 }}>{f.driver}</div>}
            {f.recommendation && (
              <div className="oa" style={{ marginTop: 0 }}>
                Recommendation: <b style={{ color: "var(--ink)" }}>{f.recommendation}</b>
              </div>
            )}
            <div className="d-foot" style={{ marginTop: 12 }}>
              <span className="ts">
                {f.status === "acknowledged" && f.acknowledged_by
                  ? `Acknowledged by ${f.acknowledged_by}${f.acknowledged_at ? ` · ${timeAgo(f.acknowledged_at)}` : ""}`
                  : `Flagged ${timeAgo(f.created_at)}`}
              </span>
              <span className={`tag ${tagCls}`}>{tagLabel}</span>
            </div>
          </div>
        );
      })}
    </Section>
  );
}
