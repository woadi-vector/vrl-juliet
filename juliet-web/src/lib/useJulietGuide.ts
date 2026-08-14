import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { juliet, type Tint } from './juliet-mood';

// Persisted movement toggle. ON by default; '0' means the user turned travel off.
const LS_KEY = 'juliet.guide.move';
// Below this viewport width there's no room for the left gutter, so she docks and
// only tints (no travel) — kept in sync with the CSS media query in index.css.
const BREAKPOINT = 760;
const GLIDE = 'transform .7s cubic-bezier(.3,.9,.3,1)';
const REFERENCE_MS = 2500; // a reference card gets a brief show, then she leaves

const STATUS_LINE: Record<Tint, string> = {
  green: 'On track — you’re good here.',
  amber: 'This one’s at risk — worth a look.',
  red: 'This is urgent — it needs you.',
  neutral: '',
};

function readMove(): boolean {
  try { return localStorage.getItem(LS_KEY) !== '0'; } catch { return true; }
}

type CardInfo = { id: string; kind: string; status: Tint; actionable: boolean; urgent: boolean };

// Read a card's guide metadata. `urgent` = an actionable item at red level (a RED
// flag or a high-urgency decision) — the only kind she attends unprompted.
function classify(el: HTMLElement | null): CardInfo | null {
  if (!el) return null;
  const status = (el.dataset.guideStatus as Tint) || 'neutral';
  const actionable = el.dataset.guideActionable === 'true';
  return {
    id: el.dataset.guideId || '',
    kind: el.dataset.guideKind || '',
    status,
    actionable,
    urgent: actionable && status === 'red',
  };
}

type Refs = {
  stageRef: RefObject<HTMLElement | null>;
  guideRef: RefObject<HTMLDivElement | null>;
  bubbleRef: RefObject<HTMLDivElement | null>;
};

/**
 * useJulietGuide — the position layer, with a "stay until resolved" rhythm.
 *
 * On an ACTIONABLE card (a pending decision, an open/unacked flag) — via click or a
 * genuine urgent — she travels, tints, points, and PARKS with no timer. She leaves
 * only when that card resolves (its status flips or it leaves the DOM), then advances
 * to the next urgent item if any, else returns home. A REFERENCE card (green /
 * acknowledged / opportunity) gets a brief ~2.5s show, then she returns to her post
 * (the parked item if one's open, else home). Urgent is strongest: it self-parks and
 * pulls her off a lesser item. She never auto-wanders to non-urgent actionable cards.
 * Pure UI — reads the DOM and the mood bus, never writes to the DB.
 */
