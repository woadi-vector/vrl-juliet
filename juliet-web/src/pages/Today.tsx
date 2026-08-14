import { useRef } from "react";
import { useAuth } from "../lib/auth";
import { JulietAvatar } from "../components/JulietAvatar";
import { useJulietRealtime } from "../lib/useJulietRealtime";
import { useJulietGuide } from "../lib/useJulietGuide";
import { AskJuliet } from "../sections/AskJuliet";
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

export function Today() {
  const { user, signOut } = useAuth();
  useJulietRealtime(); // read-only: subscribe once so the avatar reacts to live rows

  // Position layer for the traveling guide. She lives in the card column's left
  // gutter and glides beside whatever card you open. Read-only UI, no DB writes.
  const stageRef = useRef<HTMLElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const { move, setMove } = useJulietGuide({ stageRef, guideRef, bubbleRef });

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
          {/* Movement toggle — on by default, persisted. Off = she stays docked. */}
          <label className="jtoggle" title="Juliet travels to what you open">
            <input
              type="checkbox"
              checked={move}
              onChange={(e) => setMove(e.target.checked)}
            />
            Juliet guides me
          </label>
          {/* Juliet assistant chip — the calm brand avatar (mood only). */}
          <div className="assistant" title="Your assistant">
            <JulietAvatar size={30} />
            <span className="nm">Juliet</span>
          </div>
          {user?.email && <span className="email">{user.email}</span>}
          <button className="signout" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      <main className="stage" ref={stageRef}>
        {/* The traveling guide. Absolutely positioned; the hook drives translateY.
            Decorative/guidance — hidden from assistive tech (the cards are the content). */}
        <div className="jguide" ref={guideRef} aria-hidden="true">
          <JulietAvatar guide size={60} showBubble={false} />
          <div className="jguide-bubble" ref={bubbleRef} />
        </div>

        <AskJuliet />
        <Readiness />
        <Decisions />
        <Notifications />
        <Opportunities />
        <RecentCalls />
      </main>
    </div>
  );
}
