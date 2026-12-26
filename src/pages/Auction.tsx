import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock3,
  Crown,
  FastForward,
  Gavel,
  Hand,
  History,
  Layers,
  Megaphone,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Timer,
  Trophy,
  Users,
  Wallet,
  XCircle,
  Zap,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { SoundToggle } from '../components/SoundToggle';
import { TeamBadge, TeamColourDot, teamGradient } from '../components/TeamBadge';
import { PlayerPortrait } from '../components/PlayerPortrait';
import { AttributeBar, RatingRing } from '../components/AttributeBar';
import { CountdownRing } from '../components/CountdownRing';
import { Confetti } from '../components/Confetti';
import { ConnectionPill } from '../components/AppHeader';
import { ErrorPanel, FullPageLoader, Modal, RoleBadge, Spinner } from '../components/ui';
import { useRoom } from '../hooks/useRoom';
import { useNow } from '../hooks/useNow';
import { useAppStore } from '../store/appStore';
import { useRoomStore } from '../store/roomStore';
import { useSoundStore } from '../store/soundStore';
import { toast } from '../store/toastStore';
import { ApiClientError, errorMessage } from '../lib/backend';
import { playSfx } from '../lib/sfx';
import { auctionProgress, bidderMaxBid, eligibleBidders, requiredBid, validateBid } from '../../shared/bidding';
import { money, roleLabel, squadSize, TIER_TONE } from '../../shared/format';
import type { AuctionState, Franchise, Player, RoomState } from '../../shared/types';
import { ROLE_CATEGORY } from '../../shared/types';

function timerTotalFor(a: AuctionState, timerSec: number): number {
  if (a.phase === 'sold') return 2800;
  if (a.phase === 'unsold') return 2200;
  return timerSec * 1000;
}

/** Isolated 100ms clock so the rest of the broadcast screen does not re-render every tick. */
function AuctionClock({ auction, timerSec }: { auction: AuctionState; timerSec: number }) {
  const now = useNow(100);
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
  return <CountdownRing endsAt={auction.timerEndsAt} remainingMs={auction.timerRemainingMs} paused={paused && auction.phase === 'bidding'} totalMs={totalMs} now={now} size={108} label={label} />;
}