export function useJulietGuide({ stageRef, guideRef, bubbleRef }: Refs) {
  const [move, setMoveState] = useState<boolean>(readMove);
  const moveRef = useRef(move);
  moveRef.current = move;

  const reducedRef = useRef(false);
  // The actionable card she's holding at (stays until resolved). null = at post/home.
  const parkedRef = useRef<{ id: string; kind: string; urgent: boolean } | null>(null);
  // The element she's currently positioned at (parked OR mid-reference-visit).
  const atRef = useRef<HTMLElement | null>(null);
  const returnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Indirection so the mutually-recursive handlers can call each other with stable ids.
  const fns = useRef({
    select: (_el: HTMLElement, _src: 'click' | 'urgent') => {},
    returnToPost: () => {},
    advance: () => {},
    home: () => {},
  });

  const setMove = useCallback((v: boolean) => {
    setMoveState(v);
    try { localStorage.setItem(LS_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  }, []);

  // ---- geometry ----------------------------------------------------------
  const yFor = useCallback((el: HTMLElement): number => {
    const stage = stageRef.current, guide = guideRef.current;
    if (!stage || !guide) return 0;
    const s = stage.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    const gh = guide.offsetHeight || 60;
    return Math.max(0, c.top - s.top + c.height / 2 - gh / 2);
  }, [stageRef, guideRef]);

  const travelAllowed = useCallback(
    () => moveRef.current && window.innerWidth >= BREAKPOINT,
    [],
  );

  const place = useCallback((y: number, follow: boolean) => {
    const guide = guideRef.current;
    if (!guide) return;
    if (follow) { guide.style.transition = 'none'; guide.style.transform = `translateY(${y}px)`; return; }
    if (reducedRef.current) {
      guide.style.transition = 'opacity .18s ease';
      guide.style.opacity = '0';
      setTimeout(() => {
        if (!guideRef.current) return;
        guideRef.current.style.transition = 'none';
        guideRef.current.style.transform = `translateY(${y}px)`;
        guideRef.current.style.opacity = '1';
      }, 130);
    } else {
      guide.style.transition = GLIDE;
      guide.style.transform = `translateY(${y}px)`;
    }
  }, [guideRef]);

  const clearSel = useCallback(() => {
    stageRef.current?.querySelectorAll('.jg-sel').forEach((e) => e.classList.remove('jg-sel'));
  }, [stageRef]);

  const showBubble = useCallback((text: string, ms: number) => {
    const b = bubbleRef.current;
    if (!b) return;
    if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
    b.textContent = text;
    b.classList.add('show');
    if (ms > 0) bubbleTimer.current = setTimeout(() => b.classList.remove('show'), ms);
  }, [bubbleRef]);

  const findEl = useCallback(
    (id: string) => stageRef.current?.querySelector(`[data-guide-id="${CSS.escape(id)}"]`) as HTMLElement | null,
    [stageRef],
  );

  // The highest-priority unresolved urgent card currently rendered (DOM order = priority).
  const findUrgent = useCallback((): HTMLElement | null => {
    const els = Array.from(stageRef.current?.querySelectorAll('[data-guide-id]') || []) as HTMLElement[];
    for (const el of els) { if (classify(el)?.urgent) return el; }
    return null;
  }, [stageRef]);

  // ---- positioning primitives -------------------------------------------
  // Position her at an element with tint/point/bubble. Sets no timer, no parking.
  const goTo = useCallback((el: HTMLElement, proactive: boolean): CardInfo | null => {
    const c = classify(el);
    if (!c) return null;
    clearSel();
    el.classList.add('jg-sel');
    juliet.setTint(c.status);
    if (travelAllowed()) { place(yFor(el), false); juliet.setPose('pointing'); }
    else { place(0, false); juliet.setPose('none'); }
    atRef.current = el;
    const text = (proactive ? 'Heads up — this just went urgent. ' : '') + (STATUS_LINE[c.status] || '');
    if (text.trim()) showBubble(text, proactive ? 3600 : 2200);
    return c;
  }, [clearSel, place, showBubble, travelAllowed, yFor]);

  const home = useCallback(() => {
    if (returnTimer.current) { clearTimeout(returnTimer.current); returnTimer.current = null; }
    if (bubbleTimer.current) { clearTimeout(bubbleTimer.current); bubbleTimer.current = null; }
    bubbleRef.current?.classList.remove('show');
    clearSel();
    juliet.setTint('neutral');
    juliet.setPose('none');
    place(0, false);
    parkedRef.current = null;
    atRef.current = null;
  }, [bubbleRef, clearSel, place]);

  // Return to her post: the parked actionable item if it's still open, else home.
  const returnToPost = useCallback(() => {
    if (returnTimer.current) { clearTimeout(returnTimer.current); returnTimer.current = null; }
    const p = parkedRef.current;
    const el = p ? findEl(p.id) : null;
    if (el && classify(el)?.actionable) { goTo(el, false); }
    else { parkedRef.current = null; home(); }
  }, [findEl, goTo, home]);

  // The parked item resolved — move on to the next urgent item, else home.
  const advance = useCallback(() => {
    parkedRef.current = null;
    const u = findUrgent();
    if (u) fns.current.select(u, 'urgent');
    else home();
  }, [findUrgent, home]);

  // Attend a card. Actionable → park (no timer). Reference → brief show → return to post.
  const select = useCallback((el: HTMLElement, source: 'click' | 'urgent') => {
    if (returnTimer.current) { clearTimeout(returnTimer.current); returnTimer.current = null; }
    const c = goTo(el, source === 'urgent');
    if (!c) return;
    if (c.actionable) {
      parkedRef.current = { id: c.id, kind: c.kind, urgent: c.urgent };
    } else {
      returnTimer.current = setTimeout(() => fns.current.returnToPost(), REFERENCE_MS);
    }
  }, [goTo]);

  fns.current = { select, returnToPost, advance, home };

  // Follow the current target during scroll / resize (instant, no glide).
  const reanchor = useCallback(() => {
    const at = atRef.current;
    if (!at || !document.contains(at)) return;
    if (travelAllowed()) place(yFor(at), true);
    else place(0, true);
  }, [place, travelAllowed, yFor]);

  // ---- effects -----------------------------------------------------------
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedRef.current = mq.matches;
    const on = () => { reducedRef.current = mq.matches; };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const onActivate = (e: Event) => {
      const target = (e.target as HTMLElement | null)?.closest('[data-guide-id]') as HTMLElement | null;
      if (target) {
        select(target, 'click');
      } else if (e.type === 'click' && !parkedRef.current) {
        home(); // clicked empty space — dismiss, unless she's parked on an open item
      }
    };
    const onScroll = () => reanchor();
    const onResize = () => reanchor();

    stage.addEventListener('click', onActivate);
    stage.addEventListener('focusin', onActivate);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);

    // Detachment + advance: watch for the parked card resolving — either its
    // actionable flag flips off (acknowledged/closed) or it leaves the DOM — using
    // the same realtime-driven re-renders the sections already do.
    const mo = new MutationObserver(() => {
      const p = parkedRef.current;
      if (p) {
        const el = findEl(p.id);
        if (!el || !classify(el)?.actionable) { advance(); return; }
      }
      const at = atRef.current;
      if (at && !document.contains(at)) { returnToPost(); return; }
      reanchor();
    });
    mo.observe(stage, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-guide-status', 'data-guide-actionable'],
    });

    return () => {
      stage.removeEventListener('click', onActivate);
      stage.removeEventListener('focusin', onActivate);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      mo.disconnect();
    };
  }, [stageRef, select, home, reanchor, advance, returnToPost, findEl]);

  // Proactive urgent (RED flag / urgent decision arriving via realtime): she comes to
  // it on her own — unless she's already holding an urgent item (finish that first;
  // advance() will pick this one up next). The card renders after a refetch, so poll.
  useEffect(() => {
    const off = juliet.onUrgent(({ kind, id }) => {
      let tries = 0;
      const tick = () => {
        const el = stageRef.current?.querySelector(
          `[data-guide-kind="${kind}"][data-guide-id="${CSS.escape(id)}"]`,
        ) as HTMLElement | null;
        if (el) {
          // Re-check on arrival: if it was acknowledged/closed/resolved before she
          // got here, it's no longer urgent — don't attend it at all (never dwell on
          // an already-handled card). And never preempt an urgent she's holding.
          if (classify(el)?.urgent && !(parkedRef.current && parkedRef.current.urgent)) {
            select(el, 'urgent');
          }
          return;
        }
        if (++tries < 30) setTimeout(tick, 200); // up to ~6s for the row to render
      };
      tick();
    });
    return off;
  }, [stageRef, select]);

  // Toggle changes: off docks her (keeps tint/park); on re-travels to her current spot.
  useEffect(() => {
    const at = atRef.current;
    if (!at || !document.contains(at)) return;
    if (move && window.innerWidth >= BREAKPOINT) {
      place(yFor(at), false);
      juliet.setPose('pointing');
    } else {
      place(0, false);
      juliet.setPose('none');
    }
  }, [move, place, yFor]);

  return { move, setMove };
}
