import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { Opportunity } from "../lib/types";
import { closesLabel, daysUntil } from "../lib/format";
import { Section, Card, EmptyState } from "../components/ui";

const WINDOWS = [30, 60, 90, 0] as const; // 0 = show all
type Window = (typeof WINDOWS)[number];

const SOURCE_LABEL: Record<Opportunity["source"], string> = {
  sam: "SAM.gov",
  sbir: "SBIR",
  grants: "Grants.gov",
};

function setAsideLabel(setAside: string | null): string | null {
  if (!setAside) return null;
  return /sdvosb/i.test(setAside) ? "SDVOSB set-aside" : setAside;
}

export function Opportunities() {
  const [rows, setRows] = useState<Opportunity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [win, setWin] = useState<Window>(60);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("opportunities")
      .select(
        "id, source, title, agency, url, close_date, set_aside, naics, summary, fit_score, status, created_at",
      )
      .eq("status", "new")
      .order("close_date", { ascending: true, nullsFirst: false });
    if (error) setError(error.message);
    else {
      setError(null);
      setRows(data as Opportunity[]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // "closes-in-N-days": keep opps whose close date is within the window (and not
  // already past). win === 0 shows everything, including undated.
  const visible = (rows ?? []).filter((o) => {
    if (win === 0) return true;
    if (!o.close_date) return false;
    const n = daysUntil(o.close_date);
    return n >= 0 && n <= win;
  });

  return (
    <Section
      title="New Opportunities"
      count={visible.length}
      action={
        <div className="sec-r">
          <select value={win} onChange={(e) => setWin(Number(e.target.value) as Window)}>
            <option value={30}>closing ≤ 30d</option>
            <option value={60}>closing ≤ 60d</option>
            <option value={90}>closing ≤ 90d</option>
            <option value={0}>all new</option>
          </select>
        </div>
      }
    >
      {error && <Card className="err">Couldn’t load opportunities: {error}</Card>}
      {rows === null && !error && <EmptyState>Loading…</EmptyState>}
      {rows !== null && visible.length === 0 && (
        <EmptyState>
          {win === 0 ? "No new opportunities." : `Nothing new closing within ${win} days.`}
        </EmptyState>
      )}
      {visible.map((o) => {
        const soon = o.close_date != null && daysUntil(o.close_date) <= 14;
        const setAside = setAsideLabel(o.set_aside);
        return (
          <div
            className="opp"
            key={o.id}
            data-guide-id={o.id}
            data-guide-kind="opportunity"
            data-guide-status={soon ? "amber" : "green"}
            // Opportunities are reference — nothing to approve here, just a heads-up.
            data-guide-actionable="false"
            tabIndex={0}
          >
            <div>
              <div className="ot">
                {o.url ? (
                  <a href={o.url} target="_blank" rel="noreferrer">
                    {o.title}
                  </a>
                ) : (
                  o.title
                )}
              </div>
              {o.agency && <div className="oa">{o.agency}</div>}
              <div className="tags">
                <span className="tag src">{SOURCE_LABEL[o.source]}</span>
                {setAside && <span className="tag setaside">{setAside}</span>}
              </div>
            </div>
            <div className="opp-r">
              <div className={`closes ${soon ? "soon" : "ok"}`}>{closesLabel(o.close_date)}</div>
              {o.fit_score != null && (
                <div className="fit">
                  fit <b>{o.fit_score}</b>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </Section>
  );
}
