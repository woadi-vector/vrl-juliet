import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { juliet, type Tint } from './juliet-mood';

// Persisted movement toggle. ON by default; '0' means the user turned travel off.
const LS_KEY = 'juliet.guide.move';
// Below this viewport width there's no room for the left gutter, so she docks and
// only tints (no travel) — kept in sync with the CSS media query in index.css.
const BREAKPOINT = 760;
const GLIDE = 'transform .7s cubic-bezier(.3,.9,.3,1)';

const STATUS_LINE: Record<Tint, string> = {
  green: 'On track — you’re good here.',
  amber: 'This one’s at risk — worth a look.',
  red: 'This is urgent — it needs you.',
  neutral: '',
};

function readMove(): boolean {
  try { return localStorage.getItem(LS_KEY) !== '0'; } catch { return true; }
}

type Refs = {
  stageRef: RefObject<HTMLElement | null>;
  guideRef: RefObject<HTMLDivElement | null>;
  bubbleRef: RefObject<HTMLDivElement | null>;
};

/**
 * useJulietGuide — the position layer. Turns the gutter avatar into a traveling
 * guide: she glides beside the card you click/focus, wears its status color, points,
 * and returns home. Urgent items (RED flags / urgent decisions, via the realtime
 * events already wired in useJulietRealtime) she comes to on her own and stays until
 * acknowledged. Pure UI — reads the DOM and the mood bus, never writes to the DB.
 */
export function useJulietGuide({ stageRef, guideRef, bubbleRef }: Refs) {
  const [move, setMoveState] = useState<boolean>(readMove);
  // Live mirror of `move` for use inside stable listeners without re-binding them.
  const moveRef = useRef(move);
  moveRef.current = move;

  const reducedRef = useRef(false);
  // Current target: the card she's attending to, its status, and whether she's
  // pinned there (proactive urgent — stays put until the card is acknowledged).
  const cur = useRef<{ el: HTMLElement | null; status: Tint; pinned: boolean }>({
    el: null, status: 'neutral', pinned: false,
  });
  const returnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  // Move the figure. `follow` (scroll/resize) updates instantly; a fresh selection
  // glides — or, under reduced motion, fades out and teleports in.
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

  // ---- home / select -----------------------------------------------------
  const home = useCallback(() => {
    if (returnTimer.current) { clearTimeout(returnTimer.current); returnTimer.current = null; }
    if (bubbleTimer.current) { clearTimeout(bubbleTimer.current); bubbleTimer.current = null; }
    bubbleRef.current?.classList.remove('show');
    clearSel();
    juliet.setTint('neutral');
    juliet.setPose('none');
    place(0, false);
    cur.current = { el: null, status: 'neutral', pinned: false };
  }, [bubbleRef, clearSel, place]);

  const select = useCallback((el: HTMLElement, proactive: boolean) => {
    if (returnTimer.current) { clearTimeout(returnTimer.current); returnTimer.current = null; }
    const status = ((el.dataset.guideStatus as Tint) || 'neutral');
    clearSel();
    el.classList.add('jg-sel');
    juliet.setTint(status);

    if (travelAllowed()) {
      place(yFor(el), false);
      juliet.setPose('pointing');
    } else {
      // Docked: still wears the color, but no travel and no directional point.
      place(0, false);
      juliet.setPose('none');
    }

    const text = (proactive ? 'Heads up — this just went urgent. ' : '') + (STATUS_LINE[status] || '');
    if (text.trim()) showBubble(text, proactive ? 3600 : 2200);

    cur.current = { el, status, pinned: proactive };
    // Non-urgent visits never linger; urgent stays pinned until acknowledged.
    if (!proactive) returnTimer.current = setTimeout(home, 2500);
  }, [clearSel, home, place, showBubble, travelAllowed, yFor]);

  // Follow the current target during scroll / resize (instant, no glide).
  const reanchor = useCallback(() => {
    const el = cur.current.el;
    if (!el) return;
    if (!document.contains(el)) { home(); return; } // card resolved/removed → go home
    if (travelAllowed()) place(yFor(el), true);
    else place(0, true);
  }, [home, place, travelAllowed, yFor]);

  // ---- effects -----------------------------------------------------------
  // reduced-motion preference (live).
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedRef.current = mq.matches;
    const on = () => { reducedRef.current = mq.matches; };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // click / focus / scroll / resize + card-removal observer.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const onActivate = (e: Event) => {
      const target = e.target as HTMLElement | null;
      const card = target?.closest('[data-guide-id]') as HTMLElement | null;
      if (card) {
        // Clicking/focusing the pinned urgent card IS the acknowledgement.
        cur.current.pinned = false;
        select(card, false);
      } else if (e.type === 'click' && !cur.current.pinned) {
        home(); // clicked empty space — dismiss (unless she's pinned to an urgent item)
      }
    };
    const onScroll = () => reanchor();
    const onResize = () => reanchor();

    stage.addEventListener('click', onActivate);
    stage.addEventListener('focusin', onActivate);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);

    // When the attended card leaves the DOM (resolved/acknowledged), come home.
    const mo = new MutationObserver(() => {
      const el = cur.current.el;
      if (el && !document.contains(el)) home();
    });
    mo.observe(stage, { childList: true, subtree: true });

    return () => {
      stage.removeEventListener('click', onActivate);
      stage.removeEventListener('focusin', onActivate);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      mo.disconnect();
    };
  }, [stageRef, select, home, reanchor]);

  // Proactive urgent: she travels there on her own and pins until acknowledged.
  // The card appears only after its section refetches, so poll briefly for it.
  useEffect(() => {
    const off = juliet.onUrgent(({ kind, id }) => {
      const sel = `[data-guide-kind="${kind}"][data-guide-id="${id}"]`;
      let tries = 0;
      const tick = () => {
        const el = stageRef.current?.querySelector(sel) as HTMLElement | null;
        if (el) { select(el, true); return; }
        if (++tries < 30) setTimeout(tick, 200); // up to ~6s for the row to render
      };
      tick();
    });
    return off;
  }, [stageRef, select]);

  // Toggle changes: turning travel off docks her (keeps the tint/pin); turning it
  // back on re-travels to whatever she's currently attending.
  useEffect(() => {
    const el = cur.current.el;
    if (!el || !document.contains(el)) return;
    if (move && window.innerWidth >= BREAKPOINT) {
      place(yFor(el), false);
      juliet.setPose('pointing');
    } else {
      place(0, false);
      juliet.setPose('none');
    }
  }, [move, place, yFor]);

  return { move, setMove };
}
