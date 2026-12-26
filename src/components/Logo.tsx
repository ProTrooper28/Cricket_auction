import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

export function ArenaMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="arena-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#132642" />
          <stop offset="1" stopColor="#050a14" />
        </linearGradient>
        <linearGradient id="arena-mark-ball" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe08a" />
          <stop offset="0.5" stopColor="#ffc94a" />
          <stop offset="1" stopColor="#c98a06" />
        </linearGradient>
        <linearGradient id="arena-mark-green" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a5ff7c" />
          <stop offset="1" stopColor="#16a30c" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#arena-mark-bg)" stroke="rgba(255,255,255,.14)" />
      <path d="M12 46 L32 10 L52 46 Z" fill="url(#arena-mark-green)" opacity="0.16" />
      {/* Bat */}
      <g transform="rotate(24 32 32)">
        <rect x="28.5" y="20" width="7" height="19" rx="3.5" fill="url(#arena-mark-ball)" />
        <rect x="30.6" y="7" width="2.8" height="16" rx="1.4" fill="#d9c7a3" />
      </g>
      {/* Ball */}
      <circle cx="37" cy="37" r="11" fill="url(#arena-mark-ball)" />
      <path d="M29 32 C33 35 35 40 37 46" stroke="#7a4b02" strokeWidth="1.4" fill="none" strokeDasharray="2 1.6" />
      <path d="M33 28.5 C38 32 41 37 42 42" stroke="#fff5d6" strokeWidth="1" fill="none" opacity=".7" />
      <circle cx="17" cy="18" r="1.6" fill="#5cf23c" />
    </svg>
  );
}

export function Logo({ compact = false, to = '/' }: { compact?: boolean; to?: string }) {
  return (
    <Link to={to} className="group inline-flex items-center gap-2.5" aria-label="Cricket Auction Arena home">
      <ArenaMark size={compact ? 34 : 42} />
      <span className="flex flex-col leading-none">
        <span className={`display ${compact ? 'text-xl' : 'text-2xl sm:text-[26px]'} tracking-[0.06em] text-white`}>
          CRICKET <span className="text-gold-grad">AUCTION</span> ARENA
        </span>
        {!compact && (
          <span className="mt-1 hidden text-[9px] font-semibold uppercase tracking-[0.34em] text-pitch-300/75 sm:block">
            Build · Bid · Become champion
          </span>
        )}
      </span>
    </Link>
  );
}

export function BrandPill() {
  return (
    <span className="chip chip-green">
      <ShieldCheck size={11} /> Private rooms · No sign-up
    </span>
  );
}
