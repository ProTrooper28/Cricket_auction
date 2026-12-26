import { useId } from 'react';

/**
 * Animated night-stadium illustration built from SVG + CSS.
 * No external image is needed, so it stays crisp on every screen and works offline.
 */
export function StadiumBackground({ className = '', dim = false }: { className?: string; dim?: boolean }) {
  const rawId = useId().replace(/:/g, '');
  const id = (name: string) => `${rawId}-${name}`;
  const url = (name: string) => `url(#${id(name)})`;

  // Deterministic crowd speckles along the upper tiers.
  const crowd = Array.from({ length: 190 }, (_, i) => {
    const tier = i % 7;
    const rx = 830 + tier * 52;
    const ry = 385 + tier * 38;
    const angle = Math.PI + ((i * 2.399963229728653) % 1) * Math.PI;
    const x = 800 + rx * Math.cos(angle);
    const y = 760 + ry * Math.sin(angle);
    const colors = ['#f8fafc', '#5cf23c', '#ffc94a', '#93c5fd', '#fda4af', '#e2e8f0'];
    const color = colors[(i * 7 + tier) % colors.length];
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      r: 1.2 + ((i * 13) % 5) * 0.3,
      color,
      delay: ((i * 37) % 60) / 20,
      dur: 2.2 + ((i * 17) % 30) / 10,
      opacity: 0.35 + ((i * 5) % 6) * 0.1,
    };
  });

  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
        <defs>
          <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#020617" />
            <stop offset="0.45" stopColor="#071426" />
            <stop offset="0.75" stopColor="#0b2236" />
            <stop offset="1" stopColor="#04120f" />
          </linearGradient>
          <radialGradient id={id('halo')} cx="50%" cy="35%" r="60%">
            <stop offset="0" stopColor="#38bdf8" stopOpacity="0.28" />
            <stop offset="0.4" stopColor="#1d4ed8" stopOpacity="0.1" />
            <stop offset="1" stopColor="#020617" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={id('stand')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0d1b2e" />
            <stop offset="0.6" stopColor="#0a1625" />
            <stop offset="1" stopColor="#06101a" />
          </linearGradient>
          <radialGradient id={id('field')} cx="50%" cy="40%" r="70%">
            <stop offset="0" stopColor="#1f9d3f" />
            <stop offset="0.45" stopColor="#157a32" />
            <stop offset="0.82" stopColor="#0b4a23" />
            <stop offset="1" stopColor="#062c18" />
          </radialGradient>
          <linearGradient id={id('beam')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e0f2fe" stopOpacity="0.5" />
            <stop offset="0.35" stopColor="#7dd3fc" stopOpacity="0.14" />
            <stop offset="1" stopColor="#7dd3fc" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={id('beamGreen')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d9ffe0" stopOpacity="0.38" />
            <stop offset="1" stopColor="#5cf23c" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={id('lamp')} cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.25" stopColor="#e0f2fe" stopOpacity="0.95" />
            <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={id('rope')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#5cf23c" stopOpacity="0.2" />
            <stop offset="0.5" stopColor="#eaffdf" stopOpacity="0.95" />
            <stop offset="1" stopColor="#5cf23c" stopOpacity="0.2" />
          </linearGradient>
          <linearGradient id={id('pitch')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d8c28f" />
            <stop offset="1" stopColor="#a98b55" />
          </linearGradient>
          <radialGradient id={id('vignette')} cx="50%" cy="45%" r="72%">
            <stop offset="0.55" stopColor="#020617" stopOpacity="0" />
            <stop offset="1" stopColor="#020617" stopOpacity="0.85" />
          </radialGradient>
          <clipPath id={id('fieldClip')}>
            <ellipse cx="800" cy="770" rx="770" ry="365" />
          </clipPath>
          <filter id={id('softGlow')} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Sky */}
        <rect width="1600" height="900" fill={url('sky')} />
        <rect width="1600" height="900" fill={url('halo')} />
        {Array.from({ length: 46 }, (_, i) => (
          <circle
            key={`star-${i}`}
            cx={(i * 197 + 53) % 1600}
            cy={(i * 71 + 17) % 260}
            r={i % 5 === 0 ? 1.6 : 0.9}
            fill="#e0f2fe"
            opacity={0.25 + ((i * 3) % 5) * 0.1}
          />
        ))}

        {/* Distant skyline */}
        <g opacity="0.55">
          {Array.from({ length: 26 }, (_, i) => {
            const w = 28 + ((i * 13) % 36);
            const h = 30 + ((i * 29) % 85);
            const x = i * 64 - 20;
            return (
              <g key={`b-${i}`}>
                <rect x={x} y={330 - h} width={w} height={h + 40} fill="#0a1728" />
                {Array.from({ length: Math.floor(h / 22) }, (_, j) => (
                  <rect key={j} x={x + 7 + ((i + j) % 2) * 12} y={330 - h + 10 + j * 20} width="6" height="7" fill={j % 3 === 0 ? '#ffc94a' : '#7dd3fc'} opacity="0.55" />
                ))}
              </g>
            );
          })}
        </g>

        {/* Floodlight beams */}
        <g className="beam-sweep" style={{ transformOrigin: '170px 150px' }}>
          <polygon points="150,140 30,860 610,860" fill={url('beam')} opacity="0.5" />
        </g>
        <g className="beam-sweep" style={{ transformOrigin: '1430px 150px', animationDelay: '-2.4s' }}>
          <polygon points="1450,140 1560,860 980,860" fill={url('beamGreen')} opacity="0.42" />
        </g>
        <g className="beam-sweep" style={{ transformOrigin: '800px 90px', animationDelay: '-4.1s' }}>
          <polygon points="760,110 830,110 1180,840 430,840" fill={url('beam')} opacity="0.3" />
        </g>

        {/* Floodlight towers */}
        {[
          { x: 162, y: 124, flip: false },
          { x: 1438, y: 124, flip: true },
        ].map((tower, i) => (
          <g key={`tower-${i}`}>
            <rect x={tower.x - 5} y={tower.y} width="10" height="260" fill="#0f2138" />
            <rect x={tower.x - 52} y={tower.y - 34} width="104" height="44" rx="7" fill="#132a44" stroke="rgba(255,255,255,.16)" />
            {Array.from({ length: 10 }, (_, j) => (
              <circle key={j} cx={tower.x - 39 + (j % 5) * 19.5} cy={tower.y - 21 + Math.floor(j / 5) * 19} r="8.5" fill={url('lamp')} />
            ))}
            <circle cx={tower.x} cy={tower.y - 12} r="86" fill={url('lamp')} opacity="0.36" />
          </g>
        ))}

        {/* Stadium bowl */}
        <ellipse cx="800" cy="775" rx="1140" ry="620" fill={url('stand')} />
        <ellipse cx="800" cy="775" rx="1010" ry="535" fill="#0a1a2b" stroke="rgba(125,211,252,.13)" strokeWidth="3" />
        <ellipse cx="800" cy="775" rx="920" ry="478" fill="#071522" stroke="rgba(255,255,255,.06)" strokeWidth="2" />
        <ellipse cx="800" cy="775" rx="845" ry="432" fill="#06121e" stroke="rgba(255,255,255,.05)" strokeWidth="2" />
        {/* LED ribbon boards around the stands */}
        <ellipse cx="800" cy="775" rx="902" ry="466" fill="none" stroke="#5cf23c" strokeWidth="3" opacity="0.3" strokeDasharray="90 36 22 36" />
        <ellipse cx="800" cy="775" rx="1050" ry="560" fill="none" stroke="#38bdf8" strokeWidth="2" opacity="0.2" strokeDasharray="16 70" />

        {/* Crowd */}
        {crowd.map((c, i) => (
          <circle
            key={`crowd-${i}`}
            cx={c.x}
            cy={c.y}
            r={c.r}
            fill={c.color}
            opacity={c.opacity}
            className="crowd-dot"
            style={{ animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s` }}
          />
        ))}

        {/* Outfield */}
        <ellipse cx="800" cy="770" rx="770" ry="365" fill={url('field')} />
        <g clipPath={url('fieldClip')}>
          {Array.from({ length: 14 }, (_, i) => (
            <path
              key={`stripe-${i}`}
              d={`M ${800 + (i - 7) * 58} 380 L ${800 + (i - 7) * 58 + 58} 380 L ${800 + (i - 7) * 130 + 130} 1180 L ${800 + (i - 7) * 130} 1180 Z`}
              fill={i % 2 === 0 ? '#ffffff' : '#02120a'}
              opacity={i % 2 === 0 ? 0.035 : 0.07}
            />
          ))}
          <ellipse cx="800" cy="690" rx="560" ry="150" fill="#eaffdf" opacity="0.05" />
        </g>

        {/* 30-yard circle and boundary rope */}
        <ellipse cx="800" cy="778" rx="565" ry="255" fill="none" stroke="rgba(255,255,255,.24)" strokeWidth="2.5" strokeDasharray="8 12" />
        <ellipse cx="800" cy="768" rx="735" ry="340" fill="none" stroke={url('rope')} strokeWidth="5" filter={url('softGlow')} />
        <ellipse cx="800" cy="772" rx="755" ry="354" fill="none" stroke="rgba(92,242,60,.2)" strokeWidth="2" />

        {/* Pitch */}
        <g>
          <polygon points="783,668 817,668 843,872 757,872" fill={url('pitch')} />
          <polygon points="783,668 817,668 843,872 757,872" fill="#000" opacity="0.08" />
          <line x1="778" y1="700" x2="822" y2="700" stroke="#fff" strokeWidth="2.4" opacity="0.8" />
          <line x1="766" y1="842" x2="834" y2="842" stroke="#fff" strokeWidth="2.8" opacity="0.85" />
          <line x1="793" y1="694" x2="791" y2="842" stroke="#f8fafc" strokeWidth="1.2" opacity="0.35" />
          <line x1="807" y1="694" x2="809" y2="842" stroke="#f8fafc" strokeWidth="1.2" opacity="0.35" />
          {/* Stumps at both ends */}
          <g stroke="#f8fafc" strokeWidth="2.6" strokeLinecap="round" opacity="0.92">
            <line x1="797" y1="680" x2="797" y2="694" />
            <line x1="800" y1="680" x2="800" y2="694" />
            <line x1="803" y1="680" x2="803" y2="694" />
            <line x1="795" y1="853" x2="794" y2="868" />
            <line x1="800" y1="853" x2="800" y2="868" />
            <line x1="805" y1="853" x2="806" y2="868" />
          </g>
        </g>

        {/* Player silhouettes on the field */}
        <g fill="#04130c" opacity="0.72">
          {[
            { x: 520, y: 745, s: 1.05 },
            { x: 1080, y: 735, s: 1.05 },
            { x: 675, y: 680, s: 0.85 },
            { x: 930, y: 676, s: 0.85 },
            { x: 320, y: 760, s: 0.8 },
            { x: 1280, y: 752, s: 0.8 },
          ].map((p, i) => (
            <g key={`player-${i}`} transform={`translate(${p.x}, ${p.y}) scale(${p.s})`}>
              <circle cx="0" cy="-26" r="5.5" />
              <path d="M -7 -19 Q 0 -23 7 -19 L 9 2 L 5 2 L 4 22 L 1 22 L 0 6 L -1 22 L -4 22 L -5 2 L -9 2 Z" />
            </g>
          ))}
        </g>

        {/* Ball glow on the pitch */}
        <circle cx="812" cy="816" r="4.5" fill="#ef4444" filter={url('softGlow')} />
        <circle cx="812" cy="816" r="2" fill="#fecaca" />

        {/* Lens flare + vignette */}
        <circle cx="252" cy="268" r="26" fill="#7dd3fc" opacity="0.07" />
        <circle cx="252" cy="268" r="70" fill="#7dd3fc" opacity="0.04" />
        <circle cx="1346" cy="252" r="20" fill="#fde68a" opacity="0.08" />
        <rect width="1600" height="900" fill={url('vignette')} />
      </svg>
      {dim && <div className="absolute inset-0 bg-ink-950/55" />}
    </div>
  );
}
