import type { GameSettings, Role } from '../../shared/types';
import { MIN_BASE_PRICE, squadSize } from '../../shared/format';
import { COMPOSITION_PRESETS } from '../../shared/bidding';

export const ROLE_ORDER: Role[] = ['BAT', 'BOWL', 'AR', 'WK'];

export function compositionTotal(s: Pick<GameSettings, 'composition' | 'flexible'>): number {
  return s.composition.BAT + s.composition.BOWL + s.composition.AR + s.composition.WK + s.flexible;
}

/** Client-side pre-check for instant feedback. The server repeats every check. */
export function validateSettingsClient(settings: GameSettings, teamCount = 0): string | null {
  const size = squadSize(settings.format);
  const total = compositionTotal(settings);
  if (total !== size) {
    return `Squad composition adds up to ${total}. It must equal exactly ${size}. Adjust a role count or flexible slots.`;
  }
  if (compositionTotal({ composition: settings.composition, flexible: 0 }) > size) return 'Role counts are too high for this squad size.';
  const minTimer = settings.auctionMode === 'accelerated' ? 3 : 5;
  const maxTimer = settings.auctionMode === 'accelerated' ? 20 : 60;
  if (!Number.isInteger(settings.bidTimerSec) || settings.bidTimerSec < minTimer || settings.bidTimerSec > maxTimer) {
    return `Countdown must be between ${minTimer} and ${maxTimer} seconds for ${settings.auctionMode} auctions.`;
  }
  for (const key of ['below1', 'from1to5', 'from5to10', 'above10'] as const) {
    const v = settings.increments[key];
    if (!Number.isInteger(v) || v < 1 || v > 500) return 'Every bid increment must be between ₹0.01 Cr and ₹5.00 Cr.';
  }
  if (!Number.isInteger(settings.purse) || settings.purse < size * MIN_BASE_PRICE || settings.purse > 100000) {
    return `Starting purse must be at least ₹${((size * MIN_BASE_PRICE) / 100).toFixed(2)} Cr.`;
  }
  if (!Number.isInteger(settings.maxTeams) || settings.maxTeams < 2 || settings.maxTeams > 8) return 'Maximum franchises must be between 2 and 8.';
  if (settings.maxTeams < teamCount) return `You already have ${teamCount} franchises. Maximum franchises cannot be lower than that.`;
  return null;
}

/** Reset the composition to the suggested layout for a squad format. */
export function presetComposition(format: '5v5' | '11v11'): { composition: Record<Role, number>; flexible: number } {
  const preset = COMPOSITION_PRESETS[format];
  return {
    composition: {
      BAT: preset.composition.BAT,
      BOWL: preset.composition.BOWL,
      AR: preset.composition.AR,
      WK: preset.composition.WK,
    },
    flexible: preset.flexible,
  };
}

export function formatCrFromLakh(lakh: number): string {
  return (lakh / 100).toFixed(2);
}
