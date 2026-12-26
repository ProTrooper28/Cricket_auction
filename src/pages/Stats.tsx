import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Activity,
  ArrowLeft,
  ArrowUpDown,
  Award,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Crown,
  Flame,
  Layers,
  ListChecks,
  Search,
  Shield,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { AppHeader, ConnectionPill, PageContainer } from '../components/AppHeader';
import { TeamBadge, TeamColourDot } from '../components/TeamBadge';
import { ErrorPanel, FullPageLoader, RoleBadge, Spinner, Toggle } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import { useAppStore } from '../store/appStore';
import { rememberRoom } from '../lib/resume';
import { computeStandings, aggregatePlayerStats, aggregateTeamStats } from '../../shared/tournament';
import { money, formatNRR, oversFromBalls, PITCH_META, roleLabel } from '../../shared/format';
import { ROLE_CATEGORY } from '../../shared/types';
import type { Role, RoomState, TeamAggregate, PlayerAggregate, MatchResult } from '../../shared/types';

type Tab = 'overview' | 'players' | 'teams';
type SortKey = 'name' | 'teamName' | 'matches' | 'innings' | 'runs' | 'ballsFaced' | 'average' | 'strikeRate' | 'highestScore' | 'fours' | 'sixes' | 'wickets' | 'ballsBowled' | 'runsConceded' | 'bowlingAverage' | 'economy' | 'best';

function ChartTip({ active, payload, label, suffix = '' }: { active?: boolean; payload?: { value?: number; color?: string; payload?: { name?: string } }[]; label?: string; suffix?: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-xl border border-white/10 bg-ink-950/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      <p className="font-bold text-white">{p.payload?.name ?? label}</p>
      <p className="mono mt-0.5 font-bold text-gold-200">
        {p.value} {suffix}
      </p>
    </div>
  );
}

