import type { AuctionState, BidIncrements, Franchise, GameSettings, Player, RoomState, SquadPick } from './types.ts';
import { MIN_BASE_PRICE, clamp, squadSize } from './format.ts';

export const DEFAULT_INCREMENTS: BidIncrements = {
  below1: 5, // ₹0.05 Cr
  from1to5: 10, // ₹0.10 Cr
  from5to10: 20, // ₹0.20 Cr
  above10: 25, // ₹0.25 Cr
};

export const DEFAULT_SETTINGS: GameSettings = {
  format: '11v11',
  composition: { BAT: 4, BOWL: 3, AR: 2, WK: 1 },
  flexible: 1,
  auctionMode: 'open',
  purse: 10000, // ₹100.00 Cr
  bidTimerSec: 15,
  increments: { ...DEFAULT_INCREMENTS },
  autoComplete: true,
  maxTeams: 8,
  playoffTeams: 4,
  pitch: 'balanced',
};

export const FAST_SETTINGS = {
  bidTimerSec: 8,
  increments: { below1: 10, from1to5: 25, from5to10: 50, above10: 100 },
};

export const COMPOSITION_PRESETS: Record<'5v5' | '11v11', { composition: Record<string, number>; flexible: number }> = {
  '5v5': { composition: { BAT: 2, BOWL: 1, AR: 1, WK: 1 }, flexible: 0 },
  '11v11': { composition: { BAT: 4, BOWL: 3, AR: 2, WK: 1 }, flexible: 1 },
};

/** Increment for the NEXT bid, given the current highest bid in lakh. */
export function incrementFor(currentBid: number, inc: BidIncrements): number {
  if (currentBid <= 0) return 0;
  if (currentBid < 100) return inc.below1;
  if (currentBid < 500) return inc.from1to5;
  if (currentBid < 1000) return inc.from5to10;
  return inc.above10;
}

export function nextBidAmount(currentBid: number, basePrice: number, inc: BidIncrements): number {
  if (currentBid <= 0) return basePrice;
  return currentBid + incrementFor(currentBid, inc);
}

export function bidIncrementLabel(inc: BidIncrements): string {
  return `₹0.05 Cr / ₹0.10 Cr / ₹0.20 Cr / ₹0.25 Cr`;
}

export interface BidValidity {
  ok: boolean;
  code?: string;
  message?: string;
}

export function picksOf(state: RoomState, franchiseId: string): SquadPick[] {
  return state.squads[franchiseId] ?? [];
}

export function slotsLeft(state: RoomState, franchiseId: string): number {
  return Math.max(0, squadSize(state.settings.format) - picksOf(state, franchiseId).length);
}

export function roleCounts(state: RoomState, franchiseId: string): Record<string, number> {
  const counts: Record<string, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
  for (const pick of picksOf(state, franchiseId)) {
    const p = state.roster.find((x) => x.id === pick.playerId);
    if (p) counts[p.primaryRole] = (counts[p.primaryRole] ?? 0) + 1;
  }
  return counts;
}

export interface NeedsBreakdown {
  fixed: Record<string, number>;
  flexLeft: number;
  totalLeft: number;
}

/** What a squad still needs, respecting fixed role quotas and flexible slots. */
export function squadNeedsFromCounts(counts: Record<string, number>, settings: GameSettings): NeedsBreakdown {
  const fixed: Record<string, number> = {};
  let directFilled = 0;
  for (const role of ['BAT', 'BOWL', 'AR', 'WK'] as const) {
    const req = settings.composition[role] ?? 0;
    const have = counts[role] ?? 0;
    fixed[role] = Math.max(0, req - have);
    directFilled += Math.min(req, have);
  }
  const totalPicked = Object.values(counts).reduce((a, b) => a + b, 0);
  const flexLeft = Math.max(0, settings.flexible - Math.max(0, totalPicked - directFilled));
  return { fixed, flexLeft, totalLeft: Object.values(fixed).reduce((a, b) => a + b, 0) + flexLeft };
}

export function squadNeeds(state: RoomState, franchiseId: string): NeedsBreakdown {
  return squadNeedsFromCounts(roleCounts(state, franchiseId), state.settings);
}

