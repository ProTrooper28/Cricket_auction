import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock3,
  Copy,
  Crown,
  DoorOpen,
  Gavel,
  Layers,
  Link2,
  ListChecks,
  LogOut,
  Play,
  Settings2,
  Share2,
  ShieldCheck,
  Timer,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { AppHeader, PageContainer, ConnectionPill } from '../components/AppHeader';
import { TeamBadge, teamGradient } from '../components/TeamBadge';
import { SettingsEditor } from '../components/SettingsEditor';
import { PoolManager } from '../components/PoolManager';
import { ErrorPanel, FullPageLoader, Modal, Spinner } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import { useAppStore } from '../store/appStore';
import { useRoomStore } from '../store/roomStore';
import { toast } from '../store/toastStore';
import { errorMessage } from '../lib/backend';
import { getBackend } from '../lib/backendFactory';
import { rememberRoom, clearResumeRoom } from '../lib/resume';
import { validateSettingsClient } from '../lib/settings';
import type { Franchise, GameSettings, RoomState, Role } from '../../shared/types';
import { ROLE_CATEGORY } from '../../shared/types';
import { money, roleLabel, squadSize } from '../../shared/format';

function compositionLabel(s: RoomState['settings']): string {
  const parts = (['BAT', 'BOWL', 'AR', 'WK'] as Role[]).filter((r) => s.composition[r] > 0).map((r) => `${s.composition[r]} ${roleLabel(r).toLowerCase()}${s.composition[r] > 1 ? 's' : ''}`);
  if (s.flexible > 0) parts.push(`${s.flexible} flexible`);
  return parts.join(' · ');
}

