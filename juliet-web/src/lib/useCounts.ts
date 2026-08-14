import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Counts = {
  needs: number;
  decisions: number;
  readiness: number;
  opportunities: number;
  calls: number;
  notifications: number;
};

const ZERO: Counts = {
  needs: 0,
  decisions: 0,
  readiness: 0,
  opportunities: 0,
  calls: 0,
  notifications: 0,
};

/**
 * useCounts — the tab-pill counts. Cheap head-only count queries against the same
 * tables the sections read (read-only), refreshed on the same realtime events, so
 * the pills track the sections without the sections having to report upward.
 *   needs = pending decisions + actionable (non-green, open/escalating/unacked) flags
 */
export function useCounts(): Counts {
  const [counts, setCounts] = useState<Counts>(ZERO);

  const load = useCallback(async () => {
    const head = { count: "exact" as const, head: true };
    const [dec, flagsVisible, flagsActionable, opps, notif, calls] = await Promise.all([
      supabase.from("decisions").select("id", head).eq("status", "pending"),
      supabase.from("readiness_flags").select("id", head).neq("status", "closed"),
      supabase
        .from("readiness_flags")
        .select("id", head)
        .neq("level", "green")
        .in("status", ["open", "escalated", "unacknowledged"]),
      supabase.from("opportunities").select("id", head).eq("status", "new"),
      supabase.from("notifications").select("id", head).is("read_at", null),
      supabase.from("call_logs").select("id", head),
    ]);
    const decisions = dec.count ?? 0;
    const actionableFlags = flagsActionable.count ?? 0;
    setCounts({
      needs: decisions + actionableFlags,
      decisions,
      readiness: flagsVisible.count ?? 0,
      opportunities: opps.count ?? 0,
      calls: calls.count ?? 0,
      notifications: notif.count ?? 0,
    });
  }, []);

  useEffect(() => {
    load();
    const channel = supabase
      .channel("cc-counts")
      .on("postgres_changes", { event: "*", schema: "public", table: "decisions" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "readiness_flags" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "opportunities" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  return counts;
}
