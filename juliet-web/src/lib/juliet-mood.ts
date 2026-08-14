// Tiny mood bus for the Juliet avatar. No deps. UI-only — never writes to the DB.
export type Mood = 'idle' | 'thinking' | 'speaking' | 'happy' | 'alert' | 'celebrate';
export interface MoodState { mood: Mood; bubble?: string | null; badge?: string | null; }

let state: MoodState = { mood: 'idle', bubble: null, badge: null };
const listeners = new Set<(s: MoodState) => void>();
let holdTimer: ReturnType<typeof setTimeout> | null = null;

function emit(next: MoodState) { state = next; listeners.forEach((l) => l(state)); }
function set(mood: Mood, opts: { bubble?: string | null; badge?: string | null } = {}) {
  if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
  emit({ mood, bubble: opts.bubble ?? null, badge: opts.badge ?? null });
}
function hold(ms: number, then: () => void) { if (holdTimer) clearTimeout(holdTimer); holdTimer = setTimeout(then, ms); }

export const juliet = {
  subscribe(l: (s: MoodState) => void) { listeners.add(l); l(state); return () => { listeners.delete(l); }; },
  get() { return state; },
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
};
