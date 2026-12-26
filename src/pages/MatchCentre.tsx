import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft, BarChart3, Pause, Play, RotateCcw, SkipForward, Trophy, X } from 'lucide-react';
import { AppHeader, ConnectionPill, PageContainer } from '../components/AppHeader';
import { TeamBadge } from '../components/TeamBadge';
import { Confetti } from '../components/Confetti';
import { ErrorPanel, FullPageLoader } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import type { ConnectionStatus } from '../lib/backend';
import { buildDemoRoom } from '../lib/demoMatch';
import { useSoundStore } from '../store/soundStore';
import { playSfx, type SfxName } from '../lib/sfx';
import { COLORS, ROLE_CATEGORY } from '../../shared/types';
import type { BallEvent, BattingCard, BowlingCard, Franchise, InningsResult, MatchResult, Player, RoomState, TeamColorKey } from '../../shared/types';
import { oversFromBalls, PITCH_META } from '../../shared/format';

type Speed = 'slow' | 'normal' | 'fast';

const SPEED_META: Record<Speed, { label: string; hint: string; delay: number }> = {
  slow: { label: 'Ball by ball', hint: 'Every delivery', delay: 950 },
  normal: { label: 'Over by over', hint: 'One over per step', delay: 1600 },
  fast: { label: 'Fast', hint: 'Quick simulation', delay: 140 },
};

const FIELDER_SPOTS = [
  { l: 20, t: 24 },
  { l: 80, t: 24 },
  { l: 10, t: 46 },
  { l: 90, t: 46 },
  { l: 24, t: 74 },
  { l: 76, t: 74 },
  { l: 36, t: 12 },
  { l: 64, t: 12 },
  { l: 50, t: 8 },
];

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
  if (ev.isWicket) return 'border-rose-400/40 bg-rose-500/15 text-rose-200';
  if (ev.runsBat === 6) return 'border-amber-400/40 bg-amber-400/15 text-amber-200';
  if (ev.runsBat === 4) return 'border-sky-400/40 bg-sky-400/10 text-sky-200';
  if (ev.extraType) return 'border-white/10 bg-white/[0.05] text-slate-300';
  if (ev.runsBat > 0) return 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200';
  return 'border-white/10 bg-white/[0.03] text-slate-400';
}

function ballTarget(ev: BallEvent): { l: number; t: number } {
  if (ev.isWicket) return { l: 50, t: 30 };
  if (ev.runsBat === 6) return ev.ballInOver % 2 === 0 ? { l: 80, t: 12 } : { l: 20, t: 12 };
  if (ev.runsBat === 4) return ev.ballInOver % 2 === 0 ? { l: 91, t: 54 } : { l: 9, t: 54 };
  if (ev.runsBat >= 2) return { l: 68, t: 62 };
  if (ev.runsBat === 1) return { l: 32, t: 46 };
  return { l: 50, t: 42 };
}

