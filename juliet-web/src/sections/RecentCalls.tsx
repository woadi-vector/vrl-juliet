import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { CallLog } from "../lib/types";
import { timeAgo } from "../lib/format";
import { Section, Card, EmptyState } from "../components/ui";

function resultSummary(result: unknown): string | null {
  if (result == null) return null;
  if (typeof result === "string") return result;
  if (typeof result === "object") {
    const obj = result as Record<string, unknown>;
    const first = obj.summary ?? obj.answer ?? obj.result ?? obj.outcome;
    if (typeof first === "string") return first;
    try {
      return JSON.stringify(result);
    } catch {
      return null;
    }
  }
  return String(result);
}

export function RecentCalls() {
  const [rows, setRows] = useState<CallLog[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from("call_logs")
      .select("id, to_number, audience, task, status, result, calle_call_id, created_at")
      .order("created_at", { ascending: false })
      .limit(20)
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else setRows(data as CallLog[]);
      });
  }, []);

  return (
    <Section title="Recent Calls" count={rows?.length}>
      {error && <Card className="err">Couldn’t load calls: {error}</Card>}
      {rows === null && !error && <EmptyState>Loading…</EmptyState>}
      {rows !== null && rows.length === 0 && (
        <EmptyState>No calls yet — CALL-E connects here.</EmptyState>
      )}
      {rows?.map((c) => {
        const summary = resultSummary(c.result);
        return (
          <div className="card" key={c.id}>
            <div className="d-head">
              <div className="d-title">{c.task}</div>
              {c.audience && <span className="tag setaside">{c.audience.replace("_", " ")}</span>}
            </div>
            <div className="oa" style={{ marginTop: 4 }}>
              {c.to_number}
            </div>
            {summary && <div className="d-ctx" style={{ marginBottom: 0 }}>{summary}</div>}
            <div className="d-foot" style={{ marginTop: 10 }}>
              <span className="ts">{timeAgo(c.created_at)}</span>
              {c.status && <span className="ts">{c.status}</span>}
            </div>
          </div>
        );
      })}
    </Section>
  );
}
