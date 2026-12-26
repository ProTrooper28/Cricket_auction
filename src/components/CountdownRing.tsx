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
  const remaining = paused || endsAt === null ? Math.max(0, remainingMs) : Math.max(0, endsAt - now);
  const fraction = totalMs > 0 ? Math.max(0, Math.min(1, remaining / totalMs)) : 0;
  const seconds = Math.ceil(remaining / 1000);
  const stroke = 6;
  const r = (size - stroke * 2) / 2;
  const c = 2 * Math.PI * r;
  const urgent = remaining > 0 && remaining <= 5000;
  const color = paused ? '#94a3b8' : urgent ? '#f87171' : '#cbd5e1';
  const dim = size < 90;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="timer"
      aria-label={`${label}: ${paused ? 'paused' : `${seconds} seconds remaining`}`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="rgba(15,23,42,.6)" stroke="rgba(255,255,255,.1)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - fraction)}
          style={{ transition: 'stroke-dashoffset 120ms linear, stroke 200ms' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {paused ? (
          <>
            <Pause size={dim ? 16 : 22} className="text-slate-300" />
            {!dim && <span className="mt-1 text-[10px] text-slate-400">Paused</span>}
          </>
        ) : (
          <>
            <span className={`font-bold tabular-nums leading-none ${dim ? 'text-2xl' : 'text-4xl'}`} style={{ color: urgent ? '#fca5a5' : '#fff' }}>
              {seconds}
            </span>
            {!dim && <span className="mt-1 text-[10px] text-slate-400">seconds</span>}
          </>
        )}
      </div>
    </div>
  );
}
