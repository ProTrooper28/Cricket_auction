import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircle2, ChevronRight, Clock3, Crown, PlayCircle, Trophy } from 'lucide-react';
import type { Fixture, FixtureStage, RoomState, TournamentState } from '../../shared/types';
import { COLORS } from '../../shared/types';
import { oversFromBalls } from '../../shared/format';
import { TeamBadge } from './TeamBadge';

function scoreFor(fx: Fixture | undefined, teamId: string): string {
  if (!fx || !fx.result) return '';
  const inn = fx.result.innings.find((i) => i.battingTeamId === teamId);
  if (!inn) return '';
  return `${inn.runs}/${inn.wickets} (${oversFromBalls(inn.legalBalls)})`;
}

function BracketBox({
  state,
  tournament,
  stage,
  title,
  descriptor,
  fallbackHome,
  fallbackAway,
  accent = 'pitch',
}: {
  state: RoomState;
  tournament: TournamentState;
  stage: FixtureStage;
  title: string;
  descriptor: string;
  fallbackHome: string;
  fallbackAway: string;
  accent?: 'pitch' | 'gold';
}) {
  const fx = tournament.fixtures.find((f) => f.stage === stage);
  const teamMap = new Map(state.franchises.map((f) => [f.id, f] as const));
  const home = fx ? teamMap.get(fx.homeTeamId) : undefined;
  const away = fx ? teamMap.get(fx.awayTeamId) : undefined;
  const winnerId = fx?.result?.winnerTeamId ?? fx?.winnerTeamId ?? null;
  const completed = fx?.status === 'completed' && !!fx.result;
  const ring = accent === 'gold' ? 'border-gold-400/40' : 'border-white/10';

  const row = (team: typeof home, placeholder: string, side: 'home' | 'away') => {
    const isWinner = !!team && completed && winnerId === team.id;
    const isLoser = !!team && completed && !!winnerId && winnerId !== team.id;
    const score = team && fx ? scoreFor(fx, team.id) : '';
    return (
      <motion.div
        key={team?.id ?? `${stage}-${side}-tbd`}
        layout
        initial={{ opacity: 0, x: -8 }}
        animate={{ opacity: isLoser ? 0.55 : 1, x: 0 }}
        transition={{ duration: 0.3 }}
        className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors ${
          isWinner ? 'border-gold-400/50 bg-gold-400/[0.1]' : team ? 'border-white/[0.06] bg-white/[0.03]' : 'border-dashed border-white/10 bg-white/[0.015]'
        }`}
      >
        {team ? (
          <TeamBadge shortName={team.shortName} color={team.color} size={28} />
        ) : (
          <span className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/15 text-[10px] font-bold text-slate-600">?</span>
        )}
        <div className="min-w-0 flex-1">
          <p className={`truncate text-xs font-extrabold leading-tight ${team ? 'text-white' : 'text-slate-500'}`}>{team ? team.name : placeholder}</p>
          {team && !fx && <p className="text-[9px] text-slate-500">Waiting for qualifiers</p>}
          {team && fx && !completed && <p className="text-[9px] text-slate-500">Yet to play</p>}
        </div>
        <div className="shrink-0 text-right">
          {score && <p className={`mono text-[11px] font-bold ${isWinner ? 'text-gold-200' : 'text-slate-300'}`}>{score}</p>}
          {isWinner && (
            <span className="mt-0.5 inline-flex items-center gap-1 text-[8px] font-bold uppercase tracking-wider text-gold-300">
              <Crown size={9} /> Winner
            </span>
          )}
          {!completed && team && <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">TBD</span>}
        </div>
      </motion.div>
    );
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 240, damping: 26 }}
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-b from-ink-800/80 to-ink-950/85 p-3 shadow-panel ${ring} ${completed ? '' : 'opacity-95'}`}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-200">{title}</p>
          <p className="mt-0.5 text-[9px] leading-snug text-slate-500">{descriptor}</p>
        </div>
        {completed ? (
          <span className="chip chip-green !px-1.5 !py-0.5 !text-[8px]">
            <CheckCircle2 size={9} /> Result
          </span>
        ) : fx ? (
          <span className="chip chip-gold !px-1.5 !py-0.5 !text-[8px]">
            <Clock3 size={9} /> Scheduled
          </span>
        ) : (
          <span className="chip chip-slate !px-1.5 !py-0.5 !text-[8px]">TBD</span>
        )}
      </div>
      <div className="space-y-1.5">
        {row(home, fallbackHome, 'home')}
        {row(away, fallbackAway, 'away')}
      </div>
      {fx && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
          <span className="text-[9px] leading-snug text-slate-500">
            {completed ? fx.result?.resultText : `Match ${fx.matchNo} · ${tournament.pitch === 'flat' ? 'Flat' : tournament.pitch === 'bowler' ? 'Bowler-friendly' : 'Balanced'} pitch`}
          </span>
          {completed && (
            <Link to={`/match/${state.code}/${fx.id}`} className="btn btn-outline btn-sm !px-2 !py-1 !text-[10px]">
              <PlayCircle size={12} /> Watch
            </Link>
          )}
        </div>
      )}
    </motion.div>
  );
}

