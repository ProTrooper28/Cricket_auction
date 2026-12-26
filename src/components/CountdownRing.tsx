import { useId } from 'react';
import { Pause } from 'lucide-react';

export function CountdownRing({
  endsAt,
  remainingMs = 0,
  paused = false,
  totalMs,
  now,
  size = 132,
  label = 'Countdown',
}: {
  endsAt: number | null;
  remainingMs?: number;
  paused?: boolean;
  totalMs: number;
  now: number;
  size?: number;
  label?: string;
}) {
  const raw = useId().replace(/:/g, '');
  const grad = `cd-${raw}`;
  const remaining = paused || endsAt === null ? Math.max(0, remainingMs) : Math.max(0, endsAt - now);
  const fraction = totalMs > 0 ? Math.max(0, Math.min(1, remaining / totalMs)) : 0;
  const seconds = Math.ceil(remaining / 1000);
  const stroke = 9;
  const r = (size - stroke * 2) / 2;
  const c = 2 * Math.PI * r;
  const urgent = remaining > 0 && remaining <= 5000;
  const color = paused ? '#94a3b8' : urgent ? '#f87171' : remaining <= totalMs * 0.5 ? '#ffc94a' : '#5cf23c';
  const dim = size < 90;

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${urgent && !paused ? 'animate-pulse' : ''}`}
      style={{ width: size, height: size }}
      role="timer"
      aria-label={`${label}: ${paused ? 'paused' : `${seconds} seconds remaining`}`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.65" />
            <stop offset="1" stopColor={color} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="rgba(4,10,20,.72)" stroke="rgba(255,255,255,.08)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${grad})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - fraction)}
          style={{ transition: 'stroke-dashoffset 120ms linear, stroke 200ms', filter: `drop-shadow(0 0 6px ${color}66)` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {paused ? (
          <>
            <Pause size={dim ? 16 : 22} className="text-slate-300" />
            {!dim && <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.2em] text-slate-400">Paused</span>}
          </>
        ) : (
          <>
            <span className={`mono font-bold leading-none ${dim ? 'text-lg' : 'text-4xl'}`} style={{ color: urgent ? '#fecaca' : '#fff' }}>
              {seconds}
            </span>
            {!dim && <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.24em] text-slate-400">{urgent ? 'Hurry!' : 'Seconds'}</span>}
          </>
        )}
      </div>
    </div>
  );
}