function ChartTooltip({ active, payload, label, names }: { active?: boolean; payload?: { dataKey?: string | number; value?: number; color?: string }[]; label?: number; names: [string, string] }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1 font-semibold text-white">After over {label}</p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center justify-between gap-4 text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} /> {p.dataKey === 'first' ? names[0] : names[1]}
          </span>
          <span className="font-semibold tabular-nums text-white">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

function runsWord(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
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
    return consumed.slice(-70).reverse();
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
    if (wicket) return { type: 'wicket' as const, text: 'Wicket', sub: wicket.commentary };
    const six = [...evs].reverse().find((e) => e.runsBat === 6);
    if (six) return { type: 'six' as const, text: 'Six', sub: six.commentary };
    const four = [...evs].reverse().find((e) => e.runsBat === 4);
    if (four) return { type: 'four' as const, text: 'Four', sub: four.commentary };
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
          <FullPageLoader title="Opening the match centre…" sub={`Room ${upper}`} />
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
                <ArrowLeft size={15} /> Back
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
  const striker = strikerId ? live.batters.get(strikerId) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } : null;
  const nonStriker = nonStrikerId ? live.batters.get(nonStrikerId) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } : null;
  const bowlerStats = snapshot.bowlerId ? live.bowlers.get(snapshot.bowlerId) ?? { balls: 0, runs: 0, wickets: 0 } : null;
  const bowlerName = playerName(snapshot.bowlerId, snapshot.innings.bowling[0]?.name ?? 'Bowler');
  const strikerName = playerName(strikerId, snapshot.innings.batting[0]?.name ?? 'Batter');
  const nonStrikerName = playerName(nonStrikerId, snapshot.innings.batting[1]?.name ?? 'Batter');
  const maxPerBowler = result.format === '5v5' ? 2 : 4;

  // Batting rows: every batter who has batted so far plus the current pair.
  const battingRows = snapshot.innings.batting
    .filter((b: BattingCard) => live.batters.has(b.playerId) || b.playerId === strikerId || b.playerId === nonStrikerId)
    .map((b) => ({ card: b, st: live.batters.get(b.playerId) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } }));
  const bowlingRows = snapshot.innings.bowling
    .filter((b: BowlingCard) => live.bowlers.has(b.playerId) || b.playerId === snapshot.bowlerId)
    .map((b) => ({ card: b, st: live.bowlers.get(b.playerId) ?? { balls: 0, runs: 0, wickets: 0 } }));

  const liveBatsmen = [
    strikerId ? { id: strikerId, name: strikerName, onStrike: true, st: striker ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } } : null,
    nonStrikerId ? { id: nonStrikerId, name: nonStrikerName, onStrike: false, st: nonStriker ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } } : null,
  ].filter((x): x is { id: string; name: string; onStrike: boolean; st: BatLive } => !!x);

  const dismissalText = (card: BattingCard, st: BatLive, atCrease: boolean): string => {
    if (st.out) return card.dismissal || 'out';
    if (atCrease) return 'not out';
    return card.didBat ? 'not out' : 'yet to bat';
  };

  const chartNames: [string, string] = [teamA?.shortName ?? '1st', teamB?.shortName ?? '2nd'];
  const teamAName = teamA?.name ?? 'Home';
  const teamBName = teamB?.name ?? 'Away';
  const resultInnings = result.innings;
  const lastStepSeq = lastStep?.seqIdx ?? -1;
  const lastStepFrom = lastStep?.firstEvIdx ?? -1;
  const lastStepTo = lastStep ? lastStep.firstEvIdx + lastStep.events.length : -1;

  const teamColorHex = (color: TeamColorKey | undefined) => COLORS[color ?? 'green']?.hex ?? '#5cf23c';
  const battColor = teamColorHex(battTeam?.color);
  const bowlColor = teamColorHex(bowlTeam?.color);
  const partnershipsLine = `${runsWord(live.partnership.runs, 'run')} off ${runsWord(live.partnership.balls, 'ball')}`;
  const fowSoFar = snapshot.innings.fallOfWickets.filter((w) => w.balls <= snapshot.legalBalls);

  const lastBallInStep = lastStep && lastStep.events.length > 0 ? lastStep.events[lastStep.events.length - 1] : null;
  const outcomeEvent = lastStep
    ? [...lastStep.events].reverse().find((e) => e.isWicket) ??
      [...lastStep.events].reverse().find((e) => e.runsBat === 6) ??
      [...lastStep.events].reverse().find((e) => e.runsBat === 4) ??
      lastBallInStep
    : null;
  const target = outcomeEvent ? ballTarget(outcomeEvent) : { l: 50, t: 42 };
  const isWicketStep = !!outcomeEvent?.isWicket;
  const boundaryRuns = outcomeEvent && !outcomeEvent.isWicket && (outcomeEvent.runsBat === 6 || outcomeEvent.runsBat === 4) ? outcomeEvent.runsBat : 0;
  const runningRuns = outcomeEvent && !outcomeEvent.isWicket && outcomeEvent.runsBat >= 1 && outcomeEvent.runsBat <= 3 ? outcomeEvent.runsBat : 0;
  const highlightTone =
    highlight?.type === 'wicket'
      ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
      : highlight?.type === 'six'
        ? 'border-amber-400/40 bg-amber-400/15 text-amber-200'
        : 'border-sky-400/40 bg-sky-400/15 text-sky-200';

  const card = 'rounded-xl border border-white/10 bg-ink-900/60';
  const primaryBtn = 'inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50';
  const neutralBtn = 'inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40';
  const smallBtn = 'inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40';

  const currentOverLabel = live.currentOverBalls.length === 0 ? 'New over' : `Over ${(live.currentOverBalls[0]?.over ?? 0) + 1}`;
  const outcomeText = outcomeEvent
    ? outcomeEvent.isWicket
      ? 'Wicket'
      : outcomeEvent.runsBat === 6
        ? 'Six'
        : outcomeEvent.runsBat === 4
          ? 'Four'
          : outcomeEvent.extraType
            ? `Extra · ${outcomeEvent.extraType}`
            : runsWord(outcomeEvent.runsBat, 'run')
    : '';

  return (
    <div className="min-h-screen bg-ink-950">
      <AppHeader backTo={backTarget} backLabel={backLabel} />
      <PageContainer>
        {/* Compact match header */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold text-white sm:text-2xl">
              {teamAName} <span className="font-normal text-slate-500">vs</span> {teamBName}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
              <span>{demo ? 'Demo match' : `${fixture.label} · Match ${fixture.matchNo}`}</span>
              <span className="text-slate-600">·</span>
              <span>{pitchMeta.label}</span>
              <span className="text-slate-600">·</span>
              <span>{result.format === '5v5' ? '5 vs 5' : '11 vs 11'} · {result.overs} overs</span>
              {result.superOver && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-amber-300">Super Over</span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${finished ? 'bg-slate-500' : playing ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              {finished ? (demo ? 'Demo replay complete' : 'Full replay complete') : playing ? 'Simulation playing' : 'Paused'}
            </span>
            <ConnectionPill status={connection} />
          </div>
        </div>

        {/* Compact playback controls */}
        <section className={`${card} mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2`}>
          <div className="flex items-center gap-1.5">
            <button onClick={togglePlay} className="inline-flex min-w-[96px] items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-emerald-950 transition hover:bg-emerald-400" aria-label={playing ? 'Pause playback' : finished ? 'Replay from start' : 'Resume playback'}>
              {playing ? <Pause size={13} /> : finished ? <RotateCcw size={13} /> : <Play size={13} />}
              {playing ? 'Pause' : finished ? 'Replay' : 'Play'}
            </button>
            <button onClick={() => restart(true)} className={smallBtn} title="Restart from the first ball">
              <RotateCcw size={13} /> Restart
            </button>
            <button onClick={skipToEnd} disabled={finished} className={smallBtn} title="Skip to the final result">
              <SkipForward size={13} /> Skip
            </button>
          </div>
          <div className="inline-flex rounded-lg border border-white/10 bg-ink-950/60 p-1" role="group" aria-label="Playback speed">
            {(['slow', 'normal', 'fast'] as Speed[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                aria-pressed={speed === s}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${speed === s ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {SPEED_META[s].label}
              </button>
            ))}
          </div>
          <div className="flex min-w-[180px] flex-1 items-center gap-2">
            <input
              type="range"
              min={0}
              max={total}
              step={1}
              value={safeCursor}
              onChange={(e) => scrub(Number(e.target.value))}
              className="min-w-0 flex-1 accent-emerald-400"
              aria-label="Replay position"
              style={{ accentColor: '#34d399' }}
            />
            <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
              {safeCursor}/{total} balls
            </span>
          </div>
        </section>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* LEFT: animation first, scorecard below it */}
          <div className="min-w-0 space-y-3">
            {/* Live field animation */}
            <section className={`${card} p-3`}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-200">Live field</h2>
                <span className="text-xs text-slate-400">
                  {battTeam?.shortName} batting{bowlTeam ? ` · ${bowlTeam.shortName} bowling` : ''}
                </span>
              </div>

              <div className="relative mx-auto h-[240px] w-full overflow-hidden rounded-lg border border-white/10 bg-[#0b1a16] sm:h-[275px] xl:h-[298px]">
                <svg viewBox="0 0 400 250" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                  <defs>
                    <radialGradient id="turf" cx="50%" cy="45%" r="75%">
                      <stop offset="0" stopColor="#22694a" />
                      <stop offset="1" stopColor="#123d2c" />
                    </radialGradient>
                    <clipPath id="fieldClip">
                      <ellipse cx="200" cy="125" rx="190" ry="114" />
                    </clipPath>
                  </defs>
                  <rect width="400" height="250" fill="#0b1a16" />
                  <ellipse cx="200" cy="125" rx="190" ry="114" fill="url(#turf)" />
                  <g clipPath="url(#fieldClip)" opacity="0.06">
                    {Array.from({ length: 10 }, (_, i) => (
                      <rect key={i} x={i * 44 - 10} y="0" width="22" height="250" fill="#ffffff" />
                    ))}
                  </g>
                  <ellipse cx="200" cy="125" rx="190" ry="114" fill="none" stroke="rgba(255,255,255,.45)" strokeWidth="1.5" />
                  <ellipse cx="200" cy="125" rx="146" ry="87" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="1" strokeDasharray="4 4" />
                  {/* Pitch */}
                  <rect x="184" y="92" width="32" height="78" rx="2" fill="#cbb38b" stroke="rgba(0,0,0,.25)" />
                  <line x1="176" y1="104" x2="224" y2="104" stroke="rgba(255,255,255,.8)" strokeWidth="1.2" />
                  <line x1="176" y1="158" x2="224" y2="158" stroke="rgba(255,255,255,.8)" strokeWidth="1.2" />
                  <motion.g
                    key={`stumps-${lastStep?.key ?? 0}`}
                    animate={isWicketStep ? { rotate: [0, -14, 10, -6, 0] } : { rotate: 0 }}
                    transition={{ duration: 0.5 }}
                    style={{ transformOrigin: '200px 101px' }}
                  >
                    {[194, 198, 202, 206].map((x) => (
                      <rect key={`s${x}`} x={x} y="98" width="1.5" height="6" fill="#f8fafc" />
                    ))}
                    <rect x="194" y="95" width="12" height="2" fill="#f8fafc" />
                  </motion.g>
                  {[194, 198, 202, 206].map((x) => (
                    <rect key={`b${x}`} x={x} y="158" width="1.5" height="6" fill="#f8fafc" />
                  ))}
                  {isWicketStep && lastStep && (
                    <motion.g key={`bails-${lastStep.key}`} initial={{ opacity: 1, x: 0, y: 0, rotate: 0 }} animate={{ opacity: 0, x: 18, y: -14, rotate: 50 }} transition={{ duration: 0.55, ease: 'easeOut' }} style={{ transformOrigin: '194px 96px' }}>
                      <rect x="194" y="94" width="6" height="2" fill="#f8fafc" />
                    </motion.g>
                  )}
                </svg>

                {/* Fielders */}
                {FIELDER_SPOTS.map((f, i) => (
                  <div key={i} className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/60 ring-1 ring-black/30" style={{ left: `${f.l}%`, top: `${f.t}%` }} />
                ))}

                {/* Bowler */}
                <div className="absolute left-[56%] top-[74%] -translate-x-1/2 -translate-y-1/2 text-center">
                  <div className="mx-auto h-5 w-5 rounded-full border-2" style={{ borderColor: bowlColor, backgroundColor: `${bowlColor}33` }} />
                  <p className="mt-0.5 max-w-[110px] truncate text-[10px] font-semibold text-white">{bowlerName}</p>
                  <p className="text-[9px] text-slate-300">bowling</p>
                </div>

                {/* Batter (striker) */}
                <motion.div
                  key={`striker-${lastStep?.key ?? 0}`}
                  animate={lastStep && !isWicketStep ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                  transition={{ duration: 0.35 }}
                  className="absolute left-1/2 top-[27%] -translate-x-1/2 -translate-y-1/2"
                >
                  <div className="mx-auto h-5 w-5 rounded-full border-2" style={{ borderColor: battColor, backgroundColor: `${battColor}33` }} />
                  <div className="absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink-950/75 px-1.5 py-0.5 text-center">
                    <p className="max-w-[130px] truncate text-[10px] font-semibold leading-tight text-white">{strikerName}*</p>
                    <p className="text-[9px] leading-tight text-slate-300">on strike</p>
                  </div>
                </motion.div>

                {/* Non-striker */}
                {nonStrikerId && (
                  <div className="absolute left-[43%] top-[58%] -translate-x-1/2 -translate-y-1/2 text-center">
                    <div className="mx-auto h-4 w-4 rounded-full border" style={{ borderColor: battColor, backgroundColor: `${battColor}22` }} />
                    <p className="mt-0.5 max-w-[90px] truncate text-[9px] text-slate-200">{nonStrikerName}</p>
                  </div>
                )}

                {/* Ball flight: release, pitch bounce, then target */}
                <AnimatePresence>
                  {lastStep && outcomeEvent && (
                    <motion.div
                      key={`ball-${lastStep.key}`}
                      initial={{ left: '50%', top: '71%', opacity: 0, scale: 0.7 }}
                      animate={{
                        left: ['50%', '50%', `${target.l}%`],
                        top: ['71%', '52%', `${target.t}%`],
                        opacity: [0, 1, 1, 0.9],
                        scale: [0.7, 0.9, 1.3, 0.85],
                      }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.62, ease: 'easeOut', times: [0, 0.42, 1] }}
                      className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 ring-2 ring-red-300/40"
                    />
                  )}
                </AnimatePresence>

                {/* Boundary ripple */}
                {lastStep && boundaryRuns > 0 && (
                  <motion.div
                    key={`ripple-${lastStep.key}`}
                    initial={{ scale: 0.2, opacity: 0.85 }}
                    animate={{ scale: 2.8, opacity: 0 }}
                    transition={{ duration: 0.7, ease: 'easeOut' }}
                    className={`pointer-events-none absolute h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${boundaryRuns === 6 ? 'border-amber-300/80' : 'border-sky-300/80'}`}
                    style={{ left: `${target.l}%`, top: `${target.t}%` }}
                  />
                )}

                {/* Runners between the creases for 1-3 runs */}
                {lastStep && runningRuns > 0 && (
                  <>
                    <motion.div
                      key={`run-a-${lastStep.key}`}
                      initial={{ top: '31%', left: '50%', opacity: 0 }}
                      animate={{ top: ['31%', '58%'], opacity: [0, 1, 0.9, 0] }}
                      transition={{ duration: 0.55, ease: 'easeInOut' }}
                      className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
                    />
                    <motion.div
                      key={`run-b-${lastStep.key}`}
                      initial={{ top: '58%', left: '45%', opacity: 0 }}
                      animate={{ top: ['58%', '31%'], opacity: [0, 1, 0.9, 0] }}
                      transition={{ duration: 0.55, ease: 'easeInOut' }}
                      className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/80"
                    />
                  </>
                )}

                {/* Outcome flash */}
                <AnimatePresence>
                  {highlight && lastStep && (
                    <motion.div
                      key={`flash-${lastStep.key}`}
                      initial={{ opacity: 0.35 }}
                      animate={{ opacity: 0 }}
                      transition={{ duration: 0.8 }}
                      className={`pointer-events-none absolute inset-0 ${
                        highlight.type === 'wicket' ? 'bg-rose-500/25' : highlight.type === 'six' ? 'bg-amber-400/20' : 'bg-sky-400/15'
                      }`}
                    />
                  )}
                </AnimatePresence>

                {/* Ball label (top-left) */}
                <div className="pointer-events-none absolute left-3 top-3 rounded-md border border-white/10 bg-ink-950/75 px-2 py-1 text-[10px] font-medium text-slate-200">
                  {outcomeEvent ? `${outcomeEvent.over}.${outcomeEvent.ballInOver} · ${outcomeEvent.label}` : 'Ready to bowl'}
                </div>

                {/* Outcome banner (top-centre) */}
                <AnimatePresence>
                  {highlight && lastStep && (
                    <motion.div
                      key={`banner-${lastStep.key}`}
                      initial={{ opacity: 0, scale: 0.85, y: 6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ type: 'spring', stiffness: 400, damping: 24 }}
                      className={`pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-md border px-3 py-1 text-xs font-bold uppercase tracking-wide ${highlightTone}`}
                    >
                      {highlight.text}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </section>

            {/* Score summary directly below the animation */}
            <section className={`${card} p-3.5 sm:p-4`}>
              <div className="grid gap-2 sm:grid-cols-2">
                {[teamA, teamB].map((team, i) => {
                  if (!team) return null;
                  const active = battTeam?.id === team.id && !finished;
                  const score = regScore(team.id);
                  const hasScore = score.includes('/');
                  return (
                    <div key={team.id} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${active ? 'border-emerald-400/35 bg-emerald-400/[0.05]' : 'border-white/[0.07]'}`}>
                      <TeamBadge shortName={team.shortName} color={team.color} size={24} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{team.name}</p>
                        <p className="text-[11px] text-slate-400">
                          {i === 0 ? 'Home' : 'Away'}
                          {active ? ' · batting' : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`tabular-nums leading-tight ${hasScore ? 'text-base font-bold text-white' : 'text-[11px] font-medium text-slate-400'}`}>{score}</p>
                        {regOvers(team.id) && <p className="text-[11px] tabular-nums text-slate-500">{regOvers(team.id)}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-2.5 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <p className="text-xs text-slate-400">
                    {statusLabel}
                    {!finished && atBoundary ? ' · Innings break' : ''}
                  </p>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="text-base font-semibold text-slate-200">{battTeam?.shortName ?? 'TEAM'}</span>
                    <span className="text-4xl font-bold leading-none tabular-nums text-white">
                      {snapshot.runs}
                      <span className="text-slate-500">/{snapshot.wickets}</span>
                    </span>
                    <span className="text-xs tabular-nums text-slate-400">
                      ({oversFromBalls(snapshot.legalBalls)} / {snapshot.totalOvers} ov)
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {finished ? (
                      <span className="font-semibold text-white">{result.resultText}</span>
                    ) : atBoundary ? (
                      chasing ? (
                        <>
                          <span className="font-semibold text-white">{battTeam?.name}</span> need <span className="font-semibold text-white">{need}</span> {need === 1 ? 'run' : 'runs'} from{' '}
                          <span className="font-semibold text-white">{ballsLeft}</span> {ballsLeft === 1 ? 'ball' : 'balls'} to win.
                        </>
                      ) : (
                        <>Innings break. {battTeam?.name} are about to begin the chase.</>
                      )
                    ) : chasing ? (
                      need <= 0 ? (
                        <span className="font-semibold text-emerald-300">{battTeam?.name} have won the chase.</span>
                      ) : (
                        <>
                          Need <span className="font-semibold text-white">{need}</span> {need === 1 ? 'run' : 'runs'} from <span className="font-semibold text-white">{ballsLeft}</span> {ballsLeft === 1 ? 'ball' : 'balls'} ·{' '}
                          {snapshot.wickets} {snapshot.wickets === 1 ? 'wicket' : 'wickets'} in hand
                        </>
                      )
                    ) : (
                      <>
                        Batting first · target for {bowlTeam?.name ?? 'the chasing side'} is <span className="font-semibold text-white">{snapshot.runs + 1}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    ['Run rate', crr.toFixed(2)],
                    [chasing ? 'Req. rate' : 'Target', chasing ? (ballsLeft > 0 ? rrr.toFixed(2) : '—') : String(snapshot.runs + 1)],
                    ['Partnership', `${live.partnership.runs} (${live.partnership.balls})`],
                    ['Last wkt', fowSoFar.length ? `${fowSoFar[fowSoFar.length - 1].runs}/${fowSoFar[fowSoFar.length - 1].wicket}` : '—'],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0 rounded-md border border-white/[0.07] bg-ink-950/40 px-2 py-1.5">
                      <p className="truncate text-[10px] text-slate-500">{label}</p>
                      <p className="mt-0.5 truncate text-xs font-semibold tabular-nums text-white">{value}</p>
                    </div>
                  ))}
                </div>
              </div>

              {fowSoFar.length > 0 && (
                <p className="mt-2 border-t border-white/[0.06] pt-1.5 text-[11px] leading-relaxed text-slate-400">
                  <span className="text-slate-300">Fall of wickets:</span>{' '}
                  {fowSoFar.map((w, i) => (
                    <span key={w.wicket}>
                      {i > 0 ? ', ' : ''}
                      {w.runs}/{w.wicket} ({playerName(w.batterId)}, {w.over} ov)
                    </span>
                  ))}
                </p>
              )}
            </section>

            {/* Batting scorecard */}
            <section className={`${card} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-200">Batting scorecard</h2>
                <span className="text-xs text-slate-400">
                  {battTeam?.name} · {snapshot.runs}/{snapshot.wickets} after {oversFromBalls(snapshot.legalBalls)} overs
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="text-xs text-slate-500">
                      <th className="px-4 py-2 text-left font-medium">Batter</th>
                      <th className="px-2 py-2 text-right font-medium">R</th>
                      <th className="px-2 py-2 text-right font-medium">B</th>
                      <th className="px-2 py-2 text-right font-medium">4s</th>
                      <th className="px-2 py-2 text-right font-medium">6s</th>
                      <th className="px-4 py-2 text-right font-medium">SR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {battingRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                          Waiting for the first ball.
                        </td>
                      </tr>
                    ) : (
                      battingRows.map(({ card: b, st }) => {
                        const atCrease = b.playerId === strikerId || b.playerId === nonStrikerId;
                        const onStrike = b.playerId === strikerId && !st.out;
                        const sr = st.balls > 0 ? ((st.runs / st.balls) * 100).toFixed(1) : '—';
                        return (
                          <tr key={b.playerId} className={`border-t border-white/[0.05] ${onStrike ? 'bg-emerald-400/[0.04]' : ''}`}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-white">
                                {b.name}
                                {onStrike && <span className="ml-1 text-slate-400">*</span>}
                              </p>
                              <p className="text-[11px] text-slate-500">{dismissalText(b, st, atCrease)}</p>
                            </td>
                            <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-white">{st.runs}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-300">{st.balls}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-300">{st.fours}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-300">{st.sixes}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">{sr}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-white/[0.08]">
                      <td className="px-4 py-2.5 text-xs font-medium text-slate-300">Total</td>
                      <td colSpan={5} className="px-4 py-2.5 text-right text-sm font-semibold tabular-nums text-white sm:text-base">
                        {snapshot.runs}/{snapshot.wickets} <span className="text-xs font-normal text-slate-400">({oversFromBalls(snapshot.legalBalls)} ov)</span>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            {/* Bowling scorecard */}
            <section className={`${card} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-200">Bowling scorecard</h2>
                <span className="text-xs text-slate-400">
                  {bowlTeam?.name} · max {maxPerBowler} overs per bowler
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead>
                    <tr className="text-xs text-slate-500">
                      <th className="px-4 py-2 text-left font-medium">Bowler</th>
                      <th className="px-2 py-2 text-right font-medium">O</th>
                      <th className="px-2 py-2 text-right font-medium">R</th>
                      <th className="px-2 py-2 text-right font-medium">W</th>
                      <th className="px-4 py-2 text-right font-medium">Econ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bowlingRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                          No deliveries bowled yet.
                        </td>
                      </tr>
                    ) : (
                      bowlingRows.map(({ card: b, st }) => {
                        const isBowling = b.playerId === snapshot.bowlerId && !finished;
                        return (
                          <tr key={b.playerId} className={`border-t border-white/[0.05] ${isBowling ? 'bg-emerald-400/[0.04]' : ''}`}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-white">
                                {b.name}
                                {isBowling && <span className="ml-2 rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">bowling</span>}
                              </p>
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-300">{oversFromBalls(st.balls)}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-300">{st.runs}</td>
                            <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-white">{st.wickets}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">{st.balls > 0 ? ((st.runs * 6) / st.balls).toFixed(2) : '—'}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Run progression */}
            <section className={`${card} p-3.5 sm:p-4`}>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-200">Run progression</h2>
                  <p className="mt-0.5 text-xs text-slate-400">Cumulative runs after each over. Regulation innings only.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                  {[teamA, teamB].map((team, i) =>
                    team ? (
                      <span key={team.id} className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ background: teamColorHex(team.color) }} />
                        {team.shortName} ({i === 0 ? '1st' : '2nd'})
                      </span>
                    ) : null,
                  )}
                </div>
              </div>
              {chartData.length === 0 ? (
                <div className="mt-3 flex h-[200px] items-center justify-center rounded-lg border border-dashed border-white/10 text-xs text-slate-500">
                  The chart appears once the first over is complete.
                </div>
              ) : (
                <div className="mt-3 h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 6, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
                      <XAxis dataKey="over" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `Ov ${v}`} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip content={<ChartTooltip names={chartNames} />} />
                      <Line type="monotone" dataKey="first" name={chartNames[0]} stroke={teamColorHex(teamA?.color)} strokeWidth={2} dot={{ r: 2.5, strokeWidth: 0, fill: teamColorHex(teamA?.color) }} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
                      <Line type="monotone" dataKey="second" name={chartNames[1]} stroke={teamColorHex(teamB?.color)} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2.5, strokeWidth: 0, fill: teamColorHex(teamB?.color) }} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Ball-by-ball commentary */}
            <section className={`${card} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-200">Ball-by-ball commentary</h2>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Newest first · {safeCursor} of {total} deliveries shown
                  </p>
                </div>
                <span className="text-[11px] text-slate-500">{demo ? 'Demo replay' : 'Stored replay'}</span>
              </div>
              <div className="max-h-[360px] overflow-y-auto">
                {commentary.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-slate-500">The first ball is about to be bowled.</p>
                ) : (
                  commentary.map((item) => {
                    const ev = item.event;
                    const isNew = item.seqIdx === lastStepSeq && item.evIdx >= lastStepFrom && item.evIdx < lastStepTo;
                    const seqMeta = inningsSeq[item.seqIdx];
                    return (
                      <motion.div
                        key={`${item.seqIdx}:${item.evIdx}`}
                        initial={isNew ? { opacity: 0, y: -6 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className={`flex items-start gap-3 border-b border-white/[0.05] px-4 py-2.5 last:border-0 ${isNew ? 'bg-white/[0.03]' : ''}`}
                      >
                        <span className="mt-0.5 w-9 shrink-0 text-xs tabular-nums text-slate-500">{seqMeta?.superOver ? 'SO' : `${ev.over}.${ev.ballInOver}`}</span>
                        <span className={`flex h-6 min-w-[26px] shrink-0 items-center justify-center rounded-md border px-1 text-[11px] font-semibold tabular-nums ${ballTone(ev)}`}>{ev.label}</span>
                        <p className="min-w-0 text-xs leading-relaxed text-slate-300">
                          {seqMeta?.superOver && <span className="mr-1.5 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">Super Over</span>}
                          {ev.commentary}
                          {ev.isWicket && ev.wicketType && <span className="ml-1.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">{ev.wicketType}</span>}
                        </p>
                      </motion.div>
                    );
                  })
                )}
              </div>
            </section>
          </div>

          {/* RIGHT RAIL: live scorecard visible at the top */}
          <aside className="min-w-0 space-y-3">
            <section className={`${card} p-3.5`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-200">Live scorecard</h2>
                <span className="text-xs tabular-nums text-slate-400">
                  {battTeam?.shortName} {snapshot.runs}/{snapshot.wickets} · {oversFromBalls(snapshot.legalBalls)} ov
                </span>
              </div>

              <p className="mt-2.5 text-[11px] text-slate-500">Batting</p>
              {liveBatsmen.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">Waiting for the first ball.</p>
              ) : (
                <table className="mt-1 w-full text-xs">
                  <thead>
                    <tr className="text-[10px] text-slate-500">
                      <th className="py-1 pr-2 text-left font-medium">Batter</th>
                      <th className="w-8 py-1 text-right font-medium">R</th>
                      <th className="w-8 py-1 text-right font-medium">B</th>
                      <th className="w-8 py-1 text-right font-medium">4s</th>
                      <th className="w-8 py-1 text-right font-medium">6s</th>
                      <th className="w-12 py-1 text-right font-medium">SR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liveBatsmen.map((b) => {
                      const sr = b.st.balls > 0 ? ((b.st.runs / b.st.balls) * 100).toFixed(1) : '—';
                      return (
                        <tr key={b.id} className={`border-t border-white/[0.05] ${b.onStrike ? 'text-white' : 'text-slate-300'}`}>
                          <td className="max-w-[140px] py-1.5 pr-2">
                            <span className="flex items-center gap-1.5">
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${b.onStrike ? 'bg-emerald-400' : 'bg-transparent'}`} />
                              <span className="truncate font-medium">
                                {b.name}
                                {b.onStrike ? ' *' : ''}
                              </span>
                            </span>
                          </td>
                          <td className="w-8 py-1.5 text-right font-semibold tabular-nums text-white">{b.st.runs}</td>
                          <td className="w-8 py-1.5 text-right tabular-nums">{b.st.balls}</td>
                          <td className="w-8 py-1.5 text-right tabular-nums">{b.st.fours}</td>
                          <td className="w-8 py-1.5 text-right tabular-nums">{b.st.sixes}</td>
                          <td className="w-12 py-1.5 text-right tabular-nums">{sr}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              <div className="mt-3 border-t border-white/[0.07] pt-3">
                <p className="text-[11px] text-slate-500">Bowling now</p>
                <div className="mt-1 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">{bowlerName}</p>
                    <p className="text-[11px] text-slate-400">
                      {playerRole(snapshot.bowlerId)}
                      {bowlTeam ? ` · ${bowlTeam.shortName}` : ''}
                    </p>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5 text-center">
                  {[
                    ['O', oversFromBalls(bowlerStats?.balls ?? 0)],
                    ['R', String(bowlerStats?.runs ?? 0)],
                    ['W', String(bowlerStats?.wickets ?? 0)],
                    ['Econ', bowlerStats && bowlerStats.balls > 0 ? ((bowlerStats.runs * 6) / bowlerStats.balls).toFixed(2) : '—'],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-md border border-white/[0.07] bg-ink-950/40 px-1 py-1.5">
                      <p className="text-[10px] text-slate-500">{label}</p>
                      <p className="mt-0.5 text-xs font-semibold tabular-nums text-white">{value}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">Maximum {maxPerBowler} overs per bowler</p>
              </div>

              <div className="mt-3 border-t border-white/[0.07] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500">{currentOverLabel}</p>
                  <p className="text-[11px] text-slate-500">vs {bowlerName}</p>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {live.currentOverBalls.length === 0 ? (
                    <span className="text-xs text-slate-500">{bowlerName} is ready to bowl</span>
                  ) : (
                    live.currentOverBalls.map((ev, i) => (
                      <motion.span
                        key={`${ev.over}-${ev.ballInOver}-${ev.label}-${i}`}
                        initial={{ opacity: 0, scale: 1.3 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.2 }}
                        className={`flex h-6 min-w-[26px] items-center justify-center rounded-md border px-1.5 text-[11px] font-semibold tabular-nums ${ballTone(ev)}`}
                        title={ev.commentary}
                      >
                        {ev.label}
                      </motion.span>
                    ))
                  )}
                </div>
              </div>

              {result.superOver && (snapshot.isSuperOver || finished) && (
                <div className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/[0.07] px-3 py-2 text-[11px] leading-relaxed text-amber-100">
                  <span className="font-semibold">Super Over (attempt {result.superOver.attempt}):</span>{' '}
                  {result.superOver.innings.map((inn, i) => (
                    <span key={i} className="font-semibold tabular-nums">
                      {teamFromRoster(state, inn.battingTeamId)?.shortName} {inn.runs}/{inn.wickets} ({oversFromBalls(inn.legalBalls)})
                      {i === 0 ? ' · ' : ' '}
                    </span>
                  ))}
                  {result.superOver.winnerTeamId && <span>· {teamFromRoster(state, result.superOver.winnerTeamId)?.name} won</span>}
                </div>
              )}
            </section>

            <section className={`${card} p-3.5`}>
              <h2 className="text-sm font-semibold text-slate-200">Match information</h2>
              <div className="mt-2.5 space-y-2 text-xs">
                {[
                  ['Fixture', demo ? 'Demo match' : fixture.label],
                  ['Toss', `${tossWinner?.name ?? 'Team'} chose to ${result.tossDecision}`],
                  ['Pitch', `${pitchMeta.label} · ${pitchMeta.short}`],
                  ['Format', `${result.format === '5v5' ? '5 vs 5' : '11 vs 11'} · ${result.overs} overs`],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-slate-500">{k}</span>
                    <span className="text-right font-medium text-slate-200">{v}</span>
                  </div>
                ))}
                <div className="flex items-start justify-between gap-3">
                  <span className="shrink-0 text-slate-500">Seed</span>
                  <span className="text-right font-medium tabular-nums text-slate-200">{result.seed}</span>
                </div>
              </div>
              {potm && (
                <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-white/[0.07] bg-ink-950/40 px-2.5 py-2">
                  <Trophy size={14} className="shrink-0 text-amber-300" />
                  <div className="min-w-0">
                    <p className="text-[10px] text-slate-500">Player of the Match</p>
                    <p className="truncate text-xs font-semibold text-white">
                      {potm.name} <span className="font-normal text-slate-400">({potm.primaryRole === 'AR' ? 'All-rounder' : ROLE_CATEGORY[potm.primaryRole]})</span>
                    </p>
                  </div>
                </div>
              )}
              <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">
                Speed only changes how fast the balls appear. The result stays the same.
              </p>
            </section>

            <div className="flex flex-wrap gap-2">
              <Link to={backTarget} className={`${smallBtn} flex-1`}>
                <ArrowLeft size={13} /> Back to {backLabel}
              </Link>
              {demo ? (
                <Link to="/create" className={`${smallBtn} flex-1`}>
                  <BarChart3 size={13} /> Create your auction
                </Link>
              ) : (
                <Link to={`/stats/${state.code}`} className={`${smallBtn} flex-1`}>
                  <BarChart3 size={13} /> Season stats
                </Link>
              )}
            </div>
            {!demo && (
              <Link to="/demo" className="block text-center text-[11px] text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline">
                Watch a demo match
              </Link>
            )}
          </aside>
        </div>
      </PageContainer>

      {/* RESULT REVEAL */}
      <AnimatePresence>
        {showResult && (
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
            <Confetti count={90} origin="center" duration={3.2} />
            <motion.div
              initial={{ scale: 0.92, y: 16, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 26 }}
              className="relative my-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-white/15 bg-ink-900 p-5 sm:p-7"
            >
              <button onClick={() => setResultDismissed(true)} className="absolute right-3 top-3 rounded-lg border border-white/10 bg-white/[0.04] p-2 text-slate-300 transition hover:bg-white/[0.08]" aria-label="Close result and view scorecard">
                <X size={16} />
              </button>
              <p className="text-xs text-slate-400">Final result</p>
              {winningTeam ? (
                <div className="mt-3 flex items-center gap-3">
                  <TeamBadge shortName={winningTeam.shortName} color={winningTeam.color} size={52} />
                  <div className="min-w-0">
                    <h2 className="text-2xl font-bold leading-tight text-white sm:text-3xl">{winningTeam.name} win</h2>
                    <p className="mt-1 text-sm text-slate-300">{result.resultText}</p>
                  </div>
                </div>
              ) : (
                <>
                  <h2 className="mt-2 text-2xl font-bold text-white sm:text-3xl">Match tied</h2>
                  <p className="mt-1 text-sm text-slate-300">Scores are level.</p>
                </>
              )}
              {result.superOver && (
                <p className="mt-2 text-xs text-amber-200">
                  Settled by a Super Over{result.superOver.attempt > 1 ? ` after ${result.superOver.attempt} attempts` : ''}:{' '}
                  {result.superOver.innings.map((inn, i) => (
                    <span key={i} className="font-semibold tabular-nums">
                      {teamFromRoster(state, inn.battingTeamId)?.shortName} {inn.runs}/{inn.wickets}
                      {i === 0 ? ' · ' : ''}
                    </span>
                  ))}
                </p>
              )}

              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                {resultInnings.map((inn, i) => {
                  const team = teamFromRoster(state, inn.battingTeamId);
                  const won = result.winnerTeamId === inn.battingTeamId;
                  return (
                    <div key={i} className={`flex items-center gap-3 rounded-lg border px-3.5 py-3 ${won ? 'border-emerald-400/30 bg-emerald-400/[0.05]' : 'border-white/[0.08]'}`}>
                      {team ? <TeamBadge shortName={team.shortName} color={team.color} size={34} /> : null}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{team?.name}</p>
                        <p className="text-[11px] text-slate-400">
                          {i === 0 ? '1st innings' : '2nd innings'} · {oversFromBalls(inn.legalBalls)} overs{inn.allOut ? ' · all out' : ''}
                        </p>
                      </div>
                      <p className="shrink-0 text-lg font-bold tabular-nums text-white">
                        {inn.runs}/{inn.wickets}
                      </p>
                    </div>
                  );
                })}
              </div>

              {potm && (
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.08] px-3.5 py-2.5 text-xs text-slate-300">
                  <Trophy size={14} className="text-amber-300" />
                  <span className="text-slate-400">Player of the Match</span>
                  <span className="font-semibold text-white">{potm.name}</span>
                  <span className="text-slate-500">({potm.primaryRole === 'AR' ? 'All-rounder' : ROLE_CATEGORY[potm.primaryRole]})</span>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <button onClick={() => restart(true)} className={primaryBtn}>
                  <RotateCcw size={15} /> Watch again
                </button>
                <button onClick={() => setResultDismissed(true)} className={neutralBtn}>
                  <BarChart3 size={15} /> View scorecard
                </button>
                <Link to={backTarget} className={neutralBtn}>
                  <ArrowLeft size={15} /> {backLabel}
                </Link>
              </div>
              <p className="mt-3 text-[11px] text-slate-500">
                Seed <span className="tabular-nums">{result.seed}</span> ·{' '}
                {demo ? 'demo match with sample players. Create a room to run your own auction and season.' : 'this result is stored on the server and replays the same at every speed.'}
              </p>
            </motion.div>
          </motion.div>
        )}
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
