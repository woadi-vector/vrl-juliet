import { useRef, useState, type ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { JulietAvatar } from "../components/JulietAvatar";
import { useJulietRealtime } from "../lib/useJulietRealtime";
import { useJulietGuide } from "../lib/useJulietGuide";
import { useCounts } from "../lib/useCounts";
import { Tabs, type TabDef } from "../components/Tabs";
import { AskJuliet } from "../sections/AskJuliet";
import { NeedsYou } from "../sections/NeedsYou";
import { Readiness } from "../sections/Readiness";
import { Decisions } from "../sections/Decisions";
import { Notifications } from "../sections/Notifications";
import { Opportunities } from "../sections/Opportunities";
import { RecentCalls } from "../sections/RecentCalls";

function todayLabel(): string {
  return new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

// Panels stay mounted (data persists, guide re-parks smoothly); only the active one
// is shown. The active panel carries data-active="true" — the guide scopes to it.
function Panel({
  tab,
  active,
  home,
  children,
}: {
  tab: string;
  active: string;
  home?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="cc-panel"
      data-active={tab === active ? "true" : "false"}
      data-cc-home={home ? "true" : undefined}
    >
      {children}
    </div>
  );
}

export function Today() {
  const { user, signOut } = useAuth();
  useJulietRealtime(); // read-only: subscribe once so the avatar reacts to live rows

  const [tab, setTab] = useState("needs");
  const counts = useCounts();

  const stageRef = useRef<HTMLElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const { move, setMove } = useJulietGuide({ stageRef, guideRef, bubbleRef, activeTab: tab });

  const TABS: TabDef[] = [
    { key: "needs", label: "Needs you", count: counts.needs },
    { key: "decisions", label: "Decisions", count: counts.decisions },
    { key: "readiness", label: "Readiness", count: counts.readiness },
    { key: "opportunities", label: "Opportunities", count: counts.opportunities },
    { key: "calls", label: "Calls", count: counts.calls },
    { key: "notifications", label: "Notifications", count: counts.notifications },
  ];

  return (
    <div className="wrap">
      <header className="top">
        <div className="brand">
          <div className="mark">
            {/* VRL mark */}
            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M4 5l8 14 8-14"
                stroke="#29ABE2"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="M9 4l4 5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
          <div>
            <h1>Command Center</h1>
            <div className="sub">{todayLabel()} · Vector Research Labs</div>
          </div>
        </div>
        <div className="who">
          <label className="jtoggle" title="Juliet travels to what you open">
            <input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} />
            Juliet guides me
          </label>
          {/* Juliet name chip — a static mark; her single animated presence is the rail guide. */}
          <div className="assistant" title="Your assistant">
            <span className="assistant-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16">
                <circle cx="12" cy="12" r="11" fill="#0E2135" />
                <circle cx="12" cy="7" r="2.3" fill="#29ABE2" />
                <path d="M8 14.5 Q12 17.5 16 14.5" fill="none" stroke="#29ABE2" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </span>
            <span className="nm">Juliet</span>
          </div>
          {user?.email && <span className="email">{user.email}</span>}
          <button className="signout" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      {/* Ask Juliet stays persistent above the tabs — reachable from every tab, so her
          dock mood reactions (thinking → speaking → idle) fire no matter where you are. */}
      <AskJuliet />

      <Tabs tabs={TABS} active={tab} onSelect={setTab} />

      <main className="stage" ref={stageRef}>
        {/* Juliet's single presence: the rail guide. Docks here; travels within the
            active tab; rests here (retaining her pin) when her item is on another tab. */}
        <div className="jguide" ref={guideRef} aria-hidden="true">
          <JulietAvatar guide size={60} showBubble />
          <div className="jguide-bubble" ref={bubbleRef} />
        </div>

        <Panel tab="needs" active={tab} home><NeedsYou /></Panel>
        <Panel tab="decisions" active={tab}><Decisions /></Panel>
        <Panel tab="readiness" active={tab}><Readiness /></Panel>
        <Panel tab="opportunities" active={tab}><Opportunities /></Panel>
        <Panel tab="calls" active={tab}><RecentCalls /></Panel>
        <Panel tab="notifications" active={tab}><Notifications /></Panel>
      </main>
    </div>
  );
}
