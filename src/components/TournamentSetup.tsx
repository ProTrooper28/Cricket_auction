import { useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, CloudRain, Crown, Flame, Lock, Play, Scale, ShieldCheck, Sparkles, Sun, Trophy, Wind } from 'lucide-react';
import type { Pitch, RoomState } from '../../shared/types';
import { PITCH_META, money } from '../../shared/format';
import { useAppStore } from '../store/appStore';
import { useRoomStore } from '../store/roomStore';
import { toast } from '../store/toastStore';
import { errorMessage } from '../lib/backend';
import { Spinner } from './ui';

const PITCHES: Pitch[] = ['flat', 'balanced', 'bowler'];

const PITCH_HINTS: Record<Pitch, { icon: typeof Sun; points: string[]; score: string }> = {
  flat: {
    icon: Sun,
    score: 'High-scoring · 220–260+ totals possible in 20 overs',
    points: ['Boundaries flow and power hitters dominate', 'Batting technique and depth matter most', 'Poor bowling execution is punished heavily'],
  },
  balanced: {
    icon: Scale,
    score: 'Even contest · typical 20-over scores around 130–200',
    points: ['Batting, bowling and partnerships all carry weight', 'Consistency and smart bowling changes decide games', 'The most realistic default environment'],
  },
  bowler: {
    icon: Wind,
    score: 'Hostile conditions · low totals and collapses in play',
    points: ['Seam, swing and grip favour quality bowling', 'A strong attack can defend modest totals', 'Rare disasters like 49 all out are possible'],
  },
};

