export function AttributeBar({
  label,
  value,
  compact = false,
  tone,
}: {
  label: string;
  value: number;
  compact?: boolean;
  tone?: 'green' | 'gold' | 'blue' | 'red';
}) {
  const color =
    tone === 'gold' || (!tone && value >= 85)
      ? 'from-gold-300 to-gold-500'
      : tone === 'red' || (!tone && value < 60)
        ? 'from-rose-400 to-red-500'
        : tone === 'blue'
          ? 'from-sky-400 to-blue-500'
          : 'from-pitch-400 to-emerald-500';
  return (
    <div className={compact ? '' : 'space-y-1'}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="truncate font-medium text-slate-400">{label}</span>
        <span className="mono font-bold text-slate-100">{value}</span>
      </div>
      <div className={`${compact ? 'mt-0.5 h-1' : 'h-1.5'} overflow-hidden rounded-full bg-white/[0.07]`}>
        <div className={`h-full rounded-full bg-gradient-to-r ${color} transition-[width] duration-500`} style={{ width: `${Math.max(3, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

export function RatingRing({ value, size = 68, label = 'OVR' }: { value: number; size?: number; label?: string }) {
  const stroke = size >= 64 ? 6 : 4.5;
  const r = (size - stroke * 2) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value / 100));
  const color = value >= 88 ? '#ffc94a' : value >= 80 ? '#5cf23c' : value >= 70 ? '#38bdf8' : '#94a3b8';
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="rgba(4,10,20,.75)" stroke="rgba(255,255,255,.08)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ filter: `drop-shadow(0 0 5px ${color}55)` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="mono font-bold text-white" style={{ fontSize: size * 0.3 }}>
          {value}
        </span>
        <span className="mt-0.5 font-bold uppercase tracking-widest text-slate-500" style={{ fontSize: Math.max(7, size * 0.11) }}>
          {label}
        </span>
      </div>
    </div>
  );
}