export function PlayoffBracket({ state, tournament }: { state: RoomState; tournament: TournamentState }) {
  const top4 = tournament.playoffTeams >= 4 && state.franchises.length >= 4;
  const champion = tournament.championId ? state.franchises.find((f) => f.id === tournament.championId) : null;
  const runnerUp = tournament.runnerUpId ? state.franchises.find((f) => f.id === tournament.runnerUpId) : null;
  const finalFx = tournament.fixtures.find((f) => f.stage === 'final');
  const champColor = champion ? COLORS[champion.color] : null;

  const finalBox = (
    <BracketBox
      state={state}
      tournament={tournament}
      stage="final"
      title="Final"
      descriptor={top4 ? 'Winner Qualifier 1 vs Winner Qualifier 2' : '1st vs 2nd after the league'}
      fallbackHome={top4 ? 'Winner Q1' : '1st after league'}
      fallbackAway={top4 ? 'Winner Q2' : '2nd after league'}
      accent="gold"
    />
  );

  const championCard = (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 220, damping: 24 }}
      className={`relative flex min-h-[210px] flex-col items-center justify-center overflow-hidden rounded-2xl border p-4 text-center ${
        champion ? 'border-gold-400/55 bg-gradient-to-b from-gold-400/[0.16] via-ink-900 to-ink-950 shadow-[0_0_50px_-20px_rgba(245,178,26,.7)]' : 'border-dashed border-white/12 bg-white/[0.02]'
      }`}
    >
      {champion && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, transparent, ${champColor?.from}, transparent)` }} />
      )}
      {champion ? (
        <>
          <Trophy size={22} className="text-gold-300" />
          <div className="mt-2">
            <TeamBadge shortName={champion.shortName} color={champion.color} size={62} />
          </div>
          <p className="display mt-2 text-4xl leading-none text-gold-grad">CHAMPIONS</p>
          <p className="mt-1.5 text-sm font-extrabold text-white">{champion.name}</p>
          {runnerUp && (
            <p className="mt-1 text-[10px] text-slate-400">
              Beat {runnerUp.name} in the Final
            </p>
          )}
        </>
      ) : (
        <>
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-dashed border-gold-400/30 bg-gold-400/[0.05] text-gold-300/70">
            <Trophy size={26} />
          </span>
          <p className="display mt-3 text-3xl leading-none text-slate-300">CHAMPION TBD</p>
          <p className="mt-1.5 max-w-[190px] text-[10px] leading-relaxed text-slate-500">Win the Final to lift the trophy and unlock the season awards.</p>
        </>
      )}
      {champion && finalFx?.status === 'completed' && (
        <Link to={`/match/${state.code}/${finalFx.id}`} className="btn btn-gold btn-sm mt-3">
          <PlayCircle size={13} /> Watch the Final
        </Link>
      )}
    </motion.div>
  );

  const arrow = (
    <div className="flex items-center justify-center text-slate-600" aria-hidden="true">
      <ChevronRight size={20} />
    </div>
  );

  return (
    <div className="overflow-x-auto pb-2">
      {top4 ? (
        <div className="grid min-w-[820px] grid-cols-[1.15fr_auto_1fr_auto_1.15fr_auto_1fr] items-stretch gap-2">
          <div className="flex flex-col">
            <p className="mb-2 text-center text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Qualifiers</p>
            <div className="flex flex-1 flex-col justify-around gap-3">
              <BracketBox state={state} tournament={tournament} stage="qualifier1" title="Qualifier 1" descriptor="1st vs 2nd · Winner goes to the Final" fallbackHome="1st after league" fallbackAway="2nd after league" />
              <BracketBox state={state} tournament={tournament} stage="eliminator" title="Eliminator" descriptor="3rd vs 4th · Loser is eliminated" fallbackHome="3rd after league" fallbackAway="4th after league" />
            </div>
          </div>
          {arrow}
          <div className="flex flex-col">
            <p className="mb-2 text-center text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Second chance</p>
            <div className="flex flex-1 flex-col justify-center">
              <BracketBox state={state} tournament={tournament} stage="qualifier2" title="Qualifier 2" descriptor="Loser Q1 vs Winner Eliminator · Winner reaches the Final" fallbackHome="Loser Qualifier 1" fallbackAway="Winner Eliminator" />
            </div>
          </div>
          {arrow}
          <div className="flex flex-col">
            <p className="mb-2 text-center text-[9px] font-bold uppercase tracking-[0.18em] text-gold-300/80">The Final</p>
            <div className="flex flex-1 flex-col justify-center">{finalBox}</div>
          </div>
          {arrow}
          <div className="flex flex-col">
            <p className="mb-2 text-center text-[9px] font-bold uppercase tracking-[0.18em] text-gold-300/80">Champion</p>
            <div className="flex flex-1 flex-col justify-center">{championCard}</div>
          </div>
        </div>
      ) : (
        <div className="grid min-w-[460px] grid-cols-[1.2fr_auto_1fr] items-stretch gap-2">
          <div className="flex flex-col">
            <p className="mb-2 text-center text-[9px] font-bold uppercase tracking-[0.18em] text-gold-300/80">The Final</p>
            <div className="flex flex-1 flex-col justify-center">{finalBox}</div>
          </div>
          {arrow}
          <div className="flex flex-col">
            <p className="mb-2 text-center text-[9px] font-bold uppercase tracking-[0.18em] text-gold-300/80">Champion</p>
            <div className="flex flex-1 flex-col justify-center">{championCard}</div>
          </div>
        </div>
      )}
    </div>
  );
}