export function TournamentSetup({ state, onStarted }: { state: RoomState; onStarted?: (code: string) => void }) {
  const execute = useRoomStore((s) => s.execute);
  const user = useAppStore((s) => s.user);
  const isHost = !!user && state.hostId === user.id;
  const teamCount = state.franchises.length;
  const defaultPlayoffs: 2 | 4 = teamCount < 4 ? 2 : state.settings.playoffTeams === 2 ? 2 : 4;
  const [pitch, setPitch] = useState<Pitch>(state.settings.pitch ?? 'balanced');
  const [playoffTeams, setPlayoffTeams] = useState<2 | 4>(defaultPlayoffs);
  const [busy, setBusy] = useState(false);

  const leagueMatches = teamCount * (teamCount - 1);
  const selected = PITCH_META[pitch];
  const SelectedIcon = PITCH_HINTS[pitch].icon;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await execute({ type: 'start_tournament', pitch, playoffTeams: teamCount < 4 ? 2 : playoffTeams });
      toast.success(`${PITCH_META[pitch].label} selected. The double round-robin season is live!`);
      onStarted?.(next.code);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="season-setup" className="panel relative overflow-hidden p-5 sm:p-7">
      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-pitch-400/10 blur-3xl" />
      <div className="relative">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div>
            <p className="eyebrow flex items-center gap-2">
              <Sparkles size={13} /> Step 2 · Set the stage
            </p>
            <h2 className="display mt-2 text-4xl text-white sm:text-5xl">
              CHOOSE THE <span className="text-green-grad">PITCH</span>
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              The host picks the surface before the first ball. It applies to every match of the season, from the league opener to the final. {teamCount} franchise{teamCount === 1 ? '' : 's'} will play{' '}
              <span className="font-semibold text-white">{leagueMatches} league matches</span> in a double round-robin.
            </p>
          </div>
          <div className="hidden shrink-0 items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 sm:flex">
            <Trophy size={20} className="text-gold-300" />
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">League format</p>
              <p className="text-xs font-bold text-white">Double round-robin · {playoffTeams === 4 ? 'Top 4 playoffs' : 'Top 2 final'}</p>
            </div>
          </div>
        </div>

        {/* Pitch cards */}
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {PITCHES.map((key, idx) => {
            const meta = PITCH_META[key];
            const hint = PITCH_HINTS[key];
            const Icon = hint.icon;
            const active = pitch === key;
            return (
              <motion.button
                key={key}
                type="button"
                onClick={() => isHost && setPitch(key)}
                disabled={!isHost}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05, duration: 0.3 }}
                whileHover={isHost ? { y: -3 } : undefined}
                whileTap={isHost ? { scale: 0.99 } : undefined}
                aria-pressed={active}
                className={`relative overflow-hidden rounded-2xl border p-4 text-left transition-all ${
                  active ? 'border-pitch-400/65 bg-gradient-to-b from-pitch-400/[0.12] to-ink-950/70 shadow-[0_0_40px_-18px_rgba(92,242,60,.65)]' : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20'
                } ${!isHost ? 'cursor-default' : ''}`}
                style={active ? { borderColor: `${meta.accent}aa` } : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border" style={{ borderColor: `${meta.accent}44`, background: `${meta.accent}14`, color: meta.accent }}>
                    <Icon size={21} />
                  </span>
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full border transition ${active ? 'border-pitch-400 bg-pitch-400 text-ink-950' : 'border-white/15 text-transparent'}`}
                    aria-hidden="true"
                  >
                    <CheckCircle2 size={14} strokeWidth={3} />
                  </span>
                </div>
                <h3 className="display mt-3 text-3xl leading-none text-white">{meta.label.toUpperCase()}</h3>
                <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: meta.accent }}>
                  {meta.short}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{meta.blurb}</p>
                <ul className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-slate-300">
                  {hint.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-1.5">
                      <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full" style={{ background: meta.accent }} />
                      {pt}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 rounded-lg border border-white/[0.06] bg-ink-950/40 px-2.5 py-1.5 text-[10px] font-medium leading-snug text-slate-400">{hint.score}</p>
              </motion.button>
            );
          })}
        </div>

        {/* Playoff format */}
        <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-300">Playoff qualification</h3>
            {teamCount >= 4 ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => isHost && setPlayoffTeams(4)}
                  disabled={!isHost}
                  className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition ${playoffTeams === 4 ? 'border-gold-400/50 bg-gold-400/[0.07]' : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'}`}
                >
                  <Trophy size={16} className={`mt-0.5 shrink-0 ${playoffTeams === 4 ? 'text-gold-300' : 'text-slate-500'}`} />
                  <span>
                    <span className="block text-xs font-bold text-white">Top 4 · IPL playoffs</span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-400">Qualifier 1 (1st v 2nd) · Eliminator (3rd v 4th) · Qualifier 2 · Final.</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => isHost && setPlayoffTeams(2)}
                  disabled={!isHost}
                  className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition ${playoffTeams === 2 ? 'border-gold-400/50 bg-gold-400/[0.07]' : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'}`}
                >
                  <Flame size={16} className={`mt-0.5 shrink-0 ${playoffTeams === 2 ? 'text-gold-300' : 'text-slate-500'}`} />
                  <span>
                    <span className="block text-xs font-bold text-white">Top 2 · Direct final</span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-400">1st and 2nd after the league go straight into one winner-takes-all final.</span>
                  </span>
                </button>
              </div>
            ) : (
              <p className="mt-2 flex items-start gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3 text-[11px] leading-relaxed text-slate-400">
                <Flame size={14} className="mt-0.5 shrink-0 text-gold-300" /> With {teamCount} franchises, the top 2 in the league table play a direct final. Add a fourth franchise before the auction for the full IPL playoff
                bracket.
              </p>
            )}
          </div>
          <div className="flex flex-col items-stretch gap-2 lg:min-w-[260px]">
            {isHost ? (
              <button onClick={start} disabled={busy} className="btn btn-gold btn-lg w-full">
                {busy ? <Spinner className="h-5 w-5 text-ink-950" /> : <Play size={19} />}
                {busy ? 'Generating fixtures…' : `Start season · ${selected.label}`}
              </button>
            ) : (
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-center">
                <p className="flex items-center justify-center gap-2 text-xs font-bold text-white">
                  <Lock size={13} className="text-gold-300" /> Waiting for the host
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {state.hostName} will choose the pitch and start the tournament. Current preference: <span className="font-semibold" style={{ color: selected.accent }}>{selected.label}</span>.
                </p>
              </div>
            )}
            <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-slate-500">
              <ShieldCheck size={12} className="mt-0.5 shrink-0 text-pitch-400" />
              Fixtures, tosses, results and stats are generated and validated on the server. {selected.label} helps {pitch === 'flat' ? 'batting' : pitch === 'bowler' ? 'bowling' : 'balanced'} sides.
            </p>
          </div>
        </div>

        {/* Selected summary */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border px-3.5 py-2.5 text-[11px]" style={{ borderColor: `${selected.accent}33`, background: `${selected.accent}0d` }}>
          <span className="flex items-center gap-1.5 font-bold text-white">
            <SelectedIcon size={14} style={{ color: selected.accent }} /> Selected surface: {selected.label}
          </span>
          <span className="text-slate-400">{leagueMatches} league matches · home and away reversed in the second half</span>
          <span className="text-slate-400">
            Squads are locked · purse left across the league: <span className="mono font-bold text-white">{money(state.franchises.reduce((s, f) => s + f.purseRemaining, 0))}</span>
          </span>
        </div>
      </div>
    </section>
  );
}
