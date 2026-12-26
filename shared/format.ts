import type { Pitch, Role, SquadFormat } from './types.ts';

export const CRORE = 100; // 1 Crore = 100 Lakh
export const MIN_BASE_PRICE = 20; // ₹0.20 Cr, also the reserve kept for each open squad slot

/** Format an amount stored in lakh as Indian cricket currency. */
export function money(lakhs: number, withDecimals = true): string {
  const cr = lakhs / CRORE;
  return `₹${cr.toLocaleString('en-IN', {
    minimumFractionDigits: withDecimals ? 2 : 0,
    maximumFractionDigits: withDecimals ? 2 : 0,
  })} Cr`;
}

/** Compact display for very tight spaces (still Crore, never millions). */
export function moneyShort(lakhs: number): string {
  return `₹${(lakhs / CRORE).toFixed(2)} Cr`;
}

/** Convert Crore entered by the host to integer lakh. */
export function croreToLakh(cr: number): number {
  return Math.round(cr * CRORE);
}

export function lakhToCrore(lakhs: number): number {
  return lakhs / CRORE;
}

export function oversFromBalls(balls: number): string {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

export function ballsFromOvers(overs: number): number {
  return Math.round(overs * 6);
}

export function runRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return (runs * 6) / balls;
}

export function formatNRR(nrr: number): string {
  const sign = nrr >= 0 ? '+' : '';
  return `${sign}${nrr.toFixed(3)}`;
}

export function formatOversLabel(overs: number): string {
  return overs === 1 ? '1 over' : `${overs} overs`;
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function roman(n: number): string {
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n - 1] ?? String(n);
}

export function squadSize(format: SquadFormat): number {
  return format === '5v5' ? 5 : 11;
}

export function oversForFormat(format: SquadFormat): number {
  return format === '5v5' ? 5 : 20;
}

export function maxOversPerBowler(format: SquadFormat): number {
  return format === '5v5' ? 2 : 4;
}

export function roleLabel(role: Role): string {
  return { BAT: 'Batter', BOWL: 'Bowler', AR: 'All-rounder', WK: 'Wicketkeeper' }[role];
}

export function roleTone(role: Role): string {
  return {
    BAT: 'bg-sky-400/15 text-sky-300 border-sky-400/30',
    BOWL: 'bg-rose-400/15 text-rose-300 border-rose-400/30',
    AR: 'bg-gold-400/15 text-gold-300 border-gold-400/30',
    WK: 'bg-pitch-400/15 text-pitch-300 border-pitch-400/30',
  }[role];
}

export const PITCH_META: Record<Pitch, { label: string; short: string; blurb: string; accent: string }> = {
  flat: {
    label: 'Flat Pitch',
    short: 'Batting paradise',
    blurb: 'True bounce and fast outfields. Big totals, power hitters thrive, and bowlers need perfect execution.',
    accent: '#f5b21a',
  },
  balanced: {
    label: 'Balanced Pitch',
    short: 'Even contest',
    blurb: 'A little for everyone. Technique, partnerships, consistency and smart bowling changes decide games.',
    accent: '#5cf23c',
  },
  bowler: {
    label: 'Bowler-Friendly Pitch',
    short: 'Hostile conditions',
    blurb: 'Seam, swing and grip. Low totals and collapses are in play. A quality attack can defend anything.',
    accent: '#38bdf8',
  },
};

export const TIER_TONE: Record<string, string> = {
  Marquee: 'from-gold-300 to-gold-600 text-ink-950',
  Platinum: 'from-slate-200 to-slate-400 text-ink-950',
  Gold: 'from-amber-300 to-amber-600 text-ink-950',
  Silver: 'from-slate-400 to-slate-600 text-white',
  Emerging: 'from-emerald-300 to-emerald-600 text-ink-950',
};

export function shortNameOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}
