import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Crown,
  FastForward,
  Flame,
  Gavel,
  Layers,
  ListChecks,
  Lock,
  Medal,
  PlayCircle,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { AppHeader, ConnectionPill, PageContainer } from '../components/AppHeader';
import { TeamBadge, TeamColourDot } from '../components/TeamBadge';
import { Confetti } from '../components/Confetti';
import { PlayoffBracket } from '../components/PlayoffBracket';
import { TournamentSetup } from '../components/TournamentSetup';
import { ErrorPanel, FullPageLoader, Modal, Spinner } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import { useAppStore } from '../store/appStore';
import { useRoomStore } from '../store/roomStore';
import { useSoundStore } from '../store/soundStore';
import { toast } from '../store/toastStore';
import { rememberRoom } from '../lib/resume';
import { playSfx } from '../lib/sfx';
import { errorMessage } from '../lib/backend';
import { computeStandings } from '../../shared/tournament';
import { nextPlayoffFixture } from '../../shared/tournament';
import { leagueComplete, aggregatePlayerStats } from '../../shared/tournament';
import { formatNRR, money, oversFromBalls, PITCH_META } from '../../shared/format';
import { playerOfMatchPerformance } from '../../shared/simulation';
import { ROLE_CATEGORY } from '../../shared/types';
import type { Fixture, Franchise, MatchResult, Pitch, RoomState, StandingRow, TournamentState } from '../../shared/types';

const PITCHES: Pitch[] = ['flat', 'balanced', 'bowler'];

function winnerOf(fx: Fixture): string | null {
  return fx.result?.winnerTeamId ?? fx.winnerTeamId ?? null;
}

function inningsLine(result: MatchResult, teamId: string): string {
  const inn = result.innings.find((i) => i.battingTeamId === teamId);
  return inn ? `${inn.runs}/${inn.wickets} (${oversFromBalls(inn.legalBalls)})` : '—';
}

function AwardCard({ label, icon, award, tone }: { label: string; icon: React.ReactNode; award: { name: string; teamName: string; value: string } | null; tone: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br p-3.5 ${tone}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-300">{label}</span>
        <span className="text-gold-300">{icon}</span>
      </div>
      {award ? (
        <>
          <p className="mt-2 truncate text-sm font-extrabold text-white">{award.name}</p>
          <p className="mt-0.5 truncate text-[10px] text-slate-400">{award.teamName}</p>
          <span className="mono mt-2 inline-block rounded-lg border border-white/10 bg-ink-950/50 px-2 py-0.5 text-[11px] font-bold text-gold-200">{award.value}</span>
        </>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Not awarded yet</p>
      )}
    </motion.div>
  );
}

