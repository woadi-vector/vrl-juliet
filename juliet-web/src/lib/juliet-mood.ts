// Tiny mood bus for the Juliet avatar. No deps. UI-only — never writes to the DB.
export type Mood = 'idle' | 'thinking' | 'speaking' | 'happy' | 'alert' | 'celebrate';
// Status tint — a SECOND axis, fully independent of mood. Neutral = her usual cyan.
export type Tint = 'neutral' | 'green' | 'amber' | 'red';
// Pose — also independent of mood. `pointing` reaches her hand toward a card.
export type Pose = 'none' | 'pointing';
export interface MoodState {
  mood: Mood;
  bubble?: string | null;
  badge?: string | null;
  tint: Tint;
  pose: Pose;
}

// A card the guide should travel to on its own (urgent only). This is NOT part of
// MoodState — it's a one-shot signal the position layer (Today.tsx) listens for,
// reusing the realtime events already wired in useJulietRealtime.
export interface UrgentTarget {
  kind: 'decision' | 'readiness';
  id: string;
}

let state: MoodState = { mood: 'idle', bubble: null, badge: null, tint: 'neutral', pose: 'none' };
const listeners = new Set<(s: MoodState) => void>();
const urgentListeners = new Set<(t: UrgentTarget) => void>();
let holdTimer: ReturnType<typeof setTimeout> | null = null;

function emit() { const snap = { ...state }; listeners.forEach((l) => l(snap)); }
function set(mood: Mood, opts: { bubble?: string | null; badge?: string | null } = {}) {
  if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
  // mood/bubble/badge change; tint + pose are a separate axis and are preserved.
  state = { ...state, mood, bubble: opts.bubble ?? null, badge: opts.badge ?? null };
  emit();
}
function hold(ms: number, then: () => void) { if (holdTimer) clearTimeout(holdTimer); holdTimer = setTimeout(then, ms); }

export const juliet = {
  subscribe(l: (s: MoodState) => void) { listeners.add(l); l({ ...state }); return () => { listeners.delete(l); }; },
  get() { return { ...state }; },
  idle() { set('idle'); },
  thinking() { set('thinking'); },
  say(text: string, endMood: Mood = 'happy') {
    set('speaking', { bubble: text });
    hold(Math.min(6000, 1200 + text.length * 35), () => {
      set(endMood, { bubble: text });
      hold(1600, () => set('idle'));
    });
  },
  sweep() { set('thinking'); hold(2600, () => juliet.say('Sweep done — I went through your tasks, calendar, and opportunities.')); },
  decision(msg = 'A decision needs you.') { juliet.say(msg); },
  approved(msg = 'Done — I took care of it.') { juliet.say(msg); },
  opportunity(msg = 'New opportunity on SAM.gov.') { juliet.say(msg); },
  redFlag(msg = 'RED flag — escalating now.') { set('alert', { bubble: msg }); hold(4200, () => set('idle')); },
  celebrate(badge: string) { set('celebrate', { badge }); hold(3200, () => set('idle')); },

  // --- Second axis: status tint + pose. Independent of mood; never auto-reset by
  // a mood change, so the guide can hold a red tint while she also speaks/points. ---
  setTint(tint: Tint) { if (state.tint === tint) return; state = { ...state, tint }; emit(); },
  setPose(pose: Pose) { if (state.pose === pose) return; state = { ...state, pose }; emit(); },

  // --- Urgent guide signal: emitted from useJulietRealtime on RED flags / urgent
  // decisions, consumed by the position layer so she travels there on her own. ---
  signalUrgent(target: UrgentTarget) { urgentListeners.forEach((l) => l(target)); },
  onUrgent(l: (t: UrgentTarget) => void) { urgentListeners.add(l); return () => { urgentListeners.delete(l); }; },
};
