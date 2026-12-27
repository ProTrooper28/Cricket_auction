import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, Legend, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Crown,
  Eye,
  Gavel,
  Info,
  Layers,
  Medal,
  Shield,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AppHeader, ConnectionPill, PageContainer } from '../components/AppHeader';
import { TeamBadge, TeamColourDot, teamGradient } from '../components/TeamBadge';
import { PlayerPortrait } from '../components/PlayerPortrait';
import { AttributeBar, RatingRing } from '../components/AttributeBar';
import { TournamentSetup } from '../components/TournamentSetup';
import { ErrorPanel, FullPageLoader, Modal, RoleBadge, Spinner } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import { useAppStore } from '../store/appStore';
import { toast } from '../store/toastStore';
import { errorMessage } from '../lib/backend';
import { rememberRoom } from '../lib/resume';
import { buildTeamStrengthRows, computeSquadStrength, roleCounts, titleOdds, type TeamStrengthRow } from '../lib/squadRating';
import { IN_FORM_THRESHOLD } from '../../shared/simulation';
import { money, roleLabel, squadSize, TIER_TONE } from '../../shared/format';
import { ROLE_CATEGORY } from '../../shared/types';
import type { Player, Role, RoomState } from '../../shared/types';

function TeamTooltip({ active, payload, label }: { active?: boolean; payload?: { name?: string; value?: number; color?: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-white/10 bg-ink-950/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      <p className="mb-1 font-bold text-white">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center justify-between gap-4 text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} /> {p.name}
          </span>
          <span className="mono font-bold text-white">{typeof p.value === 'number' ? p.value.toFixed(1) : p.value}</span>
        </p>
      ))}
    </div>
  );
}