/** Can this role be added to this franchise? */
export function canFitRole(state: RoomState, franchiseId: string, role: Player['primaryRole']): BidValidity {
  const left = slotsLeft(state, franchiseId);
  if (left <= 0) return { ok: false, code: 'SQUAD_FULL', message: 'Your squad is already full.' };
  const needs = squadNeeds(state, franchiseId);
  if ((needs.fixed[role] ?? 0) > 0) return { ok: true };
  if (needs.flexLeft > 0) return { ok: true };
  const roleName = role === 'BAT' ? 'batter' : role === 'BOWL' ? 'bowler' : role === 'AR' ? 'all-rounder' : 'wicketkeeper';
  if (needs.flexLeft === 0 && needs.fixed[role] === 0) {
    return { ok: false, code: 'ROLE_FULL', message: `Your squad cannot take another ${roleName}.` };
  }
  return { ok: false, code: 'ROLE_FULL', message: 'No eligible slot for this player.' };
}

/** Available purse must keep a reserve for every other open slot. */
export function maxBidFor(purseRemaining: number, slots: number): number {
  if (slots <= 0) return 0;
  return Math.max(0, purseRemaining - MIN_BASE_PRICE * (slots - 1));
}

export function bidderMaxBid(state: RoomState, franchiseId: string): number {
  const f = state.franchises.find((x) => x.id === franchiseId);
  if (!f) return 0;
  return maxBidFor(f.purseRemaining, slotsLeft(state, franchiseId));
}

export function requiredBid(state: RoomState, player: Player | null = null): number {
  const p = player ?? state.roster.find((x) => x.id === state.auction.currentPlayerId) ?? null;
  if (!p) return 0;
  return nextBidAmount(state.auction.currentBid, p.basePrice, state.settings.increments);
}

/** Validate whether a franchise may place the required next bid. */
export function validateBid(
  state: RoomState,
  franchiseId: string,
  amount: number,
  expectedNonce: number,
  expectedPlayerId: string,
  now: number = Date.now(),
): BidValidity {
  const a = state.auction;
  if (state.status !== 'auction') return { ok: false, code: 'NOT_AUCTION', message: 'The auction is not running.' };
  if (a.phase !== 'bidding') return { ok: false, code: 'NOT_BIDDING', message: 'Bidding is closed for this player.' };
  if (a.paused) return { ok: false, code: 'PAUSED', message: 'The auction is paused.' };
  if (a.timerEndsAt !== null && now >= a.timerEndsAt) {
    return { ok: false, code: 'TIMER_EXPIRED', message: 'The countdown expired. Waiting for the result.' };
  }
  if (expectedPlayerId !== a.currentPlayerId) {
    return { ok: false, code: 'STALE_PLAYER', message: 'The auction has moved to another player.' };
  }
  if (expectedNonce !== a.nonce) {
    return { ok: false, code: 'STALE_BID', message: 'A new bid arrived first. The price is now updated.' };
  }
  const f = state.franchises.find((x) => x.id === franchiseId);
  if (!f) return { ok: false, code: 'NOT_IN_ROOM', message: 'You do not own a franchise in this room.' };
  const player = state.roster.find((x) => x.id === a.currentPlayerId);
  if (!player) return { ok: false, code: 'NO_PLAYER', message: 'No player is on the block.' };
  if (a.currentBidderId === franchiseId) {
    return { ok: false, code: 'ALREADY_HIGHEST', message: 'You already hold the highest bid.' };
  }
  if (a.passed.includes(franchiseId)) {
    return { ok: false, code: 'PASSED', message: 'You passed on this player. You cannot bid again this round.' };
  }
  if (slotsLeft(state, franchiseId) <= 0) {
    return { ok: false, code: 'SQUAD_FULL', message: 'Your squad is already full.' };
  }
  const required = requiredBid(state, player);
  if (amount !== required) {
    return { ok: false, code: 'BID_AMOUNT', message: `The next valid bid is ${(required / 100).toFixed(2)} Cr.` };
  }
  const max = bidderMaxBid(state, franchiseId);
  if (amount > max) {
    return {
      ok: false,
      code: 'INSUFFICIENT_BUDGET',
      message: `Not enough purse. Your maximum bid is ₹${(max / 100).toFixed(2)} Cr, keeping reserve for open slots.`,
    };
  }
  if (amount > f.purseRemaining) {
    return { ok: false, code: 'INSUFFICIENT_BUDGET', message: 'Not enough purse for this bid.' };
  }
  return { ok: true };
}