export default function Tournament() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, error, errorCode, connection, execute, refresh } = useRoom(code);
  const user = useAppStore((s) => s.user);
  const [busy, setBusy] = useState<string | null>(null);
  const [roundSel, setRoundSel] = useState<string | null>(null);
  const [newSeasonOpen, setNewSeasonOpen] = useState(false);
  const [newPitch, setNewPitch] = useState<Pitch>('balanced');
  const [newPlayoffs, setNewPlayoffs] = useState<2 | 4>(4);
  const trophySeason = useRef<number | null>(null);
  const seenFixtures = useRef<Set<string>>(new Set());
  const seenInitialized = useRef(false);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!state?.tournament) return;
    const completed = state.tournament.fixtures.filter((f) => f.status === 'completed');
    if (!seenInitialized.current) {
      completed.forEach((f) => seenFixtures.current.add(f.id));
      seenInitialized.current = true;
      return;
    }
    const unseen = completed.filter((f) => !seenFixtures.current.has(f.id));
    if (unseen.length === 0) return;
    unseen.forEach((f) => seenFixtures.current.add(f.id));
    const target = unseen[unseen.length - 1];
    navigate(`/match/${state.code}/${target.id}`);
  }, [state?.version, state?.tournament, state?.code, navigate]);

  // Host kicks off the first match automatically once the season starts.
  useEffect(() => {
    if (!state?.tournament || busy) return;
    const host = !!state && !!user && state.hostId === user.id;
    if (!host) return;
    const completed = state.tournament.fixtures.filter((f) => f.status === 'completed');
    if (completed.length > 0) {
      autoStarted.current = true;
      return;
    }
    if (autoStarted.current) return;
    const first = state.tournament.fixtures
      .filter((f) => f.status === 'scheduled')
      .sort((a, b) => a.roundNo - b.roundNo || a.matchNo - b.matchNo)[0];
    if (!first) return;
    autoStarted.current = true;
    setBusy('auto');
    void execute({ type: 'simulate_fixture', fixtureId: first.id })
      .then(() => {
        toast.success(`${first.label}: match simulated. Opening the replay…`);
        navigate(`/match/${state.code}/${first.id}`);
      })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(null));
  }, [state?.version, state?.tournament, state?.code, user, busy, execute, navigate]);

  const upper = code.toUpperCase();
  const t = state?.tournament ?? null;
  const isHost = !!state && !!user && state.hostId === user.id;
  const startedAt = t?.startedAt ?? null;

  useEffect(() => {
    if (!state) return;
    rememberRoom(state.code);
    if (state.status === 'lobby') navigate(`/lobby/${state.code}`, { replace: true });
    else if (state.status === 'auction') navigate(`/auction/${state.code}`, { replace: true });
  }, [state, navigate]);

  useEffect(() => {
    setRoundSel(null);
  }, [startedAt]);

  // Trophy fanfare once per completed season.
  useEffect(() => {
    if (!state || state.status !== 'complete' || !state.tournament?.championId) return;
    const key = state.tournament.startedAt;
    if (trophySeason.current === key) return;
    trophySeason.current = key;
    playSfx('trophy', useSoundStore.getState().muted);
  }, [state]);

  const standings = useMemo<StandingRow[]>(() => {
    if (!state || !t) return [];
    return computeStandings(state.franchises, t.fixtures);
  }, [state, t]);

  const playerStats = useMemo(() => {
    if (!state || !t) return [];
    const squadsByTeam: Record<string, string[]> = {};
    for (const f of state.franchises) squadsByTeam[f.id] = (state.squads[f.id] ?? []).map((p) => p.playerId);
    return aggregatePlayerStats(t.fixtures, state.franchises, state.roster, squadsByTeam);
  }, [state, t]);

  if (!state) {
    if (loading) {
      return (
        <div className="min-h-screen">
          <AppHeader backTo="/" backLabel="Home" showRoom={false} />
          <FullPageLoader title="Opening the tournament…" sub={`Room ${upper}`} />
        </div>
      );
    }
    return (
      <div className="min-h-screen">
        <AppHeader backTo="/" backLabel="Home" showRoom={false} />
        <ErrorPanel
          title={errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND' ? 'This tournament is private' : 'Could not load the tournament'}
          message={
            errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND'
              ? `Your session is not a franchise in room ${upper}. Open this page in the tab that joined the room.`
              : error ?? 'The tournament could not be loaded. Check your connection and try again.'
          }
          action={
            <>
              <Link to={`/join?code=${upper}`} className="btn btn-gold">
                Join room {upper}
              </Link>
              <button onClick={() => void refresh(upper)} className="btn btn-ghost">
                Try again
              </button>
              <Link to="/" className="btn btn-ghost">
                Home
              </Link>
            </>
          }
        />
      </div>
    );
  }

  if (state.status === 'lobby' || state.status === 'auction') {
    return <FullPageLoader title={state.status === 'lobby' ? 'Returning to the lobby…' : 'The auction is still live…'} />;
  }

  // Auction finished, tournament not yet started: host (or waiting participants) choose the pitch here.
  if (state.status === 'auction_complete') {
    return (
      <div className="min-h-screen">
        <AppHeader backTo={`/results/${state.code}`} backLabel="Auction results" />
        <PageContainer>
          <div className="mb-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Tournament setup</span>
              <ConnectionPill status={connection} />
              <span className="chip chip-slate font-mono tracking-[0.16em]">ROOM {state.code}</span>
            </div>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl">
              THE SEASON <span className="text-green-grad">AWAITS</span>
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">The squads are locked. Choose the surface, then start the double round-robin season and its playoffs.</p>
          </div>
          <TournamentSetup state={state} />
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to={`/results/${state.code}`} className="btn btn-ghost btn-sm">
              <ArrowLeft size={13} /> Back to auction results
            </Link>
            <Link to={`/stats/${state.code}`} className="btn btn-ghost btn-sm">
              <BarChart3 size={13} /> Season stats
            </Link>
          </div>
        </PageContainer>
      </div>
    );
  }

  if (!t) {
    return (
      <div className="min-h-screen">
        <AppHeader backTo={`/results/${state.code}`} backLabel="Auction results" />
        <ErrorPanel
          title="No tournament data in this room"
          message="The room has no tournament state yet. Return to the results page and start the season as host."
          action={
            <Link to={`/results/${state.code}`} className="btn btn-gold">
              Auction results
            </Link>
          }
        />
      </div>
    );
  }

  const completed = state.status === 'complete';
  const pitchMeta = PITCH_META[t.pitch] ?? PITCH_META.balanced;
  const leagueFixtures = t.fixtures.filter((f) => f.stage === 'league');
  const leagueDone = leagueFixtures.filter((f) => f.status === 'completed').length;
  const leaguePending = leagueFixtures.length - leagueDone;
  const leagueFinished = leagueFixtures.length > 0 && leaguePending === 0;
  const playoffFixtures = t.fixtures.filter((f) => f.stage !== 'league').sort((a, b) => a.matchNo - b.matchNo);
  const nextPlayoff = nextPlayoffFixture(t);
  const qualifyCount = Math.min(t.playoffTeams, state.franchises.length);
  const franchiseById = new Map(state.franchises.map((f) => [f.id, f] as const));
  const playerById = new Map(state.roster.map((p) => [p.id, p] as const));
  const champion = t.championId ? franchiseById.get(t.championId) : undefined;
  const runnerUp = t.runnerUpId ? franchiseById.get(t.runnerUpId) : undefined;
  const finalFx = t.fixtures.find((f) => f.stage === 'final');
  const finalResult = finalFx?.result ?? null;
  const potm = finalResult ? playerById.get(finalResult.playerOfMatchId) : undefined;
  const totalLeague = leagueFixtures.length;
  const progressPct = totalLeague > 0 ? Math.round((leagueDone / totalLeague) * 100) : 0;

  // Rounds for the fixture browser
  const leagueRounds = Array.from(new Set(leagueFixtures.map((f) => f.roundNo))).sort((a, b) => a - b);
  const roundKeys: string[] = [...leagueRounds.map(String), ...(playoffFixtures.length > 0 || leagueFinished ? ['playoffs'] : [])];
  const firstScheduledLeague = leagueFixtures.filter((f) => f.status === 'scheduled').sort((a, b) => a.roundNo - b.roundNo || a.matchNo - b.matchNo)[0];
  const lastPlayedLeague = leagueFixtures.filter((f) => f.status === 'completed').sort((a, b) => b.roundNo - a.roundNo || b.matchNo - a.matchNo)[0];
  const defaultRound = leaguePending > 0 && firstScheduledLeague ? String(firstScheduledLeague.roundNo) : leagueFinished || playoffFixtures.length > 0 ? 'playoffs' : lastPlayedLeague ? String(lastPlayedLeague.roundNo) : roundKeys[0] ?? '1';
  const effectiveRound = roundSel && roundKeys.includes(roundSel) ? roundSel : defaultRound;
  const roundIndex = Math.max(0, roundKeys.indexOf(effectiveRound));
  const roundFixtures =
    effectiveRound === 'playoffs'
      ? playoffFixtures
      : leagueFixtures.filter((f) => String(f.roundNo) === effectiveRound).sort((a, b) => a.matchNo - b.matchNo);
  const roundDone = roundFixtures.filter((f) => f.status === 'completed').length;
  const roundLabel = (key: string) => (key === 'playoffs' ? 'Playoffs & Final' : `League · Round ${key}`);
  const roundSelectLabel = (key: string) => {
    if (key === 'playoffs') return 'Playoffs & Final';
    const fx = leagueFixtures.filter((f) => String(f.roundNo) === key);
    return `League · Round ${key} (${fx.filter((f) => f.status === 'completed').length}/${fx.length})`;
  };

  const topRuns = [...playerStats].filter((p) => p.runs > 0).sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate).slice(0, 3);
  const topWickets = [...playerStats].filter((p) => p.wickets > 0).sort((a, b) => b.wickets - a.wickets || a.economy - b.economy).slice(0, 3);

  const run = async (key: string, fn: () => Promise<unknown>, successMsg?: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
      if (successMsg) toast.success(successMsg);
    } catch (e) {
      toast.error(errorMessage(e));
      void refresh(state.code);
    } finally {
      setBusy(null);
    }
  };

  const simulateFixture = (fx: Fixture) =>
    run(`fx:${fx.id}`, async () => {
      await execute({ type: 'simulate_fixture', fixtureId: fx.id });
      toast.success(`${fx.label}: match simulated. Opening the replay…`);
      navigate(`/match/${state.code}/${fx.id}`);
    });

  const simulateNextRound = () =>
    run('round', async () => {
      const next = firstScheduledLeague ?? nextPlayoff;
      if (!next) return;
      await execute({ type: 'simulate_fixture', fixtureId: next.id });
      toast.success(`${next.label}: match simulated. Opening the replay…`);
    });

  const simulateLeague = () => run('league', () => execute({ type: 'simulate_league' }), 'Every league match is complete. The playoffs are set.');

  const simulatePlayoffs = () =>
    run('playoffs', async () => {
      const next = await execute({ type: 'simulate_playoffs' });
      toast.success(next.status === 'complete' ? 'The playoffs are complete. A champion has been crowned!' : 'Playoffs advanced.');
    });

  const openNewSeason = () => {
    setNewPitch(t.pitch);
    setNewPlayoffs(state.franchises.length < 4 ? 2 : t.playoffTeams);
    setNewSeasonOpen(true);
  };

  const startNewSeason = () =>
    run('new-season', async () => {
      await execute({ type: 'start_tournament', pitch: newPitch, playoffTeams: state.franchises.length < 4 ? 2 : newPlayoffs, newSeason: true });
      setNewSeasonOpen(false);
      setRoundSel(null);
      toast.success(`New season started on ${PITCH_META[newPitch].label}. Squads stay locked; every stat and result is fresh.`);
    });

  const championAwards = t.awards;

  return (
    <div className="min-h-screen">
      <AppHeader backTo={`/results/${state.code}`} backLabel="Auction results" />
      <PageContainer>
        {/* Header */}
        <div className="mb-5 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">{completed ? 'Season complete' : 'Tournament live'}</span>
              <ConnectionPill status={connection} />
              <span className="chip chip-slate font-mono tracking-[0.16em]">ROOM {state.code}</span>
              <span className="chip chip-blue">
                <Layers size={11} /> {pitchMeta.label}
              </span>
              <span className="chip chip-gold">
                <Trophy size={11} /> {t.playoffTeams === 4 && state.franchises.length >= 4 ? 'Top 4 playoffs' : 'Top 2 final'}
              </span>
            </div>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl xl:text-7xl">
              {completed ? (
                <>
                  THE <span className="text-gold-grad">CHAMPIONS</span> RISE
                </>
              ) : (
                <>
                  ROAD TO THE <span className="text-green-grad">TROPHY</span>
                </>
              )}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              {completed
                ? `${champion?.name ?? 'The champion'} lift the trophy on a ${pitchMeta.label.toLowerCase()}. Replay the Final, study the bracket, and check every award.`
                : `${state.settings.format === '5v5' ? '5-over' : '20-over'} cricket · double round-robin · ${totalLeague} league matches · ${playoffFixtures.length > 0 ? 'playoffs underway' : qualifyCount === 4 ? 'top 4 qualify for IPL-style playoffs' : 'top 2 meet in the Final'}.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/stats/${state.code}`} className="btn btn-outline">
              <BarChart3 size={16} /> Season stats
            </Link>
            <Link to={`/results/${state.code}`} className="btn btn-ghost">
              <ListChecks size={16} /> Squads
            </Link>
            {finalFx?.status === 'completed' && (
              <Link to={`/match/${state.code}/${finalFx.id}`} className="btn btn-gold">
                <PlayCircle size={16} /> Watch the Final
              </Link>
            )}
          </div>
        </div>

        {/* Champion celebration */}
        {completed && champion ? (
          <motion.section
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative mb-5 overflow-hidden rounded-[26px] border border-gold-400/45 bg-gradient-to-br from-[#231a05] via-ink-900 to-ink-950 p-5 shadow-[0_0_80px_-30px_rgba(245,178,26,.6)] sm:p-7"
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(245,178,26,.2),transparent_55%)]" />
            <Confetti count={130} origin="top" duration={4} />
            <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center">
              <div>
                <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.28em] text-gold-300">
                  <Trophy size={14} /> Champions of room {state.code}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <TeamBadge shortName={champion.shortName} color={champion.color} size={82} />
                  <div className="min-w-0">
                    <h2 className="display break-words text-4xl leading-[0.9] text-gold-grad sm:text-6xl">{champion.name}</h2>
                    <p className="mt-2 text-sm text-slate-300">
                      Owner <span className="font-bold text-white">{champion.ownerName}</span> · Captain of the season
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="chip chip-gold !px-3 !py-1.5 !text-[11px]">
                    <Crown size={13} /> Champion
                  </span>
                  {runnerUp && (
                    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-slate-300">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Runner-up</span>
                      <TeamColourDot color={runnerUp.color} /> <span className="font-bold text-white">{runnerUp.name}</span>
                    </span>
                  )}
                  {t.thirdPlaceId && franchiseById.get(t.thirdPlaceId) && (
                    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-slate-300">
                      <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Third</span>
                      <TeamColourDot color={franchiseById.get(t.thirdPlaceId)!.color} /> <span className="font-bold text-white">{franchiseById.get(t.thirdPlaceId)!.name}</span>
                    </span>
                  )}
                </div>
                <p className="mt-4 max-w-xl text-xs leading-relaxed text-slate-400">
                  {finalResult ? `${finalResult.resultText}. ` : ''}
                  {finalResult && finalResult.superOver ? 'The Final went to a Super Over. ' : ''}
                  {leagueDone} league matches, {playoffFixtures.length} playoff matches, one trophy.
                </p>
                {potm && (
                  <p className="mt-2 inline-flex items-center gap-2 rounded-xl border border-gold-400/25 bg-gold-400/[0.07] px-3 py-1.5 text-xs text-gold-100">
                    <Medal size={14} className="text-gold-300" /> Player of the Match in the Final: <span className="font-bold text-white">{potm.name}</span>
                    <span className="text-slate-400">({potm.primaryRole === 'AR' ? 'All-rounder' : ROLE_CATEGORY[potm.primaryRole]})</span>
                    {finalResult && (
                      <span className="font-medium text-gold-200">{playerOfMatchPerformance(finalResult, potm.id)}</span>
                    )}
                  </p>
                )}
              </div>

              {/* Final scorecard summary */}
              {finalFx?.result && (
                <div className="rounded-2xl border border-white/10 bg-ink-950/55 p-4 backdrop-blur">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-300">
                      <Sparkles size={13} className="text-gold-300" /> Final scorecard
                    </h3>
                    <Link to={`/match/${state.code}/${finalFx.id}`} className="text-[11px] font-semibold text-pitch-300 hover:text-pitch-200">
                      Full replay →
                    </Link>
                  </div>
                  <div className="mt-3 space-y-2">
                    {finalFx.result.innings.map((inn, i) => {
                      const team = franchiseById.get(inn.battingTeamId);
                      const won = finalFx.result?.winnerTeamId === inn.battingTeamId;
                      return (
                        <div key={i} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${won ? 'border-gold-400/40 bg-gold-400/[0.08]' : 'border-white/[0.07] bg-white/[0.03]'}`}>
                          {team ? <TeamBadge shortName={team.shortName} color={team.color} size={32} /> : <span className="h-8 w-7 rounded-lg bg-white/10" />}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-white">{team?.name ?? 'Team'}</p>
                            <p className="text-[9px] text-slate-500">
                              {i === 0 ? '1st innings' : '2nd innings'} · {oversFromBalls(inn.legalBalls)} overs
                            </p>
                          </div>
                          <p className={`mono shrink-0 text-lg font-bold ${won ? 'text-gold-200' : 'text-slate-200'}`}>
                            {inn.runs}/{inn.wickets}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                  {finalFx.result.superOver && (
                    <p className="mt-2.5 rounded-lg border border-gold-400/20 bg-gold-400/[0.05] px-2.5 py-1.5 text-[10px] text-gold-100">
                      Super Over: {franchiseById.get(finalFx.result.superOver.innings[0].battingTeamId)?.shortName} {finalFx.result.superOver.innings[0].runs}/{finalFx.result.superOver.innings[0].wickets} ·{' '}
                      {franchiseById.get(finalFx.result.superOver.innings[1].battingTeamId)?.shortName} {finalFx.result.superOver.innings[1].runs}/{finalFx.result.superOver.innings[1].wickets}
                      {finalFx.result.superOver.attempt > 1 ? ` · attempt ${finalFx.result.superOver.attempt}` : ''}
                    </p>
                  )}
                  <p className="mt-3 text-center text-xs font-bold text-gold-100">{finalFx.result.resultText}</p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button onClick={openNewSeason} disabled={!isHost || !!busy} className="btn btn-gold btn-sm" title={isHost ? 'Start a new season with the same squads and a fresh pitch' : 'Only the host can start a new season'}>
                      {isHost ? <RotateCcw size={13} /> : <Lock size={12} />} {isHost ? 'Start a new season' : 'Host can start a new season'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.section>
        ) : (
          <section className="panel relative mb-5 overflow-hidden p-4 sm:p-5">
            <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full" style={{ background: `${pitchMeta.accent}1a`, filter: 'blur(40px)' }} />
            <div className="relative grid gap-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-center">
              <div>
                <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                  <Activity size={13} style={{ color: pitchMeta.accent }} /> League progress
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="display text-4xl text-white">{leagueDone}</span>
                  <span className="text-sm text-slate-400">of {totalLeague} league matches complete</span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/[0.07]">
                  <motion.div className="h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${progressPct}%` }} transition={{ duration: 0.6 }} style={{ background: `linear-gradient(90deg, ${pitchMeta.accent}, #ffc94a)` }} />
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Surface</p>
                <p className="mt-0.5 text-sm font-bold" style={{ color: pitchMeta.accent }}>
                  {pitchMeta.label}
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-slate-400">{pitchMeta.short} · affects every match</p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Up next</p>
                {leaguePending > 0 && firstScheduledLeague ? (
                  <>
                    <p className="mt-0.5 text-sm font-bold text-white">League · Round {firstScheduledLeague.roundNo}</p>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">
                      {franchiseById.get(firstScheduledLeague.homeTeamId)?.shortName} vs {franchiseById.get(firstScheduledLeague.awayTeamId)?.shortName} · {leaguePending} league match{leaguePending === 1 ? '' : 'es'} left
                    </p>
                  </>
                ) : nextPlayoff ? (
                  <>
                    <p className="mt-0.5 text-sm font-bold text-gold-200">{nextPlayoff.label.split(' · ')[0]}</p>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">
                      {franchiseById.get(nextPlayoff.homeTeamId)?.shortName} vs {franchiseById.get(nextPlayoff.awayTeamId)?.shortName}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-0.5 text-sm font-bold text-gold-200">Playoffs</p>
                    <p className="mt-0.5 text-[10px] text-slate-400">Simulate the next playoff to advance the bracket.</p>
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Awards */}
        {completed && championAwards && (
          <section className="mb-5">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Award size={17} className="text-gold-300" /> Season awards
                </h2>
                <p className="mt-1 text-xs text-slate-400">Computed from every completed match, excluding Super Overs.</p>
              </div>
              <Link to={`/stats/${state.code}`} className="text-xs font-semibold text-pitch-300 hover:text-pitch-200">
                Full leaderboards →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <AwardCard label="Player of the Tournament" icon={<Star size={16} />} award={championAwards.playerOfTournament} tone="from-gold-400/15 to-transparent border-gold-400/30" />
              <AwardCard label="Highest run scorer" icon={<TrendingUp size={16} />} award={championAwards.highestRuns} tone="from-sky-400/12 to-transparent border-sky-400/25" />
              <AwardCard label="Highest wicket taker" icon={<Target size={16} />} award={championAwards.highestWickets} tone="from-rose-400/12 to-transparent border-rose-400/25" />
              <AwardCard label="Best strike rate" icon={<Flame size={16} />} award={championAwards.bestStrikeRate} tone="from-orange-400/12 to-transparent border-orange-400/25" />
              <AwardCard label="Best economy" icon={<Shield size={16} />} award={championAwards.bestEconomy} tone="from-pitch-400/12 to-transparent border-pitch-400/25" />
              <AwardCard label="Most sixes" icon={<Zap size={16} />} award={championAwards.mostSixes} tone="from-purple-400/12 to-transparent border-purple-400/25" />
            </div>
          </section>
        )}

        {/* Main grid */}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_350px]">
          <div className="min-w-0 space-y-5">
            {/* Points table */}
            <section className="panel overflow-hidden">
              <div className="flex flex-wrap items-end justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-white">
                    <ListChecks size={17} className="text-pitch-400" /> Points table
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Win = 2 points · Tie / no result = 1 point each · NRR tiebreaker. {qualifyCount === 4 ? 'Top 4 qualify for the playoffs.' : 'Top 2 qualify for the Final.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="chip chip-gold !px-2 !py-1 !text-[9px]">
                    <span className="h-1.5 w-1.5 rounded-full bg-gold-300" /> Qualifying places
                  </span>
                  {!leagueFinished && <span className="chip chip-slate !px-2 !py-1 !text-[9px]">As it stands</span>}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-xs">
                  <thead>
                    <tr className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">
                      <th className="px-4 py-2.5 sm:pl-5">#</th>
                      <th className="px-2 py-2.5">Franchise</th>
                      <th className="px-2 py-2.5 text-center">P</th>
                      <th className="px-2 py-2.5 text-center">W</th>
                      <th className="px-2 py-2.5 text-center">L</th>
                      <th className="px-2 py-2.5 text-center">T</th>
                      <th className="px-2 py-2.5 text-center">Pts</th>
                      <th className="px-3 py-2.5 text-center">NRR</th>
                      <th className="px-2 py-2.5 text-center">Runs for</th>
                      <th className="px-2 py-2.5 text-center">Runs against</th>
                      <th className="px-2 py-2.5 text-center">Overs faced</th>
                      <th className="px-2 py-2.5 text-center">Overs bowled</th>
                      <th className="px-4 py-2.5 text-center sm:pr-5">Form</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((row, idx) => {
                      const f = franchiseById.get(row.teamId);
                      const isMine = !!f && f.userId === user?.id;
                      const qualified = idx < qualifyCount;
                      return (
                        <motion.tr
                          key={row.teamId}
                          layout
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className={`border-t border-white/[0.05] transition-colors ${qualified ? 'bg-gold-400/[0.04]' : ''} ${isMine ? 'outline outline-1 -outline-offset-1 outline-pitch-400/30' : ''}`}
                        >
                          <td className="px-4 py-3 sm:pl-5">
                            <span className={`mono inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold ${qualified ? 'border border-gold-400/40 bg-gold-400/15 text-gold-200' : 'border border-white/10 bg-white/[0.04] text-slate-400'}`}>{row.position || idx + 1}</span>
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {f ? <TeamBadge shortName={f.shortName} color={f.color} size={28} /> : <span className="h-8 w-7 rounded-lg bg-white/10" />}
                              <div className="min-w-0">
                                <p className="truncate text-xs font-extrabold text-white">{row.teamId ? f?.name ?? 'Team' : 'Team'}</p>
                                <p className="text-[9px] text-slate-500">
                                  {f?.shortName}
                                  {isMine ? ' · YOU' : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="mono px-2 py-2.5 text-center font-bold text-slate-200">{row.played}</td>
                          <td className="mono px-2 py-2.5 text-center font-bold text-pitch-300">{row.wins}</td>
                          <td className="mono px-2 py-2.5 text-center font-bold text-slate-400">{row.losses}</td>
                          <td className="mono px-2 py-2.5 text-center font-bold text-slate-400">{row.ties}</td>
                          <td className="mono px-2 py-2.5 text-center text-sm font-bold text-gold-200">{row.points}</td>
                          <td className={`mono px-3 py-2.5 text-center font-bold ${row.nrr > 0 ? 'text-pitch-300' : row.nrr < 0 ? 'text-rose-300' : 'text-slate-400'}`}>{formatNRR(row.nrr)}</td>
                          <td className="mono px-2 py-2.5 text-center text-slate-300">{row.runsFor}</td>
                          <td className="mono px-2 py-2.5 text-center text-slate-300">{row.runsAgainst}</td>
                          <td className="mono px-2 py-2.5 text-center text-slate-400">{oversFromBalls(row.ballsFaced)}</td>
                          <td className="mono px-2 py-2.5 text-center text-slate-400">{oversFromBalls(row.ballsBowled)}</td>
                          <td className="px-4 py-2.5 sm:pr-5">
                            <div className="flex items-center justify-center gap-1">
                              {row.form.length === 0 ? (
                                <span className="text-[10px] text-slate-600">—</span>
                              ) : (
                                row.form.slice(-5).map((r, i) => (
                                  <span key={i} className={`flex h-5 w-5 items-center justify-center rounded-md text-[9px] font-extrabold ${r === 'W' ? 'bg-pitch-400/20 text-pitch-300' : r === 'L' ? 'bg-rose-500/15 text-rose-300' : 'bg-gold-400/15 text-gold-200'}`}>
                                    {r}
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-white/[0.06] px-4 py-2.5 text-[10px] leading-relaxed text-slate-500 sm:px-5">
                Ranking order: points, then net run rate, then wins, then runs scored. For NRR, a side bowled out counts as having faced its full overs quota. Hover or tap any column to read it across.
              </p>
            </section>

            {/* Fixtures */}
            <section className="panel overflow-hidden">
              <div className="flex flex-col gap-3 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-bold text-white">
                      <CalendarDays size={17} className="text-pitch-400" /> Fixtures & results
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">Double round-robin · every team plays every other team twice, with home and away reversed in the second half.</p>
                  </div>
                  <span className="chip chip-slate">
                    {leagueDone}/{totalLeague} league played
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => setRoundSel(roundKeys[Math.max(0, roundIndex - 1)] ?? effectiveRound)} disabled={roundIndex <= 0} className="btn btn-ghost btn-sm p-2" aria-label="Previous round">
                    <ChevronLeft size={15} />
                  </button>
                  <select className="field min-w-0 flex-1 !py-2 text-xs sm:max-w-[300px]" value={effectiveRound} onChange={(e) => setRoundSel(e.target.value)} aria-label="Choose round">
                    {roundKeys.map((k) => (
                      <option key={k} value={k}>
                        {roundSelectLabel(k)}
                      </option>
                    ))}
                  </select>
                  <button onClick={() => setRoundSel(roundKeys[Math.min(roundKeys.length - 1, roundIndex + 1)] ?? effectiveRound)} disabled={roundIndex >= roundKeys.length - 1} className="btn btn-ghost btn-sm p-2" aria-label="Next round">
                    <ChevronRight size={15} />
                  </button>
                  <span className="ml-auto text-[11px] text-slate-400">
                    {roundLabel(effectiveRound)} · <span className="font-bold text-white">{roundFixtures.length}</span> match{roundFixtures.length === 1 ? '' : 'es'} · {roundDone} played
                  </span>
                </div>
              </div>

              <div className="space-y-2 p-3 sm:p-4">
                <AnimatePresence initial={false} mode="popLayout">
                  {roundFixtures.length === 0 ? (
                    <motion.div key="no-fixtures" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
                      <Clock3 size={20} className="mx-auto text-slate-500" />
                      <p className="mt-2 text-sm font-semibold text-slate-300">
                        {effectiveRound === 'playoffs' ? (leaguePending > 0 ? 'The playoffs begin once every league match is complete.' : 'Playoff fixtures will appear here as the bracket advances.') : 'No fixtures in this round.'}
                      </p>
                    </motion.div>
                  ) : (
                    roundFixtures.map((fx) => {
                      const home = franchiseById.get(fx.homeTeamId);
                      const away = franchiseById.get(fx.awayTeamId);
                      const isDone = fx.status === 'completed' && !!fx.result;
                      const winner = winnerOf(fx);
                      const isPlayoff = fx.stage !== 'league';
                      const isSimulating = busy === `fx:${fx.id}`;
                      const scoreLine = fx.result
                        ? `${home?.shortName ?? 'Home'} ${inningsLine(fx.result, fx.homeTeamId)} · ${away?.shortName ?? 'Away'} ${inningsLine(fx.result, fx.awayTeamId)}`
                        : '';
                      return (
                        <motion.div
                          key={fx.id}
                          layout
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.22 }}
                          className={`rounded-2xl border p-3 sm:p-3.5 ${isPlayoff ? 'border-gold-400/25 bg-gold-400/[0.035]' : 'border-white/[0.06] bg-white/[0.025]'}`}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="flex flex-wrap items-center gap-2 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">
                              <span className={isPlayoff ? 'text-gold-300' : ''}>{fx.label}</span>
                              <span className="text-slate-700">·</span> Match {fx.matchNo}
                              {fx.result?.superOver && <span className="chip chip-gold !px-1.5 !py-0 !text-[8px]">Super Over</span>}
                            </span>
                            {isDone ? (
                              <span className="chip chip-green !px-2 !py-0.5 !text-[8px]">
                                <CheckCircle2 size={9} /> Result
                              </span>
                            ) : (
                              <span className="chip chip-slate !px-2 !py-0.5 !text-[8px]">
                                <Clock3 size={9} /> Scheduled
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                                {home && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <TeamBadge shortName={home.shortName} color={home.color} size={24} />
                                    <span className={`text-xs font-bold ${isDone && winner === home.id ? 'text-gold-200' : 'text-white'}`}>{home.name}</span>
                                    {isDone && winner === home.id && <Crown size={11} className="text-gold-300" />}
                                  </span>
                                )}
                                <span className="text-[9px] font-bold uppercase tracking-widest text-slate-600">vs</span>
                                {away && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <TeamBadge shortName={away.shortName} color={away.color} size={24} />
                                    <span className={`text-xs font-bold ${isDone && winner === away.id ? 'text-gold-200' : 'text-white'}`}>{away.name}</span>
                                    {isDone && winner === away.id && <Crown size={11} className="text-gold-300" />}
                                  </span>
                                )}
                              </div>
                              {isDone && fx.result ? (
                                <>
                                  <p className="mt-2 text-[11px] font-semibold text-slate-200">{fx.result.resultText}</p>
                                  <p className="mono mt-0.5 text-[10px] text-slate-500">{scoreLine}</p>
                                </>
                              ) : (
                                <p className="mt-1.5 text-[11px] text-slate-500">
                                  {isHost ? 'Ready to simulate. Watch it in the Match Centre straight after.' : 'Awaiting the host’s simulation.'}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
                              {isDone && (
                                <Link to={`/match/${state.code}/${fx.id}`} className="btn btn-outline btn-sm">
                                  <PlayCircle size={13} /> Watch match
                                </Link>
                              )}
                              {isHost && !isDone && (
                                <button onClick={() => void simulateFixture(fx)} disabled={!!busy} className="btn btn-gold btn-sm">
                                  {isSimulating ? <Spinner className="h-3.5 w-3.5 text-ink-950" /> : <FastForward size={13} />}
                                  {isSimulating ? 'Playing…' : 'Play'}
                                </button>
                              )}
                              {!isHost && !isDone && (
                                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1.5 text-[10px] text-slate-500">
                                  <Lock size={11} /> Host simulates
                                </span>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })
                  )}
                </AnimatePresence>
              </div>
            </section>
          </div>

          {/* Right rail */}
          <aside className="min-w-0 space-y-4">
            {/* Host panel */}
            <div className="panel relative overflow-hidden p-5">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold-400/70 to-transparent" />
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  {isHost ? <Crown size={17} className="text-gold-300" /> : <Lock size={16} className="text-slate-400" />}
                  {isHost ? 'Host controls' : 'Simulation status'}
                </h2>
                <span className="chip chip-slate font-mono tracking-[0.16em]">ROOM {state.code}</span>
              </div>

              {completed ? (
                <>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">
                    This season is complete. The champion, final scorecard and awards are saved. {isHost ? 'Start a new season with the same squads and a fresh pitch whenever you are ready.' : 'Only the host can start a new season.'}
                  </p>
                  {isHost ? (
                    <button onClick={openNewSeason} className="btn btn-gold mt-4 w-full">
                      <RotateCcw size={16} /> Start a new season
                    </button>
                  ) : (
                    <p className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 text-[11px] text-slate-400">Ask {state.hostName} to start a new season.</p>
                  )}
                </>
              ) : isHost ? (
                <>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">Every result is simulated on the server with the stored fixture seed, pitch and squads. Nobody can overwrite a result once it is played.</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2">
                      <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">League</p>
                      <p className="mono mt-0.5 text-sm font-bold text-white">
                        {leagueDone}<span className="text-slate-500">/{totalLeague}</span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2">
                      <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">Playoffs</p>
                      <p className="mono mt-0.5 text-sm font-bold text-white">
                        {playoffFixtures.filter((f) => f.status === 'completed').length}<span className="text-slate-500">/{t.playoffTeams === 4 && state.franchises.length >= 4 ? 4 : 1}</span>
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2">
                    {leaguePending > 0 ? (
                      <>
                        <button onClick={simulateNextRound} disabled={!!busy} className="btn btn-gold w-full">
                          {busy === 'round' ? <Spinner className="h-4 w-4 text-ink-950" /> : <FastForward size={16} />}
                          {busy === 'round' ? 'Playing…' : `Play next match${firstScheduledLeague ? ` (Round ${firstScheduledLeague.roundNo})` : ''}`}
                        </button>
                        <p className="text-center text-[10px] leading-relaxed text-slate-500">One match is simulated at a time so everyone can watch the full replay. Once the league ends, the playoff bracket is created automatically.</p>
                      </>
                    ) : leagueFinished ? (
                      <>
                        <button onClick={simulateNextRound} disabled={!!busy || !nextPlayoff} className="btn btn-gold w-full">
                          {busy === 'round' ? <Spinner className="h-4 w-4 text-ink-950" /> : <FastForward size={16} />}
                          {busy === 'round' ? 'Playing…' : nextPlayoff ? `Play ${nextPlayoff.label.split(' · ')[0]}` : 'No playoff match ready'}
                        </button>
                        <p className="text-center text-[10px] leading-relaxed text-slate-500">
                          {t.playoffTeams === 4 && state.franchises.length >= 4 ? 'Qualifier 1 → Eliminator → Qualifier 2 → Final. Ties in playoffs are settled by Super Overs.' : 'The top two meet in a one-off Final. A tie is settled by a Super Over.'}
                        </p>
                      </>
                    ) : (
                      <p className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 text-[11px] text-slate-400">No matches are scheduled. Use “Start a new season” if needed.</p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">
                    Only <span className="font-semibold text-white">{state.hostName}</span> can simulate matches. Results, the table, the bracket and the awards update here instantly while you watch.
                  </p>
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-xs">
                      <span className="text-slate-400">League played</span>
                      <span className="mono font-bold text-white">
                        {leagueDone}/{totalLeague}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-xs">
                      <span className="text-slate-400">Playoff matches</span>
                      <span className="mono font-bold text-white">{playoffFixtures.length}</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-gold-400/20 bg-gold-400/[0.06] px-3 py-2.5 text-[11px] text-gold-100">
                      <Lock size={13} className="shrink-0 text-gold-300" /> {leaguePending > 0 ? `Waiting for the host · ${leaguePending} league matches to go` : completed ? 'Season complete' : 'Waiting for the host to simulate the playoffs'}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Season leaders */}
            <div className="panel p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <TrendingUp size={16} className="text-pitch-400" /> Season leaders
                </h2>
                <Link to={`/stats/${state.code}`} className="text-[11px] font-semibold text-pitch-300 hover:text-pitch-200">
                  All stats →
                </Link>
              </div>
              {playerStats.some((p) => p.matches > 0) ? (
                <div className="mt-3 space-y-4">
                  <div>
                    <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Most runs</p>
                    <div className="space-y-1.5">
                      {topRuns.length === 0 && <p className="text-[11px] text-slate-500">No runs scored yet.</p>}
                      {topRuns.map((p, i) => (
                        <div key={p.playerId} className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.025] px-2.5 py-2">
                          <span className="mono flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-400/10 text-[9px] font-bold text-sky-300">{i + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-white">{p.name}</p>
                            <p className="truncate text-[9px] text-slate-500">{p.teamName}</p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="mono text-xs font-bold text-white">{p.runs}</p>
                            <p className="text-[9px] text-slate-500">SR {p.strikeRate.toFixed(1)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Most wickets</p>
                    <div className="space-y-1.5">
                      {topWickets.length === 0 && <p className="text-[11px] text-slate-500">No wickets taken yet.</p>}
                      {topWickets.map((p, i) => (
                        <div key={p.playerId} className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.025] px-2.5 py-2">
                          <span className="mono flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-rose-400/10 text-[9px] font-bold text-rose-300">{i + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-white">{p.name}</p>
                            <p className="truncate text-[9px] text-slate-500">{p.teamName}</p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="mono text-xs font-bold text-white">{p.wickets}</p>
                            <p className="text-[9px] text-slate-500">Econ {p.economy.toFixed(2)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-3 rounded-xl border border-dashed border-white/10 px-3 py-5 text-center text-[11px] leading-relaxed text-slate-500">
                  No matches have been played yet.
                  <br />
                  {isHost ? 'Simulate the first round to populate the standings and leaderboards.' : 'Stats appear as soon as the host simulates the first match.'}
                </p>
              )}
            </div>

            {/* Season facts */}
            <div className="panel-soft p-5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <Shield size={15} className="text-gold-300" /> Season facts
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {[
                  ['Pitch', `${pitchMeta.label} · ${pitchMeta.short}`],
                  ['Format', `${state.settings.format === '5v5' ? '5 vs 5 (5 overs)' : '11 vs 11 (20 overs)'}`],
                  ['League', `${totalLeague} matches · double round-robin`],
                  ['Playoffs', t.playoffTeams === 4 && state.franchises.length >= 4 ? 'Top 4 · Q1, Eliminator, Q2, Final' : 'Top 2 · direct Final'],
                  ['Tie-breakers', 'Points → NRR → wins → runs scored'],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-3">
                    <span className="text-slate-500">{k}</span>
                    <span className="max-w-[200px] text-right font-semibold text-slate-200">{v}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 border-t border-white/[0.06] pt-3 text-[10px] leading-relaxed text-slate-500">
                League ties are worth one point each. Playoff ties are resolved by repeated one-over Super Overs (two wickets, three batters). Every scorecard is stored with its seed so any match can be replayed exactly.
              </p>
            </div>
          </aside>
        </div>

        {/* Bracket */}
        <section className="panel mt-5 overflow-hidden p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <Trophy size={17} className="text-gold-300" /> Playoff bracket
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {t.playoffTeams === 4 && state.franchises.length >= 4
                  ? 'IPL-style playoffs: Qualifier 1 and the Eliminator feed Qualifier 2, then the Final crowns the champion.'
                  : 'Top two after the league meet in a one-off Final for the trophy.'}
              </p>
            </div>
            <span className="chip chip-slate">
              <Users size={11} /> {state.franchises.length} franchises
            </span>
          </div>
          <PlayoffBracket state={state} tournament={t} />
          {leaguePending > 0 && (
            <p className="mt-2 flex items-center gap-2 rounded-xl border border-gold-400/20 bg-gold-400/[0.05] px-3 py-2.5 text-[11px] text-gold-100">
              <Gavel size={13} className="shrink-0 text-gold-300" /> Qualification is “as it stands” until all {totalLeague} league matches are complete. {leaguePending} match{leaguePending === 1 ? '' : 'es'} remain.
            </p>
          )}
        </section>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-5 text-xs text-slate-500">
          <span>
            Room <span className="mono font-bold tracking-widest text-pitch-300">{state.code}</span> · Host: {state.hostName} · {money(state.franchises.reduce((s, f) => s + f.spent, 0))} spent at the auction
          </span>
          <div className="flex flex-wrap gap-2">
            <Link to={`/results/${state.code}`} className="btn btn-ghost btn-sm">
              <ArrowLeft size={13} /> Auction results
            </Link>
            <Link to={`/stats/${state.code}`} className="btn btn-ghost btn-sm">
              <BarChart3 size={13} /> Stats dashboard
            </Link>
          </div>
        </div>
      </PageContainer>

      {/* New season modal */}
      <Modal
        open={newSeasonOpen}
        onClose={() => (busy === 'new-season' ? undefined : setNewSeasonOpen(false))}
        title="Start a new season"
        subtitle="Squads and owners stay the same. Fixtures, results, stats, awards and the previous trophy are replaced by a fresh season."
        size="md"
        footer={
          <>
            <button onClick={() => setNewSeasonOpen(false)} disabled={busy === 'new-season'} className="btn btn-ghost">
              Cancel
            </button>
            <button onClick={startNewSeason} disabled={busy === 'new-season'} className="btn btn-gold">
              {busy === 'new-season' ? <Spinner className="h-4 w-4 text-ink-950" /> : <RotateCcw size={15} />} Start new season
            </button>
          </>
        }
      >
        <div>
          <p className="field-label">Pitch for the new season</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {PITCHES.map((p) => {
              const meta = PITCH_META[p];
              const active = newPitch === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setNewPitch(p)}
                  className={`rounded-xl border px-3 py-3 text-left transition ${active ? 'bg-pitch-400/[0.08]' : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20'}`}
                  style={active ? { borderColor: `${meta.accent}aa` } : undefined}
                >
                  <p className="text-xs font-extrabold text-white">{meta.label}</p>
                  <p className="mt-0.5 text-[10px] font-semibold" style={{ color: meta.accent }}>
                    {meta.short}
                  </p>
                  <p className="mt-1 text-[10px] leading-snug text-slate-400">{meta.blurb}</p>
                </button>
              );
            })}
          </div>
        </div>
        {state.franchises.length >= 4 && (
          <div className="mt-4">
            <p className="field-label">Playoff format</p>
            <div className="grid grid-cols-2 gap-2">
              {([4, 2] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setNewPlayoffs(n)}
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${newPlayoffs === n ? 'border-gold-400/50 bg-gold-400/[0.07]' : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20'}`}
                >
                  <p className="text-xs font-bold text-white">{n === 4 ? 'Top 4 · IPL playoffs' : 'Top 2 · direct Final'}</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-slate-400">{n === 4 ? 'Qualifier 1, Eliminator, Qualifier 2, Final.' : '1st vs 2nd in one winner-takes-all match.'}</p>
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="mt-4 flex items-start gap-2 rounded-xl border border-gold-400/20 bg-gold-400/[0.05] px-3 py-2.5 text-[11px] leading-relaxed text-gold-100">
          <Sparkles size={13} className="mt-0.5 shrink-0 text-gold-300" /> New fixtures use a fresh seed base, so results will differ even on the same pitch. The auction database and squads are not changed.
        </p>
      </Modal>

      <span className="hidden">
        <Award size={1} />
        <Medal size={1} />
        <ArrowRight size={1} />
      </span>
    </div>
  );
}

function formatOversLabel(pitch: Pitch): string {
  return `${PITCH_META[pitch]?.label ?? 'Balanced Pitch'} `;
}
