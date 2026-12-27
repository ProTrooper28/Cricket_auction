import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft, BarChart3, Pause, Play, RotateCcw, SkipForward, Trophy, X } from 'lucide-react';
import { AppHeader, ConnectionPill, PageContainer } from '../components/AppHeader';
import { TeamBadge } from '../components/TeamBadge';
import { Confetti } from '../components/Confetti';
import { ErrorPanel, FullPageLoader } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import { errorMessage, type ConnectionStatus } from '../lib/backend';
import { buildDemoRoom } from '../lib/demoMatch';
import { IN_FORM_THRESHOLD, playerOfMatchPerformance } from '../../shared/simulation';
import { useAppStore } from '../store/appStore';
import { useSoundStore } from '../store/soundStore';
import { toast } from '../store/toastStore';
import { playSfx, type SfxName } from '../lib/sfx';
import { COLORS, ROLE_CATEGORY } from '../../shared/types';
import type { BallEvent, BattingCard, BowlingCard, Command, Franchise, InningsResult, MatchResult, Player, RoomState, TeamColorKey } from '../../shared/types';
import { oversFromBalls, PITCH_META } from '../../shared/format';

type Speed = 'slow' | 'normal' | 'fast';

/** Every speed shows one ball at a time. Speed only changes the gap between balls. */
const SPEED_META: Record<Speed, { label: string; hint: string; delay: number; ballMs: number }> = {
  slow: { label: 'Slow', hint: 'One ball every second', delay: 1150, ballMs: 620 },
  normal: { label: 'Normal', hint: 'One ball at a time, quick', delay: 500, ballMs: 380 },
  fast: { label: 'Fast', hint: 'One ball at a time, very quick', delay: 240, ballMs: 220 },
};

/** Extra pause after a wicket so the fall of wicket sinks in, in milliseconds. */
const WICKET_HOLD: Record<Speed, number> = { slow: 2100, normal: 1650, fast: 900 };

/** Pause between innings, in milliseconds. */
const BREAK_MS = 2800;

// ---- Stadium drawing coordinates (SVG viewBox 480 x 200)
const FIELD_CX = 240;
const FIELD_CY = 100;
const FIELD_RX = 175;
const FIELD_RY = 70;
const RELEASE = { x: 240, y: 134 };
const BOUNCE = { x: 240, y: 94 };

/** Fielders inside the 30-yard circle (drawn as rx 128, ry 50 around the middle). */
const INNER_SPOTS = [
  { x: 292, y: 76 },
  { x: 188, y: 76 },
  { x: 312, y: 106 },
  { x: 168, y: 106 },
  { x: 272, y: 54 },
  { x: 208, y: 54 },
  { x: 290, y: 144 },
];

/** Fielders on the boundary rope, outside the circle. */
const OUTER_SPOTS = [
  { x: 336, y: 58 },
  { x: 144, y: 58 },
  { x: 376, y: 100 },
  { x: 104, y: 100 },
  { x: 300, y: 148 },
  { x: 180, y: 146 },
];

/**
 * Real field rules: in the powerplay only 2 fielders (1 in 5v5) are outside the circle.
 * After the powerplay, 4 fielders (2 in 5v5) guard the boundary. The rest are inside.
 * Positions rotate a little each over so the field moves.
 */
function fieldPositions(totalFielders: number, outsideCount: number, over: number): { x: number; y: number }[] {
  const pick = (arr: { x: number; y: number }[], n: number, offset: number) =>
    Array.from({ length: Math.max(0, Math.min(n, arr.length)) }, (_, i) => arr[(i + offset) % arr.length]);
  const nOut = Math.max(0, Math.min(outsideCount, totalFielders, OUTER_SPOTS.length));
  const nIn = Math.max(0, totalFielders - nOut);
  return [...pick(OUTER_SPOTS, nOut, over % OUTER_SPOTS.length), ...pick(INNER_SPOTS, nIn, (over * 2) % INNER_SPOTS.length)];
}

const CROWD_PALETTE = ['#f8fafc', '#fbbf24', '#f472b6', '#38bdf8', '#a3e635', '#fb923c', '#c084fc', '#94a3b8'];

/** Demo crowd: fixed seats around the stands so the stadium feels full. */
const CROWD_SEATS: { x: number; y: number; r: number; fill: string; o: number }[] = (() => {
  const seats: { x: number; y: number; r: number; fill: string; o: number }[] = [];
  const rings = [
    { rx: 184, ry: 75.5, n: 70 },
    { rx: 192, ry: 79, n: 78 },
    { rx: 200, ry: 82.5, n: 84 },
  ];
  rings.forEach((ring, ri) => {
    for (let i = 0; i < ring.n; i++) {
      const a = (i / ring.n) * Math.PI * 2 + ri * 0.045;
      const jitter = ((i * 37 + ri * 11) % 9) / 9 - 0.5;
      seats.push({
        x: FIELD_CX + Math.cos(a) * ring.rx,
        y: FIELD_CY + Math.sin(a) * ring.ry + jitter * 1.4,
        r: 1.35 + ((i + ri) % 3) * 0.3,
        fill: CROWD_PALETTE[(i * 3 + ri) % CROWD_PALETTE.length],
        o: 0.72 + ((i + ri) % 4) * 0.07,
      });
    }
  });
  return seats;
})();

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

interface Flight {
  xs: number[];
  ys: number[];
  rs: number[];
  os: number[];
  times: number[];
  ripple: { x: number; y: number } | null;
}

/** Ball path in field coordinates: release, pitch bounce, then the shot. */
function buildFlight(ev: BallEvent): Flight {
  const side = ev.ballInOver % 2 === 0 ? 1 : -1;
  const shot = (apexX: number, apexY: number, endX: number, endY: number, ripple: { x: number; y: number } | null): Flight => {
    const xs = [RELEASE.x, BOUNCE.x, 247, apexX, endX];
    const ys = [RELEASE.y, BOUNCE.y, 84, apexY, endY];
    return {
      xs,
      ys,
      rs: [1.4, 1.8, 2.1, 2.4, 2.0],
      os: [1, 1, 1, 1, 0.9],
      times: [0, 0.34, 0.5, 0.78, 1],
      ripple,
    };
  };
  if (ev.isWicket) {
    return { xs: [RELEASE.x, BOUNCE.x, 240], ys: [RELEASE.y, BOUNCE.y, 73], rs: [1.4, 1.9, 2.2], os: [1, 1, 1], times: [0, 0.55, 1], ripple: null };
  }
  if (ev.runsBat === 6) {
    return shot(240 + side * 110, -8, 240 + side * 232, 18, { x: 240 + side * 142, y: 58 });
  }
  if (ev.runsBat === 4) {
    return shot(240 + side * 120, 68, 240 + side * 194, 100, { x: 240 + side * 174, y: 98 });
  }
  if (ev.runsBat >= 2) {
    // Two or three runs: the ball is placed into the gap and goes to a boundary rider.
    return shot(240 + side * 74, 96, side > 0 ? 336 : 144, 58, null);
  }
  if (ev.runsBat === 1) {
    // Single: pushed into the infield ring.
    return shot(240 + side * 34, 86, side > 0 ? 292 : 188, 76, null);
  }
  // Dot ball or extra: through to the keeper.
  return { xs: [RELEASE.x, BOUNCE.x, 240], ys: [RELEASE.y, BOUNCE.y, 56], rs: [1.4, 1.9, 1.7], os: [1, 1, 0.9], times: [0, 0.55, 1], ripple: null };
}

function runsWord(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function shortLabel(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : name;
}

/** Small stick figure used for fielders and the wicketkeeper. */
function StickFigure({ x, y, color, keeper = false, scale = 0.85 }: { x: number; y: number; color: string; keeper?: boolean; scale?: number }) {
  const c = keeper ? 0.78 : 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <ellipse cx="0" cy="0.5" rx="3.6" ry="1.1" fill="rgba(0,0,0,.35)" />
      <line x1="0" y1={-6.5 * c} x2="-2.2" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="0" y1={-6.5 * c} x2="2.2" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="0" y1={-12 * c} x2="0" y2={-6.5 * c} stroke={color} strokeWidth="3.2" strokeLinecap="round" />
      <line x1="0" y1={-10.8 * c} x2="-3.6" y2={-7.2 * c} stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="0" y1={-10.8 * c} x2="3.6" y2={-7.2 * c} stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="0" cy={-14.2 * c} r="2.2" fill="#f1d0ab" stroke="#0f172a" strokeWidth="0.6" />
      <path d={`M -2.1 ${-15 * c} Q 0 ${-17.6 * c} 2.1 ${-15 * c}`} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
    </g>
  );
}

