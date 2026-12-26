import { AlertTriangle, Check, Gavel, Minus, Plus, RotateCcw, Users, Wallet, Zap } from 'lucide-react';
import type { GameSettings, Role, SquadFormat } from '../../shared/types';
import { COLOR_KEYS, COLORS, ROLE_CATEGORY } from '../../shared/types';
import { squadSize } from '../../shared/format';
import { DEFAULT_INCREMENTS, FAST_SETTINGS } from '../../shared/bidding';
import { compositionTotal, presetComposition, validateSettingsClient } from '../lib/settings';
import { Toggle, RoleBadge } from './ui';
import type { TeamColorKey } from '../../shared/types';

export function ColorPicker({ value, onChange, taken = [] }: { value: TeamColorKey; onChange: (c: TeamColorKey) => void; taken?: TeamColorKey[] }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      {COLOR_KEYS.map((key) => {
        const c = COLORS[key];
        const disabled = taken.includes(key) && key !== value;
        const selected = value === key;
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => onChange(key)}
            aria-label={`${key} team colour`}
            title={disabled ? 'Already used by another franchise' : key}
            className={`relative flex h-9 w-9 items-center justify-center rounded-xl border-2 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-pitch-400/60 ${
              selected ? 'scale-110 border-white shadow-[0_0_18px_rgba(255,255,255,.25)]' : 'border-transparent hover:scale-105'
            } ${disabled ? 'cursor-not-allowed opacity-25 saturate-50' : ''}`}
            style={{ background: `linear-gradient(135deg, ${c.from}, ${c.to})` }}
          >
            {selected && <Check size={16} className="text-white drop-shadow" strokeWidth={3} />}
          </button>
        );
      })}
    </div>
  );
}

function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  disabled = false,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-200 transition hover:border-white/25 hover:bg-white/10 disabled:opacity-30"
      >
        <Minus size={14} />
      </button>
      <span className="mono w-7 text-center text-sm font-bold text-white">{value}</span>
      <button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-200 transition hover:border-pitch-400/40 hover:bg-pitch-400/10 disabled:opacity-30"
      >
        <Plus size={14} />
      </button>
    </div>
  );
}

/**
 * Shared settings editor used on the Create page and in the lobby.
 * `onChange` always receives a complete, ready-to-save GameSettings object.
 */
