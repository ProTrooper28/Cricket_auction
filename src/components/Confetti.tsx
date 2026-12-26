import { useMemo, type CSSProperties } from 'react';

const PALETTE = ['#ffc94a', '#ffe08a', '#5cf23c', '#a5ff7c', '#38bdf8', '#f8fafc', '#f472b6'];

/** Lightweight DOM confetti. Mount it when a player is sold or a champion is crowned. */
export function Confetti({ count = 90, className = '', origin = 'top', duration = 3.2 }: { count?: number; className?: string; origin?: 'top' | 'center'; duration?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const left = Math.random() * 100;
        const delay = Math.random() * (origin === 'center' ? 0.4 : 1.2);
        const dur = duration * (0.75 + Math.random() * 0.55);
        const drift = (Math.random() - 0.5) * 220;
        const spin = (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 900);
        const width = 5 + Math.random() * 7;
        const height = 8 + Math.random() * 10;
        const color = PALETTE[(i * 3 + Math.floor(Math.random() * 2)) % PALETTE.length];
        const round = i % 4 === 0;
        return {
          style: {
            left: `${left}%`,
            width: round ? `${width}px` : `${width}px`,
            height: round ? `${width}px` : `${height}px`,
            borderRadius: round ? '50%' : '2px',
            background: color,
            '--drift': `${drift}px`,
            '--spin': `${spin}deg`,
            '--dur': `${dur}s`,
            '--delay': `${delay}s`,
            top: origin === 'center' ? '18%' : '0',
            opacity: 0.9,
          } as CSSProperties,
        };
      }),
    [count, duration, origin],
  );

  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} className="confetti-piece" style={p.style} />
      ))}
    </div>
  );
}