function HBarChart({ data, color, suffix }: { data: { name: string; value: number }[]; color: string; suffix: string }) {
  return (
    <div style={{ height: Math.max(180, data.length * 34 + 20) }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 26, left: 4, bottom: 4 }} barCategoryGap={8}>
          <CartesianGrid stroke="rgba(255,255,255,.06)" horizontal={false} />
          <XAxis type="number" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
          <YAxis type="category" dataKey="name" width={124} tick={{ fill: '#cbd5e1', fontSize: 10, fontWeight: 600 }} axisLine={false} tickLine={false} />
          <Tooltip content={<ChartTip suffix={suffix} />} cursor={{ fill: 'rgba(255,255,255,.04)' }} />
          <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={18} animationDuration={700}>
            {data.map((_, i) => (
              <Cell key={i} fill={color} fillOpacity={1 - i * 0.07} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function SortTh({
  label,
  k,
  title,
  sortKey,
  sortDir,
  onSort,
  className = '',
}: {
  label: string;
  k: SortKey;
  title?: string;
  sortKey: SortKey;
  sortDir: 'asc' | 'desc';
  onSort: (k: SortKey) => void;
  className?: string;
}) {
  const active = sortKey === k;
  return (
    <th className={`whitespace-nowrap px-2.5 py-3 font-bold ${className}`} title={title}>
      <button type="button" onClick={() => onSort(k)} className={`inline-flex items-center gap-1 transition hover:text-white ${active ? 'text-pitch-300' : 'text-slate-500'}`}>
        {label}
        {active ? sortDir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} /> : <ArrowUpDown size={10} className="opacity-40" />}
      </button>
    </th>
  );
}

function EmptyStats({ state, title, text }: { state: RoomState; title: string; text: string }) {
  return (
    <div className="panel relative overflow-hidden p-7 text-center sm:p-12">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-pitch-400/60 to-transparent" />
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-pitch-300">
        <BarChart3 size={28} />
      </div>
      <h2 className="display mt-4 text-4xl text-white sm:text-5xl">{title}</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-400">{text}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {state.status === 'auction_complete' ? (
          <Link to={`/results/${state.code}`} className="btn btn-gold">
            <Trophy size={16} /> Choose pitch & start the season
          </Link>
        ) : (
          <Link to={`/tournament/${state.code}`} className="btn btn-gold">
            <Trophy size={16} /> Open the tournament
          </Link>
        )}
        <Link to={`/results/${state.code}`} className="btn btn-ghost">
          <ListChecks size={16} /> Auction results
        </Link>
      </div>
    </div>
  );
}

export default function Stats() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, error, errorCode, connection, refresh } = useRoom(code);
  const user = useAppStore((s) => s.user);
  const [tab, setTab] = useState<Tab>('overview');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [playedOnly, setPlayedOnly] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('runs');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const upper = code.toUpperCase();
  const t = state?.tournament ?? null;

  useEffect(() => {
    if (!state) return;
    rememberRoom(state.code);
    if (state.status === 'lobby') navigate(`/lobby/${state.code}`, { replace: true });
    else if (state.status === 'auction') navigate(`/auction/${state.code}`, { replace: true });
  }, [state, navigate]);

  const standings = useMemo(() => (state && t ? computeStandings(state.franchises, t.fixtures) : []), [state, t]);
  const playerStats = useMemo<PlayerAggregate[]>(() => {
    if (!state || !t) return [];
    const squadsByTeam: Record<string, string[]> = {};
    for (const f of state.franchises) squadsByTeam[f.id] = (state.squads[f.id] ?? []).map((p) => p.playerId);
    return aggregatePlayerStats(t.fixtures, state.franchises, state.roster, squadsByTeam);
  }, [state, t]);
  const teamStats = useMemo<TeamAggregate[]>(() => (state && t ? aggregateTeamStats(standings, state.franchises, t.fixtures) : []), [state, t, standings]);

  const playedMatches = useMemo(() => (t ? t.fixtures.filter((f) => f.status === 'completed' && f.result).length : 0), [t]);

  const filteredPlayers = useMemo(() => {
    if (!state) return [];
    const q = search.trim().toLowerCase();
    const arr = playerStats.filter((p) => {
      if (playedOnly && p.matches === 0) return false;
      if (teamFilter !== 'ALL' && p.teamId !== teamFilter) return false;
      if (roleFilter !== 'ALL') {
        const role = state.roster.find((r) => r.id === p.playerId)?.primaryRole;
        if (role !== roleFilter) return false;
      }
      if (q && !`${p.name} ${p.teamName}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'teamName':
          cmp = a.teamName.localeCompare(b.teamName);
          break;
        case 'best':
          cmp = a.bestWickets - b.bestWickets || b.bestRuns - a.bestRuns;
          break;
        case 'average': {
          const da = a.innings - a.notOuts;
          const db = b.innings - b.notOuts;
          cmp = (da > 0 ? a.average : -1) - (db > 0 ? b.average : -1);
          break;
        }
        default:
          cmp = (a[sortKey as keyof PlayerAggregate] as number) - (b[sortKey as keyof PlayerAggregate] as number);
      }
      if (cmp === 0) cmp = a.name.localeCompare(b.name);
      return cmp * dir;
    });
    return arr;
  }, [playerStats, search, roleFilter, teamFilter, playedOnly, sortKey, sortDir, state]);

  if (!state) {
    if (loading) {
      return (
        <div className="min-h-screen">
          <AppHeader backTo="/" backLabel="Home" showRoom={false} />
          <FullPageLoader title="Crunching the season numbers…" sub={`Room ${upper}`} />
        </div>
      );
    }
    return (
      <div className="min-h-screen">
        <AppHeader backTo="/" backLabel="Home" showRoom={false} />
        <ErrorPanel
          title={errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND' ? 'These statistics are private' : 'Could not load statistics'}
          message={
            errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND'
              ? `Your session is not a franchise in room ${upper}. Open this page in the tab that joined the room.`
              : error ?? 'The statistics could not be loaded. Check your connection and try again.'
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

  const backTarget = t ? `/tournament/${state.code}` : `/results/${state.code}`;
  const franchiseById = new Map(state.franchises.map((f) => [f.id, f] as const));
  const playerById = new Map(state.roster.map((p) => [p.id, p] as const));

  const setSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(k);
      setSortDir(k === 'name' || k === 'teamName' || k === 'best' ? 'asc' : 'desc');
    }
  };

  const totalRuns = playerStats.reduce((s, p) => s + p.runs, 0);
  const totalWickets = playerStats.reduce((s, p) => s + p.wickets, 0);
  const totalSixes = playerStats.reduce((s, p) => s + p.sixes, 0);
  const totalFours = playerStats.reduce((s, p) => s + p.fours, 0);
  const playedPlayers = playerStats.filter((p) => p.matches > 0);
  const topRuns = [...playedPlayers].filter((p) => p.runs > 0).sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate || a.name.localeCompare(b.name));
  const topWickets = [...playedPlayers].filter((p) => p.wickets > 0).sort((a, b) => b.wickets - a.wickets || a.economy - b.economy || a.name.localeCompare(b.name));
  const minBallsFaced = state.settings.format === '5v5' ? 15 : 40;
  let srPool = playedPlayers.filter((p) => p.ballsFaced >= minBallsFaced && p.runs >= 15);
  if (srPool.length === 0) srPool = playedPlayers.filter((p) => p.ballsFaced > 0 && p.runs > 0);
  const bestSR = [...srPool].sort((a, b) => b.strikeRate - a.strikeRate || b.runs - a.runs);
  const minBallsBowled = state.settings.format === '5v5' ? 12 : 48;
  let econPool = playedPlayers.filter((p) => p.ballsBowled >= minBallsBowled);
  if (econPool.length === 0) econPool = playedPlayers.filter((p) => p.ballsBowled > 0);
  const bestEcon = [...econPool].sort((a, b) => a.economy - b.economy || b.wickets - a.wickets);
  const mostSixes = [...playedPlayers].filter((p) => p.sixes > 0).sort((a, b) => b.sixes - a.sixes || b.runs - a.runs);
  const pitchMeta = t ? PITCH_META[t.pitch] ?? PITCH_META.balanced : PITCH_META.balanced;
  const leagueFixturesCount = t ? t.fixtures.filter((f) => f.stage === 'league').length : 0;
  const highestTeamTotal = teamStats.reduce((m, x) => Math.max(m, x.highestTotal), 0);
  const champion = t?.championId ? franchiseById.get(t.championId) : undefined;

  const runsChart = topRuns.slice(0, 8).map((p) => ({ name: p.name, value: p.runs }));
  const wicketsChart = topWickets.slice(0, 8).map((p) => ({ name: p.name, value: p.wickets }));

  const maxRuns = topRuns[0]?.runs ?? 1;
  const maxWickets = topWickets[0]?.wickets ?? 1;

  const teamPointsChart = [...teamStats]
    .sort((a, b) => b.points - a.points || b.nrr - a.nrr)
    .map((x) => ({ name: x.shortName, value: x.points, color: x.color }));

  const playerHref = (p: PlayerAggregate) => `/stats/${state.code}`;

  return (
    <div className="min-h-screen">
      <AppHeader backTo={backTarget} backLabel={t ? 'Tournament' : 'Results'} />
      <PageContainer>
        {/* Header */}
        <div className="mb-5 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Statistics & analytics</span>
              <ConnectionPill status={connection} />
              <span className="chip chip-slate font-mono tracking-[0.16em]">ROOM {state.code}</span>
              {t && (
                <span className="chip chip-blue">
                  <Layers size={11} /> {pitchMeta.label}
                </span>
              )}
              {t && (
                <span className="chip chip-gold">
                  <Activity size={11} /> {playedMatches} match{playedMatches === 1 ? '' : 'es'} played
                </span>
              )}
            </div>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl xl:text-7xl">
              THE <span className="text-green-grad">NUMBERS</span> BEHIND THE SEASON
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              Every run, wicket, boundary and over from the simulated season. Player and team statistics are calculated on the server from stored scorecards; Super Overs are excluded, as in official cricket records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to={backTarget} className="btn btn-gold">
              <Trophy size={16} /> {t ? 'Tournament hub' : 'Auction results'}
            </Link>
            <Link to={`/results/${state.code}`} className="btn btn-ghost">
              <ListChecks size={16} /> Squads
            </Link>
          </div>
        </div>

        {!t || playedMatches === 0 ? (
          <EmptyStats
            state={state}
            title={!t ? 'NO SEASON DATA YET' : 'NO MATCHES PLAYED YET'}
            text={
              !t
                ? 'The tournament has not started. Choose the pitch and simulate the first match — then every player and franchise statistic will appear here automatically.'
                : 'Statistics appear as soon as the first match is simulated. Open the tournament hub to follow the fixtures, points table and playoff bracket.'
            }
          />
        ) : (
          <>
            {/* Summary cards */}
            <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { icon: <Activity size={17} />, label: 'Matches simulated', value: `${playedMatches}`, sub: `${leagueFixturesCount} league matches in the season`, tone: 'text-pitch-300 border-pitch-400/20 bg-pitch-400/[0.05]' },
                { icon: <TrendingUp size={17} />, label: 'Runs scored', value: totalRuns.toLocaleString('en-IN'), sub: `${totalFours} fours and ${totalSixes} sixes`, tone: 'text-sky-300 border-sky-400/20 bg-sky-400/[0.05]' },
                { icon: <Target size={17} />, label: 'Wickets taken', value: `${totalWickets}`, sub: 'Bowled, caught, lbw, stumped, hit wicket', tone: 'text-rose-300 border-rose-400/20 bg-rose-400/[0.05]' },
                { icon: <Trophy size={17} />, label: 'Highest team total', value: highestTeamTotal > 0 ? `${highestTeamTotal}` : '—', sub: champion ? `Champion: ${champion.name}` : highestTeamTotal > 0 ? 'Best innings total so far' : 'No innings completed yet', tone: 'text-gold-300 border-gold-400/20 bg-gold-400/[0.05]' },
              ].map((s) => (
                <div key={s.label} className={`rounded-2xl border p-4 ${s.tone}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">{s.label}</span>
                    <span className="opacity-80">{s.icon}</span>
                  </div>
                  <p className="mono mt-2 truncate text-2xl font-bold text-white">{s.value}</p>
                  <p className="mt-1 truncate text-[11px] text-slate-400">{s.sub}</p>
                </div>
              ))}
            </div>

            {/* Tabs */}
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-2xl border border-white/10 bg-ink-950/60 p-1">
                {(
                  [
                    ['overview', 'Overview', <BarChart3 key="i" size={15} />],
                    ['players', 'Player statistics', <Users key="i" size={15} />],
                    ['teams', 'Team statistics', <Shield key="i" size={15} />],
                  ] as [Tab, string, React.ReactNode][]
                ).map(([key, label, icon]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition sm:px-4 sm:text-sm ${tab === key ? 'bg-pitch-400/15 text-pitch-100 shadow-[inset_0_0_0_1px_rgba(92,242,60,.25)]' : 'text-slate-400 hover:text-white'}`}
                  >
                    {icon} {label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500">Real cricketers · gameplay ratings · simulated results</span>
            </div>

            {/* OVERVIEW */}
            {tab === 'overview' && (
              <div className="space-y-5">
                <div className="grid gap-4 xl:grid-cols-2">
                  <section className="panel p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="flex items-center gap-2 text-base font-bold text-white">
                          <Flame size={17} className="text-orange-300" /> Top run scorers
                        </h2>
                        <p className="mt-1 text-xs text-slate-400">Most runs in the season · top 8 shown</p>
                      </div>
                      <span className="chip chip-gold !px-2 !py-1 !text-[9px]">Orange Cap race</span>
                    </div>
                    {runsChart.length === 0 ? (
                      <p className="mt-5 rounded-xl border border-dashed border-white/10 px-3 py-10 text-center text-xs text-slate-500">No runs scored yet.</p>
                    ) : (
                      <div className="mt-3">
                        <HBarChart data={runsChart} color="#38bdf8" suffix="runs" />
                      </div>
                    )}
                  </section>
                  <section className="panel p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="flex items-center gap-2 text-base font-bold text-white">
                          <Target size={17} className="text-rose-300" /> Top wicket takers
                        </h2>
                        <p className="mt-1 text-xs text-slate-400">Most wickets in the season · top 8 shown</p>
                      </div>
                      <span className="chip chip-slate !px-2 !py-1 !text-[9px]">Purple Cap race</span>
                    </div>
                    {wicketsChart.length === 0 ? (
                      <p className="mt-5 rounded-xl border border-dashed border-white/10 px-3 py-10 text-center text-xs text-slate-500">No wickets taken yet.</p>
                    ) : (
                      <div className="mt-3">
                        <HBarChart data={wicketsChart} color="#fb7185" suffix="wickets" />
                      </div>
                    )}
                  </section>
                </div>

                {/* Leaderboards */}
                <div className="grid gap-4 lg:grid-cols-2">
                  <section className="panel overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5">
                      <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                        <Award size={16} className="text-gold-300" /> Orange Cap leaderboard
                      </h2>
                      <span className="chip chip-gold !px-2 !py-0.5 !text-[9px]">Most runs</span>
                    </div>
                    <div className="divide-y divide-white/[0.04]">
                      {topRuns.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-slate-500">No batters on the board yet.</p>
                      ) : (
                        topRuns.slice(0, 6).map((p, i) => {
                          const team = franchiseById.get(p.teamId);
                          return (
                            <div key={p.playerId} className="flex items-center gap-3 px-4 py-2.5">
                              <span className={`mono flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${i === 0 ? 'border border-gold-400/50 bg-gold-400/15 text-gold-200' : 'border border-white/10 bg-white/[0.04] text-slate-400'}`}>{i + 1}</span>
                              {team && <TeamColourDot color={team.color} />}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold text-white">{p.name}</p>
                                <p className="truncate text-[10px] text-slate-500">{p.teamName} · {p.innings} innings</p>
                              </div>
                              <div className="min-w-[92px] shrink-0">
                                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                                  <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300" style={{ width: `${Math.max(4, (p.runs / maxRuns) * 100)}%` }} />
                                </div>
                                <p className="mt-0.5 text-right text-[9px] text-slate-500">SR {p.strikeRate.toFixed(1)} · HS {p.highestScore}{p.highestNotOut ? '*' : ''}</p>
                              </div>
                              <p className="mono w-14 shrink-0 text-right text-base font-bold text-sky-300">{p.runs}</p>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>

                  <section className="panel overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5">
                      <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                        <Award size={16} className="text-rose-300" /> Purple Cap leaderboard
                      </h2>
                      <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">Most wickets</span>
                    </div>
                    <div className="divide-y divide-white/[0.04]">
                      {topWickets.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-slate-500">No wickets on the board yet.</p>
                      ) : (
                        topWickets.slice(0, 6).map((p, i) => {
                          const team = franchiseById.get(p.teamId);
                          return (
                            <div key={p.playerId} className="flex items-center gap-3 px-4 py-2.5">
                              <span className={`mono flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${i === 0 ? 'border border-rose-400/50 bg-rose-400/15 text-rose-200' : 'border border-white/10 bg-white/[0.04] text-slate-400'}`}>{i + 1}</span>
                              {team && <TeamColourDot color={team.color} />}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold text-white">{p.name}</p>
                                <p className="truncate text-[10px] text-slate-500">{p.teamName} · {oversFromBalls(p.ballsBowled)} overs</p>
                              </div>
                              <div className="min-w-[92px] shrink-0">
                                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                                  <div className="h-full rounded-full bg-gradient-to-r from-rose-400 to-pink-300" style={{ width: `${Math.max(4, (p.wickets / maxWickets) * 100)}%` }} />
                                </div>
                                <p className="mt-0.5 text-right text-[9px] text-slate-500">Econ {p.economy.toFixed(2)} · Best {p.bestWickets > 0 ? `${p.bestWickets}/${p.bestRuns}` : '—'}</p>
                              </div>
                              <p className="mono w-10 shrink-0 text-right text-base font-bold text-rose-300">{p.wickets}</p>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>
                </div>

                {/* Mini leaderboards */}
                <div className="grid gap-4 md:grid-cols-3">
                  {[
                    {
                      title: 'Best strike rate',
                      sub: `Minimum ${minBallsFaced} balls faced and 15 runs (relaxed if nobody qualifies)`,
                      icon: <Zap size={16} className="text-gold-300" />,
                      list: bestSR.slice(0, 3),
                      value: (p: PlayerAggregate) => `${p.strikeRate.toFixed(2)}`,
                      label: 'SR',
                    },
                    {
                      title: 'Best economy',
                      sub: `Minimum ${minBallsBowled} balls bowled (relaxed if nobody qualifies)`,
                      icon: <Shield size={16} className="text-pitch-300" />,
                      list: bestEcon.slice(0, 3),
                      value: (p: PlayerAggregate) => `${p.economy.toFixed(2)}`,
                      label: 'ECON',
                    },
                    {
                      title: 'Most sixes',
                      sub: 'Biggest hitters of the season',
                      icon: <Flame size={16} className="text-orange-300" />,
                      list: mostSixes.slice(0, 3),
                      value: (p: PlayerAggregate) => `${p.sixes}`,
                      label: '6s',
                    },
                  ].map((lb) => (
                    <section key={lb.title} className="panel p-4 sm:p-5">
                      <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                        {lb.icon} {lb.title}
                      </h2>
                      <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{lb.sub}</p>
                      <div className="mt-3 space-y-1.5">
                        {lb.list.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-slate-500">Not enough qualifying deliveries yet.</p>
                        ) : (
                          lb.list.map((p, i) => {
                            const team = franchiseById.get(p.teamId);
                            return (
                              <div key={p.playerId} className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.025] px-2.5 py-2">
                                <span className="mono flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[9px] font-bold text-slate-400">{i + 1}</span>
                                {team && <TeamColourDot color={team.color} />}
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-bold text-white">{p.name}</p>
                                  <p className="truncate text-[9px] text-slate-500">{p.teamName}</p>
                                </div>
                                <div className="shrink-0 text-right">
                                  <p className="mono text-sm font-bold text-gold-200">{lb.value(p)}</p>
                                  <p className="text-[8px] font-bold uppercase tracking-wider text-slate-500">{lb.label}</p>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </section>
                  ))}
                </div>

                {/* Quick team snapshot */}
                <section className="panel overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Layers size={16} className="text-pitch-400" /> Team snapshot
                    </h2>
                    <button type="button" onClick={() => setTab('teams')} className="text-xs font-semibold text-pitch-300 hover:text-pitch-200">
                      Full team statistics →
                    </button>
                  </div>
                  <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
                    {teamStats.map((ts) => {
                      const f = franchiseById.get(ts.teamId);
                      const mine = f?.userId === user?.id;
                      return (
                        <div key={ts.teamId} className={`relative overflow-hidden rounded-2xl border p-3.5 ${mine ? 'border-pitch-400/40 bg-pitch-400/[0.05]' : 'border-white/[0.07] bg-white/[0.025]'}`}>
                          <div className="flex items-center gap-2.5">
                            {f && <TeamBadge shortName={f.shortName} color={f.color} size={34} />}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-extrabold text-white">{ts.name}</p>
                              <p className="text-[9px] text-slate-500">Position #{ts.position} · {ts.points} pts</p>
                            </div>
                            <span className="mono rounded-lg border border-white/10 bg-ink-950/50 px-2 py-1 text-xs font-bold text-gold-200">{formatNRR(ts.nrr)}</span>
                          </div>
                          <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center text-[10px]">
                            <div className="rounded-lg bg-ink-950/40 px-1 py-1.5">
                              <p className="font-bold text-pitch-300">{ts.wins}W</p>
                              <p className="text-slate-500">{ts.losses}L · {ts.ties}T</p>
                            </div>
                            <div className="rounded-lg bg-ink-950/40 px-1 py-1.5">
                              <p className="mono font-bold text-white">{ts.highestTotal || '—'}</p>
                              <p className="text-slate-500">highest</p>
                            </div>
                            <div className="rounded-lg bg-ink-950/40 px-1 py-1.5">
                              <p className="mono font-bold text-white">{ts.lowestTotal || '—'}</p>
                              <p className="text-slate-500">lowest</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* PLAYERS */}
            {tab === 'players' && (
              <div className="space-y-4">
                <div className="panel p-3.5 sm:p-4">
                  <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
                    <div className="relative min-w-0 flex-1">
                      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input className="field pl-9" placeholder="Search players or franchises…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search player statistics" />
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:flex xl:flex-wrap xl:items-center">
                      <select className="field !py-2 text-xs" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} aria-label="Filter by franchise">
                        <option value="ALL">All franchises</option>
                        {state.franchises.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                      <select className="field !py-2 text-xs" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as 'ALL' | Role)} aria-label="Filter by role">
                        <option value="ALL">All roles</option>
                        {(['BAT', 'BOWL', 'AR', 'WK'] as Role[]).map((r) => (
                          <option key={r} value={r}>
                            {roleLabel(r)}s
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-ink-950/60 px-3 py-1.5">
                        <Toggle checked={playedOnly} onChange={setPlayedOnly} label="Played only" />
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] text-slate-500">
                    Showing <span className="font-bold text-slate-300">{filteredPlayers.length}</span> of {playerStats.length} players. Tap a column heading to sort. Swipe sideways on a small screen to see every statistic.
                  </p>
                </div>

                <div className="panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1480px] text-left text-xs">
                      <thead className="bg-ink-950/50">
                        <tr className="text-[9px] uppercase tracking-[0.12em]">
                          <SortTh label="Player" k="name" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="sticky left-0 z-10 bg-ink-950/95 pl-4 sm:pl-5" />
                          <SortTh label="Team" k="teamName" sortKey={sortKey} sortDir={sortDir} onSort={setSort} />
                          <SortTh label="M" k="matches" title="Matches" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Inn" k="innings" title="Innings batted" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Runs" k="runs" title="Runs scored" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Balls" k="ballsFaced" title="Balls faced" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Avg" k="average" title="Batting average (runs per dismissal)" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="SR" k="strikeRate" title="Batting strike rate" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="HS" k="highestScore" title="Highest score (* = not out)" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="4s" k="fours" title="Fours" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="6s" k="sixes" title="Sixes" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Wkts" k="wickets" title="Wickets taken (run outs excluded)" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Overs" k="ballsBowled" title="Overs bowled" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Runs conceded" k="runsConceded" title="Runs conceded in bowling" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Bowl avg" k="bowlingAverage" title="Bowling average (runs per wicket)" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Econ" k="economy" title="Bowling economy (runs per over)" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="text-right" />
                          <SortTh label="Best" k="best" title="Best bowling figures in an innings (wickets/runs)" sortKey={sortKey} sortDir={sortDir} onSort={setSort} className="pr-4 text-right sm:pr-5" />
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPlayers.length === 0 ? (
                          <tr>
                            <td colSpan={17} className="px-4 py-10 text-center text-xs text-slate-500">
                              No players match these filters. Try clearing the search or turning off “Played only”.
                            </td>
                          </tr>
                        ) : (
                          filteredPlayers.map((p, idx) => {
                            const player = playerById.get(p.playerId);
                            const f = franchiseById.get(p.teamId);
                            const mine = f?.userId === user?.id;
                            const dismissals = p.innings - p.notOuts;
                            const avg = dismissals > 0 ? p.average.toFixed(2) : '—';
                            const sr = p.ballsFaced > 0 ? p.strikeRate.toFixed(1) : '—';
                            const bAvg = p.wickets > 0 ? p.bowlingAverage.toFixed(2) : '—';
                            const econ = p.ballsBowled > 0 ? p.economy.toFixed(2) : '—';
                            const overs = p.ballsBowled > 0 ? oversFromBalls(p.ballsBowled) : '—';
                            return (
                              <tr key={p.playerId} className={`border-t border-white/[0.05] transition-colors hover:bg-white/[0.03] ${mine ? 'bg-pitch-400/[0.03]' : ''}`} title={`${p.name} · ${ROLE_CATEGORY[player?.primaryRole ?? 'BAT']}`}>
                                <td className="sticky left-0 z-10 bg-ink-950/90 py-2.5 pl-4 pr-2 sm:pl-5">
                                  <div className="flex items-center gap-2">
                                    <span className="mono w-5 shrink-0 text-right text-[10px] text-slate-600">{idx + 1}</span>
                                    <div className="min-w-0">
                                      <p className="flex items-center gap-1.5 truncate text-xs font-bold text-white">
                                        {p.name}
                                        {player && <RoleBadge role={player.primaryRole} className="!px-1.5 !py-0 !text-[8px]" />}
                                      </p>
                                      <p className="text-[9px] text-slate-500">{player?.country ?? ''} {player ? `· ${player.overall} OVR` : ''}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-2.5">
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                                    {f && <TeamColourDot color={f.color} />} {f?.shortName ?? p.teamName}
                                  </span>
                                </td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-300">{p.matches}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-300">{p.innings}</td>
                                <td className="mono px-2.5 py-2.5 text-right font-bold text-sky-300">{p.runs}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-300">{p.ballsFaced}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-200">{avg}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-200">{sr}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-200">{p.innings > 0 ? `${p.highestScore}${p.highestNotOut ? '*' : ''}` : '—'}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-300">{p.fours}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-300">{p.sixes}</td>
                                <td className="mono px-2.5 py-2.5 text-right font-bold text-rose-300">{p.wickets}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-300">{overs}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-300">{p.runsConceded}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-200">{bAvg}</td>
                                <td className="mono px-2.5 py-2.5 text-right text-slate-200">{econ}</td>
                                <td className="mono px-2.5 py-2.5 pr-4 text-right font-semibold text-gold-200 sm:pr-5">
                                  {p.bestWickets > 0 ? `${p.bestWickets}/${p.bestRuns}` : '—'}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-white/[0.06] px-4 py-3 text-[10px] leading-relaxed text-slate-500 sm:px-5">
                    M = matches in the squad · Inn = innings batted · Avg = runs per dismissal (— if never dismissed) · SR = runs per 100 balls · HS = highest score (* not out) · Best = best bowling figures in an innings. Super Overs and run outs are excluded from bowling wickets. Matches count every player in the squad, even if they did not bat or bowl.
                  </p>
                </div>
              </div>
            )}

            {/* TEAMS */}
            {tab === 'teams' && (
              <div className="space-y-4">
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                  <section className="panel p-4 sm:p-5">
                    <h2 className="flex items-center gap-2 text-base font-bold text-white">
                      <Trophy size={17} className="text-gold-300" /> Points comparison
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">League points won by each franchise. Win = 2 · Tie / no result = 1.</p>
                    <div style={{ height: Math.max(200, teamPointsChart.length * 34 + 30) }} className="mt-3 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={teamPointsChart} layout="vertical" margin={{ top: 4, right: 28, left: 4, bottom: 4 }} barCategoryGap={8}>
                          <CartesianGrid stroke="rgba(255,255,255,.06)" horizontal={false} />
                          <XAxis type="number" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                          <YAxis type="category" dataKey="name" width={64} tick={{ fill: '#cbd5e1', fontSize: 11, fontWeight: 700 }} axisLine={false} tickLine={false} />
                          <Tooltip content={<ChartTip suffix="points" />} cursor={{ fill: 'rgba(255,255,255,.04)' }} />
                          <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={20} animationDuration={700}>
                            {teamPointsChart.map((d) => (
                              <Cell key={d.name} fill={franchiseById.get(teamStats.find((x) => x.shortName === d.name)?.teamId ?? '')?.color ? '#ffc94a' : '#ffc94a'} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="mt-2 text-[10px] text-slate-500">Playoff results do not change league points. Positions are decided by points, then net run rate, then wins, then runs scored.</p>
                  </section>

                  <section className="panel p-4 sm:p-5">
                    <h2 className="flex items-center gap-2 text-base font-bold text-white">
                      <Star size={17} className="text-gold-300" /> Franchise scorecards
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">Position, results, scoring extremes and biggest win for every team.</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {teamStats.map((ts) => {
                        const f = franchiseById.get(ts.teamId);
                        const mine = f?.userId === user?.id;
                        return (
                          <div key={ts.teamId} className={`relative overflow-hidden rounded-2xl border p-3.5 ${mine ? 'border-pitch-400/40 bg-pitch-400/[0.05]' : 'border-white/[0.07] bg-white/[0.025]'}`}>
                            <div className="flex items-start gap-2.5">
                              {f && <TeamBadge shortName={f.shortName} color={f.color} size={36} />}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-extrabold text-white">{ts.name}</p>
                                <p className="text-[10px] text-slate-500">
                                  Position #{ts.position} {ts.position === 1 ? '· table toppers' : ''} {mine ? '· YOUR TEAM' : ''}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="mono text-2xl font-bold leading-none text-gold-200">{ts.points}</p>
                                <p className="text-[9px] uppercase tracking-wider text-slate-500">points</p>
                              </div>
                            </div>
                            <div className="mt-3 grid grid-cols-4 gap-1.5 text-center">
                              {[
                                ['Played', String(ts.played)],
                                ['Won', String(ts.wins)],
                                ['Lost', String(ts.losses)],
                                ['Tied', String(ts.ties)],
                              ].map(([k, v]) => (
                                <div key={k} className="rounded-lg border border-white/[0.05] bg-ink-950/40 px-1 py-1.5">
                                  <p className="mono text-sm font-bold text-white">{v}</p>
                                  <p className="text-[8px] font-bold uppercase tracking-wider text-slate-500">{k}</p>
                                </div>
                              ))}
                            </div>
                            <div className="mt-2.5 space-y-1.5 text-[11px]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">Net run rate</span>
                                <span className={`mono font-bold ${ts.nrr > 0 ? 'text-pitch-300' : ts.nrr < 0 ? 'text-rose-300' : 'text-slate-300'}`}>{formatNRR(ts.nrr)}</span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">Highest total</span>
                                <span className="mono font-bold text-white">{ts.highestTotal > 0 ? ts.highestTotal : '—'}</span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">Lowest total</span>
                                <span className="mono font-bold text-white">{ts.lowestTotal > 0 ? ts.lowestTotal : '—'}</span>
                              </div>
                              <div className="flex items-start justify-between gap-2">
                                <span className="shrink-0 text-slate-500">Biggest win</span>
                                <span className="text-right font-semibold text-slate-200">{ts.biggestWin}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>

                <div className="panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[980px] text-left text-xs">
                      <thead className="bg-ink-950/50 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-500">
                        <tr>
                          <th className="px-4 py-3 sm:pl-5">#</th>
                          <th className="px-2.5 py-3">Franchise</th>
                          <th className="px-2.5 py-3 text-right">Played</th>
                          <th className="px-2.5 py-3 text-right">Won</th>
                          <th className="px-2.5 py-3 text-right">Lost</th>
                          <th className="px-2.5 py-3 text-right">Tied</th>
                          <th className="px-2.5 py-3 text-right">Points</th>
                          <th className="px-2.5 py-3 text-right">NRR</th>
                          <th className="px-2.5 py-3 text-right">Highest</th>
                          <th className="px-2.5 py-3 text-right">Lowest</th>
                          <th className="px-4 py-3 sm:pr-5">Biggest victory</th>
                        </tr>
                      </thead>
                      <tbody>
                        {teamStats.map((ts, idx) => {
                          const f = franchiseById.get(ts.teamId);
                          const mine = f?.userId === user?.id;
                          return (
                            <tr key={ts.teamId} className={`border-t border-white/[0.05] ${idx === 0 ? 'bg-gold-400/[0.035]' : ''} ${mine ? 'outline outline-1 -outline-offset-1 outline-pitch-400/25' : ''}`}>
                              <td className="px-4 py-3 sm:pl-5">
                                <span className={`mono inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold ${idx === 0 ? 'border border-gold-400/40 bg-gold-400/15 text-gold-200' : 'border border-white/10 bg-white/[0.04] text-slate-400'}`}>{ts.position || idx + 1}</span>
                              </td>
                              <td className="px-2.5 py-2.5">
                                <div className="flex items-center gap-2.5">
                                  {f && <TeamBadge shortName={f.shortName} color={f.color} size={28} />}
                                  <div>
                                    <p className="text-xs font-extrabold text-white">{ts.name}</p>
                                    <p className="text-[9px] text-slate-500">{f?.ownerName ?? ''}{mine ? ' · YOU' : ''}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="mono px-2.5 py-2.5 text-right text-slate-300">{ts.played}</td>
                              <td className="mono px-2.5 py-2.5 text-right font-bold text-pitch-300">{ts.wins}</td>
                              <td className="mono px-2.5 py-2.5 text-right text-slate-300">{ts.losses}</td>
                              <td className="mono px-2.5 py-2.5 text-right text-slate-300">{ts.ties}</td>
                              <td className="mono px-2.5 py-2.5 text-right text-sm font-bold text-gold-200">{ts.points}</td>
                              <td className={`mono px-2.5 py-2.5 text-right font-bold ${ts.nrr > 0 ? 'text-pitch-300' : ts.nrr < 0 ? 'text-rose-300' : 'text-slate-400'}`}>{formatNRR(ts.nrr)}</td>
                              <td className="mono px-2.5 py-2.5 text-right text-slate-200">{ts.highestTotal > 0 ? ts.highestTotal : '—'}</td>
                              <td className="mono px-2.5 py-2.5 text-right text-slate-200">{ts.lowestTotal > 0 ? ts.lowestTotal : '—'}</td>
                              <td className="px-4 py-2.5 text-[11px] text-slate-300 sm:pr-5">{ts.biggestWin}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-white/[0.06] px-4 py-3 text-[10px] leading-relaxed text-slate-500 sm:px-5">
                    League record only for points and NRR. Highest and lowest totals include every completed innings, including the playoffs. Biggest victory is ordered by runs, then wickets and balls to spare, and includes Super Over wins. Auction spend across the league: {money(state.franchises.reduce((s, f) => s + f.spent, 0))}.
                  </p>
                </div>
              </div>
            )}
          </>
        )}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-5 text-xs text-slate-500">
          <span>
            Room <span className="mono font-bold tracking-widest text-pitch-300">{state.code}</span> · {state.settings.format === '5v5' ? '5 vs 5' : '11 vs 11'} · using {computeSquadLabel(state)}
          </span>
          <div className="flex flex-wrap gap-2">
            <Link to={backTarget} className="btn btn-ghost btn-sm">
              <ArrowLeft size={13} /> {t ? 'Tournament hub' : 'Auction results'}
            </Link>
            <Link to="/rules" className="btn btn-ghost btn-sm">
              Rulebook
            </Link>
          </div>
        </div>
      </PageContainer>
    </div>
  );
}

function computeSquadLabel(state: RoomState): string {
  const c = state.settings.composition;
  return `${c.BAT} BAT · ${c.BOWL} BOWL · ${c.AR} AR · ${c.WK} WK${state.settings.flexible > 0 ? ` · ${state.settings.flexible} flex` : ''}`;
}