export default function Lobby() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, error, errorCode, connection, execute, refresh } = useRoom(code);
  const user = useAppStore((s) => s.user);
  const [tab, setTab] = useState<'lobby' | 'pool'>('lobby');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftSettings, setDraftSettings] = useState<GameSettings | null>(null);
  const [removing, setRemoving] = useState<Franchise | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const upper = code.toUpperCase();
  const isHost = !!state && !!user && state.hostId === user.id;
  const myFranchise = state && user ? state.franchises.find((f) => f.userId === user.id) : undefined;

  useEffect(() => {
    if (!state) return;
    rememberRoom(state.code);
    const target: Partial<Record<RoomState['status'], string>> = {
      auction: `/auction/${state.code}`,
      auction_complete: `/results/${state.code}`,
      tournament: `/tournament/${state.code}`,
      complete: `/tournament/${state.code}`,
    };
    if (state.status !== 'lobby' && target[state.status]) navigate(target[state.status]!, { replace: true });
  }, [state, navigate]);

  const analysis = useMemo(() => {
    if (!state) return null;
    const teams = state.franchises.length;
    const size = squadSize(state.settings.format);
    const notReady = state.franchises.filter((f) => !f.ready);
    const counts: Record<Role, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
    const poolSet = new Set(state.poolIds);
    for (const p of state.roster) {
      if (poolSet.has(p.id)) counts[p.primaryRole] += 1;
    }
    const shortages: string[] = [];
    for (const r of ['BAT', 'BOWL', 'AR', 'WK'] as Role[]) {
      const need = state.settings.composition[r] * teams;
      if (counts[r] < need) shortages.push(`${counts[r]} ${ROLE_CATEGORY[r].toLowerCase()}s for ${need} required slots`);
    }
    if (state.poolIds.length < size * teams) shortages.push(`${state.poolIds.length} players in the pool for ${size * teams} squad places`);
    const poolBlocked = shortages.length > 0 && !state.settings.autoComplete;
    let blockReason: string | null = null;
    if (teams < 2) blockReason = 'At least two franchises are needed before the auction can start.';
    else if (notReady.length > 0) blockReason = `Waiting for ${notReady.map((f) => f.name).join(', ')} to press Ready.`;
    else if (poolBlocked) blockReason = 'The pool is too small for manual completion. Add players or enable Auto-complete squads.';
    return { teams, size, notReady, counts, shortages, poolBlocked, blockReason, openSlots: Math.max(0, state.settings.maxTeams - teams) };
  }, [state]);

  if (loading && !state) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <FullPageLoader title="Opening the lobby…" sub={`Connecting to room ${upper}`} />
      </div>
    );
  }

  if (!state) {
    const forbidden = errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND';
    return (
      <div className="min-h-screen">
        <AppHeader backTo="/" backLabel="Home" showRoom={false} />
        <ErrorPanel
          title={forbidden ? 'This room is private' : 'Could not open the lobby'}
          message={
            forbidden
              ? `Room ${upper} exists, but your session is not one of its franchises. Join with the room code to create your team, or reconnect from the tab you originally used.`
              : error ?? 'The room could not be loaded. Check your connection and try again.'
          }
          action={
            <>
              <Link to={`/join?code=${upper}`} className="btn btn-gold">
                <UserPlus size={16} /> Join room {upper}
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

  if (state.status !== 'lobby' || !analysis) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <FullPageLoader title="Taking you to the auction…" />
      </div>
    );
  }

  // Prefer the configured public site URL (the Vercel production domain) so a
  // host on a staging/preview URL does not share a protected link.
  const publicBase = ((typeof __PUBLIC_SITE_URL__ === 'string' && __PUBLIC_SITE_URL__) || import.meta.env.VITE_PUBLIC_URL || window.location.origin).replace(/\/+$/, '');
  const inviteLink = `${publicBase}/join?code=${state.code}`;

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied.`);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toast.success(`${label} copied.`);
      } catch {
        toast.error(`Could not copy ${label.toLowerCase()}. Select it manually.`);
      }
    }
  };

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Cricket Auction Arena',
          text: `Join my private auction room ${state.code} and build your franchise.`,
          url: inviteLink,
        });
        return;
      } catch (e) {
        if ((e as { name?: string })?.name === 'AbortError') return;
      }
    }
    void copy(inviteLink, 'Invite link');
  };

  const toggleReady = async () => {
    if (!myFranchise || busy) return;
    setBusy('ready');
    try {
      await execute({ type: 'set_ready', ready: !myFranchise.ready });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const startAuction = async () => {
    if (busy) return;
    if (analysis.blockReason) {
      toast.error(analysis.blockReason);
      return;
    }
    setBusy('start');
    try {
      const next = await execute({ type: 'start_auction' });
      if (next.status === 'auction') navigate(`/auction/${next.code}`);
    } catch (e) {
      toast.error(errorMessage(e));
      void refresh(upper);
    } finally {
      setBusy(null);
    }
  };

  const openSettings = () => {
    setDraftSettings({ ...state.settings, composition: { ...state.settings.composition }, increments: { ...state.settings.increments } });
    setSettingsOpen(true);
  };

  const saveSettings = async () => {
    if (!draftSettings || busy) return;
    const issue = validateSettingsClient(draftSettings, state.franchises.length);
    if (issue) return void toast.error(issue);
    setBusy('settings');
    try {
      await execute({ type: 'update_settings', settings: draftSettings });
      setSettingsOpen(false);
      setDraftSettings(null);
      toast.success('Room settings updated for everyone.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const confirmRemove = async () => {
    if (!removing || busy) return;
    setBusy('remove');
    try {
      await execute({ type: 'remove_participant', userId: removing.userId });
      toast.info(`${removing.name} was removed from the lobby.`);
      setRemoving(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const leaveRoom = async () => {
    if (isHost) return;
    if (!window.confirm('Leave this lobby? Your franchise slot will be freed for someone else.')) return;
    setBusy('leave');
    try {
      await getBackend().leaveRoom(state.code);
      clearResumeRoom();
      useRoomStore.getState().clear();
      navigate('/');
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(null);
    }
  };

  const draftIssue = draftSettings ? validateSettingsClient(draftSettings, state.franchises.length) : null;

  return (
    <div className="min-h-screen">
      <AppHeader backTo="/" backLabel="Home" />
      <PageContainer>
        {/* Header */}
        <div className="mb-6 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Private lobby</span>
              <ConnectionPill status={connection} />
              <span className="chip chip-slate">
                <Users size={11} /> {analysis.teams} of {state.settings.maxTeams} franchises
              </span>
            </div>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl">
              THE <span className="text-green-grad">WAR ROOM</span>
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              Invite friends, shape the player pool and get everyone ready. The auction starts the moment the host hits the button.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isHost && (
              <>
                <button onClick={openSettings} className="btn btn-ghost">
                  <Settings2 size={16} /> Edit settings
                </button>
                <button onClick={() => setTab('pool')} className={`btn ${tab === 'pool' ? 'btn-outline' : 'btn-ghost'}`}>
                  <ListChecks size={16} /> Manage pool
                  <span className="rounded-md bg-pitch-400/15 px-1.5 py-0.5 text-[10px] font-bold text-pitch-300">{state.poolIds.length}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Host tabs */}
        {isHost && (
          <div className="mb-5 inline-flex rounded-2xl border border-white/10 bg-ink-950/60 p-1">
            <button
              onClick={() => setTab('lobby')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === 'lobby' ? 'bg-pitch-400/15 text-pitch-100 shadow-[inset_0_0_0_1px_rgba(92,242,60,.25)]' : 'text-slate-400 hover:text-white'}`}
            >
              <Users size={15} /> Franchises
            </button>
            <button
              onClick={() => setTab('pool')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === 'pool' ? 'bg-pitch-400/15 text-pitch-100 shadow-[inset_0_0_0_1px_rgba(92,242,60,.25)]' : 'text-slate-400 hover:text-white'}`}
            >
              <ListChecks size={15} /> Player pool
              <span className="font-mono text-[11px] text-pitch-300">{state.poolIds.length}</span>
            </button>
          </div>
        )}

        {tab === 'pool' && isHost ? (
          <PoolManager state={state} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_350px]">
            {/* Left */}
            <div className="space-y-5">
              {/* Invite banner */}
              <div className="panel relative overflow-hidden p-4 sm:p-5">
                <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-pitch-400/10 blur-3xl" />
                <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4">
                    <div className="rounded-2xl border border-dashed border-gold-400/40 bg-gold-400/[0.06] px-4 py-2.5 text-center">
                      <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-gold-300/80">Room code</p>
                      <p className="mono mt-0.5 text-2xl font-bold tracking-[0.22em] text-white sm:text-3xl">{state.code}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">Invite your friends</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-400">Share the code or link. Each friend creates one franchise and joins this lobby live.</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button onClick={() => void copy(state.code, 'Room code')} className="btn btn-ghost btn-sm">
                      <Copy size={13} /> Code
                    </button>
                    <button onClick={() => void copy(inviteLink, 'Invite link')} className="btn btn-ghost btn-sm">
                      <Link2 size={13} /> Link
                    </button>
                    <button onClick={share} className="btn btn-gold btn-sm">
                      <Share2 size={13} /> Share invite
                    </button>
                  </div>
                </div>
              </div>

              {/* Franchises */}
              <div>
                <div className="mb-3 flex items-end justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Franchises in the room</h2>
                    <p className="mt-0.5 text-xs text-slate-400">Every participant owns one franchise. The host controls the room.</p>
                  </div>
                  <span className="chip chip-slate">{analysis.teams}/{state.settings.maxTeams} joined</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {state.franchises.map((f, idx) => {
                    const mine = f.userId === user?.id;
                    const host = f.userId === state.hostId;
                    return (
                      <motion.div
                        key={f.id}
                        layout
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: Math.min(idx * 0.04, 0.2) }}
                        className={`relative overflow-hidden rounded-2xl border p-4 transition-all ${
                          mine ? 'border-pitch-400/55 bg-gradient-to-br from-pitch-400/[0.08] to-ink-900/80 shadow-[0_0_35px_-16px_rgba(92,242,60,.6)]' : 'border-white/[0.08] bg-white/[0.03]'
                        }`}
                      >
                        <div className="absolute inset-x-0 top-0 h-1 opacity-90" style={{ background: teamGradient(f.color) }} />
                        <div className="flex items-start gap-3">
                          <TeamBadge shortName={f.shortName} color={f.color} size={46} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-base font-extrabold leading-tight text-white">{f.name}</h3>
                              {host && (
                                <span className="chip chip-gold !px-1.5 !py-0.5 !text-[8px]">
                                  <Crown size={9} /> Host
                                </span>
                              )}
                              {mine && <span className="chip chip-green !px-1.5 !py-0.5 !text-[8px]">You</span>}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-slate-400">
                              {f.ownerName} <span className="text-slate-600">·</span> <span className="font-mono tracking-wider">{f.shortName}</span>
                            </p>
                          </div>
                          {f.ready ? (
                            <span className="chip chip-green shrink-0">
                              <CheckCircle2 size={11} /> Ready
                            </span>
                          ) : (
                            <span className="chip chip-slate shrink-0">
                              <Circle size={10} /> Not ready
                            </span>
                          )}
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-2">
                          <div className="rounded-xl border border-white/[0.06] bg-ink-950/40 px-3 py-2">
                            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Purse remaining</p>
                            <p className="mono mt-0.5 text-sm font-bold text-white">{money(f.purseRemaining)}</p>
                          </div>
                          <div className="rounded-xl border border-white/[0.06] bg-ink-950/40 px-3 py-2">
                            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Squad</p>
                            <p className="mono mt-0.5 text-sm font-bold text-white">
                              0<span className="text-slate-500"> / {analysis.size}</span>
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2">
                          {mine ? (
                            <button onClick={toggleReady} disabled={busy === 'ready'} className={`btn btn-sm ${f.ready ? 'btn-ghost' : 'btn-green'}`}>
                              {busy === 'ready' ? <Spinner className="h-3.5 w-3.5" /> : f.ready ? <CheckCircle2 size={14} /> : <Circle size={13} />}
                              {f.ready ? 'Ready — tap to cancel' : "I'm Ready"}
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-500">{f.ready ? 'Waiting for the host to start' : 'Waiting for this owner to get ready'}</span>
                          )}
                          {isHost && !host && (
                            <button onClick={() => setRemoving(f)} className="btn btn-danger btn-sm p-2" aria-label={`Remove ${f.name}`} title="Remove from lobby">
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}

                  {analysis.openSlots > 0 && (
                    <div className="flex min-h-[168px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-5 text-center">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-slate-400">
                        <UserPlus size={20} />
                      </div>
                      <p className="mt-3 text-sm font-bold text-white">
                        {analysis.openSlots} open slot{analysis.openSlots > 1 ? 's' : ''}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">Share code <span className="mono font-bold tracking-widest text-pitch-300">{state.code}</span> to fill {analysis.openSlots > 1 ? 'them' : 'it'}.</p>
                      <button onClick={() => void copy(inviteLink, 'Invite link')} className="btn btn-ghost btn-sm mt-3">
                        <Copy size={12} /> Copy invite link
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {!isHost && (
                <div className="panel-soft flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center">
                  <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-400">
                    <ShieldCheck size={15} className="mt-0.5 shrink-0 text-pitch-400" />
                    Only the host can edit settings, change the player pool, or start the auction. Your franchise updates here instantly.
                  </p>
                  <button onClick={leaveRoom} disabled={busy === 'leave'} className="btn btn-ghost btn-sm shrink-0">
                    {busy === 'leave' ? <Spinner className="h-3.5 w-3.5" /> : <LogOut size={13} />} Leave lobby
                  </button>
                </div>
              )}
            </div>

            {/* Right column */}
            <aside className="space-y-4">
              {/* Host / ready control */}
              {isHost ? (
                <div className="panel relative overflow-hidden p-5">
                  <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold-400/80 to-transparent" />
                  <div className="flex items-center gap-2">
                    <Crown size={17} className="text-gold-300" />
                    <h2 className="text-base font-bold text-white">Host controls</h2>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    Check that settings and the player pool look right. Press Start once every franchise shows Ready.
                  </p>
                  <div className="mt-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-xs">
                      <span className="text-slate-400">Franchises ready</span>
                      <span className="mono font-bold text-white">
                        {analysis.teams - analysis.notReady.length}/{analysis.teams}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-xs">
                      <span className="text-slate-400">Auction pool</span>
                      <span className="mono font-bold text-white">{state.poolIds.length} players</span>
                    </div>
                  </div>
                  {analysis.blockReason ? (
                    <p className="mt-3 flex items-start gap-2 rounded-xl border border-gold-400/20 bg-gold-400/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-gold-100/90">
                      <AlertTriangle size={13} className="mt-0.5 shrink-0 text-gold-300" /> {analysis.blockReason}
                    </p>
                  ) : (
                    <p className="mt-3 flex items-center gap-2 rounded-xl border border-pitch-400/20 bg-pitch-400/[0.06] px-3 py-2.5 text-[11px] text-pitch-200">
                      <CheckCircle2 size={13} /> Everyone is ready. You are clear to start.
                    </p>
                  )}
                  {analysis.poolBlocked && (
                    <button onClick={() => setTab('pool')} className="btn btn-outline btn-sm mt-2 w-full">
                      <ListChecks size={13} /> Fix the player pool
                    </button>
                  )}
                  <button onClick={startAuction} disabled={!!analysis.blockReason || busy === 'start'} className="btn btn-gold btn-lg mt-4 w-full">
                    {busy === 'start' ? <Spinner className="h-5 w-5 text-ink-950" /> : <Play size={18} />}
                    {busy === 'start' ? 'Starting auction…' : 'Start Auction'}
                  </button>
                  {analysis.notReady.length > 0 && analysis.teams >= 2 && (
                    <p className="mt-2 text-center text-[11px] text-slate-500">Not ready yet: {analysis.notReady.map((f) => f.ownerName).join(', ')}</p>
                  )}
                </div>
              ) : (
                <div className="panel p-5">
                  <div className="flex items-center gap-2">
                    <Timer size={17} className="text-pitch-400" />
                    <h2 className="text-base font-bold text-white">{myFranchise?.ready ? "You're ready!" : 'Are you ready?'}</h2>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {myFranchise?.ready
                      ? 'Your franchise is ready. Wait for the host to start the auction; this page will move automatically.'
                      : 'Press Ready when you are at the table. The host can only start once every franchise is ready.'}
                  </p>
                  <button onClick={toggleReady} disabled={busy === 'ready'} className={`btn btn-lg mt-4 w-full ${myFranchise?.ready ? 'btn-ghost' : 'btn-green'}`}>
                    {busy === 'ready' ? <Spinner className="h-5 w-5" /> : myFranchise?.ready ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                    {myFranchise?.ready ? 'Ready — tap to cancel' : "I'm Ready"}
                  </button>
                  {analysis.notReady.length > 0 && (
                    <p className="mt-3 text-center text-[11px] text-slate-500">
                      Still waiting: {analysis.notReady.map((f) => (f.userId === user?.id ? 'you' : f.ownerName)).join(', ')}
                    </p>
                  )}
                </div>
              )}

              {/* Room settings summary */}
              <div className="panel p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-bold text-white">
                    <Settings2 size={16} className="text-pitch-400" /> Room settings
                  </h2>
                  {isHost && (
                    <button onClick={openSettings} className="text-xs font-semibold text-pitch-300 transition hover:text-pitch-200">
                      Edit
                    </button>
                  )}
                </div>
                <div className="mt-3 space-y-2.5 text-xs">
                  {[
                    [<Users size={13} key="i" />, 'Squad format', state.settings.format === '5v5' ? '5 vs 5 · 5-over matches' : '11 vs 11 · 20-over matches'],
                    [<Gavel size={13} key="i" />, 'Auction mode', state.settings.auctionMode === 'accelerated' ? 'Accelerated' : 'Open auction'],
                    [<Timer size={13} key="i" />, 'Bid countdown', `${state.settings.bidTimerSec} seconds`],
                    [<Wallet size={13} key="i" />, 'Starting purse', money(state.settings.purse)],
                    [<Layers size={13} key="i" />, 'Composition', compositionLabel(state.settings)],
                    [<ShieldCheck size={13} key="i" />, 'Auto-complete', state.settings.autoComplete ? 'On' : 'Host completes manually'],
                  ].map(([icon, k, v]) => (
                    <div key={k as string} className="flex items-start justify-between gap-3">
                      <span className="flex items-center gap-1.5 text-slate-400">
                        <span className="text-slate-500">{icon}</span> {k}
                      </span>
                      <span className="max-w-[185px] text-right font-semibold leading-snug text-slate-100">{v}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 border-t border-white/[0.07] pt-3 text-[11px] leading-relaxed text-slate-500">
                  Bid increments: {money(state.settings.increments.below1, true)} · {money(state.settings.increments.from1to5)} · {money(state.settings.increments.from5to10)} · {money(state.settings.increments.above10)}.
                </div>
              </div>

              {/* Quick rules */}
              <div className="panel-soft p-5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Clock3 size={15} className="text-gold-300" /> What happens next
                </h2>
                <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-400">
                  {[
                    'Everyone presses Ready. The host starts the auction.',
                    'Players appear one by one. A valid bid resets the countdown.',
                    'When the clock runs out, the highest bidder wins. No bid means UNSOLD.',
                    'After the last player, every squad is completed and the tournament begins.',
                  ].map((text, i) => (
                    <li key={text} className="flex gap-2.5">
                      <span className="mono mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-pitch-400/25 bg-pitch-400/10 text-[10px] font-bold text-pitch-300">{i + 1}</span>
                      <span>{text}</span>
                    </li>
                  ))}
                </ol>
                <Link to="/rules" className="mt-4 inline-flex text-xs font-semibold text-pitch-300 hover:text-pitch-200">
                  Read the full rulebook →
                </Link>
              </div>
            </aside>
          </div>
        )}

        {/* Pool quick note on lobby tab for host */}
        {isHost && tab === 'lobby' && (
          <div className="mt-6 flex flex-col items-start justify-between gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-4 sm:flex-row sm:items-center">
            <p className="text-xs leading-relaxed text-slate-400">
              <span className="font-semibold text-white">Pool check:</span> {state.poolIds.length} players selected for {analysis.teams} franchise{analysis.teams === 1 ? '' : 's'} ·{' '}
              {(['BAT', 'BOWL', 'AR', 'WK'] as Role[]).map((r, i) => (
                <span key={r}>
                  {i > 0 ? ' · ' : ''}
                  {roleLabel(r)} {analysis.counts[r]}/{state.settings.composition[r] * analysis.teams}
                </span>
              ))}
              {analysis.shortages.length > 0 && <span className="text-gold-300"> · shortages will be replaced automatically.</span>}
            </p>
            <button onClick={() => setTab('pool')} className="btn btn-outline btn-sm shrink-0">
              <ListChecks size={13} /> Open pool editor
            </button>
          </div>
        )}
      </PageContainer>

      {/* Settings modal */}
      <Modal
        open={settingsOpen && !!draftSettings}
        onClose={() => {
          if (busy !== 'settings') {
            setSettingsOpen(false);
            setDraftSettings(null);
          }
        }}
        title="Lobby settings"
        subtitle="Settings apply to everyone as soon as you save. The auction has not started yet."
        size="lg"
        footer={
          <>
            <button
              onClick={() => {
                setSettingsOpen(false);
                setDraftSettings(null);
              }}
              disabled={busy === 'settings'}
              className="btn btn-ghost"
            >
              Cancel
            </button>
            <button onClick={saveSettings} disabled={!!draftIssue || busy === 'settings'} className="btn btn-gold">
              {busy === 'settings' ? <Spinner className="h-4 w-4 text-ink-950" /> : <CheckCircle2 size={16} />} Save settings
            </button>
          </>
        }
      >
        {draftSettings && (
          <>
            {draftIssue && (
              <p className="mb-4 flex items-start gap-2 rounded-xl border border-gold-400/25 bg-gold-400/[0.06] px-3 py-2.5 text-xs text-gold-100">
                <AlertTriangle size={14} className="mt-0.5 shrink-0 text-gold-300" /> {draftIssue}
              </p>
            )}
            <SettingsEditor value={draftSettings} onChange={setDraftSettings} teamCount={state.franchises.length} />
          </>
        )}
      </Modal>

      {/* Remove participant modal */}
      <Modal
        open={!!removing}
        onClose={() => (busy === 'remove' ? undefined : setRemoving(null))}
        title="Remove this franchise?"
        size="sm"
        footer={
          <>
            <button onClick={() => setRemoving(null)} disabled={busy === 'remove'} className="btn btn-ghost">
              Keep franchise
            </button>
            <button onClick={confirmRemove} disabled={busy === 'remove'} className="btn btn-danger">
              {busy === 'remove' ? <Spinner className="h-4 w-4" /> : <Trash2 size={15} />} Remove
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-300">
          <span className="font-bold text-white">{removing?.name}</span> ({removing?.ownerName}) will be removed from the lobby and can rejoin later with the room code while the room is still in the lobby.
        </p>
      </Modal>
    </div>
  );
}
