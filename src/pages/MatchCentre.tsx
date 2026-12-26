import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BarChart3,
  CircleDot,
  Flame,
  Gauge,
  History,
  Info,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SkipForward,
  Sparkles,
  Star,
  Target,
  Trophy,
  Wind,
  X,
} from 'lucide-react';
import { AppHeader, ConnectionPill, PageContainer } from '../components/AppHeader';
import { TeamBadge, TeamColourDot, teamGradient } from '../components/TeamBadge';
import { StadiumBackground } from '../components/StadiumBackground';
import { Confetti } from '../components/Confetti';
import { ErrorPanel, FullPageLoader, Spinner } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import type { ConnectionStatus } from '../lib/backend';
import { buildDemoRoom } from '../lib/demoMatch';
import { useSoundStore } from '../store/soundStore';
import { playSfx, type SfxName } from '../lib/sfx';
import { COLORS, ROLE_CATEGORY } from '../../shared/types';
import type { BallEvent, BattingCard, BowlingCard, Franchise, InningsResult, MatchResult, Player, RoomState, TeamColorKey } from '../../shared/types';
import { money, oversFromBalls, PITCH_META, roleLabel } from '../../shared/format';

type Speed = 'slow' | 'normal' | 'fast';

const SPEED_META: Record<Speed, { label: string; hint: string; delay: number }> = {
  slow: { label: 'Slow', hint: 'Ball-by-ball viewing · every delivery', delay: 900 },
  normal: { label: 'Normal', hint: 'Over-by-over viewing · one over per step', delay: 1500 },
  fast: { label: 'Fast', hint: 'Quick simulation · an over in a blink', delay: 130 },
};

interface SeqInnings {
  inn: InningsResult;
  seqIdx: number;
  superOver: boolean;
  label: string;
}

interface TimelineItem {
  seqIdx: number;
  evIdx: number;
  event: BallEvent;
  endOfOver: boolean;
}

interface LastStep {
  key: number;
  seqIdx: number;
  firstEvIdx: number;
  events: BallEvent[];
}

interface BatLive {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
}

interface BowlLive {
  balls: number;
  runs: number;
  wickets: number;
}

interface Snapshot {
  seqIdx: number;
  consumed: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  target: number | null;
  totalOvers: number;
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  isSuperOver: boolean;
  innings: InningsResult;
}

function teamFromRoster(state: RoomState | null, teamId: string): Franchise | undefined {
  return state?.franchises.find((f) => f.id === teamId);
}

function ballTone(ev: BallEvent): string {
  if (ev.isWicket) return 'border-rose-400/50 bg-rose-500/20 text-rose-200';
  if (ev.runsBat === 6) return 'border-gold-400/55 bg-gold-400/20 text-gold-200';
  if (ev.runsBat === 4) return 'border-sky-400/55 bg-sky-400/15 text-sky-200';
  if (ev.extraType) return 'border-white/10 bg-white/[0.06] text-slate-300';
  if (ev.runsBat > 0) return 'border-pitch-400/30 bg-pitch-400/10 text-pitch-200';
  return 'border-white/[0.07] bg-white/[0.03] text-slate-500';
}

function ChartTooltip({ active, payload, label, names }: { active?: boolean; payload?: { dataKey?: string | number; value?: number; color?: string }[]; label?: number; names: [string, string] }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-white/10 bg-ink-950/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      <p className="mb-1 font-bold text-white">After over {label}</p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center justify-between gap-4 text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} /> {p.dataKey === 'first' ? names[0] : names[1]}
          </span>
          <span className="mono font-bold text-white">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

interface MatchCentreViewProps {
  code: string;
  fixtureId: string;
  state: RoomState | null;
  loading: boolean;
  error: string | null;
  errorCode: string | null;
  connection: ConnectionStatus;
  refresh: (code?: string) => Promise<void>;
  demo?: boolean;
}

