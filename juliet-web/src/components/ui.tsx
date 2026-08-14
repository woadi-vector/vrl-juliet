import type { ReactNode } from "react";

// Section header — the VRL deck motif: a cyan-bright vertical rule with a dot on
// top, the label in tracked cyan caps, and a navy count pill when there's a count.
export function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="sec">
        <div className="sec-l">
          <span className="rule" />
          <span className="lbl">{title}</span>
          {typeof count === "number" && count > 0 && <span className="count">{count}</span>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`.trim()}>{children}</div>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

// Urgency pill — dot + word, never color alone. urgent→red, review/normal→amber,
// low→green (per the design spec; status color is reserved for this).
export function UrgencyPill({ urgency }: { urgency: "low" | "normal" | "high" }) {
  const map = {
    high: ["urgent", "Urgent"],
    normal: ["review", "Review"],
    low: ["low", "Low"],
  } as const;
  const [cls, label] = map[urgency];
  return (
    <span className={`pill ${cls}`}>
      <span className="dot" />
      {label}
    </span>
  );
}
