import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CircleUserRound, Wifi, WifiOff, Radio } from 'lucide-react';
import { Logo } from './Logo';
import { SoundToggle } from './SoundToggle';
import { useAppStore } from '../store/appStore';
import { useRoomStore } from '../store/roomStore';
import { initials } from '../../shared/format';

export function ConnectionPill({ status }: { status: string }) {
  if (status === 'live') {
    return (
      <span className="chip chip-green" title="Live updates are connected">
        <Wifi size={11} /> Live
      </span>
    );
  }
  if (status === 'offline') {
    return (
      <span className="chip chip-red" title="Connection lost">
        <WifiOff size={11} /> Offline
      </span>
    );
  }
  return (
    <span className="chip chip-gold" title="Reconnecting to live updates">
      <Radio size={11} className="animate-pulse" /> {status === 'connecting' ? 'Connecting' : 'Reconnecting'}
    </span>
  );
}

export function AppHeader({ backTo, backLabel = 'Back', showRoom = true }: { backTo?: string; backLabel?: string; showRoom?: boolean }) {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const state = useRoomStore((s) => s.state);
  const connection = useRoomStore((s) => s.connection);
  const active = state && ['auction', 'tournament', 'complete'].includes(state.status);

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950/75 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1500px] items-center gap-3 px-3 sm:px-5 lg:px-8">
        {backTo ? (
          <button onClick={() => navigate(backTo)} className="btn btn-ghost btn-sm shrink-0 p-2" aria-label={backLabel}>
            <ArrowLeft size={17} />
            <span className="hidden md:inline">{backLabel}</span>
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <Logo compact />
        </div>
        {showRoom && state && (
          <div className="hidden items-center gap-2 sm:flex">
            <Link to={`/lobby/${state.code}`} className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 font-mono text-xs font-bold tracking-[0.18em] text-pitch-300 transition hover:border-pitch-400/40 md:inline-flex">
              ROOM {state.code}
            </Link>
            {active && <ConnectionPill status={connection} />}
          </div>
        )}
        <SoundToggle />
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] py-1 pl-1 pr-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-pitch-400/80 to-emerald-700 text-[11px] font-extrabold text-ink-950">
            {user?.name && user.name !== 'Guest' ? initials(user.name) : <CircleUserRound size={16} />}
          </span>
          <span className="hidden max-w-[110px] truncate text-xs font-semibold text-slate-200 sm:block">{user?.name ?? 'Guest'}</span>
        </div>
      </div>
    </header>
  );
}

export function PageContainer({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1500px] px-3 pb-20 pt-5 sm:px-5 lg:px-8 ${className}`}>{children}</div>;
}
