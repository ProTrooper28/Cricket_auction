import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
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

  const seasonStarted = state.status === 'tournament' || state.status === 'complete';

  return (
    <div className="min-h-screen">
      <AppHeader backTo="/" backLabel="Home" />
      <PageContainer>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="eyebrow">Auction complete</span>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl">SQUADS ARE BUILT</h1>
          </div>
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
        </div>
        <TournamentSetup state={state} onStarted={(code) => navigate(`/tournament/${code}`)} />
      </PageContainer>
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
