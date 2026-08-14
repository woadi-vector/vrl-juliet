// Shared card classification — the single source of truth for the guide's
// data-guide-status / data-guide-actionable attributes and the "Needs you" feed.
// Keeps the section cards and the Home feed in lockstep. Pure functions, no I/O.
import type { Decision, ReadinessFlag, Opportunity } from "./types";
import type { Tint } from "./juliet-mood";
import { daysUntil } from "./format";

// --- Decisions: urgency → colour; a pending decision needs a call (actionable) ---
export function decisionTint(d: Decision): Tint {
  return d.urgency === "high" ? "red" : d.urgency === "normal" ? "amber" : "green";
}
export function decisionActionable(d: Decision): boolean {
  return d.status === "pending";
}

// --- Readiness: level is the colour; actionable while a non-green flag still needs
// a human (open / escalating / unacknowledged). Acknowledged & closed are reference. ---
export function flagTint(f: ReadinessFlag): Tint {
  return f.level;
}
export function flagActionable(f: ReadinessFlag): boolean {
  return f.level !== "green" && ["open", "escalated", "unacknowledged"].includes(f.status);
}

// --- Opportunities are reference (nothing to approve); amber if closing soon ---
export function oppTint(o: Opportunity): Tint {
  return o.close_date != null && daysUntil(o.close_date) <= 14 ? "amber" : "green";
}

// Priority tier for the "Needs you" queue: 0 urgent (red) → 1 at-risk (amber) →
// 2 other pending (green). Lower sorts first.
export function tierOf(tint: Tint): number {
  return tint === "red" ? 0 : tint === "amber" ? 1 : 2;
}

// Same tiering keyed straight off urgency (for notifications, which have no tint):
// high → 0, normal → 1, low → 2.
export function urgencyTier(u: "low" | "normal" | "high"): number {
  return u === "high" ? 0 : u === "normal" ? 1 : 2;
}
