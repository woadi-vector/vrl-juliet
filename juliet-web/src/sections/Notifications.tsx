import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { Notification } from "../lib/types";
import { timeAgo } from "../lib/format";
import { Section, Card, EmptyState, UrgencyPill } from "../components/ui";
import { urgencyTier } from "../lib/guide-status";

export function Notifications() {
  const [rows, setRows] = useState<Notification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRead, setShowRead] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("notifications")
      .select("id, title, body, urgency, channel, status, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) setError(error.message);
    else {
      setError(null);
      setRows(data as Notification[]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function markRead(id: string) {
    setBusy((b) => ({ ...b, [id]: true }));
    setRows((r) =>
      r ? r.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)) : r,
    );
    const { error } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id);
    if (error) {
      setError(error.message);
      load();
    }
    setBusy((b) => ({ ...b, [id]: false }));
  }

  // Urgent first: urgency tier (high → normal → low), then most recent within a tier.
  const visible = (rows ?? [])
    .filter((n) => showRead || !n.read_at)
    .sort(
      (a, b) =>
        urgencyTier(a.urgency) - urgencyTier(b.urgency) ||
        Date.parse(b.created_at) - Date.parse(a.created_at),
    );
  const unreadCount = (rows ?? []).filter((n) => !n.read_at).length;

  return (
    <Section
      title="Notifications"
      count={unreadCount}
      action={
        <button className="sec-r" onClick={() => setShowRead((s) => !s)}>
          {showRead ? "Hide read" : "Show read"}
        </button>
      }
    >
      {error && <Card className="err">Couldn’t load notifications: {error}</Card>}
      {rows === null && !error && <EmptyState>Loading…</EmptyState>}
      {rows !== null && visible.length === 0 && (
        <EmptyState>{showRead ? "No notifications." : "You’re all caught up."}</EmptyState>
      )}
      {visible.map((n) => (
        <div className={`note ${n.read_at ? "read" : "unread"}`} key={n.id}>
          <div className="body">
            <div className="nt">
              {n.title}
              {n.urgency === "high" && <UrgencyPill urgency="high" />}
            </div>
            <div className="nb">{n.body}</div>
            <div className="meta">
              <span className="chan">{n.channel}</span> · {timeAgo(n.created_at)}
            </div>
          </div>
          {!n.read_at && (
            <button className="markread" disabled={busy[n.id]} onClick={() => markRead(n.id)}>
              Mark read
            </button>
          )}
        </div>
      ))}
    </Section>
  );
}