export function applyBidToState(state: RoomState, franchiseId: string, amount: number, now = Date.now()): void {
  const a = state.auction;
  const player = state.roster.find((x) => x.id === a.currentPlayerId)!;
  const previousBidder = a.currentBidderId;
  const kind: 'open' | 'raise' = previousBidder ? 'raise' : 'open';
  a.currentBid = amount;
  a.currentBidderId = franchiseId;
  a.nonce += 1;
  a.timerEndsAt = now + state.settings.bidTimerSec * 1000;
  a.history.push({
    id: `b_${now.toString(36)}_${a.nonce}`,
    playerId: player.id,
    franchiseId,
    amount,
    at: now,
    round: a.round,
    kind,
  });
  if (a.history.length > 400) a.history = a.history.slice(-400);
}

/**
 * Mark a franchise as passed. A bid leader cannot pass, and passing is final for this player.
 */
export function applyPassToState(state: RoomState, franchiseId: string): BidValidity {
  const a = state.auction;
  if (state.status !== 'auction' || a.phase !== 'bidding') {
    return { ok: false, code: 'NOT_BIDDING', message: 'There is no open player to pass.' };
  }
  if (!state.franchises.some((f) => f.id === franchiseId)) {
    return { ok: false, code: 'NOT_IN_ROOM', message: 'You do not own a franchise in this room.' };
  }
  if (a.currentBidderId === franchiseId) {
    return { ok: false, code: 'ALREADY_HIGHEST', message: 'You hold the highest bid and cannot pass.' };
  }
  if (!a.passed.includes(franchiseId)) a.passed.push(franchiseId);
  return { ok: true };
}

/** Net purse after a player is bought. Uses the server-authoritative purse. */
export function purchasePlayerInState(
  state: RoomState,
  franchiseId: string,
  playerId: string,
  price: number,
  via: 'auction' | 'auto' = 'auction',
  now = Date.now(),
): void {
  const f = state.franchises.find((x) => x.id === franchiseId);
  if (!f) throw new Error('Franchise not found');
  state.squads[franchiseId] = state.squads[franchiseId] ?? [];
  state.squads[franchiseId].push({ playerId, price, via, at: now });
  f.spent += price;
  f.purseRemaining -= price;
}

/** All franchises that still can legally bid on this player. */
export function eligibleBidders(state: RoomState, player: Player): Franchise[] {
  const a = state.auction;
  return state.franchises.filter((f) => {
    if (f.id === a.currentBidderId) return false;
    if (a.passed.includes(f.id)) return false;
    if (!canFitRole(state, f.id, player.primaryRole).ok) return false;
    const max = bidderMaxBid(state, f.id);
    return requiredBid(state, player) <= max;
  });
}

export function countRemainingRole(roster: Player[], poolIds: string[], role: Player['primaryRole'], alreadySold: Set<string>): number {
  const ids = new Set(poolIds);
  return roster.filter((p) => ids.has(p.id) && p.primaryRole === role && !alreadySold.has(p.id)).length;
}

/** Whether every franchise can still fit its role needs from the remaining pool. */
export function poolCoverageWarnings(state: RoomState, alreadySoldIds: string[] = []): string[] {
  const warnings: string[] = [];
  const sold = new Set(alreadySoldIds);
  const size = squadSize(state.settings.format);
  for (const f of state.franchises) {
    const picks = picksOf(state, f.id);
    if (picks.length >= size) continue;
    const needs = squadNeeds(state, f.id);
    for (const role of ['BAT', 'BOWL', 'AR', 'WK'] as const) {
      const needed = needs.fixed[role] ?? 0;
      if (needed <= 0) continue;
      const available = countRemainingRole(state.roster, state.poolIds, role, sold);
      if (available < needed) {
        warnings.push(`${f.shortName} needs ${needed} more ${role}${needed > 1 ? 's' : ''} but only ${available} remain in the pool.`);
      }
    }
  }
  return warnings;
}

export function clampBid(n: number): number {
  return clamp(Math.round(n), 0, 1_000_000);
}

export function formatTimer(ms: number): string {
  return Math.max(0, Math.ceil(ms / 1000)).toString();
}

export function auctionProgress(a: AuctionState): { current: number; total: number; percent: number; soldCount: number; unsoldCount: number } {
  const total = Math.max(1, a.queue.length);
  const current = Math.min(total, a.index + 1);
  return {
    current,
    total,
    percent: Math.round(((a.index + 1) / total) * 100),
    soldCount: a.sold.length,
    unsoldCount: a.unsold.length,
  };
}
