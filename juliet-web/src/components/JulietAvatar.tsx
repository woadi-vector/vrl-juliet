import { useEffect, useRef } from 'react';
import { useJulietMood } from '../lib/useJulietMood';

/**
 * JulietAvatar — the animated Juliet persona, driven by the mood bus (lib/juliet-mood.ts).
 * Pure UI: it only reads mood state, never writes anything. Mount it in the Command
 * Center header chip. Moods: idle / thinking / speaking / happy / alert / celebrate.
 *
 *   <JulietAvatar size={52} />
 */

type Part = {
  x: number; y: number; vx: number; vy: number; g: number;
  rot: number; vr: number; size: number; color: string; square: boolean;
  life: number; ttl: number;
};

const CSS = `
.ja{position:relative; display:inline-flex; line-height:0}
.ja .ja-fig{display:inline-block; transform-origin:50% 55%; animation:ja-breathe 4.6s ease-in-out infinite}
@keyframes ja-breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.02)}}
.ja .ja-fig svg{display:block; overflow:visible}

.ja .ring{fill:none; stroke:var(--ja-accent,#29ABE2); stroke-width:6; opacity:.9; filter:drop-shadow(0 0 5px color-mix(in srgb, var(--ja-accent,#29ABE2) 55%, transparent)); transition:stroke .4s}
.ja .ring-dash{fill:none; stroke:var(--ja-accent,#29ABE2); stroke-width:6; stroke-linecap:round; opacity:0; stroke-dasharray:40 420; transform-origin:100px 108px}
.ja .ja-fig.thinking .ring{opacity:.25}
.ja .ja-fig.thinking .ring-dash{opacity:1; animation:ja-spin 1.4s linear infinite}
@keyframes ja-spin{to{transform:rotate(360deg)}}

.ja .spark{fill:var(--ja-accent,#29ABE2); transform-box:fill-box; transform-origin:center; filter:drop-shadow(0 0 4px color-mix(in srgb, var(--ja-accent,#29ABE2) 70%, transparent)); transition:fill .4s; animation:ja-spk 3s ease-in-out infinite}
@keyframes ja-spk{0%,100%{opacity:.85}50%{opacity:1}}
.ja .ja-fig.thinking .spark{animation-duration:.7s}

.ja .eye{transform-box:fill-box; transform-origin:center}
.ja .eyes-normal .eye{animation:ja-blink 5s infinite}
@keyframes ja-blink{0%,92%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}
.ja .pupil{fill:#0E2135; transition:transform .12s ease-out}
.ja .ja-fig.thinking .pupil{transform:translateY(-4px)}
.ja .eyes-happy{opacity:0}
.ja .ja-fig.happy .eyes-normal,.ja .ja-fig.celebrate .eyes-normal{opacity:0}
.ja .ja-fig.happy .eyes-happy,.ja .ja-fig.celebrate .eyes-happy{opacity:1}

.ja .mouth-idle{opacity:.9; stroke:var(--ja-accent,#29ABE2)}
.ja .mouth-happy,.ja .mouth-speak{opacity:0}
.ja .ja-fig.happy .mouth-idle,.ja .ja-fig.celebrate .mouth-idle{opacity:0}
.ja .ja-fig.happy .mouth-happy,.ja .ja-fig.celebrate .mouth-happy{opacity:1}
.ja .ja-fig.speaking .mouth-idle{opacity:0}
.ja .ja-fig.speaking .mouth-speak{opacity:1}
.ja .talkmouth{transform-box:fill-box; transform-origin:center; stroke:var(--ja-accent,#29ABE2)}
.ja .ja-fig.speaking .talkmouth{animation:ja-talk .42s ease-in-out infinite}
@keyframes ja-talk{0%{transform:scaleY(.2)}20%{transform:scaleY(.95)}40%{transform:scaleY(.4)}60%{transform:scaleY(1)}80%{transform:scaleY(.5)}100%{transform:scaleY(.25)}}

.ja .hand{transform-box:fill-box; transform-origin:center; transition:transform .3s ease}
.ja .ja-fig.idle .hand-l{animation:ja-bobL 4.6s ease-in-out infinite}
.ja .ja-fig.idle .hand-r{animation:ja-bobR 4.6s ease-in-out infinite}
@keyframes ja-bobL{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@keyframes ja-bobR{0%,100%{transform:translateY(0)}50%{transform:translateY(3px)}}
.ja .ja-fig.speaking .hand-l{animation:ja-gL .58s ease-in-out infinite}
.ja .ja-fig.speaking .hand-r{animation:ja-gR .58s ease-in-out infinite}
@keyframes ja-gL{0%,100%{transform:translateY(2px) rotate(4deg)}50%{transform:translateY(-8px) rotate(-14deg)}}
@keyframes ja-gR{0%,100%{transform:translateY(-8px) rotate(14deg)}50%{transform:translateY(2px) rotate(-4deg)}}
.ja .ja-fig.happy .hand-l,.ja .ja-fig.celebrate .hand-l{transform:translateY(-5px)}
.ja .ja-fig.happy .hand-r,.ja .ja-fig.celebrate .hand-r{animation:ja-wave .45s ease-in-out infinite}
@keyframes ja-wave{0%,100%{transform:translateY(-9px) rotate(-16deg)}50%{transform:translateY(-11px) rotate(18deg)}}
.ja .ja-fig.celebrate .hand-l{animation:ja-waveL .4s ease-in-out infinite; transform:none}
@keyframes ja-waveL{0%,100%{transform:translateY(-9px) rotate(16deg)}50%{transform:translateY(-11px) rotate(-18deg)}}
.ja .ja-fig.thinking .hand-l{transform:translate(46px,-14px) rotate(8deg)}
.ja .ja-fig.alert .hand-l,.ja .ja-fig.alert .hand-r{transform:translateY(-8px)}

.ja .sparkle{opacity:0; fill:#29ABE2}
.ja .ja-fig.happy .sparkle,.ja .ja-fig.celebrate .sparkle{animation:ja-pop 1.1s ease}
.ja .sparkle:nth-child(2){animation-delay:.12s}.ja .sparkle:nth-child(3){animation-delay:.22s}
@keyframes ja-pop{0%{opacity:0;transform:scale(.2)}40%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.1)}}

.ja .ja-fig.alert .ring,.ja .ja-fig.alert .ring-dash{stroke:#D14343; filter:drop-shadow(0 0 6px rgba(209,67,67,.6))}
.ja .ja-fig.alert .spark{fill:#D14343}
.ja .ja-fig.alert{animation:ja-breathe 1.4s ease-in-out infinite}
.ja .ja-fig.celebrate{animation:ja-cheer .5s ease-in-out infinite}
@keyframes ja-cheer{0%,100%{transform:scale(1) translateY(0)}50%{transform:scale(1.04) translateY(-5px)}}

.ja .ja-bubble{position:absolute; bottom:calc(100% + 8px); left:50%; transform:translateX(-50%);
  background:#fff; border:1px solid #E1E7EF; border-radius:12px; padding:7px 11px; font-size:12.5px;
  color:#12263A; white-space:nowrap; max-width:260px; overflow:hidden; text-overflow:ellipsis;
  box-shadow:0 6px 18px rgba(18,38,58,.12); z-index:3}
.ja .ja-badge{position:absolute; bottom:calc(100% + 8px); left:50%; transform:translateX(-50%);
  display:flex; align-items:center; gap:6px; background:#0E2135; color:#fff; border:1px solid #29ABE2;
  border-radius:999px; padding:6px 12px; font-size:12px; font-weight:600; white-space:nowrap; z-index:4;
  box-shadow:0 8px 20px rgba(18,38,58,.2)}
.ja .ja-confetti{position:fixed; inset:0; width:100%; height:100%; pointer-events:none; z-index:60}

/* Second axis — status tint (guide only). Recolors ring/spark/mouth via --ja-accent;
   red also quickens her breathing. Mood 'alert' still overrides to red on its own. */
.ja .ja-fig.tint-green{--ja-accent:#1F9D62}
.ja .ja-fig.tint-amber{--ja-accent:#B67611}
.ja .ja-fig.tint-red{--ja-accent:#D14343; animation:ja-breathe 1.3s ease-in-out infinite}
.ja .mouth-happy{stroke:var(--ja-accent,#29ABE2)}

/* Pointing pose (guide only): right hand reaches toward the card (to her right),
   and a directional chevron appears and nudges outward. */
.ja .pointer{opacity:0; fill:var(--ja-accent,#29ABE2); transition:opacity .3s}
.ja .ja-fig.point .pointer{opacity:1; animation:ja-nudge 1s ease-in-out infinite}
@keyframes ja-nudge{0%,100%{transform:translateX(0)}50%{transform:translateX(4px)}}
.ja .ja-fig.point .hand-r{transform:translate(20px,-34px) rotate(26deg); animation:none}
.ja .ja-fig.point .hand-l{transform:translateY(-3px); animation:none}
.ja .ja-fig.point .pupil{transform:translateX(3px)}

@media (prefers-reduced-motion: reduce){
  .ja .ja-fig.point .pointer{animation:none; opacity:1}
  .ja .ja-fig.tint-red{animation:none}
}
`;

