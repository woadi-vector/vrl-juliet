import { useState } from "react";
import { supabase } from "../../lib/supabase";
import type { Decision } from "../../lib/types";
import { timeAgo } from "../../lib/format";
import { UrgencyPill } from "../ui";
import { decisionActionable, decisionTint } from "../../lib/guide-status";

/**
 * DecisionCard — one pending-decision card, extracted verbatim from the Decisions
 * section so the section and the "Needs you" feed share identical markup + behavior.
 * Self-contained: owns its option pick, does the approve/decline write, and reports
 * up via onResolved (optimistic removal) / onError (reload) exactly as before.
 */
export function DecisionCard({
  d,
  onResolved,
  onError,
}: {
  d: Decision;
  onResolved?: (id: string) => void;
  onError?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);

  const hasOptions = Array.isArray(d.options) && d.options.length > 0;
  const resolution = hasOptions && picked != null ? d.options![picked] : undefined;

  async function act(status: "approved" | "declined") {
    setBusy(true);
    onResolved?.(d.id); // optimistically remove — the card is no longer pending
    const patch: { status: string; resolved_at: string; resolution?: string } = {
      status,
      resolved_at: new Date().toISOString(),
    };
    if (resolution) patch.resolution = resolution;
    const { error } = await supabase.from("decisions").update(patch).eq("id", d.id);
    if (error) onError?.(); // put it back if the write failed
    setBusy(false);
  }

  return (
    <div
      className="card"
      data-guide-id={d.id}
      data-guide-kind="decision"
      data-guide-status={decisionTint(d)}
      data-guide-actionable={decisionActionable(d) ? "true" : "false"}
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
              onClick={() => setPicked((p) => (p === i ? null : i))}
            >
              {o}
            </button>
          ))}
        </div>
      )}
      <div className="d-foot">
        <span className="ts">{timeAgo(d.created_at)}</span>
        <div className="actions">
          <button className="btn decline" disabled={busy} onClick={() => act("declined")}>
            Decline
          </button>
          <button className="btn approve" disabled={busy} onClick={() => act("approved")}>
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}