export function SettingsEditor({
  value,
  onChange,
  teamCount = 0,
  showFormat = true,
  showTeams = true,
  showPlayoffs = true,
}: {
  value: GameSettings;
  onChange: (next: GameSettings) => void;
  teamCount?: number;
  showFormat?: boolean;
  showTeams?: boolean;
  showPlayoffs?: boolean;
}) {
  const size = squadSize(value.format);
  const total = compositionTotal(value);
  const isAccelerated = value.auctionMode === 'accelerated';
  const timerMin = isAccelerated ? 3 : 5;
  const timerMax = isAccelerated ? 20 : 60;
  const issue = validateSettingsClient(value, teamCount);
  const roleOrder: Role[] = ['BAT', 'BOWL', 'AR', 'WK'];

  const update = (patch: Partial<GameSettings>) => onChange({ ...value, ...patch });
  const setCount = (role: Role, n: number) => {
    const max = size;
    update({ composition: { ...value.composition, [role]: Math.max(0, Math.min(max, n)) } });
  };
  const setFormat = (format: SquadFormat) => {
    if (format === value.format) return;
    const preset = presetComposition(format);
    onChange({ ...value, format, composition: preset.composition, flexible: preset.flexible });
  };
  const setMode = (mode: GameSettings['auctionMode']) => {
    if (mode === value.auctionMode) return;
    if (mode === 'accelerated') {
      onChange({ ...value, auctionMode: 'accelerated', bidTimerSec: 8, increments: { ...FAST_SETTINGS.increments } });
    } else {
      onChange({ ...value, auctionMode: 'open', bidTimerSec: 15, increments: { ...DEFAULT_INCREMENTS } });
    }
  };
  const setIncrement = (key: keyof GameSettings['increments'], cr: string) => {
    const parsed = Number(cr);
    const lakh = Number.isFinite(parsed) ? Math.round(parsed * 100) : 1;
    update({ increments: { ...value.increments, [key]: Math.max(1, Math.min(500, lakh)) } });
  };

  return (
    <div className="space-y-7">
      {/* Format */}
      {showFormat && (
        <section>
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.14em] text-white">
                <Users size={15} className="text-pitch-400" /> Squad format
              </h3>
              <p className="mt-1 text-xs text-slate-400">How many players each franchise must buy.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { key: '5v5', title: '5 vs 5', tag: 'Quick night', desc: '5 players per squad. 5-over matches. Fast, chaotic and perfect for a short session.' },
                { key: '11v11', title: '11 vs 11', tag: 'Full classic', desc: '11 players per squad. 20-over matches. Deeper squads and proper role planning.' },
              ] as const
            ).map((opt) => {
              const selected = value.format === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFormat(opt.key)}
                  className={`relative rounded-2xl border p-4 text-left transition-all duration-200 ${
                    selected ? 'border-pitch-400/60 bg-pitch-400/[0.08] shadow-[0_0_28px_-8px_rgba(92,242,60,.4)]' : 'border-white/10 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.045]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="display text-3xl text-white">{opt.title}</span>
                    <span className={`chip ${selected ? 'chip-green' : 'chip-slate'}`}>{selected ? <Check size={11} /> : null}{opt.tag}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="mt-4 rounded-2xl border border-white/[0.07] bg-ink-950/40 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-300">Squad composition</p>
                <p className="mt-0.5 text-[11px] text-slate-500">Every role requirement is editable.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`chip ${total === size ? 'chip-green' : 'chip-red'}`}>
                  {total} / {size} slots
                </span>
                <button
                  type="button"
                  onClick={() => onChange({ ...value, ...presetComposition(value.format) })}
                  className="btn btn-ghost btn-sm"
                  title="Reset to the suggested composition for this format"
                >
                  <RotateCcw size={12} /> Suggested
                </button>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {roleOrder.map((role) => (
                <div key={role} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
                  <RoleBadge role={role} className="min-w-[108px]" />
                  <Stepper value={value.composition[role]} min={0} max={size} onChange={(n) => setCount(role, n)} label={ROLE_CATEGORY[role]} />
                </div>
              ))}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-gold-400/20 bg-gold-400/[0.05] px-3 py-2.5">
                <span className="chip chip-gold min-w-[108px] justify-center">★ Flexible</span>
                <Stepper value={value.flexible} min={0} max={size} onChange={(n) => update({ flexible: n })} label="flexible slots" />
              </div>
            </div>
            {total !== size && (
              <p className="mt-3 flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/[0.08] px-3 py-2 text-xs text-red-200">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                Composition must equal exactly {size} players. It currently adds up to {total}. Adjust a count or flexible slots.
              </p>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              Flexible slots accept any role once the fixed role needs are filled. Example 5v5: 2 batters, 1 bowler, 1 all-rounder, 1 wicketkeeper. Example 11v11: 4 batters, 3 bowlers, 2 all-rounders, 1 wicketkeeper, 1 flexible.
            </p>
          </div>
        </section>
      )}

      {/* Auction mode */}
      <section>
        <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.14em] text-white">
          <Gavel size={15} className="text-gold-300" /> Auction mode & speed
        </h3>
        <p className="mt-1 text-xs text-slate-400">Both modes use the same budget, role and eligibility rules.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {(
            [
              { key: 'open', title: 'Open Auction', tag: 'Classic', desc: 'Traditional pacing. 15-second default countdown. Every valid bid resets the clock.', icon: <Gavel size={18} /> },
              { key: 'accelerated', title: 'Accelerated', tag: 'Fast & loud', desc: '8-second default countdown, quicker player changes and bigger default increments.', icon: <Zap size={18} /> },
            ] as const
          ).map((opt) => {
            const selected = value.auctionMode === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setMode(opt.key)}
                className={`rounded-2xl border p-4 text-left transition-all duration-200 ${
                  selected ? 'border-gold-400/55 bg-gold-400/[0.07] shadow-[0_0_28px_-10px_rgba(255,201,74,.45)]' : 'border-white/10 bg-white/[0.025] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-xl border ${selected ? 'border-gold-400/35 bg-gold-400/10 text-gold-300' : 'border-white/10 bg-white/5 text-slate-300'}`}>{opt.icon}</span>
                  <span className={`chip ${selected ? 'chip-gold' : 'chip-slate'}`}>{opt.tag}</span>
                </div>
                <p className="mt-2.5 font-bold text-white">{opt.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-2xl border border-white/[0.07] bg-ink-950/40 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <label className="field-label" htmlFor="bid-timer">
                Countdown per bid
              </label>
              <p className="text-[11px] text-slate-500">Resets after every valid bid. Host can pause the clock.</p>
            </div>
            <div className="flex items-center gap-3">
              <input
                id="bid-timer"
                type="range"
                min={timerMin}
                max={timerMax}
                step={1}
                value={value.bidTimerSec}
                onChange={(e) => update({ bidTimerSec: Number(e.target.value) })}
                className="w-36 accent-pitch-400 sm:w-48"
              />
              <span className="mono min-w-[68px] rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-center text-sm font-bold text-pitch-300">{value.bidTimerSec}s</span>
            </div>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {(
              [
                ['below1', 'Below ₹1 Cr', 'e.g. ₹0.05 Cr'],
                ['from1to5', '₹1 Cr – under ₹5 Cr', 'e.g. ₹0.10 Cr'],
                ['from5to10', '₹5 Cr – under ₹10 Cr', 'e.g. ₹0.20 Cr'],
                ['above10', '₹10 Cr and above', 'e.g. ₹0.25 Cr'],
              ] as const
            ).map(([key, label, hint]) => (
              <div key={key}>
                <label className="field-label" htmlFor={`inc-${key}`}>
                  {label}
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">₹</span>
                  <input
                    id={`inc-${key}`}
                    className="field pl-7 pr-12"
                    type="number"
                    min={0.01}
                    max={5}
                    step={0.05}
                    value={(value.increments[key] / 100).toFixed(2)}
                    onChange={(e) => setIncrement(key, e.target.value)}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">Cr</span>
                </div>
                <p className="mt-1 text-[10px] text-slate-500">{hint}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Increments are set in Crore. The server stores exact whole Lakh values to avoid rounding errors.</p>
        </div>
      </section>

      {/* Budget */}
      <section>
        <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.14em] text-white">
          <Wallet size={15} className="text-pitch-400" /> Starting purse
        </h3>
        <p className="mt-1 text-xs text-slate-400">Each franchise starts with the same purse. Minimum: {size} slots × ₹0.20 Cr reserve.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {[50, 75, 100, 125, 150].map((cr) => {
            const selected = value.purse === cr * 100;
            return (
              <button
                key={cr}
                type="button"
                onClick={() => update({ purse: cr * 100 })}
                className={`rounded-xl border px-3.5 py-2 text-sm font-semibold transition ${
                  selected ? 'border-pitch-400/60 bg-pitch-400/10 text-pitch-100 shadow-[0_0_20px_-8px_rgba(92,242,60,.4)]' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                }`}
              >
                ₹{cr} Cr
              </button>
            );
          })}
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">₹</span>
            <input
              aria-label="Custom starting purse in Crore"
              className="field w-36 pl-7 pr-9"
              type="number"
              min={size * 0.2}
              max={1000}
              step={5}
              value={value.purse / 100}
              onChange={(e) => {
                const cr = Number(e.target.value);
                update({ purse: Math.max(size * 20, Math.round((Number.isFinite(cr) ? cr : 100) * 100)) });
              }}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">Cr</span>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Current purse: <span className="font-semibold text-pitch-300">₹{(value.purse / 100).toFixed(2)} Cr</span> per franchise. The server keeps a ₹0.20 Cr reserve for every open slot, so a team can always complete its squad.
        </p>
      </section>

      {/* Teams + playoffs */}
      <section className="grid gap-4 md:grid-cols-2">
        {showTeams && (
          <div className="rounded-2xl border border-white/[0.07] bg-ink-950/40 p-4">
            <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-white">Maximum franchises</h3>
            <p className="mt-1 text-xs text-slate-400">Between 2 and 8 friends. You can raise this until the auction starts.</p>
            <div className="mt-4 flex items-center justify-between">
              <Stepper value={value.maxTeams} min={Math.max(2, teamCount)} max={8} onChange={(n) => update({ maxTeams: n })} label="maximum franchises" />
              <span className="display text-4xl text-pitch-300">{value.maxTeams}</span>
            </div>
            <div className="mt-3 flex gap-1.5">
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className={`h-1.5 flex-1 rounded-full ${i < value.maxTeams ? 'bg-pitch-400' : 'bg-white/10'}`} />
              ))}
            </div>
          </div>
        )}
        {showPlayoffs && (
          <div className="rounded-2xl border border-white/[0.07] bg-ink-950/40 p-4">
            <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-white">Playoff format</h3>
            <p className="mt-1 text-xs text-slate-400">Top 4 uses Qualifier 1, Eliminator, Qualifier 2 and Final. Top 2 is a direct Final.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {(
                [
                  { n: 4 as const, title: 'Top 4', desc: 'IPL-style bracket' },
                  { n: 2 as const, title: 'Top 2', desc: 'Direct Final' },
                ] as const
              ).map((opt) => {
                const disabled = opt.n === 4 && value.maxTeams < 4;
                const selected = value.playoffTeams === opt.n;
                return (
                  <button
                    key={opt.n}
                    type="button"
                    disabled={disabled}
                    onClick={() => update({ playoffTeams: opt.n })}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                      selected ? 'border-gold-400/50 bg-gold-400/[0.08]' : 'border-white/10 bg-white/[0.03] hover:border-white/20'
                    } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}
                  >
                    <p className="text-sm font-bold text-white">{opt.title}</p>
                    <p className="text-[10px] text-slate-400">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] text-slate-500">Rooms with fewer than four franchises always use a direct Final.</p>
          </div>
        )}
      </section>

      {/* Auto-complete */}
      <section className="flex items-start justify-between gap-4 rounded-2xl border border-white/[0.07] bg-ink-950/40 p-4">
        <div>
          <h3 className="text-sm font-bold text-white">Auto-complete squads</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Recommended. If the pool cannot fill every role, the server adds eligible unsold players or generated replacements at ₹0.20 Cr so every franchise starts the tournament with a valid squad and budget.
          </p>
        </div>
        <Toggle checked={value.autoComplete} onChange={(v) => update({ autoComplete: v })} label="Auto-complete squads" />
      </section>

      {issue && (
        <p className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/[0.08] px-3 py-2.5 text-xs text-red-200">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {issue}
        </p>
      )}
    </div>
  );
}
