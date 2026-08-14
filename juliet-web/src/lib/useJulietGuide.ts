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
  activeTab: string;
};

/**
 * useJulietGuide — the position layer, tab-aware.
 *
 * She scopes to the ACTIVE tab panel: travels to / parks on cards there, and her
 * queries ignore the (mounted-but-hidden) inactive panels. A parked item persists
 * across tabs — if it isn't in the active tab she rests at the rail dock (retaining
 * the pin) and re-parks when you return to a tab that shows it. Resolution is told
 * apart from "just not this tab" by checking whether the item still exists anywhere
 * in the app (any panel) and is still actionable. All Branch-2 behavior is intact:
 * stay-until-resolved, advance, reference brief-show, urgent self-park, toggle,
 * reduced-motion. Pure UI — reads the DOM and the mood bus, never writes to the DB.
 */
export function useJulietGuide({ stageRef, guideRef, bubbleRef, activeTab }: Refs) {
  const [move, setMoveState] = useState<boolean>(readMove);
  const moveRef = useRef(move);
  moveRef.current = move;

  const reducedRef = useRef(false);
  // The actionable card she's holding (the pin). Persists across tabs until resolved.
  const parkedRef = useRef<{ id: string; kind: string; urgent: boolean } | null>(null);
  // The element she's currently positioned at (parked-visible OR mid-reference-visit).
  const atRef = useRef<HTMLElement | null>(null);
  const returnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectRef = useRef<(el: HTMLElement, src: 'click' | 'urgent') => void>(() => {});

  const setMove = useCallback((v: boolean) => {
    setMoveState(v);
    try { localStorage.setItem(LS_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  }, []);

  // ---- scope: the active tab's panel (fallback to the whole stage) --------
  const scopeRoot = useCallback((): HTMLElement | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    return (stage.querySelector('.cc-panel[data-active="true"]') as HTMLElement | null) ?? stage;
  }, [stageRef]);
  const findEl = useCallback(
    (id: string) => scopeRoot()?.querySelector(`[data-guide-id="${CSS.escape(id)}"]`) as HTMLElement | null,
    [scopeRoot],
  );
  const findAnywhere = useCallback(
    (id: string) => stageRef.current?.querySelector(`[data-guide-id="${CSS.escape(id)}"]`) as HTMLElement | null,
    [stageRef],
  );
  const inActiveScope = useCallback((el: HTMLElement | null) => !!el && !!scopeRoot()?.contains(el), [scopeRoot]);
  // Highest-priority unresolved urgent card in the ACTIVE tab (DOM order = priority).
  const findUrgent = useCallback((): HTMLElement | null => {
    const els = Array.from(scopeRoot()?.querySelectorAll('[data-guide-id]') || []) as HTMLElement[];
    for (const el of els) { if (classify(el)?.urgent) return el; }
    return null;
  }, [scopeRoot]);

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

  // follow=true → instant (re-anchor); false → glide, or fade/teleport under reduced motion.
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

  // ---- positioning primitives -------------------------------------------
  // Position her at an element (tint/point/highlight). No bubble, no parking.
  const placeAt = useCallback((el: HTMLElement, follow: boolean): CardInfo | null => {
    const c = classify(el);
    if (!c) return null;
    clearSel();
    el.classList.add('jg-sel');
    juliet.setTint(c.status);
    if (travelAllowed()) { place(yFor(el), follow); juliet.setPose('pointing'); }
    else { place(0, follow); juliet.setPose('none'); }
    atRef.current = el;
    return c;
  }, [clearSel, place, travelAllowed, yFor]);

  const goTo = useCallback((el: HTMLElement, proactive: boolean): CardInfo | null => {
    const c = placeAt(el, false);
    if (!c) return null;
    const text = (proactive ? 'Heads up — this just went urgent. ' : '') + (STATUS_LINE[c.status] || '');
    if (text.trim()) showBubble(text, proactive ? 3600 : 2200);
    return c;
  }, [placeAt, showBubble]);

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

  // Rest at the rail dock but KEEP the pin (parked item isn't in this tab).
  const dockRetain = useCallback(() => {
    if (bubbleTimer.current) { clearTimeout(bubbleTimer.current); bubbleTimer.current = null; }
    bubbleRef.current?.classList.remove('show');
    clearSel();
    juliet.setTint('neutral');
    juliet.setPose('none');
    place(0, false);
    atRef.current = null;
  }, [bubbleRef, clearSel, place]);

  const advance = useCallback(() => {
    parkedRef.current = null;
    const u = findUrgent();
    if (u) selectRef.current(u, 'urgent');
    else home();
  }, [findUrgent, home]);

  // Re-evaluate where the pinned item should put her, given the active tab.
  const reEvaluate = useCallback(() => {
    const p = parkedRef.current;
    if (!p) return;
    const inScope = findEl(p.id);
    if (inScope && classify(inScope)?.actionable) {
      const wasThere = atRef.current?.dataset.guideId === p.id && inActiveScope(atRef.current);
      placeAt(inScope, wasThere); // instant re-anchor if already here, glide if arriving
      return;
    }
    const anywhere = findAnywhere(p.id);
    if (!anywhere || !classify(anywhere)?.actionable) { advance(); return; } // resolved
    dockRetain(); // exists & actionable, just not in this tab
  }, [findEl, findAnywhere, inActiveScope, placeAt, advance, dockRetain]);

  const returnToPost = useCallback(() => {
    if (returnTimer.current) { clearTimeout(returnTimer.current); returnTimer.current = null; }
    if (parkedRef.current) reEvaluate();
    else home();
  }, [reEvaluate, home]);

  const select = useCallback((el: HTMLElement, source: 'click' | 'urgent') => {
    if (returnTimer.current) { clearTimeout(returnTimer.current); returnTimer.current = null; }
    const c = classify(el);
    if (!c) return;
    if (c.actionable) {
      parkedRef.current = { id: c.id, kind: c.kind, urgent: c.urgent };
      goTo(el, source === 'urgent');
    } else {
      goTo(el, false); // reference — brief show, then back to post
      returnTimer.current = setTimeout(() => returnToPost(), REFERENCE_MS);
    }
  }, [goTo, returnToPost]);
  selectRef.current = select;

  const reanchor = useCallback(() => {
    const at = atRef.current;
    if (!at || !inActiveScope(at)) return;
    if (travelAllowed()) place(yFor(at), true);
    else place(0, true);
  }, [inActiveScope, place, travelAllowed, yFor]);

  // One reconciler for every "something changed" trigger (realtime, tab switch, toggle).
  const sync = useCallback(() => {
    if (parkedRef.current) { reEvaluate(); return; }
    const at = atRef.current;
    if (at && !inActiveScope(at)) returnToPost();
    else if (at) reanchor();
  }, [reEvaluate, returnToPost, reanchor, inActiveScope]);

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
      if (target) select(target, 'click');
      else if (e.type === 'click' && !parkedRef.current) home();
    };
    const onScroll = () => reanchor();
    const onResize = () => reanchor();

    stage.addEventListener('click', onActivate);
    stage.addEventListener('focusin', onActivate);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);

    const mo = new MutationObserver(() => sync());
    mo.observe(stage, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-guide-status', 'data-guide-actionable', 'data-active'],
    });

    return () => {
      stage.removeEventListener('click', onActivate);
      stage.removeEventListener('focusin', onActivate);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      mo.disconnect();
    };
  }, [stageRef, select, home, reanchor, sync]);

  // Proactive urgent (RED flag / urgent decision via realtime): come to it on her own.
  useEffect(() => {
    const off = juliet.onUrgent(({ id }) => {
      let tries = 0;
      const tick = () => {
        const anywhere = findAnywhere(id);
        if (anywhere) {
          // Re-check on arrival: still genuinely urgent, and don't preempt an urgent
          // she's already holding.
          if (classify(anywhere)?.urgent && !(parkedRef.current && parkedRef.current.urgent)) {
            parkedRef.current = { id, kind: anywhere.dataset.guideKind || '', urgent: true };
            const inScope = findEl(id);
            if (inScope) goTo(inScope, true); // it's in the active tab → travel + heads-up
            else dockRetain(); // pinned; she'll travel when you open the tab that shows it
          }
          return;
        }
        if (++tries < 30) setTimeout(tick, 200); // up to ~6s for the row to render
      };
      tick();
    });
    return off;
  }, [findAnywhere, findEl, goTo, dockRetain]);

  // On Home (load OR returning to it): proactively park on the top item — but ONLY
  // if it's a genuine open urgent (red + actionable). The Home feed sorts urgents
  // first, so the top urgent is the #1 item. Non-urgent tops just rest at the dock
  // (restraint: they wait for a click). Reuses the urgent-summon path (select
  // 'urgent') so she arrives red + pointing, with the same actionable/urgent guard
  // that keeps a since-resolved item from pulling her. Polls until the feed renders,
  // so pre-existing urgents already in the data on load are covered too.
  const attendTopUrgentOnHome = useCallback(() => {
    let cancelled = false;
    let tries = 0;
    const tick = () => {
      if (cancelled) return;
      if (parkedRef.current || atRef.current) return; // already pinned or mid-visit — leave her be
      const root = scopeRoot();
      if (!root || root.getAttribute("data-cc-home") !== "true") return; // Home only
      const u = findUrgent(); // top urgent in the active (Home) scope
      if (u && classify(u)?.urgent) { selectRef.current(u, "urgent"); return; }
      if (++tries < 20) setTimeout(tick, 200); // ~4s for the feed to finish loading
    };
    tick();
    return () => { cancelled = true; };
  }, [scopeRoot, findUrgent]);

  // Tab switch → re-anchor to the visible cards; then, on Home, maybe attend #1 urgent.
  useEffect(() => {
    sync();
    return attendTopUrgentOnHome();
  }, [activeTab, sync, attendTopUrgentOnHome]);
  // Toggle changes → dock (off) or re-travel (on) to her current spot.
  useEffect(() => { sync(); }, [move, sync]);

  return { move, setMove };
}
