import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Clock3,
  Crown,
  FastForward,
  Gavel,
  Hand,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { SoundToggle } from '../components/SoundToggle';
import { TeamBadge, TeamColourDot } from '../components/TeamBadge';
import { PlayerPortrait } from '../components/PlayerPortrait';
import { CountdownRing } from '../components/CountdownRing';
import { Confetti } from '../components/Confetti';
import { ConnectionPill } from '../components/AppHeader';
import { ErrorPanel, FullPageLoader, Modal, RoleBadge, Spinner } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import { useServerNow } from '../hooks/useNow';
import { useAppStore } from '../store/appStore';
import { useSoundStore } from '../store/soundStore';
import { useRoomStore } from '../store/roomStore';
import { toast } from '../store/toastStore';
import { ApiClientError, errorMessage } from '../lib/backend';
import { serverNow } from '../lib/serverClock';
import { playSfx } from '../lib/sfx';
import { auctionProgress, bidderMaxBid, eligibleBidders, requiredBid, validateBid } from '../../shared/bidding';
import { money, roleLabel, squadSize } from '../../shared/format';
import type { AuctionState, Franchise, Player, RoomState } from '../../shared/types';

function timerTotalFor(a: AuctionState, timerSec: number): number {
  if (a.phase === 'sold') return 2800;
  if (a.phase === 'unsold') return 2200;
  return timerSec * 1000;
}

/** Isolated 100ms clock so the rest of the screen does not re-render every tick. */
function AuctionClock({ auction, timerSec }: { auction: AuctionState; timerSec: number }) {
  const now = useServerNow(100);
  const muted = useSoundStore((s) => s.muted);
  const paused = auction.paused;
  const remaining = paused || auction.timerEndsAt === null ? Math.max(0, auction.timerRemainingMs) : Math.max(0, auction.timerEndsAt - now);
  const seconds = Math.ceil(remaining / 1000);
  const prevSeconds = useRef(seconds);

  useEffect(() => {
    if (auction.phase === 'bidding' && !paused && remaining > 0 && remaining <= 5000 && seconds > 0 && seconds < prevSeconds.current) {
      playSfx(seconds <= 3 ? 'countdown' : 'tick', muted);
    }
    prevSeconds.current = seconds;
  }, [seconds, remaining, paused, auction.phase, muted]);

  const totalMs = timerTotalFor(auction, timerSec);
  const label = auction.phase === 'bidding' ? 'Bid countdown' : auction.phase === 'sold' ? 'Next player in' : auction.phase === 'unsold' ? 'Next player in' : 'Countdown';
  return (
    <CountdownRing
      endsAt={auction.timerEndsAt}
      remainingMs={auction.timerRemainingMs}
      paused={paused && auction.phase === 'bidding'}
      totalMs={totalMs}
      now={now}
      size={84}
      label={label}
    />
  );
}