function SquadInspector({ state, row, open, onClose }: { state: RoomState; row: TeamStrengthRow | null; open: boolean; onClose: () => void }) {
  if (!row) return null;
  const counts = roleCounts(row.players.map((p) => p.player));
  const size = squadSize(state.settings.format);
  const req = state.settings.composition;
  const fixedFilled = (['BAT', 'BOWL', 'AR', 'WK'] as Role[]).reduce((s, r) => s + Math.min(counts[r], req[r]), 0);
  const flexUsed = Math.max(0, row.players.length - fixedFilled);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2.5">
          <TeamBadge shortName={row.shortName} color={row.color} size={34} />
          <span>
            {row.name}
            <span className="block text-xs font-medium text-slate-400">Final squad · {row.players.length} players</span>
          </span>
        </span>
      }
      subtitle="Every player, the price paid, and how the squad was completed. ★ marks a player in form."
      size="xl"
      footer={
        <button onClick={onClose} className="btn btn-ghost">
          Close squad
        </button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
          <RatingRing value={row.strength.overall} size={84} label="TEAM" />
          <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 text-xs">
            {[
              ['Batting', row.strength.batting],
              ['Bowling', row.strength.bowling],
              ['All-round', row.strength.allRounder],
              ['Keeping', row.strength.wicketkeeping],
              ['Fielding', row.strength.fielding],
            ].map(([k, v]) => (
              <p key={k as string} className="flex items-center gap-2 text-slate-400">
                {k} <span className="mono ml-auto font-bold text-white">{v}</span>
              </p>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['BAT', 'BOWL', 'AR', 'WK'] as Role[]).map((r) => (
              <span key={r} className={`chip !px-2 !py-1 !text-[10px] ${counts[r] >= req[r] ? 'chip-green' : 'chip-red'}`}>
                {ROLE_CATEGORY[r]} {counts[r]}/{req[r]}
              </span>
            ))}
            {state.settings.flexible > 0 && (
              <span className="chip chip-gold !px-2 !py-1 !text-[10px]">
                Flex {Math.min(flexUsed, state.settings.flexible)}/{state.settings.flexible}
              </span>
            )}
            <span className="chip chip-slate !px-2 !py-1 !text-[10px]">
              Squad {row.players.length}/{size}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
            <div className="rounded-xl bg-ink-950/45 px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Total spent</p>
              <p className="mono mt-0.5 font-bold text-white">{money(row.spent)}</p>
            </div>
            <div className="rounded-xl bg-ink-950/45 px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Purse left</p>
              <p className="mono mt-0.5 font-bold text-pitch-300">{money(row.purseRemaining)}</p>
            </div>
            <div className="rounded-xl bg-ink-950/45 px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Auto-completed</p>
              <p className="mono mt-0.5 font-bold text-gold-200">{row.players.filter((p) => p.via === 'auto').length}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">Players purchased</h3>
        <div className="space-y-2">
          {row.players.map(({ player, price, via }, i) => (
            <motion.div
              key={player.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.025, 0.25), duration: 0.2 }}
              className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-2.5"
            >
              <div className="h-[58px] w-[48px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-ink-950">
                <PlayerPortrait player={player} teamColor={row.color} className="h-full w-full" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-sm font-bold text-white">
                    {player.form >= IN_FORM_THRESHOLD && (
                      <span className="mr-1 text-gold-300" title={`In form · form ${player.form}`}>
                        ★
                      </span>
                    )}
                    {player.name}
                  </p>
                  {player.isReplacement && <span className="chip chip-gold !px-1.5 !py-0 !text-[8px]">Replacement</span>}
                  {player.isCustom && <span className="chip chip-slate !px-1.5 !py-0 !text-[8px]">Custom</span>}
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                  <span>{player.country}</span>
                  <span className="text-slate-600">·</span>
                  <span>{player.bowlingStyle}</span>
                  <span className="text-slate-600">·</span>
                  <span className="font-semibold text-slate-300">{player.overall} OVR</span>
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <RoleBadge role={player.primaryRole} className="!px-1.5 !py-0.5 !text-[9px]" />
                  <span className={`rounded-md px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider ${via === 'auction' ? 'bg-pitch-400/10 text-pitch-300' : 'bg-gold-400/10 text-gold-200'}`}>
                    {via === 'auction' ? 'Won at auction' : 'Auto-complete'}
                  </span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="mono text-sm font-bold text-gold-200">{money(price)}</p>
                <p className="text-[9px] text-slate-500">Base {money(player.basePrice, false)}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

export default function Results() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, error, errorCode, connection, refresh, execute } = useRoom(code);
  const user = useAppStore((s) => s.user);
  const [leaderPending, setLeaderPending] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');

  const upper = code.toUpperCase();
  const isHost = !!state && !!user && state.hostId === user.id;

  useEffect(() => {
    if (!state) return;
    rememberRoom(state.code);
    if (state.status === 'lobby') navigate(`/lobby/${state.code}`, { replace: true });
    else if (state.status === 'auction') navigate(`/auction/${state.code}`, { replace: true });
  }, [state, navigate]);

  const rows = useMemo(() => (state ? buildTeamStrengthRows(state) : []), [state]);
  const sortedRows = useMemo(() => [...rows].sort((a, b) => b.strength.overall - a.strength.overall || b.strength.batting - a.strength.batting), [rows]);
  const odds = useMemo(() => titleOdds(rows), [rows]);
  const teamById = useMemo(() => new Map(rows.map((r) => [r.teamId, r] as const)), [rows]);

  useEffect(() => {
    if (rows.length === 0) return;
    setCompareA((prev) => (prev && teamById.has(prev) ? prev : rows[0].teamId));
    setCompareB((prev) => (prev && teamById.has(prev) ? prev : (rows[1] ?? rows[0]).teamId));
  }, [rows, teamById]);

  const setLeadership = async (patch: { captainId?: string | null; viceCaptainId?: string | null }) => {
    if (leaderPending) return;
    setLeaderPending(true);
    try {
      await execute({ type: 'set_leadership', ...patch });
      toast.success('Leadership saved. Your captain and vice-captain now lead the team.');
    } catch (e) {
      toast.error(errorMessage(e));
      void refresh(code);
    } finally {
      setLeaderPending(false);
    }
  };

  if (!state) {
    if (loading) {
      return (
        <div className="min-h-screen">
          <AppHeader backTo="/" backLabel="Home" showRoom={false} />
          <FullPageLoader title="Loading auction results…" sub={`Room ${upper}`} />
        </div>
      );
    }
    return (
      <div className="min-h-screen">
        <AppHeader backTo="/" backLabel="Home" showRoom={false} />
        <ErrorPanel
          title={errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND' ? 'These results are private' : 'Could not load auction results'}
          message={
            errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND'
              ? `Your session is not a franchise in room ${upper}. Open this page in the tab that joined the room.`
              : error ?? 'The results could not be loaded. Check your connection and try again.'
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

  // After the auction, keep this page focused on captain/vice-captain choice and starting the season.
  if (state.status === 'auction_complete') {
    const squadSize = state.settings.format === '5v5' ? 5 : 11;
    return (
      <div className="min-h-screen">
        <AppHeader backTo="/" backLabel="Home" />
        <PageContainer>
          <div className="mb-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Auction complete</span>
              <ConnectionPill status={connection} />
              <span className="chip chip-slate font-mono tracking-[0.16em]">ROOM {state.code}</span>
            </div>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl">SQUADS ARE BUILT</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              Choose your captain and vice-captain, then wait for the host to pick the pitch and start the season.
            </p>
          </div>

          <div className="mb-5 grid gap-3 md:grid-cols-2">
            {state.franchises.map((franchise) => {
              const squadPlayers = (state.squads[franchise.id] ?? [])
                .map((p) => state.roster.find((r) => r.id === p.playerId))
                .filter((p): p is NonNullable<typeof p> => !!p);
              const mine = franchise.userId === user?.id;
              return (
                <div key={franchise.id} className={`rounded-2xl border p-4 ${mine ? 'border-pitch-400/50 bg-pitch-400/[0.05]' : 'border-white/[0.08] bg-white/[0.025]'}`}>
                  <div className="mb-3 flex items-center gap-2">
                    <TeamColourDot color={franchise.color} />
                    <p className="text-sm font-extrabold text-white">{franchise.name}</p>
                    <span className="text-[11px] text-slate-400">{franchise.ownerName}</span>
                    {mine && <span className="chip chip-green !px-1.5 !py-0.5 !text-[8px]">Your franchise</span>}
                  </div>
                  <p className="mb-2 text-[11px] text-slate-400">{squadPlayers.length}/{squadSize} players</p>
                  {mine ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.14em] text-gold-300">Captain</span>
                        <select className="field !py-1.5 text-xs" value={franchise.captainId ?? ''} disabled={leaderPending} onChange={(e) => void setLeadership({ captainId: e.target.value || null })}>
                          <option value="">Choose captain</option>
                          {squadPlayers.map((player) => (
                            <option key={player.id} value={player.id} disabled={player.id === franchise.viceCaptainId}>
                              {player.name} · {player.overall} OVR
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.14em] text-slate-300">Vice-captain</span>
                        <select className="field !py-1.5 text-xs" value={franchise.viceCaptainId ?? ''} disabled={leaderPending} onChange={(e) => void setLeadership({ viceCaptainId: e.target.value || null })}>
                          <option value="">Choose vice-captain</option>
                          {squadPlayers.map((player) => (
                            <option key={player.id} value={player.id} disabled={player.id === franchise.captainId}>
                              {player.name} · {player.overall} OVR
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-300">
                      <span className="font-bold text-gold-300">C</span> {squadPlayers.find((p) => p.id === franchise.captainId)?.name ?? 'Not chosen'}
                      <span className="mx-1.5 text-slate-600">·</span>
                      <span className="font-bold text-slate-300">VC</span> {squadPlayers.find((p) => p.id === franchise.viceCaptainId)?.name ?? 'Not chosen'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <TournamentSetup state={state} onStarted={(code) => navigate(`/tournament/${code}`)} />
        </PageContainer>
      </div>
    );
  }

  const auction = state.auction;
  const size = squadSize(state.settings.format);
  const pickCount = rows.reduce((s, r) => s + r.players.length, 0);
  const totalSpent = rows.reduce((s, r) => s + r.spent, 0);
  const autoCount = rows.reduce((s, r) => s + r.players.filter((p) => p.via === 'auto').length, 0);
  const allBuys = rows.flatMap((r) => r.players.map((p) => ({ ...p, team: r })));
  const topBuy = [...allBuys].sort((a, b) => b.price - a.price || b.player.overall - a.player.overall)[0];
  const bestBatting = [...rows].sort((a, b) => b.strength.batting - a.strength.batting || b.strength.overall - a.strength.overall)[0];
  const bestBowling = [...rows].sort((a, b) => b.strength.bowling - a.strength.bowling || b.strength.overall - a.strength.overall)[0];
  const bestOverall = sortedRows[0];
  const seasonStarted = state.status === 'tournament' || state.status === 'complete';

  const chartData = rows.map((r) => ({
    name: r.shortName,
    Batting: Math.round(r.strength.batting * 10) / 10,
    Bowling: Math.round(r.strength.bowling * 10) / 10,
    Overall: Math.round(r.strength.overall * 10) / 10,
  }));

  const teamA = compareA ? teamById.get(compareA) : undefined;
  const teamB = compareB ? teamById.get(compareB) : undefined;
  const radarData = (['Batting', 'Bowling', 'All-round', 'Keeping', 'Fielding', 'Overall'] as const).map((metric) => {
    const key = ({ Batting: 'batting', Bowling: 'bowling', 'All-round': 'allRounder', Keeping: 'wicketkeeping', Fielding: 'fielding', Overall: 'overall' } as const)[metric];
    return {
      metric,
      A: teamA ? teamA.strength[key] : 0,
      B: teamB ? teamB.strength[key] : 0,
    };
  });
  const inspected = inspectId ? teamById.get(inspectId) ?? null : null;
  const totalPurse = state.franchises.reduce((s, f) => s + f.purseInitial, 0);

  return (
    <div className="min-h-screen">
      <AppHeader backTo="/" backLabel="Home" />
      <PageContainer>
        {/* Header */}
        <div className="mb-6 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Auction complete</span>
              <ConnectionPill status={connection} />
              <span className="chip chip-slate font-mono tracking-[0.16em]">ROOM {state.code}</span>
              <span className="chip chip-gold">
                <Gavel size={11} /> {state.settings.format === '5v5' ? '5 vs 5' : '11 vs 11'} · {state.settings.auctionMode === 'accelerated' ? 'Accelerated' : 'Open'}
              </span>
            </div>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl xl:text-7xl">
              THE <span className="text-gold-grad">SQUADS</span> ARE BUILT
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              The auction is over and every squad is complete. Compare the franchises, inspect each purchase, then let the host choose the pitch and start the season.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {seasonStarted ? (
              <Link to={`/tournament/${state.code}`} className="btn btn-gold">
                <Trophy size={16} /> Open the tournament <ArrowRight size={15} />
              </Link>
            ) : isHost ? (
              <a href="#season-setup" className="btn btn-gold">
                <Trophy size={16} /> Choose pitch & start <ArrowRight size={15} />
              </a>
            ) : (
              <span className="chip chip-gold !px-3 !py-2">
                <Crown size={12} /> Host chooses the pitch next
              </span>
            )}
            <Link to={`/stats/${state.code}`} className="btn btn-ghost">
              <BarChart3 size={16} /> Season stats
            </Link>
          </div>
        </div>

        {/* Summary stats */}
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { icon: <Users size={17} />, label: 'Players in squads', value: `${pickCount}`, sub: `${rows.length} franchises × ${size} players`, tone: 'text-pitch-300 border-pitch-400/20 bg-pitch-400/[0.05]' },
            { icon: <Wallet size={17} />, label: 'Spent across the league', value: money(totalSpent), sub: `of ${money(totalPurse)} total purses`, tone: 'text-gold-300 border-gold-400/20 bg-gold-400/[0.05]' },
            { icon: <Sparkles size={17} />, label: 'Auto-completed picks', value: `${autoCount}`, sub: autoCount > 0 ? 'Unsold or replacement allocations' : 'Every player won at auction', tone: 'text-sky-300 border-sky-400/20 bg-sky-400/[0.05]' },
            { icon: <Star size={17} />, label: 'Most expensive buy', value: topBuy ? money(topBuy.price) : '—', sub: topBuy ? `${topBuy.player.name} · ${topBuy.team.shortName}` : '', tone: 'text-pink-300 border-pink-400/20 bg-pink-400/[0.05]' },
          ].map((s) => (
            <motion.div key={s.label} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={`rounded-2xl border p-4 ${s.tone}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">{s.label}</span>
                <span className="opacity-80">{s.icon}</span>
              </div>
              <p className="mono mt-2 truncate text-xl font-bold text-white sm:text-2xl">{s.value}</p>
              <p className="mt-1 truncate text-[11px] text-slate-400">{s.sub}</p>
            </motion.div>
          ))}
        </div>

        {/* Leaderboard cards */}
        <div className="mb-5 grid gap-3 md:grid-cols-3">
          {[
            { title: 'Strongest batting', team: bestBatting, metric: 'batting' as const, icon: <FlameIcon />, tint: 'from-sky-500/15' },
            { title: 'Strongest bowling', team: bestBowling, metric: 'bowling' as const, icon: <Target size={18} />, tint: 'from-rose-500/15' },
            { title: 'Best balanced squad', team: bestOverall, metric: 'overall' as const, icon: <Medal size={18} />, tint: 'from-gold-400/15' },
          ].map((item, idx) => (
            <motion.div key={item.title} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + idx * 0.05 }} className={`panel relative overflow-hidden bg-gradient-to-br ${item.tint} to-transparent p-4`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-300">
                  <span className="text-gold-300">{item.icon}</span> {item.title}
                </span>
                <span className="chip chip-gold !px-2 !py-0.5 !text-[9px]">#1 on paper</span>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <TeamBadge shortName={item.team.shortName} color={item.team.color} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-extrabold text-white">{item.team.name}</p>
                  <p className="truncate text-[11px] text-slate-400">
                    {item.team.players.length} players · spent {money(item.team.spent)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="mono text-2xl font-bold leading-none text-white">{item.team.strength[item.metric].toFixed(1)}</p>
                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">rating</p>
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Charts */}
        <div className="mb-5 grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="panel p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <TrendingUp size={17} className="text-pitch-400" /> Squad ratings at a glance
                </h2>
                <p className="mt-1 text-xs text-slate-400">Batting, bowling and overall projections for every franchise. Higher is better on paper.</p>
              </div>
              <span className="chip chip-slate !px-2 !py-1 !text-[9px]">Gameplay ratings</span>
            </div>
            <div className="mt-4 h-[280px] w-full sm:h-[310px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 6, right: 6, left: -22, bottom: 0 }} barGap={4}>
                  <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#cbd5e1', fontSize: 11, fontWeight: 700 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<TeamTooltip />} cursor={{ fill: 'rgba(255,255,255,.04)' }} />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={8} />
                  <Bar dataKey="Batting" fill="#38bdf8" radius={[5, 5, 0, 0]} maxBarSize={18} animationDuration={800} />
                  <Bar dataKey="Bowling" fill="#fb7185" radius={[5, 5, 0, 0]} maxBarSize={18} animationDuration={800} />
                  <Bar dataKey="Overall" fill="#ffc94a" radius={[5, 5, 0, 0]} maxBarSize={18} animationDuration={800} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="panel p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Shield size={17} className="text-gold-300" /> Head-to-head comparison
                </h2>
                <p className="mt-1 text-xs text-slate-400">Pick any two franchises to compare their strengths shape.</p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[
                { value: compareA, set: setCompareA, color: '#5cf23c', label: 'Franchise A' },
                { value: compareB, set: setCompareB, color: '#ffc94a', label: 'Franchise B' },
              ].map((sel) => (
                <label key={sel.label} className="block">
                  <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: sel.color }}>
                    {sel.label}
                  </span>
                  <select
                    className="field !py-2 text-xs"
                    value={sel.value}
                    onChange={(e) => sel.set(e.target.value)}
                    aria-label={sel.label}
                    style={{ borderColor: `${sel.color}55` }}
                  >
                    {rows.map((r) => (
                      <option key={r.teamId} value={r.teamId}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="mt-1 h-[260px] w-full sm:h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData} outerRadius="70%">
                  <PolarGrid stroke="rgba(255,255,255,.1)" />
                  <PolarAngleAxis dataKey="metric" tick={{ fill: '#cbd5e1', fontSize: 10, fontWeight: 600 }} />
                  <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                  {teamA && (
                    <Radar name={teamA.shortName} dataKey="A" stroke="#5cf23c" fill="#5cf23c" fillOpacity={0.24} strokeWidth={2} animationDuration={700} />
                  )}
                  {teamB && (
                    <Radar name={teamB.shortName} dataKey="B" stroke="#ffc94a" fill="#ffc94a" fillOpacity={0.2} strokeWidth={2} animationDuration={700} />
                  )}
                  <Legend wrapperStyle={{ fontSize: 11 }} iconType="circle" iconSize={8} />
                  <Tooltip content={<TeamTooltip />} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            {teamA && teamB && (
              <p className="mt-1 text-center text-[11px] text-slate-400">
                {teamA.name} <span className="mono font-bold text-pitch-300">{teamA.strength.overall.toFixed(1)}</span> vs {teamB.name} <span className="mono font-bold text-gold-200">{teamB.strength.overall.toFixed(1)}</span>
              </p>
            )}
          </div>
        </div>

        {/* Info note */}
        <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-gold-400/20 bg-gold-400/[0.05] px-4 py-3 text-xs leading-relaxed text-gold-100/90">
          <Info size={15} className="mt-0.5 shrink-0 text-gold-300" />
          <p>
            <span className="font-bold text-gold-100">Ratings are a squad-building projection, not a prediction.</span> Every match is simulated ball by ball using player abilities, roles, current form, pitch conditions, partnerships, pressure and seeded
            randomness. The strongest squad on paper can lose — and often will.
          </p>
        </div>

        {/* Tournament win probability */}
        <div className="mb-6 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <Trophy size={17} className="text-gold-300" /> Tournament win probability
              </h2>
              <p className="mt-1 text-xs text-slate-400">Estimated chance of lifting the trophy from squad ratings and form. Stronger squads are favoured, but upsets happen.</p>
            </div>
            <span className="chip chip-gold">
              <Sparkles size={11} /> After-auction odds
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {[...rows]
              .sort((a, b) => (odds.get(b.teamId) ?? 0) - (odds.get(a.teamId) ?? 0))
              .map((r) => {
                const pct = odds.get(r.teamId) ?? 0;
                return (
                  <div key={r.teamId} className="rounded-xl border border-white/[0.07] bg-ink-950/35 p-3">
                    <div className="flex items-center gap-2.5">
                      <TeamBadge shortName={r.shortName} color={r.color} size={30} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-white">
                          {r.name}
                          {r.players.some(({ player }) => player.form >= IN_FORM_THRESHOLD) && (
                            <span className="ml-1.5 text-gold-300" title="Has a player in form">
                              ★
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-slate-500">Squad rating {r.strength.overall.toFixed(1)}</p>
                      </div>
                      <p className="mono text-xl font-extrabold tabular-nums text-white">{pct}%</p>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: teamGradient(r.color) }} />
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* Team comparison cards */}
        <div className="mb-6">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <Layers size={17} className="text-pitch-400" /> Franchise comparison
              </h2>
              <p className="mt-1 text-xs text-slate-400">Open any squad to inspect every player and the price paid.</p>
            </div>
            <span className="chip chip-slate">
              <Award size={11} /> Ranked by overall team rating
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-2">
            {sortedRows.map((row, idx) => {
              const franchise = state.franchises.find((f) => f.id === row.teamId);
              const mine = franchise?.userId === user?.id;
              return (
                <motion.div
                  key={row.teamId}
                  layout
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.04, 0.24), duration: 0.3 }}
                  className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 ${mine ? 'border-pitch-400/50 bg-gradient-to-br from-pitch-400/[0.07] to-ink-900/70' : 'border-white/[0.08] bg-white/[0.025]'}`}
                >
                  <div className="absolute inset-x-0 top-0 h-1 opacity-90" style={{ background: teamGradient(row.color) }} />
                  <div className="flex items-start gap-3">
                    <TeamBadge shortName={row.shortName} color={row.color} size={50} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mono rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-bold text-slate-300">#{idx + 1}</span>
                        <h3 className="truncate text-lg font-extrabold leading-tight text-white">{row.name}</h3>
                        {franchise?.userId === state.hostId && (
                          <span className="chip chip-gold !px-1.5 !py-0.5 !text-[8px]">
                            <Crown size={9} /> Host
                          </span>
                        )}
                        {mine && <span className="chip chip-green !px-1.5 !py-0.5 !text-[8px]">Your franchise</span>}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {franchise?.ownerName} <span className="text-slate-600">·</span> {row.players.length}/{size} players
                      </p>
                      <span className="chip chip-gold mt-1.5 !px-2 !py-0.5 !text-[9px]">
                        <Trophy size={9} /> Title odds {odds.get(row.teamId) ?? 0}%
                      </span>
                    </div>
                    <RatingRing value={row.strength.overall} size={62} />
                  </div>

                  <div className="mt-4 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
                    <AttributeBar label="Batting" value={row.strength.batting} tone="blue" />
                    <AttributeBar label="Bowling" value={row.strength.bowling} tone="red" />
                    <AttributeBar label="All-rounder" value={row.strength.allRounder} tone="gold" />
                    <AttributeBar label="Wicketkeeping" value={row.strength.wicketkeeping} tone="green" />
                    <AttributeBar label="Fielding" value={row.strength.fielding} tone="green" />
                    <div className="flex items-end">
                      <div className="grid w-full grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl border border-white/[0.06] bg-ink-950/40 px-2.5 py-1.5">
                          <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">Spent</p>
                          <p className="mono mt-0.5 truncate text-xs font-bold text-gold-200">{money(row.spent)}</p>
                        </div>
                        <div className="rounded-xl border border-white/[0.06] bg-ink-950/40 px-2.5 py-1.5">
                          <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">Purse left</p>
                          <p className="mono mt-0.5 truncate text-xs font-bold text-pitch-300">{money(row.purseRemaining)}</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {franchise && (
                    <div className="mt-3 rounded-xl border border-white/[0.06] bg-ink-950/35 p-3">
                      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        <Crown size={11} className="text-gold-300" /> Team leadership
                      </div>
                      {mine ? (
                        <>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <label className="block">
                              <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.14em] text-gold-300">Captain</span>
                              <select
                                className="field !py-1.5 text-xs"
                                value={franchise.captainId ?? ''}
                                disabled={leaderPending}
                                onChange={(e) => void setLeadership({ captainId: e.target.value || null })}
                                aria-label={`Captain of ${row.name}`}
                              >
                                <option value="">Choose captain</option>
                                {row.players.map(({ player }) => (
                                  <option key={player.id} value={player.id} disabled={player.id === franchise.viceCaptainId}>
                                    {player.form >= IN_FORM_THRESHOLD ? '★ ' : ''}{player.name} · {player.overall} OVR
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.14em] text-slate-300">Vice-captain</span>
                              <select
                                className="field !py-1.5 text-xs"
                                value={franchise.viceCaptainId ?? ''}
                                disabled={leaderPending}
                                onChange={(e) => void setLeadership({ viceCaptainId: e.target.value || null })}
                                aria-label={`Vice-captain of ${row.name}`}
                              >
                                <option value="">Choose vice-captain</option>
                                {row.players.map(({ player }) => (
                                  <option key={player.id} value={player.id} disabled={player.id === franchise.captainId}>
                                    {player.form >= IN_FORM_THRESHOLD ? '★ ' : ''}{player.name} · {player.overall} OVR
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                            Captain and vice-captain lead the team in every match. Experienced, consistent leaders add the most calm under pressure; tactical decisions depend on their decision-making.
                          </p>
                        </>
                      ) : (
                        <p className="text-[11px] text-slate-300">
                          <span className="font-bold text-gold-300">C</span>{' '}
                          {row.players.find(({ player }) => player.id === franchise.captainId)?.player.name ?? 'Not chosen'}
                          <span className="mx-1.5 text-slate-600">·</span>
                          <span className="font-bold text-slate-300">VC</span>{' '}
                          {row.players.find(({ player }) => player.id === franchise.viceCaptainId)?.player.name ?? 'Not chosen'}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {row.players.slice(0, 3).map(({ player }) => (
                        <span key={player.id} className="flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.03] py-0.5 pl-0.5 pr-2 text-[10px] text-slate-300">
                          <span className="h-6 w-5 overflow-hidden rounded-md bg-ink-950">
                            <PlayerPortrait player={player} teamColor={row.color} className="h-full w-full" />
                          </span>
                          <span className="max-w-[86px] truncate font-semibold">
                            {player.form >= IN_FORM_THRESHOLD && <span className="mr-0.5 text-gold-300">★</span>}
                            {player.name.split(' ').slice(-1)[0]}
                          </span>
                        </span>
                      ))}
                      {row.players.length > 3 && <span className="text-[10px] font-semibold text-slate-500">+{row.players.length - 3} more</span>}
                    </div>
                    <button onClick={() => setInspectId(row.teamId)} className="btn btn-outline btn-sm shrink-0">
                      <Eye size={13} /> Inspect squad <ChevronRight size={13} />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Season setup or continue */}
        {!seasonStarted ? (
          <TournamentSetup state={state} onStarted={(c) => navigate(`/tournament/${c}`)} />
        ) : (
          <section className="panel flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-pitch-400/25 bg-pitch-400/10 text-pitch-300">
                <Trophy size={21} />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">{state.status === 'complete' ? 'This season is complete' : 'The tournament is underway'}</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  {state.tournament?.championId
                    ? 'The champion has been crowned. Open the tournament page to replay the final, view the bracket and celebrate with the squad.'
                    : 'Fixtures are generated and the league is live. Open the tournament page for the points table, fixtures, playoffs and awards.'}
                </p>
              </div>
            </div>
            <Link to={`/tournament/${state.code}`} className="btn btn-gold shrink-0">
              Open tournament <ArrowRight size={15} />
            </Link>
          </section>
        )}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-5 text-xs text-slate-500">
          <span>
            Room <span className="mono font-bold tracking-widest text-pitch-300">{state.code}</span> · Host: {state.hostName}
          </span>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setInspectId(sortedRows[0]?.teamId ?? null)} className="btn btn-ghost btn-sm">
              <Eye size={13} /> Inspect top squad
            </button>
            <Link to="/rules" className="btn btn-ghost btn-sm">
              Rulebook
            </Link>
          </div>
        </div>
      </PageContainer>

      <SquadInspector state={state} row={inspected} open={!!inspected} onClose={() => setInspectId(null)} />

      {/* Bottom padding helper to keep the squad inspector imports tidy */}
      <span className="hidden">
        <AlertTriangle size={1} />
        <BarChart3 size={1} />
        <CheckCircle2 size={1} />
        <Sparkles size={1} />
        <X size={1} />
      </span>
    </div>
  );
}

function FlameIcon() {
  return <Target size={18} />;
}

const ROLE_COLOR: Record<string, string> = {
  green: '#22c55e',
  gold: '#f5b21a',
  blue: '#3b82f6',
  red: '#ef4444',
  purple: '#a855f7',
  cyan: '#06b6d4',
  orange: '#f97316',
  pink: '#ec4899',
};