function shortRole(role: Player['primaryRole']): string {
  return ROLE_CATEGORY[role];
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
    const key = `${au.phase}:${au.nonce}`;
    let cancelled = false;
    let retry: number | undefined;
    let attempts = 0;
    const fire = () => {
      if (cancelled) return;
      setExpiredKey(key);
      void execute({ type: 'resolve_timer' })
        .then((next) => {
          if (cancelled) return;
          const na = next.auction;
          const same = next.status === 'auction' && `${na.phase}:${na.nonce}` === key && na.timerEndsAt !== null && Date.now() >= na.timerEndsAt && !na.paused;
          if (same && attempts < 10) {
            attempts += 1;
            retry = window.setTimeout(fire, 700);
          }
        })
        .catch(() => {
          if (!cancelled && attempts < 10) {
            attempts += 1;
            retry = window.setTimeout(fire, 900);
          }
        });
    };
    const delay = Math.max(0, au.timerEndsAt - Date.now()) + 30;
    const timer = window.setTimeout(fire, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retry !== undefined) window.clearTimeout(retry);
    };
  }, [state?.status, state?.auction?.phase, state?.auction?.nonce, state?.auction?.timerEndsAt, state?.auction?.paused, execute, state]);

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
      .slice(-12)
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
  const mySlotsLeft = Math.max(0, size - myPicks.length);
  const myMaxBid = myId ? bidderMaxBid(state, myId) : 0;
  const bidAmount = player ? requiredBid(state, player) : 0;
  const keyNow = `${a.phase}:${a.nonce}`;
  const isExpired = expiredKey === keyNow;
  const biddingOpen = a.phase === 'bidding' && !a.paused && !isExpired;

  const bidInfo =
    player && myId && a.phase === 'bidding'
      ? validateBid(state, myId, bidAmount, a.nonce, player.id, Date.now())
      : { ok: false as const, code: 'NOT_BIDDING', message: '' };
  // validateBid uses wall-clock time; `isExpired` is the local trigger for a closed clock.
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
    if (!myId) return 'You are watching this auction without a franchise.';
    if (a.phase !== 'bidding') return '';
    if (a.paused) return 'The host paused the auction. Bidding resumes when the host hits Resume.';
    if (isExpired) return 'The countdown has ended. Waiting for the server to confirm the result…';
    if (!bidInfo.ok) {
      if (bidInfo.code === 'ALREADY_HIGHEST') return 'You hold the highest bid. Other franchises can raise; you can only bid again after someone outbids you.';
      return bidInfo.message ?? '';
    }
    if (a.currentBid <= 0) return `No bids yet. Open the player at the base price of ${money(player?.basePrice ?? 0)}.`;
    return `Next valid bid is ${money(bidAmount)}${myId && bidAmount > myMaxBid ? '' : ''}. Every bid resets the ${timerSec}s countdown.`;
  })();

  const roleBlocked = (() => {
    if (!myId || !player) return null;
    if (myPicks.length >= size) return 'Your squad is already full.';
    return null;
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

  const hostAdvanceLabel = a.phase === 'bidding' ? (advanceArmed ? 'Tap again to close bidding' : a.currentBidderId ? 'Close bidding' : 'Close bidding (unsold)') : a.phase === 'needs_completion' ? 'Complete squads' : 'Next player';
  const sortedSales = [...a.sold].slice(-7).reverse();
  const sortedUnsold = [...a.unsold].slice(-5).reverse();

  return (
    <div className="relative min-h-[100dvh] bg-ink-950">
      {/* Arena glow + subtle grid */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(92,242,60,.12),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(245,178,26,.07),transparent_50%)]" />
      <div className="pointer-events-none fixed inset-0 bg-grid opacity-[0.35]" />

      {/* Broadcast header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-ink-950/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-5">
          <Logo compact />
          <span className="chip chip-red !border-red-400/35 !bg-red-500/15 !text-red-200">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-400" />
            </span>
            LIVE AUCTION
          </span>
          <span className="chip chip-slate font-mono tracking-[0.16em]">ROOM {state.code}</span>
          <ConnectionPill status={connection} />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 text-xs text-slate-400 sm:flex">
              <Users size={13} /> {state.franchises.length} franchises
            </span>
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
          <div className="order-last flex w-full items-center gap-3">
            <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              {a.round === 2 ? (
                <>
                  <RefreshCw size={12} className="text-gold-300" /> Round 2 · Re-auction
                </>
              ) : (
                <>
                  <Layers size={12} className="text-pitch-400" /> Round 1 · {state.settings.auctionMode === 'accelerated' ? 'Accelerated' : 'Open'} auction
                </>
              )}
            </span>
            <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
              <div className="h-full rounded-full bg-gradient-to-r from-pitch-500 via-pitch-400 to-gold-300 transition-[width] duration-500" style={{ width: `${progress.percent}%` }} />
            </div>
            <span className="mono shrink-0 text-[11px] font-bold text-slate-200">
              {a.currentPlayerId ? `LOT ${Math.min(a.index + 1, a.queue.length)} / ${a.queue.length}` : a.phase === 'needs_completion' ? 'SQUAD COMPLETION' : 'COMPLETE'}
            </span>
            <span className="hidden shrink-0 items-center gap-2 text-[11px] text-slate-400 md:flex">
              <span className="text-pitch-300">{a.sold.length} sold</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">{a.unsold.length} unsold</span>
            </span>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto grid max-w-[1600px] grid-cols-1 gap-3 px-3 py-3 sm:px-5 sm:py-4 xl:grid-cols-[285px_minmax(0,1fr)_320px]">
        {/* LEFT: franchises */}
        <aside className="order-2 space-y-3 xl:order-1">
          <div className="panel p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                <Wallet size={14} className="text-pitch-400" /> Franchises
              </h2>
              <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">{state.franchises.length}</span>
            </div>
            <p className="mt-1 text-[10px] text-slate-500">Purse, squad size and live status for every bidder.</p>
            <div className="mt-3 space-y-2">
              {state.franchises.map((f) => (
                <FranchiseRow key={f.id} franchise={f} state={state} isLeader={a.phase === 'bidding' && a.currentBidderId === f.id} isMine={f.userId === user?.id} isHostTeam={f.userId === state.hostId} passedNow={a.passed.includes(f.id)} size={size} />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.07] pt-3 text-[10px] text-slate-500">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-gold-400" /> Leading bid</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-pitch-400" /> Your franchise</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-600" /> Passed this lot</span>
            </div>
          </div>
          <div className="panel-soft hidden p-3.5 xl:block">
            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
              <ShieldAlert size={14} className="mt-0.5 shrink-0 text-gold-300" />
              Every bid is checked on the server: room membership, squad fit, budget reserve of ₹0.20 Cr per open slot, and the current bid nonce. Two teams can never buy the same player.
            </p>
          </div>
        </aside>

        {/* CENTER */}
        <section className="order-1 min-w-0 space-y-3 xl:order-2">
          {/* Host desk */}
          {isHost && (
            <div className="panel relative overflow-hidden p-3">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold-400/70 to-transparent" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-gold-200">
                  <Crown size={14} className="text-gold-300" /> Host desk <span className="hidden font-medium normal-case tracking-normal text-slate-500 sm:inline">· only you can see these controls</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {a.phase === 'bidding' && (
                    <button onClick={hostPause} disabled={!!hostPending} className="btn btn-ghost btn-sm" title={a.paused ? 'Resume the countdown' : 'Pause the countdown and lock bidding'}>
                      {hostPending === 'pause' || hostPending === 'resume' ? <Spinner className="h-3.5 w-3.5" /> : a.paused ? <Play size={13} /> : <Pause size={13} />}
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
                      {hostPending === 'advance' ? <Spinner className="h-3.5 w-3.5" /> : a.phase === 'bidding' ? <FastForward size={13} /> : a.phase === 'needs_completion' ? <Sparkles size={13} /> : <ArrowRight size={13} />}
                      {hostAdvanceLabel}
                    </button>
                  )}
                  <button onClick={() => setRestartOpen(true)} disabled={!!hostPending} className="btn btn-danger btn-sm" title="Cancel this auction and return everyone to the lobby">
                    <RotateCcw size={13} /> <span className="hidden sm:inline">Restart</span>
                  </button>
                </div>
              </div>
              {a.phase === 'bidding' && advanceArmed && (
                <p className="mt-2 text-[11px] text-gold-200">
                  Tap again within 3 seconds to close bidding. {a.currentBidderId ? `${franchiseById.get(a.currentBidderId)?.name ?? 'The leader'} buys ${player?.name ?? 'this player'} for ${money(a.currentBid)}.` : 'No bids — the player goes UNSOLD.'}
                </p>
              )}
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {player ? (
              <motion.div
                key={`${player.id}:${a.round}`}
                initial={{ opacity: 0, x: 30, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: -30, scale: 0.985 }}
                transition={{ duration: 0.26, ease: 'easeOut' }}
                className="space-y-3"
              >
                {/* Player card */}
                <div className="panel relative overflow-hidden">
                  <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-pitch-400/10 blur-3xl" />
                  <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5 sm:px-5">
                    <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-pitch-300">
                      <Megaphone size={13} /> On the block
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-lg bg-gradient-to-r ${TIER_TONE[player.tier] ?? TIER_TONE.Silver} px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.12em]`}>{player.tier}</span>
                      {a.round === 2 && <span className="chip chip-gold !px-2 !py-0.5 !text-[9px]">Round 2 · re-auction</span>}
                      {player.isCustom && <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">Custom player</span>}
                      {player.isSample && <span className="text-[9px] font-medium uppercase tracking-widest text-slate-500">Gameplay ratings</span>}
                    </div>
                  </div>

                  <div className="relative grid gap-4 p-4 sm:grid-cols-[220px_minmax(0,1fr)] sm:p-5 lg:grid-cols-[265px_minmax(0,1fr)]">
                    {/* Portrait */}
                    <div className="relative mx-auto h-[270px] w-full max-w-[320px] overflow-hidden rounded-2xl border border-white/10 bg-ink-950 sm:mx-0 sm:h-[350px] sm:max-w-none">
                      <PlayerPortrait player={player} className="h-full w-full" />
                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-ink-950 via-ink-950/70 to-transparent p-3 pt-12">
                        <div>
                          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-400">Overall rating</p>
                          <p className="display mt-0.5 text-3xl leading-none text-white">
                            {player.overall}
                            <span className="ml-1 text-sm text-slate-400">/ 99</span>
                          </p>
                        </div>
                        <RatingRing value={player.overall} size={58} />
                      </div>
                      <div className="absolute left-3 top-3 rounded-lg border border-white/10 bg-ink-950/75 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-300 backdrop-blur">
                        Lot {Math.min(a.index + 1, a.queue.length)}
                      </div>
                    </div>

                    {/* Bio + attributes */}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <RoleBadge role={player.primaryRole} />
                        <span className="chip chip-gold !px-2 !py-0.5 !text-[10px]">{player.playStyle}</span>
                        {player.secondaryRole && (
                          <span className="chip chip-slate !px-2 !py-0.5 !text-[10px]">
                            + {ROLE_CATEGORY[player.secondaryRole]}
                          </span>
                        )}
                        <span className={`chip !px-2 !py-0.5 !text-[10px] ${player.nationality === 'India' ? 'chip-green' : 'chip-gold'}`}>{player.nationality === 'India' ? 'Indian' : 'Overseas'}</span>
                      </div>
                      <h1 className="display mt-2 break-words text-[42px] leading-[0.9] text-white sm:text-5xl xl:text-[56px]">{player.name}</h1>
                      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                        <span className="font-semibold text-slate-300">{player.country}</span>
                        <span className="text-slate-600">·</span>
                        <span>{player.battingStyle}</span>
                        <span className="text-slate-600">·</span>
                        <span>{player.bowlingStyle}</span>
                      </p>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="rounded-xl border border-gold-400/20 bg-gold-400/[0.06] px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-gold-300/80">Base price</p>
                          <p className="mono mt-0.5 text-lg font-bold text-gold-200">{money(player.basePrice)}</p>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Category</p>
                          <p className="mt-0.5 truncate text-sm font-bold text-slate-100">{player.category}</p>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2.5">
                        <AttributeBar label="Batting" value={player.batting} compact />
                        <AttributeBar label="Bowling" value={player.bowling} compact />
                        <AttributeBar label="Power hitting" value={player.power} compact />
                        <AttributeBar label="Strike rotation" value={player.rotation} compact />
                        <AttributeBar label="Pace bowling" value={player.pace} compact />
                        <AttributeBar label="Spin bowling" value={player.spin} compact />
                        <AttributeBar label="Fielding" value={player.fielding} compact />
                        <AttributeBar label="Wicketkeeping" value={player.keeping} compact />
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {[
                          ['Form', player.form],
                          ['Consistency', player.consistency],
                          ['Experience', player.experience],
                        ].map(([label, value]) => (
                          <span key={label as string} className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[10px] text-slate-400">
                            {label} <span className="mono ml-1 font-bold text-slate-100">{value}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bid + timer */}
                <div className="panel relative overflow-hidden p-4 sm:p-5">
                  <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-gold-400/[0.07] to-transparent" />
                  <div className="relative flex items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">
                        {a.currentBid > 0 ? 'Current highest bid' : a.phase === 'bidding' ? 'Opening price' : 'Final price'}
                      </p>
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.p
                          key={`${a.nonce}:${a.currentBid > 0 ? a.currentBid : `base-${player.id}`}`}
                          initial={{ opacity: 0, y: 14, scale: 1.08 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -10, position: 'absolute' }}
                          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                          className={`display mono mt-0.5 text-5xl leading-none sm:text-6xl xl:text-7xl ${a.currentBid > 0 ? 'text-gold-grad' : 'text-white'}`}
                          aria-live="polite"
                        >
                          {money(a.currentBid > 0 ? a.currentBid : player.basePrice)}
                        </motion.p>
                      </AnimatePresence>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {a.currentBidderId ? (
                          (() => {
                            const leader = franchiseById.get(a.currentBidderId);
                            if (!leader) return null;
                            return (
                              <motion.span key={leader.id + a.nonce} initial={{ scale: 1.08 }} animate={{ scale: 1 }} className="inline-flex items-center gap-2 rounded-xl border border-gold-400/35 bg-gold-400/10 px-2.5 py-1.5 text-xs font-bold text-gold-100">
                                <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-gold-300/80">Leading</span>
                                <TeamColourDot color={leader.color} />
                                {leader.name}
                                {leader.userId === user?.id && <span className="chip chip-green !px-1.5 !py-0 !text-[8px]">YOU</span>}
                              </motion.span>
                            );
                          })()
                        ) : (
                          <span className="chip chip-slate">
                            <Hand size={11} /> No bids yet — awaiting an opening bid
                          </span>
                        )}
                        {a.phase === 'bidding' && (
                          <span className="text-[11px] text-slate-500">
                            {a.currentBidderId ? `${eligible} team${eligible === 1 ? '' : 's'} can still bid` : `${eligible} team${eligible === 1 ? '' : 's'} can open`}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-center">
                      <AuctionClock auction={a} timerSec={timerSec} />
                      <p className="mt-1.5 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">
                        {a.paused && a.phase === 'bidding' ? 'Auction paused' : a.phase === 'bidding' ? `Resets to ${timerSec}s on every bid` : a.phase === 'sold' ? 'SOLD confirmed' : a.phase === 'unsold' ? 'No bids' : ''}
                      </p>
                    </div>
                  </div>

                  {a.paused && a.phase === 'bidding' && (
                    <div className="relative mt-4 flex items-center gap-2.5 rounded-xl border border-gold-400/30 bg-gold-400/[0.08] px-3.5 py-2.5 text-xs font-semibold text-gold-100">
                      <AlertTriangle size={15} className="text-gold-300" /> Auction paused by the host. Bidding is locked and the clock is frozen at {Math.ceil(Math.max(0, a.timerRemainingMs) / 1000)}s.
                    </div>
                  )}
                </div>

                {/* Bidding controls */}
                <div className="panel p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {userFranchise ? (
                        <>
                          <TeamBadge shortName={userFranchise.shortName} color={userFranchise.color} size={34} />
                          <div className="min-w-0">
                            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Bidding as</p>
                            <p className="truncate text-sm font-bold text-white">{userFranchise.name}</p>
                          </div>
                        </>
                      ) : (
                        <p className="text-sm font-semibold text-slate-300">Spectating</p>
                      )}
                    </div>
                    {userFranchise && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <span className="text-slate-400">
                          Purse <span className="mono font-bold text-white">{money(userFranchise.purseRemaining)}</span>
                        </span>
                        <span className="text-slate-400">
                          Max bid <span className="mono font-bold text-pitch-300">{money(Math.max(0, myMaxBid))}</span>
                        </span>
                        <span className="text-slate-400">
                          Squad{' '}
                          <span className="mono font-bold text-white">
                            {myPicks.length}/{size}
                          </span>
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <motion.button
                      onClick={placeBid}
                      disabled={!canBid || bidPending || !!hostPending}
                      whileTap={canBid ? { scale: 0.985 } : undefined}
                      className={`btn btn-lg relative min-h-[60px] w-full overflow-hidden text-base sm:text-lg ${canBid ? 'btn-gold animate-glow' : 'btn-ghost !cursor-not-allowed !opacity-60'}`}
                      title={!canBid && statusMessage ? statusMessage : canBid ? `Place the next valid bid of ${money(bidAmount)}` : undefined}
                    >
                      {bidPending ? <Spinner className="h-5 w-5 text-ink-950" /> : canBid ? <Gavel size={22} /> : <Ban size={18} />}
                      <span className="min-w-0 truncate">{bidPending ? 'Sending bid…' : bidButtonLabel}</span>
                      {canBid && !bidPending && (
                        <span className="mono ml-1 hidden rounded-lg bg-ink-950/15 px-2 py-0.5 text-xs font-bold text-ink-950/80 sm:inline">
                          {a.currentBid > 0 ? 'RAISE' : 'OPEN'}
                        </span>
                      )}
                    </motion.button>
                    <button
                      onClick={passBid}
                      disabled={!canPass || !!hostPending || bidPending}
                      className={`btn btn-lg min-h-[60px] sm:min-w-[150px] ${passArmed ? 'btn-danger' : 'btn-ghost'}`}
                      title={!canPass ? passDisabledReason || (passed ? 'You passed on this player this round.' : leading ? 'You hold the highest bid and cannot pass.' : 'Passing is not available now.') : 'Pass on this player. Passing is final for this round.'}
                    >
                      {hostPending === 'pass' ? <Spinner className="h-4 w-4" /> : <Hand size={18} />}
                      {passArmed ? 'Tap again to confirm' : passed ? 'Passed' : 'Pass'}
                    </button>
                  </div>

                  {passed && a.phase === 'bidding' && !leading && (
                    <p className="mt-2.5 flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-[11px] text-slate-400">
                      <Ban size={12} /> You passed on {player.name} this round. {a.round === 1 ? 'If nobody buys them, they may return in Round 2.' : 'They will go to squad completion if still needed.'}
                    </p>
                  )}
                  {!passed && statusMessage && (
                    <p className={`mt-2.5 text-[11px] leading-relaxed ${!bidInfo.ok && !canBid && a.phase === 'bidding' && !a.paused && !isExpired && myId ? 'text-gold-200' : 'text-slate-400'}`}>{statusMessage}</p>
                  )}
                  {roleBlocked && !statusMessage && <p className="mt-2.5 text-[11px] text-gold-200">{roleBlocked}</p>}
                  <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                    Increments: below ₹1 Cr {money(state.settings.increments.below1)} · ₹1–5 Cr {money(state.settings.increments.from1to5)} · ₹5–10 Cr {money(state.settings.increments.from5to10)} · above ₹10 Cr {money(state.settings.increments.above10)}. Your purse always keeps ₹0.20 Cr for each remaining squad slot.
                    {!canBid && a.phase === 'bidding' && !a.paused && !isExpired && bidInfo.code === 'INSUFFICIENT_BUDGET' && player ? ` You can bid up to ${money(Math.max(0, myMaxBid))} on this player.` : ''}
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.div key="completion" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="panel relative overflow-hidden p-7 text-center sm:p-10">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-gold-400/30 bg-gold-400/10 text-gold-300">
                  <Sparkles size={28} />
                </div>
                <h2 className="display mt-4 text-4xl text-white sm:text-5xl">SQUADS NEED A FINAL TOUCH</h2>
                <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
                  {a.phase === 'needs_completion'
                    ? 'All lots have been presented, but some franchises are still short of players and automatic completion is switched off. The host can allocate eligible unsold players first, then generated replacements at ₹0.20 Cr, keeping every budget and role rule valid.'
                    : 'The auction is wrapping up.'}
                </p>
                {a.phase === 'needs_completion' && isHost ? (
                  <button onClick={hostAdvance} disabled={!!hostPending} className="btn btn-gold btn-lg mx-auto mt-5">
                    {hostPending === 'advance' ? <Spinner className="h-5 w-5 text-ink-950" /> : <Sparkles size={19} />}
                    {hostPending === 'advance' ? 'Completing squads…' : 'Allocate players and complete squads'}
                  </button>
                ) : (
                  <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-xs text-slate-300">
                    <Clock3 size={14} className="text-gold-300" /> Waiting for the host to complete squads…
                  </p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* RIGHT: history */}
        <aside className="order-3 space-y-3">
          <div className="panel p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                <Gavel size={14} className="text-gold-300" /> Live bidding
              </h2>
              {a.currentPlayerId && <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">{liveBids.length} bid{liveBids.length === 1 ? '' : 's'}</span>}
            </div>
            <div className="mt-3 space-y-1.5">
              <AnimatePresence initial={false}>
                {liveBids.length === 0 ? (
                  <p key="empty" className="rounded-xl border border-dashed border-white/10 px-3 py-5 text-center text-[11px] leading-relaxed text-slate-500">
                    No bids yet for this lot.<br />
                    {a.phase === 'bidding' ? 'The first bid opens at the base price.' : ''}
                  </p>
                ) : (
                  liveBids.map((b, i) => {
                    const f = franchiseById.get(b.franchiseId);
                    if (!f) return null;
                    return (
                      <motion.div
                        key={b.id}
                        layout
                        initial={{ opacity: 0, y: -10, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.2 }}
                        className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 ${i === 0 ? 'border-gold-400/35 bg-gold-400/[0.08]' : 'border-white/[0.05] bg-white/[0.025]'}`}
                      >
                        <span className="mono flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[9px] font-bold text-slate-400">{liveBids.length - i}</span>
                        <TeamColourDot color={f.color} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">{f.shortName}</p>
                          <p className="truncate text-[9px] text-slate-500">{f.name}</p>
                        </div>
                        <span className={`mono shrink-0 text-xs font-bold ${i === 0 ? 'text-gold-200' : 'text-slate-300'}`}>{money(b.amount)}</span>
                      </motion.div>
                    );
                  })
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="panel p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                <Trophy size={14} className="text-pitch-400" /> Players sold
              </h2>
              <span className="chip chip-green !px-2 !py-0.5 !text-[9px]">{a.sold.length}</span>
            </div>
            <div className="mt-3 space-y-1.5">
              {sortedSales.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-slate-500">No players sold yet.</p>
              ) : (
                sortedSales.map((s) => {
                  const p = playerById.get(s.playerId);
                  const f = franchiseById.get(s.franchiseId);
                  if (!p || !f) return null;
                  return (
                    <div key={`${s.playerId}-${s.round}-${s.at}`} className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.025] px-2.5 py-2">
                      <CheckCircle2 size={13} className="shrink-0 text-pitch-400" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-100">{p.name}</p>
                        <p className="flex items-center gap-1.5 truncate text-[9px] text-slate-500">
                          <TeamColourDot color={f.color} /> {f.shortName} · Round {s.round}
                        </p>
                      </div>
                      <span className="mono shrink-0 text-[11px] font-bold text-gold-200">{money(s.price)}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="panel p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-300">
                <XCircle size={14} className="text-slate-500" /> Unsold
              </h2>
              <span className="chip chip-slate !px-2 !py-0.5 !text-[9px]">{a.unsold.length}</span>
            </div>
            <div className="mt-3 space-y-1.5">
              {sortedUnsold.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-[11px] text-slate-500">No unsold players yet.</p>
              ) : (
                sortedUnsold.map((u, i) => {
                  const p = playerById.get(u.playerId);
                  if (!p) return null;
                  return (
                    <div key={`${u.playerId}-${u.round}-${u.at}-${i}`} className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.02] px-2.5 py-2">
                      <XCircle size={13} className="shrink-0 text-slate-500" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-300">{p.name}</p>
                        <p className="text-[9px] text-slate-500">
                          {roleLabel(p.primaryRole)} · Round {u.round}
                        </p>
                      </div>
                      <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">{u.round === 1 ? 'Re-auction' : 'No bids'}</span>
                    </div>
                  );
                })
              )}
            </div>
            <p className="mt-3 flex items-start gap-1.5 border-t border-white/[0.06] pt-2.5 text-[10px] leading-relaxed text-slate-500">
              <History size={12} className="mt-0.5 shrink-0" /> Round 1 unsold players return in Round 2 if a franchise can still fit and afford them. Remaining gaps are filled at squad completion.
            </p>
          </div>
        </aside>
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
              className="relative w-full max-w-2xl overflow-hidden rounded-[28px] border border-gold-400/45 bg-gradient-to-b from-[#1a1405] via-ink-900 to-ink-950 p-6 text-center shadow-[0_0_100px_-20px_rgba(245,178,26,.65)] sm:p-9"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-gold-300 to-transparent" />
              <div className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-[0.32em] text-gold-300/80">
                <Sparkles size={13} /> Auction result <Sparkles size={13} />
              </div>
              <motion.h2
                initial={{ scale: 2.2, opacity: 0, letterSpacing: '0.25em' }}
                animate={{ scale: 1, opacity: 1, letterSpacing: '0.06em' }}
                transition={{ delay: 0.06, type: 'spring', stiffness: 260, damping: 18 }}
                className="display mt-1 text-[92px] leading-[0.88] text-gold-grad drop-shadow-[0_8px_30px_rgba(245,178,26,.35)] sm:text-[132px]"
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
                <div className="mx-auto mt-5 flex max-w-lg flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 sm:flex-row sm:justify-between">
                  <div className="flex items-center gap-2.5">
                    <TeamBadge shortName={soldFranchise.shortName} color={soldFranchise.color} size={40} />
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
              className="relative w-full max-w-xl overflow-hidden rounded-[28px] border border-white/15 bg-gradient-to-b from-ink-800 via-ink-900 to-ink-950 p-6 text-center shadow-[0_0_90px_-25px_rgba(148,163,184,.4)] sm:p-9"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-slate-400/70 to-transparent" />
              <div className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-[0.32em] text-slate-400">
                <XCircle size={13} /> Auction result
              </div>
              <motion.h2
                initial={{ scale: 1.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.05, type: 'spring', stiffness: 240, damping: 20 }}
                className="display mt-1 text-[84px] leading-[0.88] text-slate-200 sm:text-[118px]"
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
                <p className="mx-auto mt-5 max-w-md rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-slate-300">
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

      <span className="hidden">
        <Zap size={1} />
      </span>
    </div>
  );
}

function FranchiseRow({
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
  const slotsLeft = Math.max(0, size - picks.length);
  return (
    <motion.div
      layout
      className={`relative overflow-hidden rounded-2xl border p-2.5 transition-colors ${
        isLeader ? 'border-gold-400/60 bg-gold-400/[0.08] shadow-[0_0_24px_-10px_rgba(245,178,26,.7)]' : isMine ? 'border-pitch-400/45 bg-pitch-400/[0.05]' : 'border-white/[0.06] bg-white/[0.025]'
      } ${passedNow && !isLeader ? 'opacity-55' : ''}`}
    >
      <div className="absolute inset-y-0 left-0 w-[3px]" style={{ background: teamGradient(franchise.color) }} />
      <div className="flex items-center gap-2.5 pl-1">
        <TeamBadge shortName={franchise.shortName} color={franchise.color} size={34} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-xs font-extrabold text-white">{franchise.name}</p>
            {isHostTeam && (
              <span title="Host" className="shrink-0">
                <Crown size={11} className="text-gold-300" />
              </span>
            )}
          </div>
          <p className="truncate text-[9px] text-slate-500">
            {franchise.ownerName} {isMine && <span className="font-bold text-pitch-300">· YOU</span>}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`mono text-xs font-bold leading-tight ${isLeader ? 'text-gold-200' : 'text-slate-100'}`}>{money(franchise.purseRemaining)}</p>
          <p className="text-[9px] text-slate-500">left</p>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 pl-1">
        <div className="flex items-center gap-[3px]" title={`${picks.length} of ${size} squad slots filled`}>
          {Array.from({ length: size }, (_, i) => (
            <span key={i} className={`h-1.5 rounded-full transition-all ${i < picks.length ? 'w-2.5 bg-pitch-400' : i === picks.length ? 'w-2.5 bg-white/25' : 'w-1.5 bg-white/10'}`} />
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isLeader && (
            <span className="inline-flex items-center gap-1 rounded-md border border-gold-400/40 bg-gold-400/15 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-gold-200">
              <span className="h-1 w-1 animate-ping rounded-full bg-gold-300" /> Leading
            </span>
          )}
          {passedNow && !isLeader && <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-slate-400">Passed</span>}
          {slotsLeft === 0 && !passedNow && !isLeader && (
            <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-pitch-300">
              <CheckCircle2 size={10} /> Full
            </span>
          )}
          {!passedNow && slotsLeft > 0 && !isLeader && (
            <span className="mono text-[9px] font-semibold text-slate-400">
              {picks.length}/{size}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}