const COLORS = ['#29ABE2', '#1E90C4', '#12314C', '#1F9D62', '#B67611', '#F2B01E', '#EAF3FA'];

export function JulietAvatar({
  size = 52,
  showBubble = true,
  guide = false,
}: {
  size?: number;
  showBubble?: boolean;
  // `guide` opts this instance into the second axis (status tint + pointing pose).
  // The header chip leaves it false, so it stays her calm neutral-cyan self.
  guide?: boolean;
}) {
  const { mood, bubble, badge, tint, pose } = useJulietMood();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // eyes follow the cursor (except while thinking — then she looks up)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const pupils = Array.from(root.querySelectorAll<SVGElement>('.pupil'));
    if (mood === 'thinking') { pupils.forEach((p) => { p.style.transform = ''; }); return; }
    const onMove = (e: MouseEvent) => {
      const r = root.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 140));
      const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 140));
      pupils.forEach((p) => { p.style.transform = `translate(${dx * 2.5}px, ${dy * 2.5}px)`; });
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [mood]);

  // confetti on celebrate, originating from the avatar
  useEffect(() => {
    if (mood !== 'celebrate') return;
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const r = root.getBoundingClientRect();
    const ox = r.left + r.width / 2;
    const oy = r.top + r.height / 2;
    let parts: Part[] = Array.from({ length: 150 }, (_, i) => ({
      x: ox + (Math.random() * 120 - 60), y: oy,
      vx: Math.random() * 16 - 8, vy: -(6 + Math.random() * 11), g: 0.22 + Math.random() * 0.12,
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4, size: 5 + Math.random() * 6,
      color: COLORS[i % COLORS.length], square: Math.random() < 0.5, life: 0, ttl: 90 + Math.random() * 45,
    }));
    let raf = 0;
    const step = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      parts = parts.filter((p) => p.life < p.ttl);
      for (const p of parts) {
        p.life++; p.vy += p.g; p.x += p.vx; p.y += p.vy; p.vx *= 0.99; p.rot += p.vr;
        ctx.save(); ctx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
        ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
        if (p.square) ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        else { ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.283); ctx.fill(); }
        ctx.restore();
      }
      if (parts.length) raf = requestAnimationFrame(step);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); ctx.clearRect(0, 0, canvas.width, canvas.height); };
  }, [mood, badge]);

  // Ask-flow bubbles (speaking/happy) surface on the avatar. The 'alert' bubble is
  // suppressed on the guide, since the guide layer shows its own urgent card bubble
  // there — one bubble at a time, never two stacked over her.
  const bubbleVisible =
    showBubble && bubble && (mood === 'speaking' || mood === 'happy' || (mood === 'alert' && !guide));

  return (
    <div className="ja" ref={rootRef}>
      <style>{CSS}</style>
      <canvas className="ja-confetti" ref={canvasRef} />
      {bubbleVisible && <div className="ja-bubble">{bubble}</div>}
      {mood === 'celebrate' && badge && (
        <div className="ja-badge">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="#F2B01E"><path d="M12 2l3 6.3 6.9.9-5 4.8 1.2 6.9L12 17.8 5.9 20.9 7.1 14 2.1 9.2 9 8.3z" /></svg>
          {badge}
        </div>
      )}
      <div
        className={[
          'ja-fig',
          mood,
          guide && tint !== 'neutral' ? `tint-${tint}` : '',
          guide && pose === 'pointing' ? 'point' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        role="img"
        aria-label={`Juliet (${mood}${guide && tint !== 'neutral' ? `, ${tint}` : ''})`}
      >
        <svg viewBox="0 0 200 200" style={{ width: size, height: size }}>
          <defs>
            <radialGradient id="ja-orb" cx="42%" cy="38%" r="70%">
              <stop offset="0" stopColor="#1B4066" /><stop offset="1" stopColor="#0E2135" />
            </radialGradient>
          </defs>
          <circle className="ring" cx="100" cy="108" r="70" />
          <circle className="ring-dash" cx="100" cy="108" r="70" />
          <circle cx="100" cy="108" r="60" fill="url(#ja-orb)" />
          <circle className="spark" cx="100" cy="30" r="7" />

          <g className="eyes">
            <g className="eyes-normal">
              <g className="eye"><ellipse cx="80" cy="102" rx="12" ry="14" fill="#EAF3FA" /><circle className="pupil" cx="80" cy="102" r="6" /></g>
              <g className="eye"><ellipse cx="120" cy="102" rx="12" ry="14" fill="#EAF3FA" /><circle className="pupil" cx="120" cy="102" r="6" /></g>
            </g>
            <g className="eyes-happy">
              <path d="M70 104 Q80 92 90 104" fill="none" stroke="#EAF3FA" strokeWidth="5" strokeLinecap="round" />
              <path d="M110 104 Q120 92 130 104" fill="none" stroke="#EAF3FA" strokeWidth="5" strokeLinecap="round" />
            </g>
          </g>

          <path className="mouth-idle" d="M86 138 Q100 146 114 138" fill="none" stroke="#29ABE2" strokeWidth="4" strokeLinecap="round" />
          <path className="mouth-happy" d="M82 136 Q100 154 118 136" fill="none" stroke="#29ABE2" strokeWidth="5" strokeLinecap="round" />
          <g className="mouth-speak"><ellipse className="talkmouth" cx="100" cy="139" rx="12" ry="9" fill="#0A1826" stroke="#29ABE2" strokeWidth="3" /></g>

          {/* directional chevron — only visible in the pointing pose (guide) */}
          <path className="pointer" d="M182 96 l16 12 -16 12 4 -12 z" />

          <g>
            <path className="sparkle" d="M150 60 l3 7 7 3 -7 3 -3 7 -3-7 -7-3 7-3 z" transform="translate(-4,-4) scale(.9)" />
            <path className="sparkle" d="M44 74 l2.4 5.6 5.6 2.4 -5.6 2.4 -2.4 5.6 -2.4-5.6 -5.6-2.4 5.6-2.4 z" />
            <path className="sparkle" d="M158 120 l2 5 5 2 -5 2 -2 5 -2-5 -5-2 5-2 z" />
          </g>

          <g className="hand hand-l"><ellipse cx="34" cy="150" rx="13" ry="15" fill="#1B4066" stroke="#29ABE2" strokeWidth="3" /></g>
          <g className="hand hand-r"><ellipse cx="166" cy="150" rx="13" ry="15" fill="#1B4066" stroke="#29ABE2" strokeWidth="3" /></g>
        </svg>
      </div>
    </div>
  );
}

export default JulietAvatar;
