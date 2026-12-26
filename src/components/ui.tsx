import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Loader2, Sword, Zap, Sparkles, Hand, Inbox } from 'lucide-react';
import type { Role } from '../../shared/types';
import { ROLE_LABEL, ROLE_CATEGORY } from '../../shared/types';
import { roleTone } from '../../shared/format';

export function Spinner({ className = 'h-5 w-5', label }: { className?: string; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2" role="status" aria-live="polite">
      <Loader2 className={`${className} animate-spin text-pitch-400`} />
      {label && <span className="text-sm text-slate-400">{label}</span>}
    </span>
  );
}

export function FullPageLoader({ title = 'Loading the arena…', sub }: { title?: string; sub?: string }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="relative">
        <div className="absolute inset-0 rounded-full bg-pitch-400/20 blur-2xl" />
        <Spinner className="relative h-9 w-9" />
      </div>
      <div>
        <p className="text-base font-semibold text-white">{title}</p>
        {sub && <p className="mt-1 text-sm text-slate-400">{sub}</p>}
      </div>
    </div>
  );
}

export function RoleIcon({ role, size = 13 }: { role: Role; size?: number }) {
  if (role === 'BAT') return <Sword size={size} />;
  if (role === 'BOWL') return <Zap size={size} />;
  if (role === 'AR') return <Sparkles size={size} />;
  return <Hand size={size} />;
}

export function RoleBadge({ role, short = false, className = '' }: { role: Role; short?: boolean; className?: string }) {
  return (
    <span className={`chip ${roleTone(role)} ${className}`} title={ROLE_CATEGORY[role]}>
      <RoleIcon role={role} size={11} />
      {short ? role : ROLE_LABEL[role]}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'lg',
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <div className="absolute inset-0 bg-ink-950/80 backdrop-blur-md" onClick={onClose} aria-hidden="true" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === 'string' ? title : 'Dialog'}
            className={`relative flex max-h-[92vh] w-full ${widths[size]} flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-gradient-to-b from-ink-800 to-ink-950 shadow-[0_40px_100px_-20px_rgba(0,0,0,.9)] sm:rounded-3xl`}
            initial={{ opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 340, damping: 30 }}
          >
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-pitch-400/60 to-transparent" />
            {(title || subtitle) && (
              <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-5 py-4 sm:px-6">
                <div>
                  {title && <h2 className="text-lg font-bold text-white sm:text-xl">{title}</h2>}
                  {subtitle && <p className="mt-1 text-xs text-slate-400 sm:text-sm">{subtitle}</p>}
                </div>
                <button onClick={onClose} className="btn btn-ghost btn-sm -mr-1 mt-0.5 shrink-0 p-2" aria-label="Close dialog">
                  <X size={17} />
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
            {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.07] bg-ink-950/50 px-5 py-3.5 sm:px-6">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function EmptyState({ title, text, icon }: { title: string; text?: string; icon?: ReactNode }) {
  return (
    <div className="panel-soft flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-slate-400">
        {icon ?? <Inbox size={22} />}
      </div>
      <p className="font-semibold text-white">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-400">{text}</p>}
    </div>
  );
}

export function ErrorPanel({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center px-6 text-center">
      <div className="panel w-full p-7">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-red-400/30 bg-red-500/10 text-3xl">⚠️</div>
        <h1 className="display text-3xl text-white">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{message}</p>
        {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
      </div>
    </div>
  );
}

export function ProgressBar({ value, className = '', tone = 'green' }: { value: number; className?: string; tone?: 'green' | 'gold' | 'red' | 'blue' }) {
  const tones = {
    green: 'from-pitch-400 to-emerald-500',
    gold: 'from-gold-300 to-gold-500',
    red: 'from-red-400 to-rose-600',
    blue: 'from-sky-400 to-blue-500',
  };
  return (
    <div className={`h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07] ${className}`}>
      <div className={`h-full rounded-full bg-gradient-to-r ${tones[tone]} transition-[width] duration-500`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (next: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ?? 'Toggle'}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-pitch-400/60 ${
        checked ? 'border-pitch-400/50 bg-pitch-500/80' : 'border-white/15 bg-white/10'
      } disabled:opacity-40`}
    >
      <span className={`absolute top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-all duration-200 ${checked ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  );
}