function MatchCentreView({ code, fixtureId, state, loading, error, errorCode, connection, refresh, demo = false }: MatchCentreViewProps) {
  const [speed, setSpeed] = useState<Speed>('normal');
  const [playing, setPlaying] = useState(true);
  const [cursor, setCursor] = useState(0);
  const [lastStep, setLastStep] = useState<LastStep | null>(null);
  const [resultDismissed, setResultDismissed] = useState(false);
  const lastSfxAt = useRef(0);

  const upper = code.toUpperCase();
  const fixture = state?.tournament?.fixtures.find((f) => f.id === fixtureId) ?? null;
  const result: MatchResult | null = fixture?.result ?? null;

  // ---- Build the stored timeline (regulation innings + Super Over)
  const inningsSeq = useMemo<SeqInnings[]>(() => {
    if (!result) return [];
    const seq: SeqInnings[] = result.innings.map((inn, i) => ({
      inn,
      seqIdx: i,
      superOver: false,
      label: i === 0 ? '1st innings' : '2nd innings',
    }));
    if (result.superOver) {
      result.superOver.innings.forEach((inn, i) => {
        seq.push({ inn, seqIdx: 2 + i, superOver: true, label: `Super Over · ${i === 0 ? '1st' : '2nd'} innings` });
      });
    }
    return seq;
  }, [result]);

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];
    inningsSeq.forEach((s) => {
      s.inn.balls.forEach((event, evIdx) => {
        const next = s.inn.balls[evIdx + 1];
        items.push({ seqIdx: s.seqIdx, evIdx, event, endOfOver: !next || next.over !== event.over });
      });
    });
    return items;
  }, [inningsSeq]);

  /** For each event position, the position just after the end of that over. */
  const overStep = useMemo<number[]>(() => {
    const steps = new Array<number>(timeline.length);
    for (let i = timeline.length - 1; i >= 0; i--) {
      if (timeline[i].endOfOver) steps[i] = i + 1;
      else steps[i] = steps[i + 1] ?? i + 1;
    }
    return steps;
  }, [timeline]);

  const total = timeline.length;
  const safeCursor = Math.min(cursor, total);
  const finished = total > 0 && safeCursor >= total;
  const showResult = finished && !!result && !resultDismissed;

  // ---- Snapshot at the current cursor position (works for any speed)
  const snapshot = useMemo<Snapshot | null>(() => {
    if (inningsSeq.length === 0) return null;
    let seqIdx: number;
    let consumed: number;
    if (safeCursor >= total) {
      seqIdx = inningsSeq.length - 1;
      consumed = inningsSeq[seqIdx].inn.balls.length;
    } else {
      const item = timeline[safeCursor];
      seqIdx = item.seqIdx;
      consumed = item.evIdx;
    }
    const seq = inningsSeq[seqIdx];
    const inn = seq.inn;
    const balls = inn.balls;
    const prevEv = consumed > 0 ? balls[consumed - 1] : null;
    const nextEv = consumed < balls.length ? balls[consumed] : null;
    const strikerId = nextEv?.batterId ?? prevEv?.batterId ?? inn.batting.find((b) => b.didBat)?.playerId ?? inn.batting[0]?.playerId ?? null;
    let nonStrikerId: string | null = nextEv?.nonStrikerId ?? prevEv?.nonStrikerId ?? inn.batting[1]?.playerId ?? null;
    if (nonStrikerId === strikerId) nonStrikerId = prevEv && prevEv.nonStrikerId !== strikerId ? prevEv.nonStrikerId : null;
    const bowlerId = nextEv?.bowlerId ?? prevEv?.bowlerId ?? inn.bowling.find((b) => b.balls > 0)?.playerId ?? inn.bowling[0]?.playerId ?? null;
    return {
      seqIdx,
      consumed,
      runs: prevEv?.scoreRuns ?? 0,
      wickets: prevEv?.scoreWickets ?? 0,
      legalBalls: prevEv?.legalBalls ?? 0,
      target: inn.target,
      totalOvers: inn.totalOvers,
      strikerId,
      nonStrikerId,
      bowlerId,
      isSuperOver: seq.superOver,
      innings: inn,
    };
  }, [inningsSeq, timeline, total, safeCursor]);

  // ---- Live batting / bowling / partnership from consumed deliveries
  const live = useMemo(() => {
    const batters = new Map<string, BatLive>();
    const bowlers = new Map<string, BowlLive>();
    let partnership = { runs: 0, balls: 0 };
    let currentOverBalls: BallEvent[] = [];
    let completedOvers = 0;
    if (!snapshot) return { batters, bowlers, partnership, currentOverBalls, completedOvers };
    const balls = snapshot.innings.balls;
    const consumed = Math.min(snapshot.consumed, balls.length);
    const consumedEvents = balls.slice(0, consumed);
    const bat = (id: string): BatLive => {
      let b = batters.get(id);
      if (!b) {
        b = { runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
        batters.set(id, b);
      }
      return b;
    };
    const bowl = (id: string): BowlLive => {
      let b = bowlers.get(id);
      if (!b) {
        b = { balls: 0, runs: 0, wickets: 0 };
        bowlers.set(id, b);
      }
      return b;
    };
    for (const ev of consumedEvents) {
      const b = bat(ev.batterId);
      if (ev.extraType !== 'wide' && ev.extraType !== 'noball') b.balls += 1;
      b.runs += ev.runsBat;
      if (ev.runsBat === 4) b.fours += 1;
      if (ev.runsBat === 6) b.sixes += 1;
      const bw = bowl(ev.bowlerId);
      if (ev.extraType !== 'wide' && ev.extraType !== 'noball') bw.balls += 1;
      let conceded = ev.runsBat;
      if (ev.extraType === 'wide' || ev.extraType === 'noball') conceded += ev.extras;
      bw.runs += conceded;
      if (ev.isWicket) {
        bw.wickets += ev.wicketType === 'run out' ? 0 : 1;
        if (ev.dismissedId) bat(ev.dismissedId).out = true;
      }
      if (ev.isWicket) {
        partnership = { runs: 0, balls: 0 };
      } else {
        partnership.runs += ev.totalRuns;
        if (ev.extraType !== 'wide' && ev.extraType !== 'noball') partnership.balls += 1;
      }
    }
    if (consumed > 0) {
      const last = balls[consumed - 1];
      currentOverBalls = consumedEvents.filter((ev) => ev.over === last.over);
      const overDone = consumed === balls.length || balls[consumed].over !== last.over;
      completedOvers = Math.min(snapshot.innings.overSummaries.length, overDone ? last.over + 1 : last.over);
    }
    return { batters, bowlers, partnership, currentOverBalls, completedOvers };
  }, [snapshot]);

  // ---- Commentary from consumed events (newest first)
  const commentary = useMemo(() => {
    const consumed = timeline.slice(0, safeCursor).map((item, idx) => ({ ...item, globalIdx: idx }));
    const newest = consumed.slice(-70).reverse();
    return newest;
  }, [timeline, safeCursor]);

  // ---- Over-by-over progression (regulation innings)
  const chartData = useMemo(() => {
    if (!result || !snapshot) return [];
    const played: [number, number] = [0, 0];
    for (let i = 0; i < 2; i++) {
      const inn = result.innings[i];
      if (!inn) continue;
      if (snapshot.seqIdx > i) {
        played[i] = inn.overSummaries.length;
      } else if (snapshot.seqIdx === i) {
        const consumed = Math.min(snapshot.consumed, inn.balls.length);
        if (consumed === 0) {
          played[i] = 0;
        } else {
          const last = inn.balls[consumed - 1];
          const overDone = consumed === inn.balls.length || inn.balls[consumed].over !== last.over;
          played[i] = Math.min(inn.overSummaries.length, overDone ? last.over + 1 : last.over);
        }
      }
    }
    const rows: { over: number; first: number | null; second: number | null }[] = [];
    for (let o = 1; o <= result.overs; o++) {
      const first = o <= played[0] ? result.innings[0].overSummaries[o - 1]?.cumulativeRuns ?? null : null;
      const second = o <= played[1] ? result.innings[1].overSummaries[o - 1]?.cumulativeRuns ?? null : null;
      if (first !== null || second !== null) rows.push({ over: o, first, second });
    }
    return rows;
  }, [result, snapshot]);

  // ---- Highlight from the deliveries consumed in the last playback step
  const highlight = useMemo(() => {
    if (!lastStep) return null;
    const evs = lastStep.events;
    const wicket = [...evs].reverse().find((e) => e.isWicket);
    if (wicket) return { type: 'wicket' as const, text: 'WICKET!', sub: wicket.commentary };
    const six = [...evs].reverse().find((e) => e.runsBat === 6);
    if (six) return { type: 'six' as const, text: 'SIX!', sub: six.commentary };
    const four = [...evs].reverse().find((e) => e.runsBat === 4);
    if (four) return { type: 'four' as const, text: 'FOUR!', sub: four.commentary };
    return null;
  }, [lastStep]);

  // ---- Playback timer
  useEffect(() => {
    if (!result || !playing) return;
    if (total === 0) return;
    if (safeCursor >= total) {
      setPlaying(false);
      return;
    }
    const delay = SPEED_META[speed].delay;
    const id = window.setTimeout(() => {
      const next = speed === 'slow' ? Math.min(total, safeCursor + 1) : Math.min(total, overStep[safeCursor] ?? safeCursor + 1);
      const items = timeline.slice(safeCursor, next);
      if (items.length === 0) {
        setPlaying(false);
        return;
      }
      const first = items[0];
      setLastStep({ key: safeCursor * 10000 + next, seqIdx: first.seqIdx, firstEvIdx: first.evIdx, events: items.map((x) => x.event) });
      setCursor(next);
      if (next >= total) setPlaying(false);
    }, delay);
    return () => window.clearTimeout(id);
  }, [playing, safeCursor, speed, timeline, overStep, total, result]);

  // ---- Sounds
  useEffect(() => {
    if (!lastStep) return;
    const nowMs = Date.now();
    if (nowMs - lastSfxAt.current < 180) return;
    const evs = lastStep.events;
    let name: SfxName | null = null;
    if (evs.some((e) => e.isWicket)) name = 'wicket';
    else if (evs.some((e) => e.runsBat === 6)) name = 'six';
    else if (evs.some((e) => e.runsBat === 4)) name = 'four';
    if (name) {
      lastSfxAt.current = nowMs;
      playSfx(name, useSoundStore.getState().muted);
    }
  }, [lastStep]);

  useEffect(() => {
    if (showResult) playSfx('trophy', useSoundStore.getState().muted);
  }, [showResult]);

  const restart = (autoPlay = true) => {
    setCursor(0);
    setLastStep(null);
    setResultDismissed(false);
    setPlaying(autoPlay);
  };

  const skipToEnd = () => {
    setCursor(total);
    setLastStep(null);
    setPlaying(false);
    setResultDismissed(false);
  };

  const togglePlay = () => {
    if (finished) {
      restart(true);
      return;
    }
    setPlaying((p) => !p);
  };

  const scrub = (value: number) => {
    const v = Math.max(0, Math.min(total, value));
    setCursor(v);
    setPlaying(false);
    setLastStep(null);
    if (v < total) setResultDismissed(false);
  };

  // ---- Guards (after all hooks)
  if (!state) {
    if (loading) {
      return (
        <div className="min-h-screen">
          <AppHeader backTo="/" backLabel="Home" showRoom={false} />
          <FullPageLoader title="Opening the Match Centre…" sub={`Room ${upper}`} />
        </div>
      );
    }
    return (
      <div className="min-h-screen">
        <AppHeader backTo="/" backLabel="Home" showRoom={false} />
        <ErrorPanel
          title={errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND' ? 'This match is private' : 'Could not load this match'}
          message={
            errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND'
              ? `Your session is not a franchise in room ${upper}. Open this page in the tab that joined the room.`
              : error ?? 'The match could not be loaded. Check your connection and try again.'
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

  const backTarget = demo ? '/' : state.tournament ? `/tournament/${state.code}` : `/results/${state.code}`;
  const backLabel = demo ? 'Home' : state.tournament ? 'Tournament' : 'Results';

  if (!fixture || !result || !snapshot || inningsSeq.length < 2 || total === 0) {
    return (
      <div className="min-h-screen">
        <AppHeader backTo={backTarget} backLabel="Back" />
        <ErrorPanel
          title={!fixture ? 'Match not found' : fixture.status !== 'completed' ? 'This match has not been played yet' : 'Scorecard unavailable'}
          message={
            !fixture
              ? 'This fixture does not exist in this room. It may belong to a previous season. Head back to the tournament to see the current fixtures.'
              : fixture.status !== 'completed'
                ? 'The result is created when the host simulates this fixture. Once it is played, the full ball-by-ball replay appears here for everyone.'
                : 'The stored scorecard for this match is missing or incomplete.'
          }
          action={
            <>
              <Link to={backTarget} className="btn btn-gold">
                <ArrowLeft size={15} /> Back to {state.tournament ? 'tournament' : 'results'}
              </Link>
              <button onClick={() => void refresh(state.code)} className="btn btn-ghost">
                Try again
              </button>
            </>
          }
        />
      </div>
    );
  }

  const teamA = teamFromRoster(state, fixture.homeTeamId);
  const teamB = teamFromRoster(state, fixture.awayTeamId);
  const battTeam = teamFromRoster(state, snapshot.innings.battingTeamId);
  const bowlTeam = teamFromRoster(state, snapshot.innings.bowlingTeamId);
  const winningTeam = result.winnerTeamId ? teamFromRoster(state, result.winnerTeamId) : undefined;
  const playerById = new Map<string, Player>(state.roster.map((p) => [p.id, p]));
  const playerName = (id: string | null | undefined, fallback = 'Player'): string => {
    if (!id) return fallback;
    return playerById.get(id)?.name ?? snapshot.innings.batting.find((b) => b.playerId === id)?.name ?? snapshot.innings.bowling.find((b) => b.playerId === id)?.name ?? fallback;
  };
  const playerRole = (id: string | null | undefined): string => {
    if (!id) return '';
    return ROLE_CATEGORY[playerById.get(id)?.primaryRole ?? 'BAT'];
  };
  const potm = playerById.get(result.playerOfMatchId);
  const pitchMeta = PITCH_META[result.pitch] ?? PITCH_META.balanced;
  const tossWinner = teamFromRoster(state, result.tossWinnerId);

  const need = snapshot.target !== null ? Math.max(0, snapshot.target - snapshot.runs) : 0;
  const ballsLeft = Math.max(0, snapshot.totalOvers * 6 - snapshot.legalBalls);
  const chasing = snapshot.target !== null;
  const crr = snapshot.legalBalls > 0 ? (snapshot.runs * 6) / snapshot.legalBalls : 0;
  const rrr = chasing && ballsLeft > 0 ? (need * 6) / ballsLeft : 0;
  const atBoundary = safeCursor > 0 && safeCursor < total && timeline[safeCursor - 1].seqIdx !== timeline[safeCursor].seqIdx;
  const statusLabel = finished ? 'Match complete' : atBoundary ? 'Innings break' : snapshot.isSuperOver ? `Super Over${result.superOver ? ` · Attempt ${result.superOver.attempt}` : ''}` : `Innings ${snapshot.seqIdx + 1}`;

  const regScore = (teamId: string): string => {
    const innIdx = result.innings.findIndex((i) => i.battingTeamId === teamId);
    if (innIdx < 0) return '—';
    if (finished) {
      const inn = result.innings[innIdx];
      return `${inn.runs}/${inn.wickets}`;
    }
    if (snapshot.seqIdx === innIdx) return `${snapshot.runs}/${snapshot.wickets}`;
    if (snapshot.seqIdx > innIdx) {
      const inn = result.innings[innIdx];
      return `${inn.runs}/${inn.wickets}`;
    }
    return 'Yet to bat';
  };

  const regOvers = (teamId: string): string => {
    const innIdx = result.innings.findIndex((i) => i.battingTeamId === teamId);
    if (innIdx < 0) return '';
    if (snapshot.seqIdx === innIdx && !finished) return `${oversFromBalls(snapshot.legalBalls)} ov`;
    if (snapshot.seqIdx >= innIdx) return `${oversFromBalls(result.innings[innIdx].legalBalls)} ov`;
    return '';
  };

  const strikerId = snapshot.strikerId;
  const nonStrikerId = snapshot.nonStrikerId;
  const creaseIds = [strikerId, nonStrikerId].filter((id, i, arr): id is string => !!id && arr.indexOf(id) === i);
  const striker = strikerId ? live.batters.get(strikerId) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } : null;
  const nonStriker = nonStrikerId ? live.batters.get(nonStrikerId) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } : null;
  const bowlerStats = snapshot.bowlerId ? live.bowlers.get(snapshot.bowlerId) ?? { balls: 0, runs: 0, wickets: 0 } : null;
  const bowlerName = playerName(snapshot.bowlerId, snapshot.innings.bowling[0]?.name ?? 'Bowler');
  const maxPerBowler = result.format === '5v5' ? 2 : 4;

  // Scorecard rows for the right rail: batters who have batted plus the current pair
  const battingRows = snapshot.innings.batting
    .filter((b: BattingCard) => live.batters.has(b.playerId) || b.playerId === strikerId || b.playerId === nonStrikerId)
    .map((b) => ({ card: b, st: live.batters.get(b.playerId) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } }));
  const bowlingRows = snapshot.innings.bowling
    .filter((b: BowlingCard) => live.bowlers.has(b.playerId) || b.playerId === snapshot.bowlerId)
    .map((b) => ({ card: b, st: live.bowlers.get(b.playerId) ?? { balls: 0, runs: 0, wickets: 0 } }));

  const highlightTone =
    highlight?.type === 'wicket'
      ? 'border-rose-400/50 bg-ink-950/90 text-rose-200 shadow-[0_0_50px_-12px_rgba(244,63,94,.7)]'
      : highlight?.type === 'six'
        ? 'border-gold-400/60 bg-ink-950/90 text-gold-200 shadow-[0_0_50px_-12px_rgba(245,178,26,.8)]'
        : 'border-sky-400/50 bg-ink-950/90 text-sky-200 shadow-[0_0_50px_-12px_rgba(56,189,248,.7)]';
  const highlightText = highlight?.type === 'wicket' ? 'text-rose-300' : highlight?.type === 'six' ? 'text-gold-grad' : 'text-sky-300';

  const teamColorHex = (color: TeamColorKey | undefined) => COLORS[color ?? 'green']?.hex ?? '#5cf23c';
  const firstTeam = teamA;
  const secondTeam = teamB;
  const chartNames: [string, string] = [firstTeam?.shortName ?? '1st', secondTeam?.shortName ?? '2nd'];
  const teamAName = firstTeam?.name ?? 'Home';
  const teamBName = secondTeam?.name ?? 'Away';
  const resultInnings = result.innings;
  const lastStepSeq = lastStep?.seqIdx ?? -1;
  const lastStepFrom = lastStep?.firstEvIdx ?? -1;
  const lastStepTo = lastStep ? lastStep.firstEvIdx + lastStep.events.length : -1;

  const partnershipsLine = `${live.partnership.runs} run${live.partnership.runs === 1 ? '' : 's'} off ${live.partnership.balls} ball${live.partnership.balls === 1 ? '' : 's'}`;

  return (
    <div className="relative min-h-screen">
      <div className="pointer-events-none fixed inset-0 opacity-30">
        <StadiumBackground dim />
      </div>
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(92,242,60,.1),transparent_55%)]" />

      <div className="relative z-10">
        <AppHeader backTo={backTarget} backLabel={backLabel} />
        <PageContainer>
          {/* Broadcast strip */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="chip chip-red !border-red-400/35 !bg-red-500/15 !text-red-200">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-400" />
                </span>
                {finished ? (demo ? 'DEMO REPLAY' : 'FULL REPLAY') : playing ? (demo ? 'DEMO MATCH · LIVE' : 'MATCH CENTRE · LIVE') : 'MATCH CENTRE · PAUSED'}
              </span>
              <span className="chip chip-slate">
                {fixture.label} · Match {fixture.matchNo}
              </span>
              <span className="chip chip-blue">
                <Wind size={11} /> {pitchMeta.label}
              </span>
              <span className="chip chip-gold">{result.format === '5v5' ? '5 vs 5' : '11 vs 11'} · {result.overs} overs</span>
              {result.superOver && <span className="chip chip-gold">Super Over</span>}
            </div>
            <div className="flex items-center gap-2">
              <ConnectionPill status={connection} />
              <span className="hidden items-center gap-1.5 text-[11px] text-slate-500 sm:flex">
                <Shield size={12} /> {demo ? 'Demo match · sample players' : 'Stored replay · result fixed by seed'}
              </span>
            </div>
          </div>

          {/* Playback controls */}
          <section className="panel relative mb-4 overflow-hidden p-3.5 sm:p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={togglePlay} className="btn btn-gold btn-sm min-w-[104px]" aria-label={playing ? 'Pause playback' : finished ? 'Replay from start' : 'Resume playback'}>
                  {playing ? <Pause size={14} /> : finished ? <RotateCcw size={14} /> : <Play size={14} />}
                  {playing ? 'Pause' : finished ? 'Replay' : 'Play'}
                </button>
                <button onClick={() => restart(true)} className="btn btn-ghost btn-sm" title="Restart the replay from the first ball">
                  <RotateCcw size={13} /> <span className="hidden sm:inline">Restart</span>
                </button>
                <button onClick={skipToEnd} disabled={finished} className="btn btn-ghost btn-sm" title="Skip straight to the final result">
                  <SkipForward size={13} /> <span className="hidden sm:inline">Skip to result</span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Speed</span>
                <div className="inline-flex rounded-xl border border-white/10 bg-ink-950/70 p-1" role="group" aria-label="Playback speed">
                  {(['slow', 'normal', 'fast'] as Speed[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSpeed(s)}
                      aria-pressed={speed === s}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${speed === s ? 'bg-pitch-400/15 text-pitch-200 shadow-[inset_0_0_0_1px_rgba(92,242,60,.3)]' : 'text-slate-400 hover:text-white'}`}
                    >
                      {SPEED_META[s].label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <input
                  type="range"
                  min={0}
                  max={total}
                  step={1}
                  value={safeCursor}
                  onChange={(e) => scrub(Number(e.target.value))}
                  className="w-full accent-pitch-400"
                  aria-label="Replay position"
                  style={{ accentColor: '#5cf23c' }}
                />
                <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
                  <span>{SPEED_META[speed].hint} · the result never changes with speed</span>
                  <span className="mono">
                    {safeCursor}/{total} deliveries · {finished ? 'Result complete' : safeCursor === 0 ? 'Start of innings 1' : `${oversFromBalls(snapshot.legalBalls)} overs bowled`}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            {/* MAIN COLUMN */}
            <div className="min-w-0 space-y-4">
              {/* LIVE FIELD — animated pitch with player figures */}
              <section className="panel relative overflow-hidden p-3.5 sm:p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                    <Activity size={15} className="text-pitch-300" /> Live field
                  </h2>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`chip !px-2 !py-0.5 !text-[9px] ${finished ? 'chip-slate' : playing ? 'chip-green' : 'chip-gold'}`}>
                      {finished ? 'Replay complete' : playing ? 'Ball in play' : 'Paused'}
                    </span>
                    {battTeam && bowlTeam && (
                      <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">
                        {battTeam.shortName} batting · {bowlTeam.shortName} bowling
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
                  <div className="relative mx-auto aspect-[16/10] w-full max-w-[560px] overflow-hidden rounded-2xl border border-white/10 bg-ink-950">
                    {/* Field */}
                    <svg viewBox="0 0 400 250" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice">
                      <defs>
                        <radialGradient id="fieldG" cx="50%" cy="50%" r="70%">
                          <stop offset="0" stopColor="#1f7a3d" />
                          <stop offset="1" stopColor="#0a3a1e" />
                        </radialGradient>
                      </defs>
                      <ellipse cx="200" cy="125" rx="192" ry="118" fill="url(#fieldG)" />
                      <ellipse cx="200" cy="125" rx="192" ry="118" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2" />
                      <ellipse cx="200" cy="125" rx="150" ry="92" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="1.5" />
                      <ellipse cx="200" cy="125" rx="100" ry="62" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="1" />
                      {/* Pitch */}
                      <rect x="182" y="82" width="36" height="86" rx="4" fill="#c9a27a" stroke="rgba(0,0,0,.35)" />
                      <line x1="200" y1="82" x2="200" y2="168" stroke="rgba(0,0,0,.25)" strokeDasharray="3 4" />
                      {/* Creases */}
                      <line x1="176" y1="92" x2="224" y2="92" stroke="rgba(255,255,255,.7)" strokeWidth="1.5" />
                      <line x1="176" y1="158" x2="224" y2="158" stroke="rgba(255,255,255,.7)" strokeWidth="1.5" />
                      {/* Stumps at both ends */}
                      {[194, 198, 202, 206].map((x) => (
                        <rect key={x} x={x} y="88" width="1.5" height="6" fill="#f8fafc" />
                      ))}
                      {[194, 198, 202, 206].map((x) => (
                        <rect key={`b${x}`} x={x} y="156" width="1.5" height="6" fill="#f8fafc" />
                      ))}
                    </svg>

                    {/* Fielders */}
                    {[
                      { l: 12, t: 24 }, { l: 88, t: 24 }, { l: 6, t: 52 }, { l: 94, t: 52 },
                      { l: 18, t: 78 }, { l: 82, t: 78 }, { l: 32, t: 12 }, { l: 68, t: 12 },
                    ].map((f, i) => (
                      <div
                        key={i}
                        className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-white/70 shadow"
                        style={{ left: `${f.l}%`, top: `${f.t}%` }}
                      />
                    ))}

                    {/* Bowler */}
                    <div className="absolute left-1/2 top-[72%] -translate-x-1/2 -translate-y-1/2 text-center">
                      <div className="mx-auto h-6 w-6 rounded-full border-2 border-rose-300/80 bg-rose-500/30 shadow-[0_0_12px_rgba(244,63,94,.5)]" />
                      <p className="mt-0.5 max-w-[90px] truncate text-[8px] font-bold text-rose-100 drop-shadow">{bowlerName}</p>
                    </div>

                    {/* Batter (striker) */}
                    <div className="absolute left-1/2 top-[30%] -translate-x-1/2 -translate-y-1/2 text-center">
                      <div className="mx-auto h-6 w-6 rounded-full border-2 border-gold-300/80 bg-gold-400/30 shadow-[0_0_12px_rgba(245,178,26,.5)]" />
                      <p className="mt-0.5 max-w-[100px] truncate text-[8px] font-bold text-gold-100 drop-shadow">
                        {playerName(strikerId, snapshot.innings.batting[0]?.name ?? 'Batter')}*
                      </p>
                    </div>

                    {/* Non-striker */}
                    {nonStrikerId && (
                      <div className="absolute left-[38%] top-[30%] -translate-x-1/2 -translate-y-1/2 text-center">
                        <div className="h-5 w-5 rounded-full border border-white/40 bg-white/20" />
                        <p className="mt-0.5 max-w-[90px] truncate text-[8px] font-semibold text-slate-200 drop-shadow">
                          {playerName(nonStrikerId, snapshot.innings.batting[1]?.name ?? 'Batter')}
                        </p>
                      </div>
                    )}

                    {/* Animated ball */}
                    <AnimatePresence>
                      {lastStep && (
                        <motion.div
                          key={lastStep.key}
                          initial={{ left: '50%', top: '72%', opacity: 0, scale: 0.6 }}
                          animate={{ left: '50%', top: '32%', opacity: [0, 1, 1, 0], scale: [0.6, 1, 1, 0.4] }}
                          transition={{ duration: 0.45, ease: 'easeOut' }}
                          className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-400 shadow-[0_0_14px_rgba(248,113,113,.9)]"
                        />
                      )}
                    </AnimatePresence>

                    {/* Highlight flash */}
                    <AnimatePresence>
                      {highlight && lastStep && (
                        <motion.div
                          key={`flash-${lastStep.key}`}
                          initial={{ opacity: 0.55 }}
                          animate={{ opacity: 0 }}
                          transition={{ duration: 0.9 }}
                          className={`pointer-events-none absolute inset-0 ${
                            highlight.type === 'wicket'
                              ? 'bg-rose-500/30'
                              : highlight.type === 'six'
                                ? 'bg-gold-400/25'
                                : 'bg-sky-400/20'
                          }`}
                        />
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Side: live score + current players */}
                  <div className="space-y-2.5">
                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
                      <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Score now</p>
                      <motion.p
                        key={`${snapshot.runs}-${snapshot.wickets}`}
                        initial={{ scale: 1.12, opacity: 0.7 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="display mt-1 text-3xl leading-none text-white"
                      >
                        {snapshot.runs}/{snapshot.wickets}
                      </motion.p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {oversFromBalls(snapshot.legalBalls)} ov · {chasing ? `Need ${need} off ${ballsLeft}` : '1st innings'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
                      <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">On strike</p>
                      <p className="mt-1 truncate text-sm font-bold text-gold-200">{playerName(strikerId, snapshot.innings.batting[0]?.name ?? 'Batter')}*</p>
                      <p className="mt-0.5 truncate text-[10px] text-slate-400">{striker ? `${striker.runs} (${striker.balls}) · ${striker.fours}×4 ${striker.sixes}×6` : '—'}</p>
                      <p className="mt-2 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Bowling</p>
                      <p className="mt-1 truncate text-sm font-bold text-rose-200">{bowlerName}</p>
                      <p className="mt-0.5 truncate text-[10px] text-slate-400">{bowlerStats ? `${bowlerStats.wickets}/${bowlerStats.runs} (${oversFromBalls(bowlerStats.balls)})` : '—'}</p>
                    </div>
                    {highlight && (
                      <motion.div
                        key={lastStep?.key}
                        initial={{ scale: 0.85, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className={`rounded-xl border px-3 py-2 text-center text-sm font-extrabold ${highlightTone}`}
                      >
                        {highlight.text}
                      </motion.div>
                    )}
                  </div>
                </div>
              </section>

              {/* SCOREBOARD */}
              <section className="panel relative overflow-hidden">
                <div className="absolute inset-x-0 top-0 h-1" style={{ background: teamGradient(battTeam?.color ?? 'green') }} />
                <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full blur-3xl" style={{ background: `${teamColorHex(battTeam?.color)}22` }} />

                {/* Highlight overlay */}
                <AnimatePresence>
                  {highlight && lastStep && (
                    <motion.div
                      key={lastStep.key}
                      initial={{ opacity: 0, scale: 1.7, rotate: -6 }}
                      animate={{ opacity: 1, scale: 1, rotate: 0 }}
                      exit={{ opacity: 0, scale: 0.85 }}
                      transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                      className={`pointer-events-none absolute right-3 top-14 z-20 max-w-[62%] rounded-2xl border px-4 py-2.5 text-right backdrop-blur sm:right-6 sm:top-16 sm:max-w-[300px] ${highlightTone}`}
                    >
                      <p className={`display text-5xl leading-none sm:text-7xl ${highlightText}`}>{highlight.text}</p>
                      <p className="mt-1 hidden text-[10px] leading-snug text-slate-300 sm:block">{highlight.sub}</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="relative p-4 sm:p-6">
                  {/* Team scoreboard strip */}
                  <div className="grid grid-cols-2 gap-2 sm:gap-3">
                    {[teamA, teamB].map((team, i) => {
                      if (!team) return null;
                      const active = battTeam?.id === team.id && !finished;
                      const score = regScore(team.id);
                      return (
                        <div key={team.id} className={`rounded-2xl border px-3 py-2.5 transition-colors ${active ? 'border-white/20 bg-white/[0.07]' : 'border-white/[0.06] bg-white/[0.025]'}`}>
                          <div className="flex items-center gap-2.5">
                            <TeamBadge shortName={team.shortName} color={team.color} size={34} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-extrabold text-white sm:text-sm">{team.name}</p>
                              <p className="flex items-center gap-1.5 text-[9px] text-slate-500">
                                {i === 0 ? 'Home' : 'Away'} · {team.shortName}
                                {active && <span className="inline-flex items-center gap-1 text-pitch-300"><CircleDot size={9} /> batting</span>}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className={`mono text-base font-bold leading-tight sm:text-xl ${active ? 'text-pitch-200' : 'text-white'}`}>{score}</p>
                              <p className="mono text-[9px] text-slate-500">{regOvers(team.id)}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Big live score */}
                  <div className="mt-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                        {snapshot.isSuperOver ? <Sparkles size={12} className="text-gold-300" /> : <Activity size={12} className="text-pitch-400" />}
                        {statusLabel}
                        {!finished && atBoundary && <span className="chip chip-gold !px-2 !py-0.5 !text-[9px]">Innings break</span>}
                        {finished && (
                          <span className="chip chip-green !px-2 !py-0.5 !text-[9px]">
                            <Trophy size={10} /> Result confirmed
                          </span>
                        )}
                      </p>
                      <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-1">
                        <span className="display text-3xl leading-none text-white sm:text-4xl">{battTeam?.shortName ?? 'TEAM'}</span>
                        <AnimatePresence mode="popLayout" initial={false}>
                          <motion.span
                            key={`${snapshot.seqIdx}:${snapshot.runs}:${snapshot.wickets}:${snapshot.legalBalls}`}
                            initial={{ opacity: 0, y: 16, scale: 1.06 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10, position: 'absolute' }}
                            transition={{ type: 'spring', stiffness: 480, damping: 30 }}
                            className="display mono text-6xl leading-[0.85] text-white sm:text-7xl xl:text-8xl"
                            aria-live="polite"
                          >
                            {snapshot.runs}
                            <span className="text-slate-500">/{snapshot.wickets}</span>
                          </motion.span>
                        </AnimatePresence>
                        <span className="mono pb-1 text-base text-slate-300 sm:text-lg">
                          ({oversFromBalls(snapshot.legalBalls)} <span className="text-slate-500">/ {snapshot.totalOvers} ov</span>)
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-300 sm:text-sm">
                        {finished ? (
                          <span className="font-bold text-gold-100">{result.resultText}</span>
                        ) : atBoundary ? (
                          chasing ? (
                            <>
                              <span className="font-bold text-white">{battTeam?.name}</span> need <span className="font-bold text-gold-200">{need}</span> run{need === 1 ? '' : 's'} from{' '}
                              <span className="font-bold text-white">{ballsLeft}</span> ball{ballsLeft === 1 ? '' : 's'} to win.
                            </>
                          ) : (
                            <>Innings break. {battTeam?.name} are about to begin the chase.</>
                          )
                        ) : chasing ? (
                          need <= 0 ? (
                            <span className="font-bold text-pitch-200">{battTeam?.name} have won the chase!</span>
                          ) : (
                            <>
                              Need <span className="font-bold text-gold-200">{need}</span> run{need === 1 ? '' : 's'} from <span className="font-bold text-white">{ballsLeft}</span> ball{ballsLeft === 1 ? '' : 's'} ·{' '}
                              {snapshot.wickets} wicket{snapshot.wickets === 1 ? '' : 's'} in hand
                            </>
                          )
                        ) : (
                          <>
                            Batting first · target for {bowlTeam?.name ?? 'the chasing side'} will be <span className="font-bold text-white">{snapshot.runs + 1}</span>
                          </>
                        )}
                      </p>
                    </div>

                    {/* Match situation stats */}
                    <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
                      <div className="rounded-xl border border-white/[0.07] bg-ink-950/45 px-3 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">CRR</p>
                        <p className="mono mt-0.5 text-base font-bold text-white">{crr.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-ink-950/45 px-3 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">{chasing ? 'Required RR' : 'Target'}</p>
                        <p className="mono mt-0.5 text-base font-bold text-gold-200">{chasing ? (ballsLeft > 0 ? rrr.toFixed(2) : '—') : snapshot.runs + 1}</p>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-ink-950/45 px-3 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">Partnership</p>
                        <p className="mono mt-0.5 truncate text-xs font-bold text-white">{partnershipsLine}</p>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-ink-950/45 px-3 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">Last wicket</p>
                        <p className="mono mt-0.5 truncate text-xs font-bold text-white">
                          {snapshot.innings.fallOfWickets.filter((w) => w.balls <= snapshot.legalBalls).slice(-1)[0]?.over ?? '—'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* This over */}
                  <div className="mt-4 flex flex-col gap-2.5 rounded-2xl border border-white/[0.07] bg-ink-950/40 px-3.5 py-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">This over</span>
                      {live.currentOverBalls.length === 0 ? (
                        <span className="text-[11px] text-slate-500">{atBoundary || snapshot.consumed === 0 ? `${bowlerName} is ready to bowl` : 'New over starting…'}</span>
                      ) : (
                        live.currentOverBalls.map((ev, i) => (
                          <motion.span
                            key={`${ev.over}-${ev.ballInOver}-${ev.label}-${i}`}
                            initial={{ opacity: 0, scale: 1.5 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                            className={`mono flex h-7 min-w-[28px] items-center justify-center rounded-lg border px-1.5 text-[11px] font-bold ${ballTone(ev)}`}
                            title={ev.commentary}
                          >
                            {ev.label}
                          </motion.span>
                        ))
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 sm:ml-auto sm:shrink-0">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-slate-300">
                        <Target size={13} />
                      </span>
                      <span className="min-w-0">
                        Bowling: <span className="font-bold text-white">{bowlerName}</span>
                        {snapshot.bowlerId && <span className="text-slate-500"> · {playerRole(snapshot.bowlerId)}</span>}
                      </span>
                    </div>
                  </div>

                  {result.superOver && (snapshot.isSuperOver || finished) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-gold-400/25 bg-gold-400/[0.06] px-3 py-2 text-[11px] text-gold-100">
                      <Sparkles size={12} className="text-gold-300" /> Super Over (attempt {result.superOver.attempt}):{' '}
                      {result.superOver.innings.map((inn, i) => (
                        <span key={i} className="mono font-bold">
                          {teamFromRoster(state, inn.battingTeamId)?.shortName} {inn.runs}/{inn.wickets} ({oversFromBalls(inn.legalBalls)})
                          {i === 0 ? ' · ' : ''}
                        </span>
                      ))}
                      {result.superOver.winnerTeamId && <span>· {teamFromRoster(state, result.superOver.winnerTeamId)?.name} won the Super Over</span>}
                    </div>
                  )}
                </div>
              </section>

              {/* BATTERS + BOWLER */}
              <section className="grid gap-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
                <div className="panel p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Flame size={15} className="text-gold-300" /> At the crease
                    </h2>
                    <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">
                      {battTeam?.shortName} · {snapshot.runs}/{snapshot.wickets}
                    </span>
                  </div>
                  <div className="mt-3 space-y-2">
                    {creaseIds.map((id, idx) => {
                      const st = idx === 0 ? striker : nonStriker;
                      if (!st) return null;
                      const sr = st.balls > 0 ? (st.runs / st.balls) * 100 : 0;
                      return (
                        <motion.div
                          key={id}
                          layout
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${idx === 0 ? 'border-gold-400/25 bg-gold-400/[0.05]' : 'border-white/[0.06] bg-white/[0.025]'}`}
                        >
                          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border text-[10px] font-extrabold ${idx === 0 ? 'border-gold-400/40 bg-gold-400/15 text-gold-200' : 'border-white/10 bg-white/[0.04] text-slate-300'}`}>
                            {idx === 0 ? <Star size={13} /> : 'NS'}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 text-xs font-bold text-white sm:text-sm">
                              <span className="truncate">{playerName(id, snapshot.innings.batting[idx]?.name ?? 'Batter')}</span>
                              {idx === 0 && <span className="text-gold-300">*</span>}
                            </p>
                            <p className="text-[9px] text-slate-500">
                              {playerRole(id)} · {idx === 0 ? 'on strike' : 'non-striker'} {st.fours > 0 ? `· ${st.fours}×4` : ''} {st.sixes > 0 ? `· ${st.sixes}×6` : ''}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="mono text-lg font-bold leading-none text-white">
                              {st.runs}
                              <span className="text-xs font-medium text-slate-400"> ({st.balls})</span>
                            </p>
                            <p className="mt-1 text-[9px] text-slate-500">SR {sr.toFixed(1)}</p>
                          </div>
                        </motion.div>
                      );
                    })}
                    {creaseIds.length === 0 && <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-slate-500">Waiting for the first ball.</p>}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[10px] text-slate-500">
                    <span>Current partnership: <span className="font-semibold text-slate-300">{partnershipsLine}</span></span>
                    <span>Max {maxPerBowler} overs per bowler</span>
                  </div>
                </div>

                <div className="panel p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Target size={15} className="text-rose-300" /> In the attack
                    </h2>
                    <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">
                      {bowlTeam?.shortName}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/25 bg-rose-400/10 text-rose-300">
                      <Wind size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-white">{bowlerName}</p>
                      <p className="text-[10px] text-slate-500">{playerRole(snapshot.bowlerId)} · {bowlTeam?.name}</p>
                    </div>
                    {bowlerStats && (
                      <div className="shrink-0 text-right">
                        <p className="mono text-base font-bold leading-none text-white">
                          {bowlerStats.wickets}<span className="text-slate-500">/</span>{bowlerStats.runs}
                        </p>
                        <p className="mt-1 text-[9px] text-slate-500">W/R</p>
                      </div>
                    )}
                  </div>
                  <div className="mt-2.5 grid grid-cols-4 gap-2">
                    {[
                      ['Overs', oversFromBalls(bowlerStats?.balls ?? 0)],
                      ['Runs', String(bowlerStats?.runs ?? 0)],
                      ['Wickets', String(bowlerStats?.wickets ?? 0)],
                      ['Economy', bowlerStats && bowlerStats.balls > 0 ? ((bowlerStats.runs * 6) / bowlerStats.balls).toFixed(2) : '—'],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-xl border border-white/[0.06] bg-ink-950/40 px-2 py-2 text-center">
                        <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-slate-500">{k}</p>
                        <p className="mono mt-0.5 text-sm font-bold text-white">{v}</p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
                    Economy and wickets update live from the stored deliveries. {maxPerBowler} overs is the maximum for any bowler in this format.
                  </p>
                </div>
              </section>

              {/* OVER PROGRESSION */}
              <section className="panel p-4 sm:p-5">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Activity size={15} className="text-pitch-400" /> Over-by-over score progression
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">Cumulative runs after each completed over. Regulation innings only — Super Overs are not plotted.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                    {[teamA, teamB].map((team, i) =>
                      team ? (
                        <span key={team.id} className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full" style={{ background: teamColorHex(team.color) }} /> {team.shortName} ({i === 0 ? '1st' : '2nd'} innings)
                        </span>
                      ) : null,
                    )}
                  </div>
                </div>
                {chartData.length === 0 ? (
                  <div className="mt-3 flex h-[200px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 text-center">
                    <Gauge size={22} className="text-slate-500" />
                    <p className="mt-2 text-xs font-semibold text-slate-300">The first over is underway</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">The run chart appears once an over is complete.</p>
                  </div>
                ) : (
                  <div className="mt-3 h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 6, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
                        <XAxis dataKey="over" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v) => `Ov ${v}`} />
                        <YAxis tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip content={<ChartTooltip names={chartNames} />} />
                        <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} iconType="plainline" />
                        <Line type="monotone" dataKey="first" name={chartNames[0]} stroke={teamColorHex(teamA?.color)} strokeWidth={2.5} dot={{ r: 2.5, strokeWidth: 0, fill: teamColorHex(teamA?.color) }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />
                        <Line type="monotone" dataKey="second" name={chartNames[1]} stroke={teamColorHex(teamB?.color)} strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 2.5, strokeWidth: 0, fill: teamColorHex(teamB?.color) }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>

              {/* COMMENTARY */}
              <section className="panel overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                      <MessageSquare size={15} className="text-pitch-400" /> Ball-by-ball commentary
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">Newest first · {safeCursor} of {total} deliveries shown</p>
                  </div>
                  <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">
                    <History size={10} /> {demo ? 'Demo replay' : 'Stored replay'}
                  </span>
                </div>
                <div className="max-h-[420px] overflow-y-auto">
                  {commentary.length === 0 ? (
                    <p className="px-4 py-10 text-center text-xs text-slate-500">The first ball is about to be bowled. Commentary will appear here.</p>
                  ) : (
                    commentary.map((item) => {
                      const ev = item.event;
                      const isNew = item.seqIdx === lastStepSeq && item.evIdx >= lastStepFrom && item.evIdx < lastStepTo;
                      const seqMeta = inningsSeq[item.seqIdx];
                      return (
                        <motion.div
                          key={`${item.seqIdx}:${item.evIdx}`}
                          layout
                          initial={isNew ? { opacity: 0, y: -8 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2 }}
                          className={`flex items-start gap-2.5 border-b border-white/[0.04] px-4 py-2.5 last:border-0 sm:px-5 ${isNew ? 'bg-pitch-400/[0.045]' : ''}`}
                        >
                          <span className="mono mt-0.5 w-9 shrink-0 text-[10px] font-semibold text-slate-500">{seqMeta?.superOver ? 'SO' : `${ev.over}.${ev.ballInOver}`}</span>
                          <span className={`mono flex h-6 min-w-[26px] shrink-0 items-center justify-center rounded-md border px-1 text-[10px] font-bold ${ballTone(ev)}`}>{ev.label}</span>
                          <p className="min-w-0 text-[11px] leading-relaxed text-slate-300 sm:text-xs">
                            {seqMeta?.superOver && <span className="mr-1.5 rounded-md border border-gold-400/25 bg-gold-400/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-gold-200">Super Over</span>}
                            {ev.commentary}
                            {ev.isWicket && ev.wicketType && <span className="ml-1.5 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-rose-300">{ev.wicketType}</span>}
                          </p>
                        </motion.div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>

            {/* RIGHT RAIL */}
            <aside className="min-w-0 space-y-4">
              {/* Live scorecard so far */}
              <div className="panel p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                    <BarChart3 size={15} className="text-pitch-400" /> Scorecard so far
                  </h2>
                  <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">{snapshot.isSuperOver ? 'Super Over' : snapshot.seqIdx === 0 ? '1st innings' : '2nd innings'}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {battTeam?.name} {snapshot.runs}/{snapshot.wickets} after {oversFromBalls(snapshot.legalBalls)} overs
                </p>
                <div className="mt-3">
                  <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Batting</p>
                  {battingRows.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-white/10 px-3 py-3 text-center text-[11px] text-slate-500">Yet to face a ball.</p>
                  ) : (
                    <div className="space-y-1">
                      {battingRows.map(({ card, st }) => {
                        const atCrease = card.playerId === strikerId || card.playerId === nonStrikerId;
                        return (
                          <div key={card.playerId} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] ${atCrease ? 'bg-gold-400/[0.06]' : ''}`}>
                            <span className="min-w-0 flex-1 truncate font-semibold text-slate-200">
                              {card.name} {atCrease && (card.playerId === strikerId ? <span className="text-gold-300">*</span> : null)}
                              {st.out ? <span className="ml-1 text-slate-600">out</span> : !atCrease ? <span className="ml-1 text-slate-600">not out</span> : null}
                            </span>
                            <span className="mono shrink-0 font-bold text-white">
                              {st.runs}<span className="font-medium text-slate-500">({st.balls})</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="mt-3 border-t border-white/[0.06] pt-3">
                  <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Bowling</p>
                  {bowlingRows.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-white/10 px-3 py-3 text-center text-[11px] text-slate-500">No deliveries bowled yet.</p>
                  ) : (
                    <div className="space-y-1">
                      {bowlingRows.map(({ card, st }) => (
                        <div key={card.playerId} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] ${card.playerId === snapshot.bowlerId ? 'bg-rose-400/[0.06]' : ''}`}>
                          <span className="min-w-0 flex-1 truncate font-semibold text-slate-200">{card.name}</span>
                          <span className="mono shrink-0 font-bold text-white">
                            {oversFromBalls(st.balls)}-{st.runs}-{st.wickets}
                          </span>
                          <span className="mono w-10 shrink-0 text-right text-[10px] text-slate-500">{st.balls > 0 ? ((st.runs * 6) / st.balls).toFixed(1) : '—'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Match info */}
              <div className="panel p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Info size={15} className="text-gold-300" /> Match information
                </h2>
                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-slate-500">Fixture</span>
                    <span className="text-right font-semibold text-slate-100">{fixture.label}</span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-slate-500">Toss</span>
                    <span className="text-right font-semibold text-slate-100">
                      {tossWinner?.name ?? 'Team'} won the toss and chose to {result.tossDecision}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-slate-500">Pitch</span>
                    <span className="text-right font-semibold" style={{ color: pitchMeta.accent }}>
                      {pitchMeta.label} · {pitchMeta.short}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-slate-500">Format</span>
                    <span className="text-right font-semibold text-slate-100">
                      {result.format === '5v5' ? '5 vs 5' : '11 vs 11'} · {result.overs} overs · {result.overs * 6} balls
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-slate-500">Squads</span>
                    <span className="text-right font-semibold text-slate-100">
                      {teamAName} vs {teamBName}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-slate-500">Win the toss</span>
                    <span className="text-right text-[11px] text-slate-400">Toss winner chose to {result.tossDecision === 'bat' ? 'set a target' : 'chase'}</span>
                  </div>
                </div>
                <div className="mt-3 rounded-xl border border-white/[0.07] bg-ink-950/45 px-3 py-2.5">
                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Reproducible seed</p>
                  <p className="mono mt-0.5 break-all text-[11px] font-bold text-pitch-300">{result.seed}</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-slate-500">This seed and the stored squads generated the match ball by ball. Playback only replays the saved events, so the result is the same at every speed.</p>
                </div>
                {potm && (
                  <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-gold-400/20 bg-gold-400/[0.06] px-3 py-2.5">
                    <Trophy size={15} className="shrink-0 text-gold-300" />
                    <div className="min-w-0">
                      <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-gold-300/80">Player of the Match</p>
                      <p className="truncate text-xs font-bold text-white">{potm.name}</p>
                      <p className="truncate text-[10px] text-slate-400">{potm.primaryRole === 'AR' ? 'All-rounder' : ROLE_CATEGORY[potm.primaryRole]} · {potm.country} · {potm.overall} OVR</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="panel-soft p-4 text-[11px] leading-relaxed text-slate-500">
                <p className="flex items-start gap-2">
                  <AlertCircle size={13} className="mt-0.5 shrink-0 text-slate-400" />
                  Playback speeds only change how fast the stored deliveries appear. Pause, scrub the slider, or skip to the end at any time — the final scorecard and winner always match the server result.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link to={backTarget} className="btn btn-ghost btn-sm flex-1">
                  <ArrowLeft size={13} /> Back to {state.tournament ? 'tournament' : 'results'}
                </Link>
                {demo ? (
                  <Link to="/create" className="btn btn-outline btn-sm flex-1">
                    <BarChart3 size={13} /> Create your own auction
                  </Link>
                ) : (
                  <Link to={`/stats/${state.code}`} className="btn btn-outline btn-sm flex-1">
                    <BarChart3 size={13} /> Season stats
                  </Link>
                )}
              </div>
            </aside>
          </div>
        </PageContainer>
      </div>

      {/* RESULT REVEAL */}
      <AnimatePresence>
        {showResult && winningTeam !== undefined ? (
          <motion.div
            key="result-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-ink-950/85 p-4 backdrop-blur-md sm:items-center sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Match result"
          >
            <Confetti count={130} origin="center" duration={3.4} />
            <motion.div
              initial={{ scale: 0.85, y: 26, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 24 }}
              className="relative my-auto w-full max-w-2xl overflow-hidden rounded-[26px] border border-gold-400/40 bg-gradient-to-b from-ink-800 via-ink-900 to-ink-950 p-5 shadow-[0_0_100px_-25px_rgba(245,178,26,.55)] sm:p-7"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-gold-300 to-transparent" />
              <button
                onClick={() => setResultDismissed(true)}
                className="btn btn-ghost btn-sm absolute right-3 top-3 p-2"
                aria-label="Close result and inspect the scoreboard"
              >
                <X size={16} />
              </button>
              <div className="text-center">
                <p className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-[0.3em] text-gold-300">
                  <Sparkles size={13} /> Final result <Sparkles size={13} />
                </p>
                {winningTeam ? (
                  <>
                    <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.08, type: 'spring', stiffness: 260, damping: 18 }} className="mt-3 flex flex-col items-center">
                      <TeamBadge shortName={winningTeam.shortName} color={winningTeam.color} size={78} />
                      <h2 className="display mt-2 text-4xl leading-none text-gold-grad sm:text-6xl">{winningTeam.name} WIN</h2>
                    </motion.div>
                    <p className="mt-2 text-sm font-semibold text-slate-200 sm:text-base">{result.resultText}</p>
                  </>
                ) : (
                  <>
                    <h2 className="display mt-2 text-5xl leading-none text-slate-100 sm:text-6xl">MATCH TIED</h2>
                    <p className="mt-2 text-sm font-semibold text-slate-200">Scores level · one point each in the league</p>
                  </>
                )}
                {result.superOver && (
                  <p className="mt-1.5 text-[11px] text-gold-200">
                    Settled by a Super Over{result.superOver.attempt > 1 ? ` after ${result.superOver.attempt} attempts` : ''}:{' '}
                    {result.superOver.innings.map((inn, i) => (
                      <span key={i} className="mono font-bold">
                        {teamFromRoster(state, inn.battingTeamId)?.shortName} {inn.runs}/{inn.wickets}
                        {i === 0 ? ' · ' : ''}
                      </span>
                    ))}
                  </p>
                )}

                {/* Innings scores */}
                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  {resultInnings.map((inn, i) => {
                    const team = teamFromRoster(state, inn.battingTeamId);
                    const won = result.winnerTeamId === inn.battingTeamId;
                    return (
                      <div key={i} className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left ${won ? 'border-gold-400/40 bg-gold-400/[0.08]' : 'border-white/[0.08] bg-white/[0.03]'}`}>
                        {team ? <TeamBadge shortName={team.shortName} color={team.color} size={36} /> : null}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">{team?.name}</p>
                          <p className="text-[10px] text-slate-500">
                            {i === 0 ? '1st innings' : '2nd innings'} · {oversFromBalls(inn.legalBalls)} overs{inn.allOut ? ' · all out' : ''}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={`mono text-xl font-bold leading-none ${won ? 'text-gold-200' : 'text-white'}`}>
                            {inn.runs}/{inn.wickets}
                          </p>
                          {won && <p className="mt-1 text-[8px] font-bold uppercase tracking-wider text-gold-300">Winner</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {potm && (
                  <div className="mx-auto mt-4 inline-flex max-w-full items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-xs text-slate-200">
                    <Trophy size={14} className="shrink-0 text-gold-300" />
                    <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Player of the Match</span>
                    <span className="truncate font-bold text-white">{potm.name}</span>
                    <span className="shrink-0 text-slate-400">({potm.primaryRole === 'AR' ? 'All-rounder' : ROLE_CATEGORY[potm.primaryRole]})</span>
                  </div>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <button onClick={() => restart(true)} className="btn btn-gold">
                    <RotateCcw size={15} /> Watch again
                  </button>
                  <button onClick={() => setResultDismissed(true)} className="btn btn-ghost">
                    <BarChart3 size={15} /> View scoreboard
                  </button>
                  <Link to={backTarget} className="btn btn-ghost">
                    <ArrowLeft size={15} /> {backLabel}
                  </Link>
                </div>
                <p className="mt-3 text-[10px] text-slate-500">
                  Seed <span className="mono text-slate-400">{result.seed}</span> ·{' '}
                  {demo
                    ? 'demo match with sample players. Create a room to run your own auction and season.'
                    : 'this result is stored on the server and replays identically at every speed.'}
                </p>
              </div>
            </motion.div>
          </motion.div>
        ) : showResult ? (
          <motion.div key="result-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-ink-950/85 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Match result">
            <motion.div initial={{ scale: 0.85, y: 26, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.94, opacity: 0 }} className="relative my-auto w-full max-w-xl overflow-hidden rounded-[26px] border border-white/15 bg-gradient-to-b from-ink-800 via-ink-900 to-ink-950 p-6 text-center shadow-2xl sm:p-8">
              <button onClick={() => setResultDismissed(true)} className="btn btn-ghost btn-sm absolute right-3 top-3 p-2" aria-label="Close result">
                <X size={16} />
              </button>
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-slate-400">Final result</p>
              <h2 className="display mt-2 text-5xl leading-none text-slate-100 sm:text-6xl">MATCH TIED</h2>
              <p className="mt-2 text-sm font-semibold text-slate-200">Scores level · one point each</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {resultInnings.map((inn, i) => {
                  const team = teamFromRoster(state, inn.battingTeamId);
                  return (
                    <div key={i} className="flex items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3 text-left">
                      {team ? <TeamBadge shortName={team.shortName} color={team.color} size={36} /> : null}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-white">{team?.name}</p>
                        <p className="text-[10px] text-slate-500">{oversFromBalls(inn.legalBalls)} overs</p>
                      </div>
                      <p className="mono shrink-0 text-xl font-bold text-white">
                        {inn.runs}/{inn.wickets}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button onClick={() => restart(true)} className="btn btn-gold">
                  <RotateCcw size={15} /> Watch again
                </button>
                <button onClick={() => setResultDismissed(true)} className="btn btn-ghost">
                  View scoreboard
                </button>
                <Link to={backTarget} className="btn btn-ghost">
                  Back
                </Link>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function LiveMatchCentre({ code, fixtureId }: { code: string; fixtureId: string }) {
  const room = useRoom(code);
  return (
    <MatchCentreView
      code={code}
      fixtureId={fixtureId}
      state={room.state}
      loading={room.loading}
      error={room.error}
      errorCode={room.errorCode}
      connection={room.connection}
      refresh={room.refresh}
    />
  );
}

/** Public demo match: no room, no auction, same seeded simulation and replay animation. */
export function DemoMatchCentre() {
  const [demo] = useState(() => buildDemoRoom());
  const noop = () => Promise.resolve();
  return (
    <MatchCentreView
      code="DEMO"
      fixtureId={demo.fixture.id}
      state={demo.state}
      loading={false}
      error={null}
      errorCode={null}
      connection="live"
      refresh={noop}
      demo
    />
  );
}

export default function MatchCentre() {
  const { code = '', fixtureId = '' } = useParams();
  if ((!code && !fixtureId) || code.toUpperCase() === 'DEMO') return <DemoMatchCentre />;
  return <LiveMatchCentre code={code} fixtureId={fixtureId} />;
}