/** Tiny running batter used while the ball goes into the gap for 1-3 runs. */
function RunningFigure({ color, legMs, label, moving }: { color: string; legMs: number; label: string; moving: boolean }) {
  const dur = `${Math.max(0.12, legMs).toFixed(3)}s`;
  return (
    <motion.g animate={{ y: [0, -1.6, 0] }} transition={{ duration: Math.max(0.16, legMs * 1.5), repeat: Infinity, ease: 'easeInOut' }}>
      <ellipse cx="0" cy="0.6" rx="4" ry="1.2" fill="rgba(0,0,0,.35)" />
      <g transform="translate(0 -6.6)">
        <line x1="0" y1="0" x2="-1" y2="6.6" stroke="#e2e8f0" strokeWidth="1.7" strokeLinecap="round" transform={moving ? undefined : 'rotate(18)'}>
          {moving && <animateTransform attributeName="transform" type="rotate" values="26 0 0;-28 0 0;26 0 0" dur={dur} repeatCount="indefinite" />}
        </line>
        <line x1="0" y1="0" x2="1" y2="6.6" stroke="#cbd5e1" strokeWidth="1.7" strokeLinecap="round" transform={moving ? undefined : 'rotate(-18)'}>
          {moving && <animateTransform attributeName="transform" type="rotate" values="-28 0 0;26 0 0;-28 0 0" dur={dur} repeatCount="indefinite" />}
        </line>
      </g>
      <line x1="0" y1="-12.6" x2="0" y2="-6.6" stroke={color} strokeWidth="3.4" strokeLinecap="round" />
      <g transform="translate(0 -11)">
        <line x1="0" y1="0" x2="3.2" y2="3.2" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round">
          {moving && <animateTransform attributeName="transform" type="rotate" values="-34 0 0;30 0 0;-34 0 0" dur={dur} repeatCount="indefinite" />}
        </line>
        <line x1="0" y1="0" x2="-3.2" y2="3.2" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round">
          {moving && <animateTransform attributeName="transform" type="rotate" values="30 0 0;-34 0 0;30 0 0" dur={dur} repeatCount="indefinite" />}
        </line>
      </g>
      <circle cx="0" cy="-14.8" r="2.2" fill="#f1d0ab" stroke="#0f172a" strokeWidth="0.6" />
      <path d="M -2.2 -15.4 Q 0 -18.2 2.2 -15.4" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      <g transform="translate(-3 -8) rotate(24)">
        <line x1="0" y1="0" x2="0" y2="3" stroke="#334155" strokeWidth="1.1" strokeLinecap="round" />
        <rect x="-1.5" y="2.8" width="3" height="6.2" rx="0.8" fill="#e7c98f" stroke="#a9824a" strokeWidth="0.3" />
      </g>
      <text x="0" y="-19.5" fontSize="4.6" fontWeight="700" fill="#ffffff" stroke="#07110d" strokeWidth="1.8" paintOrder="stroke" textAnchor="middle" fontFamily="ui-sans-serif, system-ui, sans-serif">
        {label}
      </text>
    </motion.g>
  );
}

type UmpirePose = 'idle' | 'out' | 'four' | 'six' | 'wide' | 'run';