export default function Auction() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, error, errorCode, connection, execute, refresh } = useRoom(code);
  const user = useAppStore((s) => s.user);
  const [bidPending, setBidPending] = useState(false);
  const [hostPending, setHostPending] = useState<string | null>(null);
  const [passArmed, setPassArmed] = useState(false);
  const [advanceArmed, setAdvanceArmed] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [expiredKey, setExpiredKey] = useState<string | null>(null);

  const upper = code.toUpperCase();
  const userFranchise = state && user ? state.franchises.find((f) => f.userId === user.id) : undefined;
  const isHost = !!state && !!user && state.hostId === user.id;
  const a = state?.auction ?? null;
  const player = state && a?.currentPlayerId ? state.roster.find((p) => p.id === a.currentPlayerId) ?? null : null;

  const playerById = useMemo(() => new Map((state?.roster ?? []).map((p) => [p.id, p] as const)), [state?.roster]);
  const franchiseById = useMemo(() => new Map((state?.franchises ?? []).map((f) => [f.id, f] as const)), [state?.franchises]);

  // ---- Routing when the room leaves the auction phase
  useEffect(() => {
    if (!state) return;
    if (state.status === 'lobby') navigate(`/lobby/${state.code}`, { replace: true });
    else if (state.status === 'auction_complete' || state.status === 'tournament' || state.status === 'complete') navigate(`/results/${state.code}`, { replace: true });
  }, [state, navigate]);

  // ---- Sound effects (state transitions only)
  const prev = useRef<{ lotKey: string; lastBidId: string; phase: string }>({ lotKey: '', lastBidId: '', phase: '' });
  useEffect(() => {
    if (!state || state.status !== 'auction') return;
    const au = state.auction;
    const muted = useSoundStore.getState().muted;
    const lotKey = `${au.currentPlayerId ?? 'none'}:${au.round}`;
    if (prev.current.lotKey && prev.current.lotKey !== lotKey && au.currentPlayerId && au.phase === 'bidding') playSfx('whoosh', muted);
    prev.current.lotKey = lotKey;

    const lastBid = au.history[au.history.length - 1];
    const lastBidId = lastBid?.id ?? '';
    if (lastBidId && prev.current.lastBidId && lastBidId !== prev.current.lastBidId && au.phase === 'bidding') playSfx('bid', muted);
    prev.current.lastBidId = lastBidId;

    if (prev.current.phase && prev.current.phase !== au.phase) {
      if (au.phase === 'sold') playSfx('sold', muted);
      else if (au.phase === 'unsold') playSfx('unsold', muted);
    }
    prev.current.phase = au.phase;
  }, [state]);

  // ---- Authoritative timer expiry trigger. The server clock decides; clients only ask for resolution.
  useEffect(() => {
    if (!state || state.status !== 'auction') return;
    const au = state.auction;
    if (au.paused || au.timerEndsAt === null) return;
    if (au.phase !== 'bidding' && au.phase !== 'sold' && au.phase !== 'unsold') return;
    const key = `${au.phase}:${au.nonce}:${au.timerEndsAt}`;
    let cancelled = false;
    let retry: number | undefined;
    let attempts = 0;
    // Never leave the bid button locked on a local "time up" that the server did not confirm.
    const clearLocal = () => {
      if (!cancelled) setExpiredKey((k) => (k === key ? null : k));
    };
    const fire = () => {
      if (cancelled) return;
      setExpiredKey(key);
      void execute({ type: 'resolve_timer' })
        .then((next) => {
          if (cancelled) return;
          const na = next.auction;
          const same =
            next.status === 'auction' &&
            `${na.phase}:${na.nonce}:${na.timerEndsAt}` === key &&
            na.timerEndsAt !== null &&
            serverNow() >= na.timerEndsAt &&
            !na.paused;
          if (same && attempts < 12) {
            attempts += 1;
            retry = window.setTimeout(fire, 500);
          } else if (same) {
            clearLocal();
          }
        })
        .catch(() => {
          if (!cancelled && attempts < 12) {
            attempts += 1;
            retry = window.setTimeout(fire, 700);
          } else {
            clearLocal();
          }
        });
    };
    const delay = Math.max(0, au.timerEndsAt - serverNow()) + 30;
    const timer = window.setTimeout(fire, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retry !== undefined) window.clearTimeout(retry);
    };
  }, [state, execute]);

  // ---- Disarm two-step confirmations
  useEffect(() => {
    setPassArmed(false);
    setAdvanceArmed(false);
  }, [a?.currentPlayerId, a?.round, a?.nonce]);
  useEffect(() => {
    if (!passArmed) return;
    const t = window.setTimeout(() => setPassArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [passArmed]);
  useEffect(() => {
    if (!advanceArmed) return;
    const t = window.setTimeout(() => setAdvanceArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [advanceArmed]);

  const liveBids = useMemo(() => {
    if (!state || !a || !a.currentPlayerId) return [];
    return a.history
      .filter((b) => b.playerId === a.currentPlayerId && b.round === a.round)
      .slice(-6)
      .reverse();
  }, [state, a]);

  if (!state) {
    if (loading) {
      return (
        <div className="min-h-[100dvh]">
          <div className="flex min-h-[100dvh] flex-col">
            <FullPageLoader title="Entering the auction arena…" sub={`Room ${upper}`} />
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-[100dvh] p-4 sm:p-8">
        <ErrorPanel
          title={errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND' ? 'This auction is private' : 'Could not load the auction'}
          message={
            errorCode === 'FORBIDDEN' || errorCode === 'ROOM_NOT_FOUND'
              ? `Your session is not a franchise in room ${upper}. Join from the tab that created or joined this room, or enter the room code to claim a seat if the auction has not started.`
              : error ?? 'The auction could not be loaded. Check your connection and try again.'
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

  if (state.status !== 'auction' || !a) {
    return <FullPageLoader title={state.status === 'lobby' ? 'Returning to the lobby…' : 'All lots are done — opening results…'} />;
  }

  const progress = auctionProgress(a);
  const timerSec = state.settings.bidTimerSec;
  const size = squadSize(state.settings.format);
  const myId = userFranchise?.id ?? null;
  const myPicks = myId ? state.squads[myId] ?? [] : [];
  const myMaxBid = myId ? bidderMaxBid(state, myId) : 0;
  const bidAmount = player ? requiredBid(state, player) : 0;
  const clockKey = `${a.phase}:${a.nonce}:${a.timerEndsAt ?? 'none'}`;
  const isExpired = expiredKey === clockKey;
  const biddingOpen = a.phase === 'bidding' && !a.paused && !isExpired;

  const bidInfo =
    player && myId && a.phase === 'bidding'
      ? validateBid(state, myId, bidAmount, a.nonce, player.id, serverNow())
      : { ok: false as const, code: 'NOT_BIDDING', message: '' };
  const blockedByExpiry = isExpired && a.phase === 'bidding';
  const canBid = !!(player && myId && biddingOpen && !blockedByExpiry && bidInfo.ok);
  const eligible = player && a.phase === 'bidding' ? eligibleBidders(state, player).length : 0;

  const passed = !!myId && a.passed.includes(myId);
  const leading = !!myId && a.currentBidderId === myId;
  const canPass = !!(player && myId && a.phase === 'bidding' && !a.paused && !isExpired && !leading && !passed);

  let bidButtonLabel = 'Bid';
  if (!myId) bidButtonLabel = 'Spectating';
  else if (a.phase !== 'bidding') bidButtonLabel = 'Bidding closed';
  else if (a.paused) bidButtonLabel = 'Paused';
  else if (isExpired) bidButtonLabel = 'Time up';
  else if (!bidInfo.ok) {
    switch (bidInfo.code) {
      case 'ALREADY_HIGHEST':
        bidButtonLabel = 'You are leading';
        break;
      case 'PASSED':
        bidButtonLabel = 'You passed';
        break;
      case 'SQUAD_FULL':
        bidButtonLabel = 'Squad is full';
        break;
      case 'ROLE_FULL':
        bidButtonLabel = 'No slot for this role';
        break;
      case 'INSUFFICIENT_BUDGET':
        bidButtonLabel = 'Cannot afford';
        break;
      case 'TIMER_EXPIRED':
        bidButtonLabel = 'Time up';
        break;
      default:
        bidButtonLabel = 'Bid unavailable';
    }
  } else {
    bidButtonLabel = a.currentBid <= 0 ? `Open bid · ${money(bidAmount)}` : `Raise to ${money(bidAmount)}`;
  }

  let passDisabledReason = '';
  if (!myId) passDisabledReason = 'You do not own a franchise in this room.';
  else if (a.phase !== 'bidding') passDisabledReason = '';
  else if (a.paused) passDisabledReason = 'The auction is paused.';
  else if (isExpired) passDisabledReason = 'The countdown has ended.';
  else if (leading) passDisabledReason = 'You hold the highest bid and cannot pass.';
  else if (passed) passDisabledReason = 'You already passed on this player this round.';

  const statusMessage = (() => {
    if (!myId) return 'You are watching this auction.';
    if (a.phase !== 'bidding') return '';
    if (a.paused) return 'Paused by the host.';
    if (isExpired) return 'Waiting for the server to confirm the result…';
    if (!bidInfo.ok) {
      if (bidInfo.code === 'ALREADY_HIGHEST') return 'You hold the highest bid. Bid again after someone outbids you.';
      return bidInfo.message ?? '';
    }
    if (a.currentBid <= 0) return `No bids yet. Open at base price ${money(player?.basePrice ?? 0)}.`;
    return `Next bid is ${money(bidAmount)}. Every bid resets the ${timerSec}s timer.`;
  })();

  const placeBid = async () => {
    if (!player || !canBid || bidPending || hostPending) return;
    setBidPending(true);
    try {
      await execute({ type: 'place_bid', amount: bidAmount, expectedNonce: a.nonce, expectedPlayerId: player.id });
    } catch (e) {
      const msg = errorMessage(e);
      if (e instanceof ApiClientError && ['STALE_BID', 'STALE_PLAYER', 'NOT_BIDDING', 'PAUSED', 'TIMER_EXPIRED', 'ALREADY_HIGHEST'].includes(e.code)) toast.info(msg);
      else toast.error(msg);
    } finally {
      setBidPending(false);
    }
  };

  const passBid = async () => {
    if (!canPass || bidPending || hostPending || !player) return;
    if (!passArmed) {
      setPassArmed(true);
      return;
    }
    setPassArmed(false);
    setHostPending('pass');
    try {
      await execute({ type: 'pass' });
      toast.info(`You passed on ${player.name}. You cannot bid again for this player this round.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setHostPending(null);
    }
  };

  const hostPause = async () => {
    if (hostPending) return;
    const action = a.paused ? 'resume' : 'pause';
    setHostPending(action);
    try {
      await execute({ type: 'host_control', action });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setHostPending(null);
    }
  };

  const hostAdvance = async () => {
    if (hostPending) return;
    if (a.phase === 'bidding') {
      if (a.paused) {
        toast.error('Resume the auction before closing the bidding.');
        return;
      }
      if (!advanceArmed) {
        setAdvanceArmed(true);
        return;
      }
      setAdvanceArmed(false);
    }
    const action = a.phase === 'needs_completion' ? 'complete_squads' : 'advance';
    setHostPending('advance');
    try {
      await execute({ type: 'host_control', action });
    } catch (e) {
      toast.error(errorMessage(e));
      void refresh(upper);
    } finally {
      setHostPending(null);
    }
  };

  const confirmRestart = async () => {
    if (hostPending) return;
    setHostPending('restart');
    try {
      await execute({ type: 'host_control', action: 'restart' });
      setRestartOpen(false);
      toast.info('Auction restarted. The room is back in the lobby with every purse reset.');
      navigate(`/lobby/${state.code}`, { replace: true });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setHostPending(null);
    }
  };

  const latestSale = a.lastSale;
  const soldPlayer = latestSale ? playerById.get(latestSale.playerId) : null;
  const soldFranchise = latestSale ? franchiseById.get(latestSale.franchiseId) : null;
  const latestUnsold = a.lastUnsold;
  const unsoldPlayer = latestUnsold ? playerById.get(latestUnsold.playerId) : null;

  const hostAdvanceLabel =
    a.phase === 'bidding'
      ? advanceArmed
        ? 'Tap again to close'
        : a.currentBidderId
          ? 'Close bidding'
          : 'Close bidding (unsold)'
      : a.phase === 'needs_completion'
        ? 'Complete squads'
        : 'Next player';
  const leader = a.currentBidderId ? franchiseById.get(a.currentBidderId) : null;

  return (
    <div className="relative min-h-[100dvh] bg-ink-950">
      {/* Arena glow + subtle grid */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(92,242,60,.12),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(245,178,26,.07),transparent_50%)]" />
      <div className="pointer-events-none fixed inset-0 bg-grid opacity-[0.35]" />

      {/* Compact header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-ink-950/85 backdrop-blur-xl">
        <div className="mx-auto w-full max-w-4xl px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Logo compact />
            <span className="chip chip-red !border-red-400/35 !bg-red-500/15 !text-red-200">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-400" />
              </span>
              LIVE
            </span>
            <span className="chip chip-slate font-mono tracking-[0.16em]">{state.code}</span>
            <ConnectionPill status={connection} />
            <div className="ml-auto flex items-center gap-1.5">
              <SoundToggle />
              <span className="chip chip-slate">
                {userFranchise ? (
                  <>
                    <TeamColourDot color={userFranchise.color} /> {userFranchise.shortName}
                  </>
                ) : (
                  'Guest'
                )}
              </span>
            </div>
            <div className="flex w-full items-center gap-2">
              <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-slate-300">
                {a.round === 2 ? (
                  <>
                    <RefreshCw size={11} className="text-gold-300" /> Round 2
                  </>
                ) : (
                  <>
                    <Layers size={11} className="text-pitch-400" /> Round 1 · {state.settings.auctionMode === 'accelerated' ? 'Accelerated' : 'Open'}
                  </>
                )}
              </span>
              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                <div className="h-full rounded-full bg-gradient-to-r from-pitch-500 via-pitch-400 to-gold-300 transition-[width] duration-500" style={{ width: `${progress.percent}%` }} />
              </div>
              <span className="mono shrink-0 text-[11px] font-bold text-slate-200">
                LOT {a.currentPlayerId ? Math.min(a.index + 1, a.queue.length) : a.phase === 'needs_completion' ? '—' : 'DONE'} / {a.queue.length}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400">
                {a.sold.length} sold · {a.unsold.length} unsold
              </span>
            </div>
          </div>

          {isHost && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-gold-400/20 bg-gold-400/[0.05] px-2 py-1.5">
              <span className="mr-auto flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-gold-200">
                <Crown size={12} className="text-gold-300" /> Host controls
              </span>
              {a.phase === 'bidding' && (
                <button onClick={hostPause} disabled={!!hostPending} className="btn btn-ghost btn-sm" title={a.paused ? 'Resume the countdown' : 'Pause the countdown and lock bidding'}>
                  {hostPending === 'pause' || hostPending === 'resume' ? <Spinner className="h-3.5 w-3.5" /> : a.paused ? <Play size={12} /> : <Pause size={12} />}
                  {a.paused ? 'Resume' : 'Pause'}
                </button>
              )}
              {(a.phase === 'bidding' || a.phase === 'sold' || a.phase === 'unsold' || a.phase === 'needs_completion') && (
                <button
                  onClick={hostAdvance}
                  disabled={!!hostPending || (a.phase === 'bidding' && a.paused)}
                  className={`btn btn-sm ${a.phase === 'bidding' && advanceArmed ? 'btn-gold' : 'btn-outline'}`}
                  title={a.phase === 'bidding' ? 'Close this lot now — the leading bid wins, or UNSOLD if there are no bids' : a.phase === 'needs_completion' ? 'Allocate unsold or replacement players to finish every squad' : 'Skip the result hold and bring on the next player'}
                >
                  {hostPending === 'advance' ? <Spinner className="h-3.5 w-3.5" /> : a.phase === 'bidding' ? <FastForward size={12} /> : a.phase === 'needs_completion' ? <Sparkles size={12} /> : <ArrowRight size={12} />}
                  {hostAdvanceLabel}
                </button>
              )}
              <button onClick={() => setRestartOpen(true)} disabled={!!hostPending} className="btn btn-danger btn-sm" title="Cancel this auction and return everyone to the lobby">
                <RotateCcw size={12} /> Restart
              </button>
            </div>
          )}
          {isHost && a.phase === 'bidding' && advanceArmed && (
            <p className="mt-1.5 text-[11px] text-gold-200">
              Tap again to close bidding. {a.currentBidderId ? `${leader?.name ?? 'The leader'} buys ${player?.name ?? 'this player'} for ${money(a.currentBid)}.` : 'No bids — the player goes UNSOLD.'}
            </p>
          )}
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-4xl space-y-2.5 px-3 py-3 sm:px-4">
        {player ? (
          <>
            {/* Player summary */}
            <div className="panel p-3">
              <div className="flex items-center gap-3">
                <div className="h-20 w-[70px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-ink-950 sm:h-24 sm:w-[84px]">
                  <PlayerPortrait player={player} className="h-full w-full" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <RoleBadge role={player.primaryRole} />
                    <span className="chip chip-gold !px-2 !py-0.5 !text-[10px]">{player.playStyle}</span>
                    <span className={`chip !px-2 !py-0.5 !text-[10px] ${player.nationality === 'India' ? 'chip-green' : 'chip-gold'}`}>
                      {player.nationality === 'India' ? 'Indian' : 'Overseas'}
                    </span>
                    {a.round === 2 && <span className="chip chip-gold !px-2 !py-0.5 !text-[9px]">Round 2</span>}
                  </div>
                  <h1 className="display mt-1 truncate text-2xl leading-tight text-white sm:text-3xl">{player.name}</h1>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">
                    {player.country} · {player.overall} OVR · Base {money(player.basePrice)}
                  </p>
                </div>
              </div>
            </div>

            {/* Bid card */}
            <div className="panel relative overflow-hidden p-3.5 sm:p-4">
              <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-gold-400/[0.07] to-transparent" />
              <div className="relative flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                    {a.currentBid > 0 ? 'Current highest bid' : a.phase === 'bidding' ? 'Opening price' : 'Final price'}
                  </p>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.p
                      key={`${a.nonce}:${a.currentBid > 0 ? a.currentBid : `base-${player.id}`}`}
                      initial={{ opacity: 0, y: 10, scale: 1.05 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, position: 'absolute' }}
                      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                      className={`display mono mt-0.5 text-4xl leading-none sm:text-5xl ${a.currentBid > 0 ? 'text-gold-grad' : 'text-white'}`}
                      aria-live="polite"
                    >
                      {money(a.currentBid > 0 ? a.currentBid : player.basePrice)}
                    </motion.p>
                  </AnimatePresence>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {leader ? (
                      <motion.span
                        key={leader.id + a.nonce}
                        initial={{ scale: 1.06 }}
                        animate={{ scale: 1 }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gold-400/35 bg-gold-400/10 px-2 py-1 text-[11px] font-bold text-gold-100"
                      >
                        <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-gold-300/80">Leading</span>
                        <TeamColourDot color={leader.color} />
                        {leader.shortName}
                        {leader.userId === user?.id && <span className="chip chip-green !px-1.5 !py-0 !text-[8px]">YOU</span>}
                      </motion.span>
                    ) : (
                      <span className="chip chip-slate">
                        <Hand size={11} /> No bids yet
                      </span>
                    )}
                    {a.phase === 'bidding' && (
                      <span className="text-[11px] text-slate-500">
                        {eligible} team{eligible === 1 ? '' : 's'} can bid
                      </span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-center">
                  <AuctionClock auction={a} timerSec={timerSec} />
                  <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">
                    {a.paused && a.phase === 'bidding' ? 'Paused' : a.phase === 'bidding' ? `Reset ${timerSec}s / bid` : a.phase === 'sold' ? 'SOLD' : a.phase === 'unsold' ? 'No bids' : ''}
                  </p>
                </div>
              </div>

              {a.paused && a.phase === 'bidding' && (
                <div className="relative mt-3 flex items-center gap-2 rounded-lg border border-gold-400/30 bg-gold-400/[0.08] px-3 py-2 text-[11px] font-semibold text-gold-100">
                  <AlertTriangle size={13} className="text-gold-300" /> Paused by the host. Clock frozen at {Math.ceil(Math.max(0, a.timerRemainingMs) / 1000)}s.
                </div>
              )}

              {/* My team summary */}
              <div className="relative mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-white/[0.07] pt-2.5 text-[11px]">
                <div className="flex min-w-0 items-center gap-2">
                  {userFranchise ? (
                    <>
                      <TeamBadge shortName={userFranchise.shortName} color={userFranchise.color} size={24} />
                      <span className="truncate font-bold text-white">{userFranchise.name}</span>
                    </>
                  ) : (
                    <span className="font-semibold text-slate-300">Spectating</span>
                  )}
                </div>
                {userFranchise && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="text-slate-400">
                      Purse <span className="mono font-bold text-white">{money(userFranchise.purseRemaining)}</span>
                    </span>
                    <span className="text-slate-400">
                      Max bid <span className="mono font-bold text-pitch-300">{money(Math.max(0, myMaxBid))}</span>
                    </span>
                    <span className="text-slate-400">
                      Squad <span className="mono font-bold text-white">{myPicks.length}/{size}</span>
                    </span>
                  </div>
                )}
              </div>

              {/* Bid + pass */}
              <div className="relative mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <motion.button
                  onClick={placeBid}
                  disabled={!canBid || bidPending || !!hostPending}
                  whileTap={canBid ? { scale: 0.985 } : undefined}
                  className={`btn min-h-[52px] w-full text-base ${canBid ? 'btn-gold' : 'btn-ghost !cursor-not-allowed !opacity-60'}`}
                  title={!canBid && statusMessage ? statusMessage : canBid ? `Place the next valid bid of ${money(bidAmount)}` : undefined}
                >
                  {bidPending ? <Spinner className="h-5 w-5 text-ink-950" /> : canBid ? <Gavel size={18} /> : <Ban size={16} />}
                  <span className="min-w-0 truncate">{bidPending ? 'Sending bid…' : bidButtonLabel}</span>
                </motion.button>
                <button
                  onClick={passBid}
                  disabled={!canPass || !!hostPending || bidPending}
                  className={`btn min-h-[52px] sm:min-w-[120px] ${passArmed ? 'btn-danger' : 'btn-ghost'}`}
                  title={!canPass ? passDisabledReason || (passed ? 'You passed on this player this round.' : leading ? 'You hold the highest bid and cannot pass.' : 'Passing is not available now.') : 'Pass on this player. Passing is final for this round.'}
                >
                  {hostPending === 'pass' ? <Spinner className="h-4 w-4" /> : <Hand size={16} />}
                  {passArmed ? 'Tap again' : passed ? 'Passed' : 'Pass'}
                </button>
              </div>

              {passed && a.phase === 'bidding' && !leading && (
                <p className="relative mt-2 text-[11px] text-slate-400">
                  You passed on {player.name} this round. {a.round === 1 ? 'If nobody buys them, they may return in Round 2.' : 'They will go to squad completion if still needed.'}
                </p>
              )}
              {!passed && statusMessage && (
                <p className={`relative mt-2 text-[11px] leading-relaxed ${!bidInfo.ok && !canBid && a.phase === 'bidding' && !a.paused && !isExpired && myId ? 'text-gold-200' : 'text-slate-400'}`}>{statusMessage}</p>
              )}
            </div>

            {/* Teams + recent bids */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="panel p-3">
                <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-300">
                  <Wallet size={13} className="text-pitch-400" /> Teams
                </h2>
                <div className="mt-2 grid gap-1.5">
                  {state.franchises.map((f) => (
                    <TeamStrip
                      key={f.id}
                      franchise={f}
                      state={state}
                      isLeader={a.phase === 'bidding' && a.currentBidderId === f.id}
                      isMine={f.userId === user?.id}
                      isHostTeam={f.userId === state.hostId}
                      passedNow={a.passed.includes(f.id)}
                      size={size}
                    />
                  ))}
                </div>
              </div>

              <div className="panel p-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-300">
                    <Gavel size={13} className="text-gold-300" /> Recent bids
                  </h2>
                  <span className="chip chip-slate !px-2 !py-0 !text-[9px]">{liveBids.length}</span>
                </div>
                <div className="mt-2 space-y-1">
                  {liveBids.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-slate-500">
                      No bids yet for this lot.
                    </p>
                  ) : (
                    liveBids.map((b, i) => {
                      const f = franchiseById.get(b.franchiseId);
                      if (!f) return null;
                      return (
                        <div
                          key={b.id}
                          className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px] ${i === 0 ? 'border-gold-400/35 bg-gold-400/[0.08]' : 'border-white/[0.05] bg-white/[0.02]'}`}
                        >
                          <TeamColourDot color={f.color} />
                          <span className="min-w-0 flex-1 truncate font-bold text-white">{f.shortName}</span>
                          <span className={`mono shrink-0 font-bold ${i === 0 ? 'text-gold-200' : 'text-slate-300'}`}>{money(b.amount)}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="panel relative overflow-hidden p-6 text-center sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-400/30 bg-gold-400/10 text-gold-300">
              <Sparkles size={24} />
            </div>
            <h2 className="display mt-3 text-3xl text-white sm:text-4xl">SQUADS NEED A FINAL TOUCH</h2>
            <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-slate-400">
              {a.phase === 'needs_completion'
                ? 'All lots are done, but some squads are still short of players. The host can allocate unsold players and replacements to finish every squad.'
                : 'The auction is wrapping up.'}
            </p>
            {a.phase === 'needs_completion' && isHost ? (
              <button onClick={hostAdvance} disabled={!!hostPending} className="btn btn-gold mx-auto mt-4">
                {hostPending === 'advance' ? <Spinner className="h-4 w-4 text-ink-950" /> : <Sparkles size={16} />}
                {hostPending === 'advance' ? 'Completing squads…' : 'Complete squads'}
              </button>
            ) : (
              <p className="mt-3 inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[11px] text-slate-300">
                <Clock3 size={13} className="text-gold-300" /> Waiting for the host…
              </p>
            )}
          </div>
        )}
      </main>

      {/* SOLD / UNSOLD overlays */}
      <AnimatePresence>
        {a.phase === 'sold' && latestSale && soldPlayer && soldFranchise && (
          <motion.div
            key={`sold-${latestSale.at}-${latestSale.playerId}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
            className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-ink-950/85 p-4 backdrop-blur-md"
            role="status"
            aria-live="assertive"
          >
            <Confetti count={140} origin="center" duration={3.2} />
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(245,178,26,.22),transparent_60%)]" />
            <motion.div
              initial={{ scale: 0.72, rotateX: 25, y: 30, opacity: 0 }}
              animate={{ scale: 1, rotateX: 0, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 22 }}
              className="relative w-full max-w-xl overflow-hidden rounded-[28px] border border-gold-400/45 bg-gradient-to-b from-[#1a1405] via-ink-900 to-ink-950 p-6 text-center shadow-[0_0_100px_-20px_rgba(245,178,26,.65)] sm:p-8"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-gold-300 to-transparent" />
              <div className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-[0.32em] text-gold-300/80">
                <Sparkles size={13} /> Auction result <Sparkles size={13} />
              </div>
              <motion.h2
                initial={{ scale: 2.2, opacity: 0, letterSpacing: '0.25em' }}
                animate={{ scale: 1, opacity: 1, letterSpacing: '0.06em' }}
                transition={{ delay: 0.06, type: 'spring', stiffness: 260, damping: 18 }}
                className="display mt-1 text-[72px] leading-[0.88] text-gold-grad drop-shadow-[0_8px_30px_rgba(245,178,26,.35)] sm:text-[104px]"
              >
                SOLD!
              </motion.h2>
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.16 }} className="mt-2">
                <div className="mx-auto flex max-w-md items-center justify-center gap-3">
                  <div className="h-16 w-14 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-ink-950">
                    <PlayerPortrait player={soldPlayer} className="h-full w-full" />
                  </div>
                  <div className="min-w-0 text-left">
                    <p className="truncate text-lg font-extrabold leading-tight text-white sm:text-xl">{soldPlayer.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {soldPlayer.country} · {roleLabel(soldPlayer.primaryRole)} · {soldPlayer.overall} OVR
                    </p>
                  </div>
                </div>
                <div className="mx-auto mt-4 flex max-w-lg flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 sm:flex-row sm:justify-between">
                  <div className="flex items-center gap-2.5">
                    <TeamBadge shortName={soldFranchise.shortName} color={soldFranchise.color} size={36} />
                    <div className="text-left">
                      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Sold to</p>
                      <p className="text-sm font-extrabold text-white sm:text-base">{soldFranchise.name}</p>
                    </div>
                  </div>
                  <div className="text-center sm:text-right">
                    <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Final bid</p>
                    <p className="mono text-2xl font-bold leading-tight text-gold-200 sm:text-3xl">{money(latestSale.price)}</p>
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-slate-500">
                  {soldFranchise.ownerName} wins the lot after {a.history.filter((b) => b.playerId === latestSale.playerId && b.round === latestSale.round).length} bid
                  {a.history.filter((b) => b.playerId === latestSale.playerId && b.round === latestSale.round).length === 1 ? '' : 's'}. Next player coming up…
                </p>
              </motion.div>
            </motion.div>
          </motion.div>
        )}

        {a.phase === 'unsold' && latestUnsold && unsoldPlayer && (
          <motion.div
            key={`unsold-${latestUnsold.at}-${latestUnsold.playerId}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
            className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-ink-950/85 p-4 backdrop-blur-md"
            role="status"
            aria-live="assertive"
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(148,163,184,.12),transparent_60%)]" />
            <motion.div
              initial={{ scale: 0.8, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 22 }}
              className="relative w-full max-w-xl overflow-hidden rounded-[28px] border border-white/15 bg-gradient-to-b from-ink-800 via-ink-900 to-ink-950 p-6 text-center shadow-[0_0_90px_-25px_rgba(148,163,184,.4)] sm:p-8"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-slate-400/70 to-transparent" />
              <div className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-[0.32em] text-slate-400">
                <XCircle size={13} /> Auction result
              </div>
              <motion.h2
                initial={{ scale: 1.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.05, type: 'spring', stiffness: 240, damping: 20 }}
                className="display mt-1 text-[64px] leading-[0.88] text-slate-200 sm:text-[92px]"
              >
                UNSOLD
              </motion.h2>
              <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
                <div className="mx-auto flex max-w-sm items-center justify-center gap-3">
                  <div className="h-16 w-14 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-ink-950 grayscale">
                    <PlayerPortrait player={unsoldPlayer} className="h-full w-full" />
                  </div>
                  <div className="min-w-0 text-left">
                    <p className="truncate text-lg font-extrabold leading-tight text-white sm:text-xl">{unsoldPlayer.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {unsoldPlayer.country} · {roleLabel(unsoldPlayer.primaryRole)} · Base {money(unsoldPlayer.basePrice)}
                    </p>
                  </div>
                </div>
                <p className="mx-auto mt-4 max-w-md rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-slate-300">
                  {latestUnsold.round === 1
                    ? 'No franchise opened a bid. If a team still needs this role and can afford the base price, this player returns in Round 2. Otherwise squad completion will resolve the gap.'
                    : a.round === 2
                      ? 'No bids in Round 2. This player will not be re-auctioned again.'
                      : 'No franchise placed a bid for this lot.'}
                </p>
                <p className="mt-3 text-[11px] text-slate-500">Next player coming up…</p>
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Restart confirmation */}
      <Modal
        open={restartOpen}
        onClose={() => (hostPending === 'restart' ? undefined : setRestartOpen(false))}
        title="Restart the auction?"
        size="sm"
        footer={
          <>
            <button onClick={() => setRestartOpen(false)} disabled={hostPending === 'restart'} className="btn btn-ghost">
              Keep playing
            </button>
            <button onClick={confirmRestart} disabled={hostPending === 'restart'} className="btn btn-danger">
              {hostPending === 'restart' ? <Spinner className="h-4 w-4" /> : <RotateCcw size={15} />} Restart auction
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-300">
          Every sold player returns to the pool, all purses reset to their starting value, and every franchise goes back to the lobby. Other participants stay in the room. Use this only when something needs to be fixed before
          bidding again.
        </p>
        <p className="mt-3 rounded-xl border border-gold-400/20 bg-gold-400/[0.06] px-3 py-2 text-xs text-gold-100">
          You can then edit settings, change the player pool, or start a fresh auction. Everyone except you must press Ready again.
        </p>
      </Modal>
    </div>
  );
}

function TeamStrip({
  franchise,
  state,
  isLeader,
  isMine,
  isHostTeam,
  passedNow,
  size,
}: {
  franchise: Franchise;
  state: RoomState;
  isLeader: boolean;
  isMine: boolean;
  isHostTeam: boolean;
  passedNow: boolean;
  size: number;
}) {
  const picks = state.squads[franchise.id] ?? [];
  return (
    <div
      className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 ${
        isLeader ? 'border-gold-400/50 bg-gold-400/[0.08]' : isMine ? 'border-pitch-400/40 bg-pitch-400/[0.05]' : 'border-white/[0.06] bg-white/[0.02]'
      } ${passedNow && !isLeader ? 'opacity-50' : ''}`}
    >
      <TeamBadge shortName={franchise.shortName} color={franchise.color} size={24} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 truncate text-[11px] font-bold text-white">
          <span className="truncate">{franchise.name}</span>
          {isHostTeam && <Crown size={10} className="shrink-0 text-gold-300" />}
          {isMine && <span className="shrink-0 text-[9px] font-bold text-pitch-300">YOU</span>}
        </p>
        <p className="truncate text-[9px] text-slate-500">
          {picks.length}/{size} squad{isLeader ? ' · Leading' : passedNow ? ' · Passed' : ''}
        </p>
      </div>
      <span className={`mono shrink-0 text-[11px] font-bold ${isLeader ? 'text-gold-200' : 'text-slate-200'}`}>{money(franchise.purseRemaining)}</span>
    </div>
  );
}
