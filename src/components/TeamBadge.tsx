import { useId } from 'react';
import type { TeamColorKey } from '../../shared/types';
import { COLORS } from '../../shared/types';

export function TeamBadge({
  shortName,
  color,
  size = 44,
  className = '',
}: {
  shortName: string;
  color: TeamColorKey;
  size?: number;
  className?: string;
}) {
  const raw = useId().replace(/:/g, '');
  const c = COLORS[color] ?? COLORS.green;
  const gradientId = `tb-${raw}`;
  const text = (shortName || 'XI').slice(0, 5);
  return (
    <svg width={size} height={Math.round(size * 1.12)} viewBox="0 0 64 72" className={`shrink-0 drop-shadow-[0_6px_10px_rgba(0,0,0,.4)] ${className}`} aria-label={`${shortName} badge`}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c.from} />
          <stop offset="1" stopColor={c.to} />
        </linearGradient>
      </defs>
      <path d="M32 2 L60 12 V39 C60 55 47 66 32 71 C17 66 4 55 4 39 V12 Z" fill={`url(#${gradientId})`} stroke="rgba(255,255,255,.38)" strokeWidth="1.5" />
      <path d="M32 5 L57 14 V31 C50 25 43 23 32 23 C21 23 14 25 7 31 V14 Z" fill="#fff" opacity="0.1" />
      <path d="M8 51 C18 57 24 60 32 64 C40 60 46 57 56 51" stroke={c.text} strokeWidth="2.4" fill="none" opacity="0.55" />
      <path d="M11 44 L53 44" stroke="#000" strokeOpacity="0.22" strokeWidth="1" />
      <text
        x="32"
        y="43"
        textAnchor="middle"
        fontFamily="'Bebas Neue', Impact, sans-serif"
        fontSize={text.length > 3 ? 19 : text.length === 3 ? 23 : 27}
        letterSpacing="0.6"
        fill="#ffffff"
        style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,.35)', strokeWidth: 2 }}
      >
        {text}
      </text>
      <circle cx="32" cy="12" r="2.4" fill={c.text} opacity="0.9" />
    </svg>
  );
}

export function TeamColourDot({ color, className = '' }: { color: TeamColorKey; className?: string }) {
  const c = COLORS[color] ?? COLORS.green;
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${className}`} style={{ background: `linear-gradient(135deg, ${c.from}, ${c.to})` }} />;
}

export function teamGradient(color: TeamColorKey): string {
  const c = COLORS[color] ?? COLORS.green;
  return `linear-gradient(135deg, ${c.from}, ${c.to})`;
}