/** The square-leg umpire in a white coat. He signals the result: raises a finger for out, points to the boundary for four, both arms up for six. */
function UmpireFigure({ pose, side, duration }: { pose: UmpirePose; side: number; duration: number }) {
  const delay = duration * 0.48;
  const settle = { duration: Math.max(0.24, duration * 0.55), delay, ease: 'easeOut' as const };
  const wave = { duration: Math.max(0.4, duration * 0.95), delay, ease: 'easeInOut' as const };
  const rightRot = pose === 'out' ? -148 : pose === 'six' ? -140 : pose === 'wide' ? -50 : pose === 'run' ? -108 : pose === 'four' && side > 0 ? [-48, -82, -48, -76, -48] : 0;
  const leftRot = pose === 'six' ? 140 : pose === 'wide' ? 50 : pose === 'four' && side < 0 ? [48, 82, 48, 76, 48] : 0;
  return (
    <g transform="translate(203 138)">
      <ellipse cx="0" cy="0.6" rx="4.2" ry="1.3" fill="rgba(0,0,0,.35)" />
      <line x1="-1" y1="-6.6" x2="-2.8" y2="0" stroke="#0f172a" strokeWidth="2.1" strokeLinecap="round" />
      <line x1="1" y1="-6.6" x2="2.8" y2="0" stroke="#0f172a" strokeWidth="2.1" strokeLinecap="round" />
      <line x1="0" y1="-12.8" x2="0" y2="-6.4" stroke="#f8fafc" strokeWidth="4.6" strokeLinecap="round" />
      <path d="M -2.4 -8.2 L 2.4 -8.2 L 2.9 -5.4 L -2.9 -5.4 Z" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.3" />
      <circle cx="0" cy="-15" r="2.2" fill="#f1d0ab" stroke="#0f172a" strokeWidth="0.6" />
      <path d="M -2.4 -16.4 Q 0 -19.2 2.4 -16.4 Z" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.35" />
      <line x1="-3.4" y1="-16.4" x2="3.4" y2="-16.4" stroke="#f8fafc" strokeWidth="1.1" strokeLinecap="round" />
      <g transform="translate(0 -11.4)">
        <motion.g animate={{ rotate: leftRot }} transition={Array.isArray(leftRot) ? wave : settle}>
          <line x1="0" y1="0" x2="-3" y2="3.4" stroke="#f8fafc" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="-3.2" cy="3.6" r="1" fill="#f1d0ab" />
        </motion.g>
        <motion.g animate={{ rotate: rightRot }} transition={Array.isArray(rightRot) ? wave : settle}>
          <line x1="0" y1="0" x2="3" y2="3.4" stroke="#f8fafc" strokeWidth="1.8" strokeLinecap="round" />
          {pose === 'out' && <line x1="3" y1="3.4" x2="4.3" y2="4.8" stroke="#f1d0ab" strokeWidth="1.3" strokeLinecap="round" />}
          <circle cx="3.2" cy="3.6" r="1" fill="#f1d0ab" />
        </motion.g>
      </g>
      <text x="0" y="10.5" fontSize="4.4" fontWeight="700" fill="#e2e8f0" stroke="#07110d" strokeWidth="1.6" paintOrder="stroke" textAnchor="middle" fontFamily="ui-sans-serif, system-ui, sans-serif">
        Umpire
      </text>
    </g>
  );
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

interface MatchCentreViewProps {
  code: string;
  fixtureId: string;
  state: RoomState | null;
  loading: boolean;
  error: string | null;
  errorCode: string | null;
  connection: ConnectionStatus;
  refresh: (code?: string) => Promise<void>;
  execute?: (command: Command) => Promise<RoomState>;
  demo?: boolean;
}

function MatchCentreView({ code, fixtureId, state, loading, error, errorCode, connection, refresh, execute, demo = false }: MatchCentreViewProps) {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const [speed, setSpeed] = useState<Speed>('normal');
  const [playing, setPlaying] = useState(true);
  const [cursor, setCursor] = useState(0);
  const [lastStep, setLastStep] = useState<LastStep | null>(null);
  const [resultDismissed, setResultDismissed] = useState(false);
  const [nextPending, setNextPending] = useState(false);
  /** Innings picked in the full scorecard. null follows the live innings. */
  const [scorecardSeq, setScorecardSeq] = useState<number | null>(null);
  /** Index of the next innings sequence while the innings-break pause is showing. */
  const [inningBreak, setInningBreak] = useState<number | null>(null);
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

  const total = timeline.length;
  const safeCursor = Math.min(cursor, total);
  const finished = total > 0 && safeCursor >= total;
  const showResult = finished && !!result && !resultDismissed;

  // ---- Snapshot at the current cursor position (works for any speed)
  const snapshot = useMemo<Snapshot | null>(() => {
    if (inningsSeq.length === 0) return null;
    let seqIdx: number;
    let consumed: number;
    if (inningBreak !== null && safeCursor > 0 && safeCursor <= total) {
      // During the innings break, keep showing the last ball of the innings that just ended.
      const item = timeline[safeCursor - 1];
      seqIdx = item.seqIdx;
      consumed = item.evIdx + 1;
    } else if (safeCursor >= total) {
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
  }, [inningsSeq, timeline, total, safeCursor, inningBreak]);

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

  // ---- Incoming batter after the latest wicket (walks in during the wicket pause)
  const incomingBatter = useMemo<string | null>(() => {
    if (safeCursor <= 0 || !snapshot) return null;
    const item = timeline[safeCursor - 1];
    if (!item || !item.event.isWicket) return null;
    const seq = inningsSeq.find((s) => s.seqIdx === item.seqIdx);
    if (!seq) return null;
    const seen = new Set<string>();
    for (let i = 0; i < item.evIdx; i++) {
      seen.add(seq.inn.balls[i].batterId);
      seen.add(seq.inn.balls[i].nonStrikerId);
    }
    const dismissed = item.event.dismissedId;
    const candidate = [snapshot.strikerId, snapshot.nonStrikerId].find((id) => id && id !== dismissed && !seen.has(id));
    return candidate ?? null;
  }, [timeline, inningsSeq, safeCursor, snapshot]);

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
    if (wicket) return { type: 'wicket' as const, text: 'Wicket' };
    const six = [...evs].reverse().find((e) => e.runsBat === 6);
    if (six) return { type: 'six' as const, text: 'Six' };
    const four = [...evs].reverse().find((e) => e.runsBat === 4);
    if (four) return { type: 'four' as const, text: 'Four' };
    const last = evs[evs.length - 1];
    if (!last) return null;
    if (last.extraType) return { type: 'extra' as const, text: last.extraType === 'wide' ? 'Wide' : 'No ball' };
    if (last.runsBat > 0) return { type: 'runs' as const, text: runsWord(last.runsBat, 'run') };
    return { type: 'dot' as const, text: 'Dot ball' };
  }, [lastStep]);

  // ---- Playback timer: one ball per tick
  useEffect(() => {
    if (!result || !playing || inningBreak !== null) return;
    if (total === 0) return;
    if (safeCursor >= total) {
      setPlaying(false);
      return;
    }
    const prevEv = safeCursor > 0 ? timeline[safeCursor - 1]?.event ?? null : null;
    const delay = SPEED_META[speed].delay + (prevEv?.isWicket ? WICKET_HOLD[speed] : 0);
    const id = window.setTimeout(() => {
      const next = Math.min(total, safeCursor + 1);
      const items = timeline.slice(safeCursor, next);
      if (items.length === 0) {
        setPlaying(false);
        return;
      }
      const first = items[0];
      setLastStep({ key: safeCursor * 10000 + next, seqIdx: first.seqIdx, firstEvIdx: first.evIdx, events: items.map((x) => x.event) });
      setCursor(next);
      const hitsInningsEnd = next < total && timeline[next].seqIdx !== timeline[next - 1].seqIdx;
      if (hitsInningsEnd) setInningBreak(timeline[next].seqIdx);
      if (next >= total) setPlaying(false);
    }, delay);
    return () => window.clearTimeout(id);
  }, [playing, safeCursor, speed, timeline, total, result, inningBreak]);

  // ---- Innings break: hold for a short pause, then play on
  useEffect(() => {
    if (inningBreak === null) return;
    const id = window.setTimeout(() => setInningBreak(null), BREAK_MS);
    return () => window.clearTimeout(id);
  }, [inningBreak]);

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
    setInningBreak(null);
    setPlaying(autoPlay);
  };

  const skipToEnd = () => {
    setCursor(total);
    setLastStep(null);
    setPlaying(false);
    setInningBreak(null);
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
    setInningBreak(null);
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
  const isInForm = (id: string | null | undefined): boolean => {
    const p = id ? playerById.get(id) : undefined;
    return !!p && p.form >= IN_FORM_THRESHOLD;
  };
  const potm = playerById.get(result.playerOfMatchId);
  const potmPerformance = potm ? playerOfMatchPerformance(result, potm.id) : '';
  const pitchMeta = PITCH_META[result.pitch] ?? PITCH_META.balanced;
  const tossWinner = teamFromRoster(state, result.tossWinnerId);

  // ---- Next match in the season order
  const isHost = !!user && state.hostId === user.id;
  const orderedFixtures = [...(state.tournament?.fixtures ?? [])].sort((a, b) => a.matchNo - b.matchNo);
  const currentIdx = orderedFixtures.findIndex((f) => f.id === fixture.id);
  const nextFixture = !demo && currentIdx >= 0 ? orderedFixtures[currentIdx + 1] ?? null : null;
  const nextHome = nextFixture ? teamFromRoster(state, nextFixture.homeTeamId) : undefined;
  const nextAway = nextFixture ? teamFromRoster(state, nextFixture.awayTeamId) : undefined;
  const nextShort = nextFixture ? `${nextHome?.shortName ?? 'TBD'} vs ${nextAway?.shortName ?? 'TBD'}` : '';
  const nextReady = !!nextFixture && nextFixture.status === 'completed';
  const nextCanStart = !!nextFixture && !nextReady && isHost && !!execute;
  const handleNextMatch = async () => {
    if (!nextFixture || nextPending) return;
    if (nextReady) {
      navigate(`/match/${state.code}/${nextFixture.id}`);
      return;
    }
    if (nextCanStart && execute) {
      setNextPending(true);
      try {
        await execute({ type: 'simulate_fixture', fixtureId: nextFixture.id });
        navigate(`/match/${state.code}/${nextFixture.id}`);
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setNextPending(false);
      }
      return;
    }
    navigate(`/tournament/${state.code}`);
  };
  const homeFranchise = state.franchises.find((f) => f.id === fixture.homeTeamId);
  const awayFranchise = state.franchises.find((f) => f.id === fixture.awayTeamId);
  const leadershipRows: [string, string][] = [];
  for (const [label, team, fr] of [
    [teamA?.shortName, teamA, homeFranchise],
    [teamB?.shortName, teamB, awayFranchise],
  ] as const) {
    if (!team || !fr) continue;
    const cap = fr.captainId ? playerById.get(fr.captainId)?.name : null;
    const vice = fr.viceCaptainId ? playerById.get(fr.viceCaptainId)?.name : null;
    if (cap) leadershipRows.push([`${label} captain`, cap]);
    if (vice) leadershipRows.push([`${label} vice-captain`, vice]);
  }

  const need = snapshot.target !== null ? Math.max(0, snapshot.target - snapshot.runs) : 0;
  const ballsLeft = Math.max(0, snapshot.totalOvers * 6 - snapshot.legalBalls);
  const chasing = snapshot.target !== null;
  const crr = snapshot.legalBalls > 0 ? (snapshot.runs * 6) / snapshot.legalBalls : 0;
  const rrr = chasing && ballsLeft > 0 ? (need * 6) / ballsLeft : 0;
  const atBoundary = safeCursor > 0 && safeCursor < total && timeline[safeCursor - 1].seqIdx !== timeline[safeCursor].seqIdx;
  const nextSeq = inningBreak !== null ? inningsSeq[inningBreak] ?? null : null;
  const nextBatTeam = nextSeq ? teamFromRoster(state, nextSeq.inn.battingTeamId) : undefined;
  const statusLabel = finished
    ? 'Match complete'
    : atBoundary
      ? 'Innings break'
      : snapshot.isSuperOver
        ? `Super Over${result.superOver ? ` · Attempt ${result.superOver.attempt}` : ''}`
        : `Innings ${snapshot.seqIdx + 1}`;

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
  const maxWickets = Math.max(0, snapshot.innings.batting.length - 1);
  const wicketsInHand = Math.max(0, maxWickets - snapshot.wickets);

  // ---- Phase, field placement and in-form players
  const powerplayOvers = snapshot.totalOvers <= 5 ? 1 : Math.min(6, Math.ceil(snapshot.totalOvers * 0.3));
  const deathStartOver = snapshot.totalOvers - (snapshot.totalOvers <= 5 ? 1 : 4);
  const currentOverIdx = finished ? snapshot.totalOvers - 1 : Math.min(snapshot.totalOvers - 1, Math.floor(snapshot.legalBalls / 6));
  const livePhaseActive = !finished && !atBoundary && inningBreak === null;
  const inPowerplay = livePhaseActive && currentOverIdx < powerplayOvers;
  const inDeath = livePhaseActive && currentOverIdx >= deathStartOver;
  const isShortFormat = result.format === '5v5';
  const totalFielders = isShortFormat ? 3 : 9;
  const outsideFielders = inPowerplay ? (isShortFormat ? 1 : 2) : isShortFormat ? 2 : 4;
  const fielders = fieldPositions(totalFielders, outsideFielders, currentOverIdx);
  const matchPlayerIds = new Set<string>();
  for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
    for (const pick of state.squads[teamId] ?? []) matchPlayerIds.add(pick.playerId);
  }
  const inFormPlayers = state.roster
    .filter((p) => matchPlayerIds.has(p.id) && p.form >= IN_FORM_THRESHOLD)
    .sort((a, b) => b.form - a.form)
    .slice(0, 4);

  // Batting rows: every batter who has batted so far plus the current pair.
  const battingRows = snapshot.innings.batting
    .filter((b: BattingCard) => live.batters.has(b.playerId) || b.playerId === strikerId || b.playerId === nonStrikerId)
    .map((b) => ({ card: b, st: live.batters.get(b.playerId) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false } }));
  const bowlingRows = snapshot.innings.bowling
    .filter((b: BowlingCard) => live.bowlers.has(b.playerId) || b.playerId === snapshot.bowlerId)
    .map((b) => ({ card: b, st: live.bowlers.get(b.playerId) ?? { balls: 0, runs: 0, wickets: 0 } }));

  // Full scorecard can show any innings that has started, including the completed 1st innings during the chase.
  const scSeqIdx = scorecardSeq !== null && scorecardSeq <= snapshot.seqIdx ? scorecardSeq : snapshot.seqIdx;
  const scMeta = inningsSeq[scSeqIdx];
  const scLive = scSeqIdx === snapshot.seqIdx;
  const scBatTeam = teamFromRoster(state, scMeta.inn.battingTeamId);
  const scBowlTeam = teamFromRoster(state, scMeta.inn.bowlingTeamId);
  const scBattingRows = scLive
    ? battingRows
    : scMeta.inn.batting
        .filter((b) => b.didBat)
        .map((b) => ({ card: b, st: { runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, out: b.out } }));
  const scBowlingRows = scLive
    ? bowlingRows
    : scMeta.inn.bowling
        .filter((b) => b.balls > 0)
        .map((b) => ({ card: b, st: { balls: b.balls, runs: b.runsConceded, wickets: b.wickets } }));
  const scRuns = scLive ? snapshot.runs : scMeta.inn.runs;
  const scWickets = scLive ? snapshot.wickets : scMeta.inn.wickets;
  const scBalls = scLive ? snapshot.legalBalls : scMeta.inn.legalBalls;
  const scTabLabel = (idx: number, superOver: boolean): string =>
    superOver ? `Super Over ${idx === 2 ? '1st' : '2nd'}` : idx === 0 ? '1st innings' : '2nd innings';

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
  const fowSoFar = snapshot.innings.fallOfWickets.filter((w) => w.balls <= snapshot.legalBalls);

  const lastBallInStep = lastStep && lastStep.events.length > 0 ? lastStep.events[lastStep.events.length - 1] : null;
  const outcomeEvent = lastStep
    ? [...lastStep.events].reverse().find((e) => e.isWicket) ??
      [...lastStep.events].reverse().find((e) => e.runsBat === 6) ??
      [...lastStep.events].reverse().find((e) => e.runsBat === 4) ??
      lastBallInStep
    : null;
  const flight = outcomeEvent ? buildFlight(outcomeEvent) : null;
  const isWicketStep = !!outcomeEvent?.isWicket;
  const isDotStep = !!outcomeEvent && !outcomeEvent.isWicket && !outcomeEvent.extraType && outcomeEvent.runsBat === 0;
  const boundaryRuns = outcomeEvent && !outcomeEvent.isWicket && (outcomeEvent.runsBat === 6 || outcomeEvent.runsBat === 4) ? outcomeEvent.runsBat : 0;
  const runningRuns = outcomeEvent && !outcomeEvent.isWicket && outcomeEvent.runsBat >= 1 && outcomeEvent.runsBat <= 3 ? outcomeEvent.runsBat : 0;
  const animSec = SPEED_META[speed].ballMs / 1000;
  // Wicket balls play in slow motion so the wicket animation is easy to see.
  const wicketSlow = isWicketStep ? 1.5 : 1;
  const prevEvent = safeCursor > 0 ? timeline[safeCursor - 1]?.event ?? null : null;
  const wicketHold = playing && !finished && inningBreak === null && !showResult && !!prevEvent?.isWicket;
  const dismissedSt = wicketHold && prevEvent?.dismissedId ? live.batters.get(prevEvent.dismissedId) ?? null : null;
  const dismissedCard = wicketHold && prevEvent?.dismissedId ? snapshot.innings.batting.find((b) => b.playerId === prevEvent.dismissedId) ?? null : null;
  const incomingName = wicketHold && incomingBatter ? playerName(incomingBatter) : null;
  const isContact = !!outcomeEvent && !outcomeEvent.isWicket && outcomeEvent.extraType !== 'wide';
  const swing = !!lastStep && isContact;
  const isSixStep = boundaryRuns === 6;
  const isFourStep = boundaryRuns === 4;
  const battersRunning = runningRuns > 0;
  // Bat starts at rest, lifts for the backlift, swings through the line and finishes high on big shots.
  const batAngles = isSixStep
    ? [10, 82, 64, 4, -82, -154, -88, -12]
    : isFourStep
      ? [8, 70, 52, 0, -64, -118, -60, -12]
      : runningRuns > 0
        ? [4, 44, 30, -6, -48, -80, -36, -12]
        : [-6, 16, 10, -2, -18, -24, -12, -12];
  const batTimes = [0, 0.14, 0.3, 0.46, 0.6, 0.74, 0.88, 1];
  const batAnimDuration = animSec * 1.15 * wicketSlow;
  // Bowler runs in for the first part of the ball, releases, then the ball travels.
  const flightDelay = animSec * 0.42;
  const flightDuration = animSec * 0.73 * wicketSlow;
  const contactAt = flightDelay + flightDuration * 0.42;
  const shotSide = outcomeEvent ? (outcomeEvent.ballInOver % 2 === 0 ? 1 : -1) : 1;
  const umpirePose: UmpirePose = !lastStep || !outcomeEvent ? 'idle' : isWicketStep ? 'out' : isSixStep ? 'six' : isFourStep ? 'four' : outcomeEvent.extraType ? 'wide' : runningRuns > 0 ? 'run' : 'idle';
  const swingTrailPath = isSixStep ? 'M 257 72 Q 278 36 300 64' : isFourStep ? 'M 257 74 Q 280 56 300 82' : runningRuns > 0 ? 'M 257 77 Q 270 70 282 82' : 'M 257 78 Q 266 74 272 80';
  const swingTrailColor = isSixStep ? '#fcd34d' : isFourStep ? '#7dd3fc' : runningRuns > 0 ? '#a7f3d0' : '#e2e8f0';
  const runDuration = animSec * 1.05;
  const runTimes = (count: number) => (count <= 1 ? [0, 1] : Array.from({ length: count }, (_, i) => i / (count - 1)));
  const buildRunTrack = (start: [number, number], other: [number, number], laneX: number): { xs: number[]; ys: number[] } => {
    const xs = [start[0]];
    const ys = [start[1]];
    for (let k = 0; k < runningRuns; k++) {
      const from = k % 2 === 0 ? start : other;
      const to = k % 2 === 0 ? other : start;
      xs.push(laneX, to[0]);
      ys.push((from[1] + to[1]) / 2 + (from[1] < to[1] ? 3 : -3), to[1]);
    }
    return { xs, ys };
  };
  const strikerRun = runningRuns > 0 ? buildRunTrack([253, 84], [226, 128], 268) : null;
  const nonStrikerRun = runningRuns > 0 ? buildRunTrack([226, 128], [253, 84], 212) : null;
  const highlightTone =
    highlight?.type === 'wicket'
      ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
      : highlight?.type === 'six'
        ? 'border-amber-400/40 bg-amber-400/15 text-amber-200'
        : highlight?.type === 'four'
          ? 'border-sky-400/40 bg-sky-400/15 text-sky-200'
          : highlight?.type === 'runs'
            ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
            : 'border-white/15 bg-ink-950/85 text-slate-300';

  const card = 'rounded-xl border border-white/10 bg-ink-900/60';
  const primaryBtn = 'inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50';
  const neutralBtn = 'inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40';
  const smallBtn = 'inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40';

  const currentOverLabel = live.currentOverBalls.length === 0 ? 'New over' : `Over ${(live.currentOverBalls[0]?.over ?? 0) + 1}`;
  const nextNeed = nextSeq?.inn.target ?? null;
  const breakLine = nextSeq
    ? nextNeed != null
      ? `${nextBatTeam?.name ?? 'Chasing side'} need ${nextNeed} ${nextNeed === 1 ? 'run' : 'runs'} to win from ${nextSeq.inn.totalOvers * 6} balls.`
      : `${nextBatTeam?.name ?? 'Batting side'} bat first. Target is ${snapshot.runs + 1}.`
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
            {inFormPlayers.length > 0 && (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-300">
                <span className="rounded border border-emerald-400/30 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">In form</span>
                <span>{inFormPlayers.map((p) => p.name).join(' · ')}</span>
              </p>
            )}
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
          <span className="hidden text-[11px] text-slate-500 xl:inline">{SPEED_META[speed].hint}</span>
        </section>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* LEFT: animation first, scorecard below it */}
          <div className="min-w-0 space-y-3">
            {/* Live field animation */}
            <section className={`${card} p-3`}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-200">Live field</h2>
                  {inPowerplay && (
                    <span className="rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                      Powerplay · over {currentOverIdx + 1} of {powerplayOvers}
                    </span>
                  )}
                  {inDeath && (
                    <span className="rounded border border-rose-400/30 bg-rose-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-200">Death overs</span>
                  )}
                </div>
                <span className="text-xs text-slate-400">
                  {battTeam?.shortName} batting{bowlTeam ? ` · ${bowlTeam.shortName} bowling` : ''}
                  {livePhaseActive ? ` · ${outsideFielders} outside the circle` : ''}
                </span>
              </div>

              <div className="relative mx-auto h-[240px] w-full overflow-hidden rounded-lg border border-white/10 bg-[#07110d] sm:h-[275px] xl:h-[298px]">
                <svg viewBox="0 0 480 200" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                  <defs>
                    <radialGradient id="turf" cx="50%" cy="45%" r="75%">
                      <stop offset="0" stopColor="#22694a" />
                      <stop offset="1" stopColor="#123d2c" />
                    </radialGradient>
                    <clipPath id="fieldClip">
                      <ellipse cx={FIELD_CX} cy={FIELD_CY} rx={FIELD_RX} ry={FIELD_RY} />
                    </clipPath>
                  </defs>

                  {/* Night sky and stadium stands */}
                  <rect width="480" height="200" fill="#07110d" />
                  <ellipse cx={FIELD_CX} cy={FIELD_CY} rx="208" ry="86" fill="#111a22" stroke="rgba(255,255,255,.06)" />
                  <ellipse cx={FIELD_CX} cy={FIELD_CY} rx="206" ry="84.5" fill="none" stroke="rgba(255,255,255,.05)" strokeWidth="0.8" />
                  <ellipse cx={FIELD_CX} cy={FIELD_CY} rx="178" ry="72.5" fill="#0d1a14" />

                  {/* Demo crowd around the stands */}
                  <motion.g
                    key={`crowd-${lastStep?.key ?? 0}`}
                    initial={{ opacity: 0.85 }}
                    animate={highlight && (highlight.type === 'wicket' || highlight.type === 'six' || highlight.type === 'four') ? { opacity: [0.78, 1, 0.82] } : { opacity: 0.85 }}
                    transition={{ duration: animSec * 1.7 }}
                  >
                    {CROWD_SEATS.map((s, i) => (
                      <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={i % 11 === 0 ? battColor : i % 13 === 0 ? bowlColor : s.fill} opacity={s.o} />
                    ))}
                  </motion.g>

                  {/* Ground */}
                  <ellipse cx={FIELD_CX} cy={FIELD_CY} rx={FIELD_RX} ry={FIELD_RY} fill="url(#turf)" />
                  <g clipPath="url(#fieldClip)" opacity="0.06">
                    {Array.from({ length: 11 }, (_, i) => (
                      <rect key={i} x={i * 44 - 12} y="0" width="22" height="200" fill="#ffffff" />
                    ))}
                  </g>
                  <ellipse cx={FIELD_CX} cy={FIELD_CY} rx={FIELD_RX} ry={FIELD_RY} fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="1.6" />
                  <ellipse cx={FIELD_CX} cy={FIELD_CY} rx="128" ry="50" fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="1" strokeDasharray="4 4" />

                  {/* Pitch and creases */}
                  <rect x="227" y="68" width="26" height="64" rx="2" fill="#cbb38b" stroke="rgba(0,0,0,.25)" />
                  <line x1="218" y1="78" x2="262" y2="78" stroke="rgba(255,255,255,.85)" strokeWidth="1.2" />
                  <line x1="218" y1="122" x2="262" y2="122" stroke="rgba(255,255,255,.85)" strokeWidth="1.2" />

                  {/* Top stumps, shake on a wicket */}
                  <motion.g
                    key={`stumps-${lastStep?.key ?? 0}`}
                    animate={isWicketStep ? { rotate: [0, -14, 10, -6, 0] } : { rotate: 0 }}
                    transition={{ duration: animSec * 0.8 * wicketSlow }}
                    style={{ transformOrigin: '240px 74px' }}
                  >
                    {[236.5, 240, 243.5].map((x) => (
                      <rect key={`s${x}`} x={x} y="70" width="1.4" height="8" fill="#f8fafc" />
                    ))}
                    <rect x="235.5" y="68.6" width="9" height="1.6" fill="#f8fafc" />
                  </motion.g>
                  {[236.5, 240, 243.5].map((x) => (
                    <rect key={`b${x}`} x={x} y="122" width="1.4" height="8" fill="#f8fafc" />
                  ))}
                  {isWicketStep && lastStep && (
                    <motion.g key={`bails-${lastStep.key}`} initial={{ opacity: 1, x: 0, y: 0 }} animate={{ opacity: 0, x: 16, y: -12 }} transition={{ duration: animSec * 0.85 * wicketSlow, ease: 'easeOut' }}>
                      <rect x="235.5" y="66.6" width="4.5" height="1.6" fill="#f8fafc" />
                    </motion.g>
                  )}

                  {/* Fielders and keeper */}
                  {fielders.map((f, i) => (
                    <StickFigure key={`${i}-${f.x}-${f.y}`} x={f.x} y={f.y} color={bowlColor} scale={0.82} />
                  ))}
                  <StickFigure x={240} y={57} color={bowlColor} keeper scale={0.82} />
                  <UmpireFigure pose={umpirePose} side={shotSide} duration={animSec} />
                  {lastStep && isDotStep && (
                    <motion.circle
                      key={`keeper-${lastStep.key}`}
                      cx={240}
                      cy={57}
                      initial={{ r: 2, opacity: 0.9 }}
                      animate={{ r: 10, opacity: 0 }}
                      transition={{ duration: animSec * 1.1, delay: flightDelay + flightDuration * 0.5, ease: 'easeOut' }}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth="1.4"
                    />
                  )}

                  {/* Non-striker with bat */}
                  <g transform="translate(226 128)" opacity={battersRunning || (wicketHold && incomingBatter && incomingBatter === nonStrikerId) ? 0 : 1}>
                    <ellipse cx="0" cy="0.5" rx="3.8" ry="1.2" fill="rgba(0,0,0,.35)" />
                    <line x1="-1" y1="-6.8" x2="-3" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
                    <line x1="1" y1="-6.8" x2="3" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
                    <line x1="0" y1="-12.6" x2="0" y2="-6.8" stroke={battColor} strokeWidth="3.3" strokeLinecap="round" />
                    <circle cx="0" cy="-14.8" r="2.2" fill="#f1d0ab" stroke="#0f172a" strokeWidth="0.6" />
                    <path d="M -2.2 -15.4 Q 0 -18.2 2.2 -15.4" fill="none" stroke={battColor} strokeWidth="1.5" strokeLinecap="round" />
                    <g transform="translate(-3.2 -10.8)">
                      <line x1="0" y1="0" x2="0" y2="3.4" stroke="#334155" strokeWidth="1.2" strokeLinecap="round" />
                      <rect x="-1.7" y="3.2" width="3.4" height="7" rx="0.9" fill="#e7c98f" stroke="#a9824a" strokeWidth="0.35" />
                    </g>
                  </g>

                  {/* Striker with bat: backlift, downswing, contact and follow-through */}
                  <g transform="translate(253 84)" opacity={battersRunning || (wicketHold && incomingBatter && incomingBatter === strikerId) ? 0 : 1}>
                    <motion.g
                      animate={
                        swing
                          ? isSixStep || isFourStep
                            ? { x: [0, -0.8, 1.2, 2.4, 2.8, 1, 0], y: [0, 0.4, 0.2, -0.8, -1.5, -0.5, 0] }
                            : { x: [0, -0.5, 0.8, 1.4, 0.6, 0], y: [0, 0.3, 0, -0.3, 0.1, 0] }
                          : { x: 0, y: 0 }
                      }
                      transition={{ duration: batAnimDuration, ease: 'easeOut' }}
                    >
                      <ellipse cx="0" cy="0.5" rx="3.8" ry="1.2" fill="rgba(0,0,0,.35)" />
                      <line x1="-1" y1="-6.8" x2="-3" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
                      <motion.line x1="1" y1="-6.8" x2="3" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" animate={swing ? { rotate: [0, -14, 10, 0] } : { rotate: 0 }} style={{ transformOrigin: '1px -6.8px' }} transition={{ duration: batAnimDuration, ease: 'easeOut' }} />
                      <line x1="-1.4" y1="-5.6" x2="-3" y2="-0.8" stroke="#cbd5e1" strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />
                      <line x1="1.4" y1="-5.6" x2="3" y2="-0.8" stroke="#cbd5e1" strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />
                      <line x1="0" y1="-12.6" x2="0" y2="-6.8" stroke={battColor} strokeWidth="3.3" strokeLinecap="round" />
                      <circle cx="0" cy="-14.8" r="2.2" fill="#f1d0ab" stroke="#0f172a" strokeWidth="0.6" />
                      <path d="M -2.2 -15.4 Q 0 -18.2 2.2 -15.4" fill="none" stroke={battColor} strokeWidth="1.5" strokeLinecap="round" />
                      <g transform="translate(3.2 -10.8)">
                        <motion.g
                          key={`swing-${lastStep?.key ?? 0}`}
                          initial={{ rotate: -12 }}
                          animate={swing ? { rotate: batAngles } : { rotate: -12 }}
                          transition={{ duration: batAnimDuration, times: batTimes, ease: 'easeInOut' }}
                        >
                          <line x1="-3.8" y1="-1.4" x2="0" y2="0" stroke="#e2e8f0" strokeWidth="1.5" strokeLinecap="round" />
                          <line x1="0" y1="0" x2="0" y2="4" stroke="#334155" strokeWidth="1.4" strokeLinecap="round" />
                          <rect x="-2.1" y="3.6" width="4.2" height="8.3" rx="1" fill="#e7c98f" stroke="#a9824a" strokeWidth="0.4" />
                          <line x1="0" y1="4.4" x2="0" y2="11.3" stroke="#f8e7bd" strokeWidth="0.6" opacity="0.8" />
                        </motion.g>
                      </g>
                    </motion.g>
                  </g>

                  {/* New batter walks in from the boundary during the wicket pause */}
                  {wicketHold && prevEvent && incomingBatter && (() => {
                    const toStriker = incomingBatter === strikerId;
                    const tx = toStriker ? 253 : 226;
                    const ty = toStriker ? 84 : 128;
                    return (
                      <motion.g
                        key={`walkin-${prevEvent.over}-${prevEvent.ballInOver}-${prevEvent.dismissedId ?? ''}`}
                        initial={{ x: -150, y: 26, opacity: 0 }}
                        animate={{ x: 0, y: 0, opacity: 1 }}
                        transition={{ duration: 1.3, ease: 'easeOut' }}
                      >
                        <g transform={`translate(${tx} ${ty})`}>
                          <ellipse cx="0" cy="0.5" rx="3.8" ry="1.2" fill="rgba(0,0,0,.35)" />
                          <line x1="-1" y1="-6.8" x2="-3" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
                          <line x1="1" y1="-6.8" x2="3" y2="0" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
                          <line x1="0" y1="-12.6" x2="0" y2="-6.8" stroke={battColor} strokeWidth="3.3" strokeLinecap="round" />
                          <circle cx="0" cy="-14.8" r="2.2" fill="#f1d0ab" stroke="#0f172a" strokeWidth="0.6" />
                          <path d="M -2.2 -15.4 Q 0 -18.2 2.2 -15.4" fill="none" stroke={battColor} strokeWidth="1.5" strokeLinecap="round" />
                          <g transform="translate(3.2 -10.8)">
                            <line x1="0" y1="0" x2="0" y2="3.4" stroke="#334155" strokeWidth="1.2" strokeLinecap="round" />
                            <rect x="-1.7" y="3.2" width="3.4" height="7" rx="0.9" fill="#e7c98f" stroke="#a9824a" strokeWidth="0.35" />
                          </g>
                        </g>
                      </motion.g>
                    );
                  })()}

                  {/* Bowler runs in from the boundary with the ball in hand, then delivers */}
                  <motion.g
                    key={`bowler-${lastStep?.key ?? 0}`}
                    initial={{ y: 15 }}
                    animate={lastStep ? { y: [15, 10, 4, -6, -10, -10] } : { y: 0 }}
                    transition={{ duration: animSec * 1.05, times: [0, 0.18, 0.34, 0.46, 0.72, 1], ease: 'easeInOut' }}
                  >
                    <g transform="translate(240 158)">
                      <ellipse cx="0" cy="0.5" rx="4" ry="1.3" fill="rgba(0,0,0,.35)" />
                      <line x1="0" y1="-6.8" x2="-2.8" y2="0" stroke="#e2e8f0" strokeWidth="1.7" strokeLinecap="round" />
                      <line x1="0" y1="-6.8" x2="2.8" y2="0" stroke="#cbd5e1" strokeWidth="1.7" strokeLinecap="round" />
                      <line x1="0" y1="-12.6" x2="0" y2="-6.8" stroke={bowlColor} strokeWidth="3.4" strokeLinecap="round" />
                      <line x1="0" y1="-11.4" x2="-3.6" y2="-8" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" />
                      <circle cx="0" cy="-14.8" r="2.2" fill="#f1d0ab" stroke="#0f172a" strokeWidth="0.6" />
                      <path d="M -2.2 -15.4 Q 0 -18.2 2.2 -15.4" fill="none" stroke={bowlColor} strokeWidth="1.5" strokeLinecap="round" />
                      <g transform="translate(0 -11.2)">
                        <motion.g
                          animate={lastStep ? { rotate: [25, -55, -150, -100, 35, 70, 25] } : { rotate: 20 }}
                          transition={{ duration: animSec * 1.05, times: [0, 0.28, 0.4, 0.5, 0.68, 0.86, 1], ease: 'easeInOut' }}
                        >
                          <line x1="0" y1="0" x2="3" y2="5.6" stroke="#e2e8f0" strokeWidth="1.6" strokeLinecap="round" />
                          <circle cx="3.2" cy="5.8" r="1" fill="#f1d0ab" />
                          <motion.circle
                            cx="3.4"
                            cy="6.1"
                            r="1.45"
                            fill="#ef4444"
                            stroke="#fecaca"
                            strokeWidth="0.5"
                            initial={{ opacity: 1 }}
                            animate={lastStep ? { opacity: [1, 1, 0, 0] } : { opacity: 1 }}
                            transition={{ duration: animSec * 1.05, times: [0, 0.4, 0.45, 1] }}
                          />
                        </motion.g>
                      </g>
                    </g>
                  </motion.g>

                  {/* Batters sprint between the creases for 1-3 runs (1 run swaps ends, 2 runs go there and back) */}
                  {lastStep && battersRunning && strikerRun && nonStrikerRun && (
                    <>
                      <motion.g
                        key={`run-striker-${lastStep.key}`}
                        initial={{ x: strikerRun.xs[0], y: strikerRun.ys[0] }}
                        animate={{ x: strikerRun.xs, y: strikerRun.ys }}
                        transition={{ duration: runDuration, times: runTimes(strikerRun.xs.length), ease: 'easeInOut' }}
                      >
                        <RunningFigure color={battColor} moving={playing} legMs={Math.max(0.1, (runDuration / runningRuns) * 0.55)} label={shortLabel(strikerName)} />
                      </motion.g>
                      <motion.g
                        key={`run-nonstriker-${lastStep.key}`}
                        initial={{ x: nonStrikerRun.xs[0], y: nonStrikerRun.ys[0] }}
                        animate={{ x: nonStrikerRun.xs, y: nonStrikerRun.ys }}
                        transition={{ duration: runDuration, times: runTimes(nonStrikerRun.xs.length), ease: 'easeInOut' }}
                      >
                        <RunningFigure color={battColor} moving={playing} legMs={Math.max(0.1, (runDuration / runningRuns) * 0.55)} label={shortLabel(nonStrikerName)} />
                      </motion.g>
                    </>
                  )}

                  {/* Bat swing arc and contact burst */}
                  {swing && lastStep && (
                    <>
                      <motion.path
                        key={`trail-${lastStep.key}`}
                        d={swingTrailPath}
                        fill="none"
                        stroke={swingTrailColor}
                        strokeWidth={isSixStep || isFourStep ? 2.6 : 1.8}
                        strokeLinecap="round"
                        pathLength={1}
                        strokeDasharray="1"
                        initial={{ strokeDashoffset: 1, opacity: 0 }}
                        animate={{ strokeDashoffset: [1, 0, 0], opacity: [0, 0.9, 0] }}
                        transition={{ duration: Math.max(0.22, animSec * 0.6), times: [0, 0.55, 1], delay: contactAt - animSec * 0.2, ease: 'easeOut' }}
                      />
                      <motion.circle
                        key={`impact-${lastStep.key}`}
                        cx={260}
                        cy={80}
                        fill="none"
                        stroke={swingTrailColor}
                        strokeWidth={1.5}
                        initial={{ r: 1.4, opacity: 0 }}
                        animate={{ r: [1.4, 6.5, 9.5], opacity: [0, 0.95, 0] }}
                        transition={{ duration: Math.max(0.22, animSec * 0.55), delay: contactAt, ease: 'easeOut' }}
                      />
                      {(isSixStep || isFourStep || runningRuns > 0) &&
                        [-0.9, -0.45, 0, 0.45, 0.9].map((dy, i) => (
                          <motion.circle
                            key={`spark-${lastStep.key}-${i}`}
                            cx={260}
                            cy={80}
                            r={1.25}
                            fill={swingTrailColor}
                            initial={{ cx: 260, cy: 80, opacity: 0 }}
                            animate={{ cx: 265 + (i % 2) * 6, cy: 80 + dy * 10, opacity: [0, 0.9, 0] }}
                            transition={{ duration: Math.max(0.18, animSec * 0.45), delay: contactAt, ease: 'easeOut' }}
                          />
                        ))}
                    </>
                  )}

                  {/* Ball flight */}
                  {lastStep && outcomeEvent && flight && (
                    <motion.circle
                      key={`ball-${lastStep.key}`}
                      initial={{ cx: flight.xs[0], cy: flight.ys[0], r: flight.rs[0], opacity: 0 }}
                      animate={{ cx: flight.xs, cy: flight.ys, r: flight.rs, opacity: flight.os }}
                      transition={{ duration: flightDuration, times: flight.times, delay: flightDelay, ease: 'easeOut' }}
                      fill="#ef4444"
                      stroke="#fecaca"
                      strokeWidth="0.8"
                    />
                  )}

                  {/* Boundary ripple */}
                  {lastStep && flight?.ripple && boundaryRuns > 0 && (
                    <motion.circle
                      key={`ripple-${lastStep.key}`}
                      cx={flight.ripple.x}
                      cy={flight.ripple.y}
                      initial={{ r: 3, opacity: 0.9 }}
                      animate={{ r: 24, opacity: 0 }}
                      transition={{ duration: Math.max(0.35, animSec * 0.9), delay: flightDelay + flightDuration * 0.78, ease: 'easeOut' }}
                      fill="none"
                      stroke={boundaryRuns === 6 ? '#fcd34d' : '#7dd3fc'}
                      strokeWidth="1.8"
                    />
                  )}

                  {/* Player labels */}
                  <g fontFamily="ui-sans-serif, system-ui, sans-serif" textAnchor="middle" pointerEvents="none">
                    {!battersRunning && !(wicketHold && incomingBatter === strikerId) && (
                      <>
                        <text x="253" y="58.5" fontSize="6" fontWeight="700" fill="#ffffff" stroke="#07110d" strokeWidth="2" paintOrder="stroke">
                          {shortLabel(strikerName)} *
                        </text>
                        <text x="253" y="64.5" fontSize="4.6" fontWeight="600" fill="#a7f3d0" stroke="#07110d" strokeWidth="1.8" paintOrder="stroke">
                          on strike
                        </text>
                      </>
                    )}
                    {nonStrikerId && !battersRunning && !(wicketHold && incomingBatter === nonStrikerId) && (
                      <text x="226" y="104.5" fontSize="5.6" fontWeight="600" fill="#e2e8f0" stroke="#07110d" strokeWidth="2" paintOrder="stroke">
                        {shortLabel(nonStrikerName)}
                      </text>
                    )}
                    <text x="240" y="169" fontSize="6" fontWeight="700" fill="#ffffff" stroke="#07110d" strokeWidth="2" paintOrder="stroke">
                      {shortLabel(bowlerName)}
                    </text>
                    <text x="240" y="175" fontSize="4.6" fontWeight="600" fill="#a7f3d0" stroke="#07110d" strokeWidth="1.8" paintOrder="stroke">
                      bowling
                    </text>
                  </g>
                </svg>

                {/* Outcome flash */}
                <AnimatePresence>
                  {highlight && lastStep && (
                    <motion.div
                      key={`flash-${lastStep.key}`}
                      initial={{ opacity: 0.35 }}
                      animate={{ opacity: 0 }}
                      transition={{ duration: animSec * 1.2 }}
                      className={`pointer-events-none absolute inset-0 ${
                        highlight.type === 'wicket'
                          ? 'bg-rose-500/25'
                          : highlight.type === 'four'
                            ? 'bg-sky-400/15'
                            : highlight.type === 'six'
                              ? 'bg-amber-400/20'
                              : 'bg-transparent'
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

                {/* Fall-of-wicket card: shows the outgoing batter, the new batter and the pair at the crease */}
                <AnimatePresence>
                  {wicketHold && prevEvent?.dismissedId && dismissedSt && (
                    <motion.div
                      key={`wkt-${prevEvent.over}-${prevEvent.ballInOver}-${prevEvent.dismissedId}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0, transition: { duration: 0.3, delay: 0.35 } }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      className="pointer-events-none absolute inset-x-2 bottom-2 z-[5] rounded-lg border border-rose-400/25 bg-ink-950/90 p-2.5 text-xs shadow-lg sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-11 sm:w-[240px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-300">
                          Wicket · {snapshot.wickets}/{maxWickets}
                        </p>
                        <p className="text-[10px] tabular-nums text-slate-500">
                          {prevEvent.over}.{prevEvent.ballInOver}
                        </p>
                      </div>
                      <div className="mt-1 flex items-baseline justify-between gap-2">
                        <p className="truncate font-semibold text-white">{playerName(prevEvent.dismissedId)}</p>
                        <p className="shrink-0 font-bold tabular-nums text-white">
                          {dismissedSt.runs} <span className="text-[10px] font-normal text-slate-400">({dismissedSt.balls}b)</span>
                        </p>
                      </div>
                      <p className="truncate text-[11px] text-slate-400">
                        {dismissedCard?.dismissal ?? ''} · {runsWord(dismissedSt.fours, 'four')} · {runsWord(dismissedSt.sixes, 'six')}
                      </p>
                      {incomingName ? (
                        <p className="mt-1.5 border-t border-white/10 pt-1.5 text-[11px] text-emerald-200">
                          <span className="text-slate-400">New batter: </span>
                          <span className="font-semibold">{incomingName}</span> <span className="text-slate-500">({playerRole(incomingBatter)})</span>
                        </p>
                      ) : (
                        <p className="mt-1.5 border-t border-white/10 pt-1.5 text-[11px] text-rose-200">All out.</p>
                      )}
                      <p className="mt-1 border-t border-white/10 pt-1 text-[10px] text-slate-400">
                        At crease: {shortLabel(strikerName)} {striker?.runs ?? 0} ({striker?.balls ?? 0}b)
                        {nonStrikerId ? ` · ${shortLabel(nonStrikerName)} ${nonStriker?.runs ?? 0} (${nonStriker?.balls ?? 0}b)` : ''}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Innings break overlay */}
                <AnimatePresence>
                  {inningBreak !== null && (
                    <motion.div
                      key={`break-${inningBreak}`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="absolute inset-0 z-10 flex items-center justify-center bg-ink-950/80 px-3"
                    >
                      <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        transition={{ type: 'spring', stiffness: 320, damping: 26 }}
                        className="w-full max-w-[380px] rounded-xl border border-white/10 bg-ink-900/95 px-4 py-3.5 text-center shadow-xl"
                      >
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">Innings break</p>
                        <p className="mt-1 text-xs font-medium text-slate-300">{inningsSeq[snapshot.seqIdx]?.label} complete</p>
                        <p className="mt-1.5 text-2xl font-bold leading-none tabular-nums text-white">
                          {battTeam?.shortName} {snapshot.runs}/{snapshot.wickets}
                          <span className="ml-2 text-xs font-normal text-slate-400">({oversFromBalls(snapshot.legalBalls)} ov)</span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{battTeam?.name}</p>
                        <p className="mt-2 text-xs leading-relaxed text-slate-200">{breakLine}</p>
                        <div className="mx-auto mt-2.5 h-1 w-40 overflow-hidden rounded-full bg-white/10">
                          <motion.div initial={{ width: 0 }} animate={{ width: '100%' }} transition={{ duration: BREAK_MS / 1000, ease: 'linear' }} className="h-full bg-emerald-400" />
                        </div>
                        <p className="mt-1.5 text-[10px] text-slate-500">
                          {nextSeq?.superOver ? `Super Over${result.superOver ? ` · Attempt ${result.superOver.attempt}` : ''} starts next` : `Innings ${snapshot.seqIdx + 2} starts next`}
                        </p>
                      </motion.div>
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
                  <p className="text-xs text-slate-400">{statusLabel}</p>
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
                    ) : atBoundary && nextSeq ? (
                      <>{breakLine}</>
                    ) : atBoundary ? (
                      chasing ? (
                        <>
                          <span className="font-semibold text-white">{battTeam?.name}</span> need <span className="font-semibold text-white">{need}</span> {need === 1 ? 'run' : 'runs'} from{' '}
                          <span className="font-semibold text-white">{ballsLeft}</span> {ballsLeft === 1 ? 'ball' : 'balls'} to win.
                        </>
                      ) : (
                        <>Innings break.</>
                      )
                    ) : chasing ? (
                      need <= 0 ? (
                        <span className="font-semibold text-emerald-300">{battTeam?.name} have won the chase.</span>
                      ) : (
                        <>
                          Need <span className="font-semibold text-white">{need}</span> {need === 1 ? 'run' : 'runs'} from <span className="font-semibold text-white">{ballsLeft}</span> {ballsLeft === 1 ? 'ball' : 'balls'} ·{' '}
                          {wicketsInHand} {wicketsInHand === 1 ? 'wicket' : 'wickets'} in hand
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

            {snapshot.seqIdx > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {inningsSeq.slice(0, snapshot.seqIdx + 1).map((s) => (
                  <button
                    key={s.seqIdx}
                    onClick={() => setScorecardSeq(s.seqIdx)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      scSeqIdx === s.seqIdx
                        ? 'border-pitch-400/50 bg-pitch-400/15 text-pitch-200'
                        : 'border-white/10 bg-ink-950/40 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {scTabLabel(s.seqIdx, s.superOver)}
                  </button>
                ))}
                <span className="ml-auto text-[11px] text-slate-500">{scLive ? 'Following live' : `${scMeta.label} · completed`}</span>
              </div>
            )}

            {/* Batting scorecard */}
            <section className={`${card} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-200">Batting scorecard</h2>
                <span className="text-xs text-slate-400">
                  {scBatTeam?.name} · {scRuns}/{scWickets} after {oversFromBalls(scBalls)} overs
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
                    {scBattingRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                          Waiting for the first ball.
                        </td>
                      </tr>
                    ) : (
                      scBattingRows.map(({ card: b, st }) => {
                        const atCrease = scLive && (b.playerId === strikerId || b.playerId === nonStrikerId);
                        const onStrike = scLive && b.playerId === strikerId && !st.out;
                        const sr = st.balls > 0 ? ((st.runs / st.balls) * 100).toFixed(1) : '—';
                        return (
                          <tr key={b.playerId} className={`border-t border-white/[0.05] ${onStrike ? 'bg-emerald-400/[0.04]' : ''}`}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-white">
                                {isInForm(b.playerId) && <span className="mr-1 text-gold-300">★</span>}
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
                        {scRuns}/{scWickets} <span className="text-xs font-normal text-slate-400">({oversFromBalls(scBalls)} ov)</span>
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
                  {scBowlTeam?.name} · max {maxPerBowler} overs per bowler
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
                    {scBowlingRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                          No deliveries bowled yet.
                        </td>
                      </tr>
                    ) : (
                      scBowlingRows.map(({ card: b, st }) => {
                        const isBowling = scLive && b.playerId === snapshot.bowlerId && !finished;
                        return (
                          <tr key={b.playerId} className={`border-t border-white/[0.05] ${isBowling ? 'bg-emerald-400/[0.04]' : ''}`}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-white">
                                {isInForm(b.playerId) && <span className="mr-1 text-gold-300">★</span>}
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
                                {isInForm(b.id) && <span className="mr-0.5 text-gold-300">★</span>}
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
                    <p className="truncate text-sm font-semibold text-white">
                      {isInForm(snapshot.bowlerId) && <span className="mr-0.5 text-gold-300">★</span>}
                      {bowlerName}
                    </p>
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
                  ...leadershipRows,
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
                    {potmPerformance && <p className="mt-0.5 text-[11px] font-medium leading-snug text-pitch-200">{potmPerformance}</p>}
                  </div>
                </div>
              )}
              <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">Speed only changes how fast the balls appear. The result stays the same.</p>
            </section>

            {nextFixture && (
              <button onClick={() => void handleNextMatch()} disabled={nextPending} className={`${smallBtn} w-full justify-center border-pitch-400/35 bg-pitch-400/10 text-pitch-200 hover:bg-pitch-400/20`}>
                <SkipForward size={13} /> {nextPending ? 'Starting next match…' : nextCanStart ? `Start next match: ${nextShort}` : `Next match: ${nextShort}`}
              </button>
            )}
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
                <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-white/[0.08] px-3.5 py-2.5 text-xs text-slate-300">
                  <Trophy size={14} className="text-amber-300" />
                  <span className="text-slate-400">Player of the Match</span>
                  <span className="font-semibold text-white">{potm.name}</span>
                  <span className="text-slate-500">({potm.primaryRole === 'AR' ? 'All-rounder' : ROLE_CATEGORY[potm.primaryRole]})</span>
                  {potmPerformance && (
                    <>
                      <span className="text-slate-600">·</span>
                      <span className="font-medium text-pitch-200">{potmPerformance}</span>
                    </>
                  )}
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2">
                {nextFixture && (
                  <button onClick={() => void handleNextMatch()} disabled={nextPending} className={nextReady || nextCanStart ? primaryBtn : neutralBtn}>
                    <SkipForward size={15} /> {nextPending ? 'Starting next match…' : nextReady ? `Next match: ${nextShort}` : nextCanStart ? `Start next match: ${nextShort}` : `Next match: ${nextShort}`}
                  </button>
                )}
                <button onClick={() => restart(true)} className={nextFixture ? neutralBtn : primaryBtn}>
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
      execute={room.execute}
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
