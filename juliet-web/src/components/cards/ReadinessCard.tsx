import type { ReadinessFlag } from "../../lib/types";
import { timeAgo } from "../../lib/format";
import { flagActionable } from "../../lib/guide-status";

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

/**
 * ReadinessCard — one readiness flag, extracted from the Readiness section so the
 * section and the "Needs you" feed render identical markup. Presentational only.
 */
export function ReadinessCard({ f }: { f: ReadinessFlag }) {
  const [pillCls, pillLabel] = LEVEL_PILL[f.level];
  const [tagCls, tagLabel] = STATUS_TAG[f.status];
  return (
    <div
      className="card"
      data-guide-id={f.id}
      data-guide-kind="readiness"
      data-guide-status={f.level}
      data-guide-actionable={flagActionable(f) ? "true" : "false"}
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
}
