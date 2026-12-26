import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, Sparkles, X } from 'lucide-react';
import { useToastStore } from '../store/toastStore';

const TONES = {
  info: { ring: 'border-sky-400/30', bg: 'bg-sky-500/10', icon: <Info size={17} className="text-sky-300" /> },
  success: { ring: 'border-pitch-400/30', bg: 'bg-pitch-500/10', icon: <CheckCircle2 size={17} className="text-pitch-300" /> },
  error: { ring: 'border-red-400/35', bg: 'bg-red-500/10', icon: <AlertTriangle size={17} className="text-red-300" /> },
  gold: { ring: 'border-gold-400/35', bg: 'bg-gold-400/10', icon: <Sparkles size={17} className="text-gold-300" /> },
};

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[150] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-auto sm:right-5 sm:top-20 sm:items-end" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const tone = TONES[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.2 }}
              className={`pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-2xl border ${tone.ring} ${tone.bg} bg-ink-900/95 px-3.5 py-3 shadow-[0_18px_45px_-15px_rgba(0,0,0,.8)] backdrop-blur-xl`}
              role="alert"
            >
              <span className="mt-0.5 shrink-0">{tone.icon}</span>
              <p className="flex-1 text-[13px] font-medium leading-snug text-slate-100">{t.message}</p>
              <button onClick={() => dismiss(t.id)} className="-mr-1 rounded-lg p-1 text-slate-500 transition hover:bg-white/10 hover:text-white" aria-label="Dismiss message">
                <X size={14} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
