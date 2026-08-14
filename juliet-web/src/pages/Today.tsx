import { useAuth } from "../lib/auth";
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
          {/* Juliet assistant chip — mount point for the persona voice/avatar later. */}
          <div className="assistant" title="Your assistant — voice & face plug in here">
            <div className="avatar">J</div>
            <span className="nm">Juliet</span>
          </div>
          {user?.email && <span className="email">{user.email}</span>}
          <button className="signout" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      <main>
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
