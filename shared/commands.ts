import type {
  AuctionState,
  BidIncrements,
  Command,
  CreateRoomInput,
  CustomPlayerInput,
  Franchise,
  GameSettings,
  JoinRoomInput,
  Player,
  Role,
  RoomState,
  SessionUser,
  SquadFormat,
  TeamColorKey,
  TournamentState,
} from './types.ts';
import { COLORS, ROLE_CATEGORY } from './types.ts';
import {
  COMPOSITION_PRESETS,
  DEFAULT_INCREMENTS,
  DEFAULT_SETTINGS,
  FAST_SETTINGS,
  applyBidToState,
  applyPassToState,
  canFitRole,
  purchasePlayerInState,
  requiredBid,
  squadNeeds,
  validateBid,
  bidderMaxBid,
} from './bidding.ts';
import { MIN_BASE_PRICE, clamp, oversForFormat, squadSize } from './format.ts';
import { SAMPLE_PLAYERS, auctionOrder, makeReplacementPlayer, mulberry32, randomPool } from './catalog.ts';
import { simulateMatch, updateFormFromMatch } from './simulation.ts';
import {
  aggregatePlayerStats,
  aggregateTeamStats,
  computeAwards,
  computeStandings,
  generateLeagueFixtures,
  leagueComplete,
  nextPlayoffFixture,
  progressPlayoffs,
} from './tournament.ts';

export class CommandError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'CommandError';
    this.code = code;
    this.status = status;
  }
}

function fail(code: string, message: string, status = 400): never {
  throw new CommandError(code, message, status);
}

type CryptoLike = { randomUUID?: () => string; getRandomValues?: (array: Uint32Array) => Uint32Array };

export function newId(prefix: string): string {
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (c && typeof c.randomUUID === 'function') return `${prefix}_${c.randomUUID().slice(0, 8)}`;
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (c && typeof c.getRandomValues === 'function') {
    const arr = new Uint32Array(6);
    c.getRandomValues(arr);
    for (let i = 0; i < 6; i++) out += alphabet[arr[i] % alphabet.length];
  } else {
    for (let i = 0; i < 6; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function cleanText(value: unknown, label: string, min: number, max: number): string {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (s.length < min || s.length > max) fail('VALIDATION', `${label} must be ${min}–${max} characters.`);
  return s;
}

function cleanShortName(value: unknown): string {
  const s = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length < 2 || s.length > 5) fail('VALIDATION', 'Team code must be 2–5 letters or numbers.');
  return s;
}

function cleanColor(value: unknown): TeamColorKey {
  if (typeof value !== 'string' || !(value in COLORS)) fail('VALIDATION', 'Choose a valid team colour.');
  return value as TeamColorKey;
}

function requireFranchise(state: RoomState, user: SessionUser): Franchise {
  const f = state.franchises.find((x) => x.userId === user.id);
  if (!f) fail('NOT_IN_ROOM', 'You are not a participant in this room.', 403);
  return f;
}

function requireHost(state: RoomState, user: SessionUser): Franchise {
  if (state.hostId !== user.id) fail('NOT_HOST', 'Only the host can do that.', 403);
  return requireFranchise(state, user);
}

function requireLobby(state: RoomState): void {
  if (state.status !== 'lobby') fail('NOT_LOBBY', 'This action is only available in the lobby.');
}

function validRole(value: unknown): value is Role {
  return value === 'BAT' || value === 'BOWL' || value === 'AR' || value === 'WK';
}

export function emptyAuction(): AuctionState {
  return {
    phase: 'idle',
    round: 1,
    queue: [],
    index: -1,
    currentPlayerId: null,
    currentBid: 0,
    currentBidderId: null,
    timerEndsAt: null,
    timerRemainingMs: 0,
    paused: false,
    passed: [],
    nonce: 0,
    startedAt: null,
    endedAt: null,
    history: [],
    sold: [],
    unsold: [],
    lastSale: null,
    lastUnsold: null,
    needsCompletion: false,
  };
}

// ---------------------------------------------------------------------------
// Settings validation
// ---------------------------------------------------------------------------

export function sanitizeSettings(partial: Partial<GameSettings>, base: GameSettings, teamCount: number): GameSettings {
  const p = partial ?? {};
  const format: SquadFormat = p.format ?? base.format;
  if (format !== '5v5' && format !== '11v11') fail('VALIDATION', 'Squad format must be 5v5 or 11v11.');
  const size = squadSize(format);

  let composition: Record<Role, number>;
  let flexible: number;
  const switchingFormat = p.format !== undefined && p.format !== base.format;
  if (switchingFormat && p.composition === undefined) {
    const preset = COMPOSITION_PRESETS[format];
    composition = { ...(preset.composition as Record<Role, number>) };
    flexible = preset.flexible;
  } else {
    composition = { ...base.composition, ...(p.composition ?? {}) } as Record<Role, number>;
    flexible = p.flexible ?? base.flexible;
  }
  for (const role of ['BAT', 'BOWL', 'AR', 'WK'] as Role[]) {
    const v = composition[role];
    if (!Number.isInteger(v) || v < 0 || v > size) {
      fail('VALIDATION', `${ROLE_CATEGORY[role]} count must be a whole number from 0 to ${size}.`);
    }
    composition[role] = v;
  }
  if (!Number.isInteger(flexible) || flexible < 0 || flexible > size) {
    fail('VALIDATION', `Flexible slots must be a whole number from 0 to ${size}.`);
  }
  const total = composition.BAT + composition.BOWL + composition.AR + composition.WK + flexible;
  if (total !== size) {
    fail(
      'COMPOSITION_SUM',
      `Squad composition must add up to exactly ${size} players. It currently adds up to ${total}. Adjust the role counts or flexible slots.`,
    );
  }

  const auctionMode = p.auctionMode ?? base.auctionMode;
  if (auctionMode !== 'open' && auctionMode !== 'accelerated') fail('VALIDATION', 'Auction mode must be open or accelerated.');

  const modeChanged = p.auctionMode !== undefined && p.auctionMode !== base.auctionMode;
  let bidTimerSec = p.bidTimerSec ?? (modeChanged ? (auctionMode === 'accelerated' ? 8 : 15) : base.bidTimerSec);
  if (!Number.isInteger(bidTimerSec)) fail('VALIDATION', 'Countdown must be a whole number of seconds.');
  const timerMin = auctionMode === 'accelerated' ? 3 : 5;
  const timerMax = auctionMode === 'accelerated' ? 20 : 60;
  if (bidTimerSec < timerMin || bidTimerSec > timerMax) {
    fail('VALIDATION', `Countdown must be between ${timerMin} and ${timerMax} seconds for ${auctionMode} auctions.`);
  }

  let increments: BidIncrements;
  if (modeChanged && p.increments === undefined) {
    increments = auctionMode === 'accelerated' ? { ...FAST_SETTINGS.increments } : { ...DEFAULT_INCREMENTS };
  } else {
    increments = { ...base.increments, ...(p.increments ?? {}) };
  }
  for (const key of ['below1', 'from1to5', 'from5to10', 'above10'] as const) {
    const v = increments[key];
    if (!Number.isInteger(v) || v < 1 || v > 500) {
      fail('VALIDATION', 'Bid increments must be whole numbers from ₹0.01 Cr to ₹5.00 Cr (1–500 Lakh).');
    }
  }

  const purse = p.purse ?? base.purse;
  const minPurse = size * MIN_BASE_PRICE;
  if (!Number.isInteger(purse) || purse < minPurse || purse > 100000) {
    fail(
      'VALIDATION',
      `Starting purse must be at least ₹${(minPurse / 100).toFixed(2)} Cr (${size} slots × ₹0.20 Cr reserve) and at most ₹1000.00 Cr.`,
    );
  }

  const autoComplete = p.autoComplete ?? base.autoComplete;
  if (typeof autoComplete !== 'boolean') fail('VALIDATION', 'Auto-complete must be true or false.');

  const maxTeams = p.maxTeams ?? base.maxTeams;
  if (!Number.isInteger(maxTeams) || maxTeams < 2 || maxTeams > 8) {
    fail('VALIDATION', 'Maximum franchises must be a whole number from 2 to 8.');
  }
  if (maxTeams < teamCount) fail('VALIDATION', `You already have ${teamCount} franchises. Maximum franchises cannot be lower than that.`);

  const playoffTeams = p.playoffTeams ?? base.playoffTeams;
  if (playoffTeams !== 2 && playoffTeams !== 4) fail('VALIDATION', 'Playoff format must be Top 2 or Top 4.');

  return {
    format,
    composition,
    flexible,
    auctionMode,
    purse,
    bidTimerSec,
    increments,
    autoComplete,
    maxTeams,
    playoffTeams,
    pitch: p.pitch ?? base.pitch ?? 'balanced',
  };
}

// ---------------------------------------------------------------------------
// Room creation and joining
// ---------------------------------------------------------------------------

export function createRoomState(code: string, input: CreateRoomInput, user: SessionUser, now: number): RoomState {
  const hostName = cleanText(input.hostName, 'Your name', 2, 24);
  const teamName = cleanText(input.teamName, 'Team name', 2, 28);
  const shortName = cleanShortName(input.shortName);
  const color = cleanColor(input.color);
  const settings = sanitizeSettings(input.settings ?? {}, DEFAULT_SETTINGS, 0);
  const roster: Player[] = SAMPLE_PLAYERS.map((p) => ({ ...p }));
  const poolIds = randomPool(roster, settings.maxTeams, settings.format, (now ^ 0x51ed) >>> 0);
  const franchise: Franchise = {
    id: newId('f'),
    userId: user.id,
    ownerName: hostName,
    name: teamName,
    shortName,
    color,
    purseInitial: settings.purse,
    purseRemaining: settings.purse,
    spent: 0,
    ready: true,
    joinedAt: now,
    lastSeen: now,
  };
  return {
    code,
    hostId: user.id,
    hostName,
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    version: 0,
    settings,
    franchises: [franchise],
    roster,
    poolIds,
    auction: emptyAuction(),
    squads: { [franchise.id]: [] },
    tournament: null,
  };
}

export function joinRoomState(
  state: RoomState,
  user: SessionUser,
  input: JoinRoomInput,
  now: number,
): { state: RoomState; changed: boolean } {
  const existing = state.franchises.find((f) => f.userId === user.id);
  if (existing) {
    existing.lastSeen = now;
    return { state, changed: false };
  }
  if (state.status !== 'lobby') {
    fail('ROOM_STARTED', 'This auction has already started. Ask the host to restart the room to add a franchise.', 409);
  }
  if (state.franchises.length >= state.settings.maxTeams) {
    fail('ROOM_FULL', 'This room is full. Ask the host to raise the maximum number of franchises or create a new room.', 409);
  }
  const name = cleanText(input.teamName, 'Team name', 2, 28);
  const shortName = cleanShortName(input.shortName);
  const color = cleanColor(input.color);
  const ownerName = cleanText(input.displayName, 'Your name', 2, 24);
  if (state.franchises.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
    fail('DUPLICATE_TEAM', `A franchise named "${name}" already exists in this room. Pick a different name.`, 409);
  }
  if (state.franchises.some((f) => f.shortName === shortName)) {
    fail('DUPLICATE_CODE', `Team code "${shortName}" is already taken. Pick a different code.`, 409);
  }
  if (state.franchises.some((f) => f.color === color)) {
    fail('DUPLICATE_COLOR', 'That team colour is already in use. Pick another colour.', 409);
  }
  const franchise: Franchise = {
    id: newId('f'),
    userId: user.id,
    ownerName,
    name,
    shortName,
    color,
    purseInitial: state.settings.purse,
    purseRemaining: state.settings.purse,
    spent: 0,
    ready: false,
    joinedAt: now,
    lastSeen: now,
  };
  state.franchises.push(franchise);
  state.squads[franchise.id] = [];
  return { state, changed: true };
}

// ---------------------------------------------------------------------------
// Player editing helpers
// ---------------------------------------------------------------------------

function computeOverall(role: Role, v: { batting: number; bowling: number; power: number; rotation: number; pace: number; spin: number; fielding: number; keeping: number; consistency: number }): number {
  let overall: number;
  if (role === 'BAT') overall = Math.round(v.batting * 0.55 + v.power * 0.17 + v.rotation * 0.16 + v.consistency * 0.07 + v.fielding * 0.05);
  else if (role === 'BOWL') overall = Math.round(v.bowling * 0.6 + Math.max(v.pace, v.spin) * 0.16 + v.consistency * 0.11 + v.fielding * 0.08 + v.batting * 0.05);
  else if (role === 'AR') overall = Math.round(v.batting * 0.34 + v.bowling * 0.34 + v.power * 0.1 + v.consistency * 0.11 + v.fielding * 0.06 + Math.max(v.pace, v.spin) * 0.05);
  else overall = Math.round(v.batting * 0.55 + v.power * 0.12 + v.rotation * 0.13 + v.keeping * 0.12 + v.fielding * 0.08);
  return clamp(overall, 1, 99);
}

function tierFor(overall: number): Player['tier'] {
  if (overall >= 88) return 'Marquee';
  if (overall >= 82) return 'Platinum';
  if (overall >= 75) return 'Gold';
  if (overall >= 67) return 'Silver';
  return 'Emerging';
}

const RATING_FIELDS = ['batting', 'bowling', 'power', 'rotation', 'pace', 'spin', 'fielding', 'keeping', 'form', 'consistency', 'experience'] as const;
const CORE_FIELDS = ['batting', 'bowling', 'power', 'rotation', 'pace', 'spin', 'fielding', 'keeping', 'consistency'] as const;

function applyPlayerPatch(target: Player, patch: Partial<Player>, creating = false): Player {
  const next: Player = { ...target };

  if (creating || patch.name !== undefined) next.name = cleanText(patch.name, 'Player name', 2, 40);
  if (creating || patch.country !== undefined) next.country = cleanText(patch.country, 'Country', 2, 30);
  if (creating || patch.battingStyle !== undefined) next.battingStyle = cleanText(patch.battingStyle ?? 'Right-hand bat', 'Batting style', 2, 40);
  if (creating || patch.bowlingStyle !== undefined) next.bowlingStyle = cleanText(patch.bowlingStyle ?? 'Does not bowl', 'Bowling style', 2, 40);
  if (creating || patch.playStyle !== undefined) next.playStyle = cleanText(patch.playStyle ?? 'Balanced', 'Style of play', 2, 40);
  if (creating || patch.primaryRole !== undefined) {
    if (!validRole(patch.primaryRole)) fail('VALIDATION', 'Primary role must be Batter, Bowler, All-rounder or Wicketkeeper.');
    next.primaryRole = patch.primaryRole;
    next.category = ROLE_CATEGORY[patch.primaryRole] as Player['category'];
  }
  if (creating || patch.secondaryRole !== undefined) {
    const sec = patch.secondaryRole ?? null;
    if (sec !== null && !validRole(sec)) fail('VALIDATION', 'Secondary role is not valid.');
    next.secondaryRole = sec === next.primaryRole ? null : sec;
  }
  if (creating || patch.nationality !== undefined) {
    const nat = patch.nationality ?? (next.country === 'India' ? 'India' : 'Overseas');
    if (nat !== 'India' && nat !== 'Overseas') fail('VALIDATION', 'Nationality must be India or Overseas.');
    next.nationality = nat;
  }

  for (const field of RATING_FIELDS) {
    if (creating || patch[field] !== undefined) {
      const v = patch[field] ?? target[field];
      if (!Number.isInteger(v) || v < 1 || v > 99) fail('VALIDATION', `${field} must be a whole number from 1 to 99.`);
      (next as unknown as Record<string, number>)[field] = v as number;
    }
  }

  if (creating || patch.basePrice !== undefined) {
    const v = patch.basePrice ?? 30;
    if (!Number.isInteger(v) || v < MIN_BASE_PRICE || v > 5000) {
      fail('VALIDATION', 'Base price must be between ₹0.20 Cr and ₹50.00 Cr.');
    }
    next.basePrice = v;
  }

  // Recompute overall from the ratings unless the host explicitly overrides it.
  const coreChanged = creating || CORE_FIELDS.some((f) => patch[f] !== undefined);
  if (patch.overall !== undefined) {
    if (!Number.isInteger(patch.overall) || patch.overall < 1 || patch.overall > 99) fail('VALIDATION', 'Overall rating must be a whole number from 1 to 99.');
    next.overall = patch.overall;
  } else if (coreChanged) {
    next.overall = computeOverall(next.primaryRole, next);
  }

  next.tier = tierFor(next.overall);
  if (patch.portrait !== undefined) {
    if (!Number.isInteger(patch.portrait) || patch.portrait < 0 || patch.portrait > 7) fail('VALIDATION', 'Portrait variant is not valid.');
    next.portrait = patch.portrait;
  }
  if (creating) {
    next.isSample = false;
    next.isCustom = true;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Auction flow internals
// ---------------------------------------------------------------------------

function allSquadsComplete(state: RoomState): boolean {
  const size = squadSize(state.settings.format);
  return state.franchises.every((f) => {
    const picks = state.squads[f.id] ?? [];
    return picks.length === size && squadNeeds(state, f.id).totalLeft === 0;
  });
}

function resetFranchisePurse(f: Franchise, purse: number): void {
  f.purseInitial = purse;
  f.purseRemaining = purse;
  f.spent = 0;
}

function startBiddingAt(state: RoomState, index: number, now: number): void {
  const a = state.auction;
  a.index = index;
  a.currentPlayerId = a.queue[index] ?? null;
  a.phase = a.currentPlayerId ? 'bidding' : 'complete';
  a.currentBid = 0;
  a.currentBidderId = null;
  a.passed = [];
  a.paused = false;
  a.timerRemainingMs = state.settings.bidTimerSec * 1000;
  a.timerEndsAt = a.currentPlayerId ? now + state.settings.bidTimerSec * 1000 : null;
  a.nonce += 1;
  a.lastSale = null;
  a.lastUnsold = null;
  a.needsCompletion = false;
}

function startAuctionNow(state: RoomState, now: number): void {
  const pooled = state.poolIds.map((id) => state.roster.find((p) => p.id === id)).filter((p): p is Player => !!p);
  const seed = (now ^ (state.version * 2654435761) ^ pooled.length * 40503) >>> 0;
  const ordered = auctionOrder(pooled, seed).map((p) => p.id);
  if (ordered.length === 0) fail('EMPTY_POOL', 'Select at least one player for the auction pool.');

  state.squads = {};
  for (const f of state.franchises) {
    resetFranchisePurse(f, state.settings.purse);
    state.squads[f.id] = [];
  }
  state.tournament = null;
  state.auction = { ...emptyAuction(), queue: ordered, startedAt: now };
  state.auction.nonce = 1;
  state.status = 'auction';
  startBiddingAt(state, 0, now);
}

function completeAuctionNow(state: RoomState, now: number): void {
  const a = state.auction;
  a.phase = 'complete';
  a.needsCompletion = false;
  a.currentPlayerId = null;
  a.currentBid = 0;
  a.currentBidderId = null;
  a.timerEndsAt = null;
  a.timerRemainingMs = 0;
  a.paused = false;
  a.endedAt = now;
  a.passed = [];
  state.status = 'auction_complete';
}

function availableForTeam(state: RoomState, franchiseId: string, role: Role | null): Player[] {
  const max = bidderMaxBid(state, franchiseId);
  const picked = new Set<string>();
  for (const picks of Object.values(state.squads)) for (const p of picks) picked.add(p.playerId);
  const poolSet = new Set(state.poolIds);
  return state.roster
    .filter((p) => poolSet.has(p.id) && !picked.has(p.id) && p.basePrice <= max && (role === null || p.primaryRole === role))
    .sort((a, b) => b.overall - a.overall || a.basePrice - b.basePrice || a.id.localeCompare(b.id));
}

/**
 * Automatic squad completion. It first allocates eligible unsold pool players at
 * their base price. If none fit the required role or budget, it creates a
 * replacement player at the minimum base price (₹0.20 Cr), keeping budget valid.
 */
function autoCompleteSquads(state: RoomState, now: number): number {
  const size = squadSize(state.settings.format);
  let added = 0;
  // Random pick among eligible players, so auto-completed teams do not always get the best leftover.
  const pickRng = mulberry32((now ^ (state.version * 7919) ^ (state.code.length * 104729)) >>> 0);
  const pickedAll = (): Set<string> => {
    const picked = new Set<string>();
    for (const picks of Object.values(state.squads)) for (const p of picks) picked.add(p.playerId);
    return picked;
  };

  for (const f of state.franchises) {
    let guard = 0;
    while ((state.squads[f.id]?.length ?? 0) < size && guard < 40) {
      guard++;
      const needs = squadNeeds(state, f.id);
      const fixedMissing = (['WK', 'AR', 'BOWL', 'BAT'] as Role[]).filter((r) => (needs.fixed[r] ?? 0) > 0);
      let role: Role | null = fixedMissing.length > 0 ? fixedMissing[0] : null;
      if (role === null && needs.flexLeft <= 0) break; // should not happen
      if (role === null) {
        // For a flexible slot, prefer the role that helps team balance: all-rounder, then best available.
        role = null;
      }

      const candidates = availableForTeam(state, f.id, role);
      let chosen: Player | null = candidates.length > 0 ? candidates[Math.floor(pickRng() * candidates.length)] : null;
      let price = chosen?.basePrice ?? MIN_BASE_PRICE;

      if (!chosen) {
        const replacementRole: Role = role ?? 'AR';
        const picked = pickedAll();
        let seq = state.roster.length + 1;
        let replacement = makeReplacementPlayer(seq, replacementRole, MIN_BASE_PRICE);
        while (state.roster.some((p) => p.id === replacement.id) || picked.has(replacement.id)) {
          seq++;
          replacement = makeReplacementPlayer(seq, replacementRole, MIN_BASE_PRICE);
        }
        state.roster.push(replacement);
        // Replacement players are not in the auction pool; they only complete squads.
        chosen = replacement;
        price = MIN_BASE_PRICE;
      }

      purchasePlayerInState(state, f.id, chosen.id, price, 'auto', now);
      added++;
    }
  }
  return added;
}

function finishAuctionFlow(state: RoomState, now: number): void {
  const a = state.auction;
  a.currentPlayerId = null;
  a.currentBid = 0;
  a.currentBidderId = null;
  a.passed = [];
  if (allSquadsComplete(state)) {
    completeAuctionNow(state, now);
    return;
  }
  if (state.settings.autoComplete) {
    autoCompleteSquads(state, now);
    if (!allSquadsComplete(state)) {
      // Should never happen because bids reserve the minimum price for every open slot.
      fail('SQUAD_COMPLETION_FAILED', 'Some squads could not be completed automatically. Ask the host to review the purse and role settings.', 500);
    }
    completeAuctionNow(state, now);
    return;
  }
  a.phase = 'needs_completion';
  a.needsCompletion = true;
  a.timerEndsAt = null;
  a.timerRemainingMs = 0;
  a.paused = false;
}

function buildRoundTwoQueue(state: RoomState): string[] {
  const picked = new Set<string>();
  for (const picks of Object.values(state.squads)) for (const p of picks) picked.add(p.playerId);
  const poolSet = new Set(state.poolIds);
  const roundOneUnsold = state.auction.unsold.filter((u) => u.round === 1).map((u) => u.playerId);
  const ids: string[] = [];
  for (const id of [...new Set(roundOneUnsold)]) {
    if (picked.has(id) || !poolSet.has(id)) continue;
    const p = state.roster.find((x) => x.id === id);
    if (!p) continue;
    const someoneCanBid = state.franchises.some((f) => {
      if (!canFitRole(state, f.id, p.primaryRole).ok) return false;
      return p.basePrice <= bidderMaxBid(state, f.id);
    });
    if (someoneCanBid) ids.push(id);
  }
  return ids;
}

function advanceToNext(state: RoomState, now: number): void {
  const a = state.auction;
  a.lastSale = null;
  a.lastUnsold = null;

  // Stop as soon as every franchise has a full squad, even if players remain in the queue.
  if (allSquadsComplete(state)) {
    completeAuctionNow(state, now);
    return;
  }

  if (a.round === 1) {
    if (a.index + 1 < a.queue.length) {
      startBiddingAt(state, a.index + 1, now);
      return;
    }
    if (allSquadsComplete(state)) {
      completeAuctionNow(state, now);
      return;
    }
    const roundTwo = buildRoundTwoQueue(state);
    if (roundTwo.length > 0) {
      a.round = 2;
      a.queue = roundTwo;
      startBiddingAt(state, 0, now);
      return;
    }
    finishAuctionFlow(state, now);
    return;
  }

  if (a.index + 1 < a.queue.length) {
    startBiddingAt(state, a.index + 1, now);
    return;
  }
  finishAuctionFlow(state, now);
}

function finalizeCurrentPlayer(state: RoomState, now: number): void {
  const a = state.auction;
  const playerId = a.currentPlayerId;
  if (!playerId) return;
  if (a.currentBidderId && a.currentBid > 0) {
    const f = state.franchises.find((x) => x.id === a.currentBidderId);
    if (!f) fail('NO_BIDDER', 'The highest bidder no longer exists.', 409);
    // Re-validate the sale against the authoritative state before taking money.
    const player = state.roster.find((p) => p.id === playerId);
    if (!player) fail('NO_PLAYER', 'Player not found.', 404);
    if (canFitRole(state, f.id, player.primaryRole).ok === false) fail('ROLE_FULL', 'The leading franchise cannot fit this player.', 409);
    if (a.currentBid > f.purseRemaining) fail('INSUFFICIENT_BUDGET', 'The leading franchise cannot afford this bid.', 409);
    purchasePlayerInState(state, f.id, playerId, a.currentBid, 'auction', now);
    const sale = { playerId, franchiseId: f.id, price: a.currentBid, at: now, round: a.round };
    a.sold.push(sale);
    a.lastSale = sale;
    a.phase = 'sold';
    a.needsCompletion = false;
    a.timerEndsAt = now + 2800;
    a.timerRemainingMs = 2800;
    a.paused = false;
    a.nonce += 1;
  } else {
    const record = { playerId, round: a.round, at: now };
    a.unsold.push(record);
    a.lastUnsold = record;
    a.phase = 'unsold';
    a.needsCompletion = false;
    a.timerEndsAt = now + 2200;
    a.timerRemainingMs = 2200;
    a.paused = false;
    a.nonce += 1;
  }
}

function resolveTimer(state: RoomState, now: number): boolean {
  const a = state.auction;
  if (state.status !== 'auction') return false;
  if ((a.phase === 'bidding' || a.phase === 'sold' || a.phase === 'unsold') && a.timerEndsAt !== null && !a.paused && now >= a.timerEndsAt) {
    if (a.phase === 'bidding') finalizeCurrentPlayer(state, now);
    else advanceToNext(state, now);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Tournament internals
// ---------------------------------------------------------------------------

function teamLites(state: RoomState) {
  return state.franchises.map((f) => ({ id: f.id, name: f.name, shortName: f.shortName, color: f.color }));
}

function squadsByTeam(state: RoomState): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const f of state.franchises) out[f.id] = (state.squads[f.id] ?? []).map((p) => p.playerId);
  return out;
}

function requireCompleteSquadsForTournament(state: RoomState): void {
  if (!allSquadsComplete(state)) fail('INCOMPLETE_SQUADS', 'Every franchise needs a valid full squad before the tournament can begin.', 409);
}

function simulateFixtureInState(state: RoomState, fixtureId: string, now: number): boolean {
  const t = state.tournament;
  if (!t) fail('NO_TOURNAMENT', 'Start the tournament first.');
  if (state.status !== 'tournament' && state.status !== 'complete') fail('NOT_TOURNAMENT', 'The tournament is not active.');
  const fx = t.fixtures.find((f) => f.id === fixtureId);
  if (!fx) fail('NO_FIXTURE', 'That fixture does not exist.', 404);
  if (fx.status === 'completed' || fx.result) return false;

  requireCompleteSquadsForTournament(state);
  const home = state.franchises.find((f) => f.id === fx.homeTeamId);
  const away = state.franchises.find((f) => f.id === fx.awayTeamId);
  if (!home || !away) fail('NO_TEAM', 'A team in this fixture no longer exists.', 409);
  const playersFor = (teamId: string): Player[] =>
    (state.squads[teamId] ?? [])
      .map((pick) => state.roster.find((p) => p.id === pick.playerId))
      .filter((p): p is Player => !!p);
  const homePlayers = playersFor(home.id);
  const awayPlayers = playersFor(away.id);
  const size = squadSize(state.settings.format);
  if (homePlayers.length !== size || awayPlayers.length !== size) {
    fail('INVALID_SQUAD', 'Both teams need a complete squad for this match.', 409);
  }

  const result = simulateMatch(
    { id: home.id, name: home.name, shortName: home.shortName, color: home.color },
    { id: away.id, name: away.name, shortName: away.shortName, color: away.color },
    homePlayers,
    awayPlayers,
    {
      seed: fx.seed,
      pitch: t.pitch,
      format: state.settings.format,
      overs: oversForFormat(state.settings.format),
      allowSuperOver: fx.stage !== 'league',
      homeCaptainId: home.captainId ?? null,
      awayCaptainId: away.captainId ?? null,
      homeViceCaptainId: home.viceCaptainId ?? null,
      awayViceCaptainId: away.viceCaptainId ?? null,
    },
  );
  fx.result = result;
  fx.status = 'completed';
  fx.winnerTeamId = result.winnerTeamId;
  fx.loserTeamId = result.winnerTeamId === fx.homeTeamId ? fx.awayTeamId : result.winnerTeamId === fx.awayTeamId ? fx.homeTeamId : null;
  // Good or poor performances change each player's form for the next match.
  updateFormFromMatch(state.roster, result);

  progressPlayoffs(t, teamLites(state), t.seedBase);

  if (t.championId) {
    state.status = 'complete';
    t.awards = computeAwards(t.fixtures, teamLites(state), state.roster, squadsByTeam(state), state.settings.format);
  }
  return true;
}

function simulateNextLeagueRound(state: RoomState, now: number): number {
  const t = state.tournament;
  if (!t) fail('NO_TOURNAMENT', 'Start the tournament first.');
  const pending = t.fixtures.filter((f) => f.stage === 'league' && f.status === 'scheduled').sort((a, b) => a.roundNo - b.roundNo || a.matchNo - b.matchNo);
  if (pending.length === 0) return 0;
  const roundNo = pending[0].roundNo;
  let count = 0;
  for (const fx of pending.filter((f) => f.roundNo === roundNo)) {
    if (simulateFixtureInState(state, fx.id, now + count)) count++;
  }
  return count;
}

function simulateAllLeague(state: RoomState, now: number): number {
  const t = state.tournament;
  if (!t) fail('NO_TOURNAMENT', 'Start the tournament first.');
  const pending = t.fixtures.filter((f) => f.stage === 'league' && f.status === 'scheduled').sort((a, b) => a.matchNo - b.matchNo);
  if (pending.length === 0) return 0;
  let count = 0;
  for (const fx of pending) {
    if (simulateFixtureInState(state, fx.id, now + count)) count++;
  }
  if (leagueComplete(t.fixtures)) progressPlayoffs(t, teamLites(state), t.seedBase);
  return count;
}

function simulateAllPlayoffs(state: RoomState, now: number): number {
  const t = state.tournament;
  if (!t) fail('NO_TOURNAMENT', 'Start the tournament first.');
  if (!leagueComplete(t.fixtures)) fail('LEAGUE_INCOMPLETE', 'Finish all league matches before the playoffs.');
  let count = 0;
  for (let i = 0; i < 16; i++) {
    const next = nextPlayoffFixture(t);
    if (!next && !t.championId) {
      progressPlayoffs(t, teamLites(state), t.seedBase);
    }
    const fx = next ?? nextPlayoffFixture(t);
    if (!fx) break;
    if (simulateFixtureInState(state, fx.id, now + count)) count++;
    if (t.championId) break;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Main command dispatcher
// ---------------------------------------------------------------------------

/**
 * Apply one command to a cloned RoomState. This is the single authoritative
 * rules engine used by both the local server and the Supabase Edge Function.
 * Throws CommandError for invalid operations. Never trusts a client-computed
 * price, purse, squad, winner or result.
 */
export function applyCommand(
  state: RoomState,
  user: SessionUser,
  command: Command,
  now: number = Date.now(),
): { state: RoomState; changed: boolean } {
  switch (command.type) {
    case 'update_settings': {
      requireHost(state, user);
      requireLobby(state);
      const next = sanitizeSettings(command.settings ?? {}, state.settings, state.franchises.length);
      state.settings = next;
      for (const f of state.franchises) resetFranchisePurse(f, next.purse);
      return { state, changed: true };
    }

    case 'update_franchise': {
      const f = requireFranchise(state, user);
      requireLobby(state);
      if (command.name !== undefined) {
        const name = cleanText(command.name, 'Team name', 2, 28);
        if (state.franchises.some((x) => x.id !== f.id && x.name.toLowerCase() === name.toLowerCase())) {
          fail('DUPLICATE_TEAM', `A franchise named "${name}" already exists in this room.`, 409);
        }
        f.name = name;
      }
      if (command.shortName !== undefined) {
        const sn = cleanShortName(command.shortName);
        if (state.franchises.some((x) => x.id !== f.id && x.shortName === sn)) {
          fail('DUPLICATE_CODE', `Team code "${sn}" is already taken.`, 409);
        }
        f.shortName = sn;
      }
      if (command.color !== undefined) {
        const color = cleanColor(command.color);
        if (state.franchises.some((x) => x.id !== f.id && x.color === color)) {
          fail('DUPLICATE_COLOR', 'That team colour is already in use.', 409);
        }
        f.color = color;
      }
      return { state, changed: true };
    }

    case 'set_ready': {
      const f = requireFranchise(state, user);
      requireLobby(state);
      f.ready = !!command.ready;
      f.lastSeen = now;
      return { state, changed: true };
    }

    case 'remove_participant': {
      requireHost(state, user);
      requireLobby(state);
      if (command.userId === state.hostId) fail('CANNOT_REMOVE_HOST', 'The host cannot be removed.');
      const idx = state.franchises.findIndex((f) => f.userId === command.userId);
      if (idx < 0) fail('NOT_FOUND', 'That participant is not in this room.', 404);
      const [removed] = state.franchises.splice(idx, 1);
      delete state.squads[removed.id];
      return { state, changed: true };
    }

    case 'update_pool': {
      requireHost(state, user);
      requireLobby(state);
      const ids = command.poolIds;
      if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) fail('VALIDATION', 'Pool must be a list of player IDs.');
      const unique = [...new Set(ids)];
      if (unique.length !== ids.length) fail('VALIDATION', 'The pool contains duplicate players.');
      if (unique.length < 2) fail('EMPTY_POOL', 'Keep at least two players in the auction pool.');
      const rosterIds = new Set(state.roster.map((p) => p.id));
      if (unique.some((id) => !rosterIds.has(id))) fail('VALIDATION', 'One or more players are not in this room roster.');
      state.poolIds = unique;
      return { state, changed: true };
    }

    case 'edit_player': {
      requireHost(state, user);
      requireLobby(state);
      const idx = state.roster.findIndex((p) => p.id === command.playerId);
      if (idx < 0) fail('NOT_FOUND', 'Player not found in this room roster.', 404);
      state.roster[idx] = applyPlayerPatch(state.roster[idx], command.patch ?? {});
      return { state, changed: true };
    }

    case 'add_custom_player': {
      requireHost(state, user);
      requireLobby(state);
      if (state.roster.length >= 300) fail('ROSTER_FULL', 'This room roster is full (300 players maximum).');
      const input: Partial<CustomPlayerInput> = command.player ?? {};
      if (!validRole(input.primaryRole)) fail('VALIDATION', 'Choose a primary role for the custom player.');
      const base: Player = {
        id: newId('c'),
        name: input.name ?? '',
        country: input.country ?? 'India',
        nationality: input.country && input.country !== 'India' ? 'Overseas' : 'India',
        battingStyle: input.battingStyle ?? 'Right-hand bat',
        bowlingStyle: input.bowlingStyle ?? 'Does not bowl',
        primaryRole: input.primaryRole,
        secondaryRole: input.secondaryRole ?? null,
        category: ROLE_CATEGORY[input.primaryRole] as Player['category'],
        overall: input.overall ?? 65,
        batting: input.batting ?? 50,
        bowling: input.bowling ?? 40,
        power: input.power ?? 50,
        rotation: input.rotation ?? 50,
        pace: input.pace ?? 40,
        spin: input.spin ?? 40,
        fielding: input.fielding ?? 50,
        keeping: input.keeping ?? 30,
        form: input.form ?? 65,
        consistency: input.consistency ?? 60,
        experience: input.experience ?? 50,
        basePrice: input.basePrice ?? 30,
        tier: 'Emerging',
        isSample: false,
        isCustom: true,
        portrait: input.portrait ?? 0,
        playStyle: input.playStyle ?? 'Balanced',
      };
      // Enforce integer rating inputs for custom players rather than silently rounding.
      for (const field of RATING_FIELDS) {
        const v = (input as unknown as Record<string, unknown>)[field];
        if (v !== undefined && (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 99)) {
          fail('VALIDATION', `${field} must be a whole number from 1 to 99.`);
        }
      }
      if (input.overall !== undefined && (!Number.isInteger(input.overall) || input.overall < 1 || input.overall > 99)) {
        fail('VALIDATION', 'Overall rating must be a whole number from 1 to 99.');
      }
      const newPlayer = applyPlayerPatch(base, input as Partial<Player>, true);
      if (!newPlayer.name || newPlayer.name.length < 2) fail('VALIDATION', 'Enter a player name.');
      state.roster.push(newPlayer);
      state.poolIds.push(newPlayer.id);
      return { state, changed: true };
    }

    case 'remove_custom_player': {
      requireHost(state, user);
      requireLobby(state);
      const p = state.roster.find((x) => x.id === command.playerId);
      if (!p) fail('NOT_FOUND', 'Player not found.', 404);
      if (!p.isCustom) fail('NOT_CUSTOM', 'Only custom players can be removed from the roster. Roster players can be excluded from the pool instead.');
      state.roster = state.roster.filter((x) => x.id !== command.playerId);
      state.poolIds = state.poolIds.filter((id) => id !== command.playerId);
      return { state, changed: true };
    }

    case 'randomize_pool': {
      requireHost(state, user);
      requireLobby(state);
      state.poolIds = randomPool(state.roster, Math.max(2, state.franchises.length), state.settings.format, (now ^ (state.version * 7919)) >>> 0);
      return { state, changed: true };
    }

    case 'start_auction': {
      requireHost(state, user);
      requireLobby(state);
      const teamCount = state.franchises.length;
      if (teamCount < 2) fail('NEED_TEAMS', 'At least two franchises are needed to start the auction.');
      const notReady = state.franchises.filter((f) => !f.ready);
      if (notReady.length > 0) {
        fail('NOT_READY', `Waiting for ${notReady.map((f) => f.name).join(', ')} to get ready.`);
      }
      const size = squadSize(state.settings.format);
      if (state.poolIds.length < 2) fail('EMPTY_POOL', 'Select at least two players for the auction pool.');
      const pooled = state.poolIds.map((id) => state.roster.find((p) => p.id === id)).filter((p): p is Player => !!p);
      if (pooled.length !== state.poolIds.length) fail('POOL_DATA', 'The pool contains a missing player. Randomize or update the pool.');

      // Pool feasibility check, role by role.
      const poolCounts: Record<Role, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
      for (const p of pooled) poolCounts[p.primaryRole] += 1;
      const shortages: string[] = [];
      for (const role of ['BAT', 'BOWL', 'AR', 'WK'] as Role[]) {
        const need = state.settings.composition[role] * teamCount;
        if (poolCounts[role] < need) {
          shortages.push(`${poolCounts[role]} ${ROLE_CATEGORY[role].toLowerCase()}${poolCounts[role] === 1 ? '' : 's'} in the pool for ${need} required slots`);
        }
      }
      if (pooled.length < size * teamCount) {
        shortages.push(`${pooled.length} players in the pool for ${size * teamCount} squad places`);
      }
      if (shortages.length > 0 && !state.settings.autoComplete) {
        fail(
          'INSUFFICIENT_POOL',
          `The pool is too small: ${shortages.join('; ')}. Add players, randomize the pool, enable Auto-complete squads, or reduce role requirements.`,
        );
      }

      startAuctionNow(state, now);
      return { state, changed: true };
    }

    case 'place_bid': {
      const f = requireFranchise(state, user);
      const validity = validateBid(state, f.id, command.amount, command.expectedNonce, command.expectedPlayerId, now);
      if (!validity.ok) fail(validity.code ?? 'BID_REJECTED', validity.message ?? 'Bid rejected.', 409);
      applyBidToState(state, f.id, command.amount, now);
      f.lastSeen = now;
      return { state, changed: true };
    }

    case 'pass': {
      const f = requireFranchise(state, user);
      const validity = applyPassToState(state, f.id);
      if (!validity.ok) fail(validity.code ?? 'PASS_REJECTED', validity.message ?? 'Pass rejected.', 409);
      f.lastSeen = now;
      return { state, changed: true };
    }

    case 'resolve_timer': {
      // Any participant can trigger expiry resolution. The server clock decides.
      requireFranchise(state, user);
      const changed = resolveTimer(state, now);
      if (changed) state.updatedAt = now;
      return { state, changed };
    }

    case 'host_control': {
      const host = requireHost(state, user);
      const action = command.action;
      if (action === 'restart') {
        if (state.status === 'lobby') fail('ALREADY_LOBBY', 'The room is already in the lobby.');
        state.status = 'lobby';
        state.tournament = null;
        state.auction = emptyAuction();
        state.squads = {};
        for (const f of state.franchises) {
          resetFranchisePurse(f, state.settings.purse);
          state.squads[f.id] = [];
          f.ready = f.userId === state.hostId;
        }
        return { state, changed: true };
      }
      if (state.status !== 'auction') fail('NOT_AUCTION', 'The auction is not running.');

      if (action === 'pause') {
        const a = state.auction;
        if (a.phase !== 'bidding') fail('NOT_BIDDING', 'There is no open bid to pause.');
        if (a.paused) return { state, changed: false };
        a.timerRemainingMs = Math.max(0, (a.timerEndsAt ?? now) - now);
        a.timerEndsAt = null;
        a.paused = true;
        return { state, changed: true };
      }
      if (action === 'resume') {
        const a = state.auction;
        if (!a.paused) return { state, changed: false };
        if (a.phase !== 'bidding') fail('NOT_BIDDING', 'There is no open bid to resume.');
        a.paused = false;
        a.timerEndsAt = now + Math.max(500, a.timerRemainingMs);
        return { state, changed: true };
      }
      if (action === 'advance') {
        const a = state.auction;
        if (a.paused) fail('PAUSED', 'Resume the auction before advancing.');
        if (a.phase === 'bidding') {
          finalizeCurrentPlayer(state, now);
          return { state, changed: true };
        }
        if (a.phase === 'sold' || a.phase === 'unsold') {
          advanceToNext(state, now);
          return { state, changed: true };
        }
        if (a.phase === 'needs_completion') {
          autoCompleteSquads(state, now);
          if (!allSquadsComplete(state)) fail('SQUAD_COMPLETION_FAILED', 'Some squads could not be completed automatically.', 500);
          completeAuctionNow(state, now);
          return { state, changed: true };
        }
        fail('NOT_BIDDING', 'There is nothing to advance.');
      }
      if (action === 'complete_squads') {
        const a = state.auction;
        if (a.phase !== 'needs_completion') fail('NOT_NEEDED', 'All squads are already complete.');
        const added = autoCompleteSquads(state, now);
        if (!allSquadsComplete(state)) fail('SQUAD_COMPLETION_FAILED', 'Some squads could not be completed automatically.', 500);
        if (added > 0) a.needsCompletion = false;
        completeAuctionNow(state, now);
        return { state, changed: true };
      }
      fail('VALIDATION', 'Unknown host action.');
    }

    case 'start_tournament': {
      requireHost(state, user);
      const pitch = command.pitch;
      if (pitch !== 'flat' && pitch !== 'balanced' && pitch !== 'bowler') fail('VALIDATION', 'Choose Flat, Balanced or Bowler-Friendly pitch.');
      const isNewSeason = command.newSeason === true;
      const allowed = state.status === 'auction_complete' || (isNewSeason && state.status === 'complete');
      if (!allowed) {
        fail('NOT_READY', state.status === 'tournament' || state.status === 'complete' ? 'This season is still in progress. Finish it before starting a new season.' : 'Finish the auction first.');
      }
      requireCompleteSquadsForTournament(state);
      const n = state.franchises.length;
      if (n < 2) fail('NEED_TEAMS', 'At least two franchises are needed.');
      let playoffTeams: 2 | 4 = command.playoffTeams ?? state.settings.playoffTeams;
      if (playoffTeams !== 2 && playoffTeams !== 4) fail('VALIDATION', 'Playoff format must be Top 2 or Top 4.');
      if (n < 4) playoffTeams = 2;
      state.settings.pitch = pitch;
      state.settings.playoffTeams = playoffTeams;
      const seedBase = `${state.code}:${now}:${state.version}:${Math.floor(Math.random() * 1e9)}`;
      const teams = teamLites(state);
      const fixtures = generateLeagueFixtures(teams, seedBase);
      const tournament: TournamentState = {
        pitch,
        seedBase,
        startedAt: now,
        completedAt: null,
        fixtures,
        playoffTeams,
        championId: null,
        runnerUpId: null,
        thirdPlaceId: null,
        awards: null,
      };
      state.tournament = tournament;
      state.status = 'tournament';
      return { state, changed: true };
    }

    case 'set_leadership': {
      if (state.status !== 'auction_complete' && state.status !== 'tournament' && state.status !== 'complete') {
        fail('BAD_PHASE', 'Choose your captain and vice-captain after the auction ends.');
      }
      const f = state.franchises.find((x) => x.userId === user.id);
      if (!f) fail('FORBIDDEN', 'You do not own a franchise in this room.', 403);
      const squadIds = new Set((state.squads[f.id] ?? []).map((p) => p.playerId));
      let captainId = f.captainId ?? null;
      let viceCaptainId = f.viceCaptainId ?? null;
      if (command.captainId !== undefined) {
        if (command.captainId === null) captainId = null;
        else if (!squadIds.has(command.captainId)) fail('NOT_IN_SQUAD', 'The captain must be a player in your squad.');
        else captainId = command.captainId;
      }
      if (command.viceCaptainId !== undefined) {
        if (command.viceCaptainId === null) viceCaptainId = null;
        else if (!squadIds.has(command.viceCaptainId)) fail('NOT_IN_SQUAD', 'The vice-captain must be a player in your squad.');
        else viceCaptainId = command.viceCaptainId;
      }
      if (captainId && viceCaptainId && captainId === viceCaptainId) {
        fail('SAME_LEADER', 'Captain and vice-captain must be two different players.');
      }
      // Picking a player for one role removes them from the other role.
      if (captainId && captainId === f.viceCaptainId) viceCaptainId = null;
      if (viceCaptainId && viceCaptainId === f.captainId) captainId = null;
      f.captainId = captainId;
      f.viceCaptainId = viceCaptainId;
      return { state, changed: true };
    }

    case 'simulate_fixture': {
      requireHost(state, user);
      const changed = simulateFixtureInState(state, command.fixtureId, now);
      if (!changed) fail('ALREADY_PLAYED', 'That match has already been simulated.');
      return { state, changed: true };
    }

    case 'simulate_round': {
      requireHost(state, user);
      const t = state.tournament;
      if (!t) fail('NO_TOURNAMENT', 'Start the tournament first.');
      if (t.championId) fail('SEASON_COMPLETE', 'This season is complete. Start a new season to play again.');
      let changed = false;
      if (t.fixtures.some((f) => f.stage === 'league' && f.status === 'scheduled')) {
        changed = simulateNextLeagueRound(state, now) > 0;
      } else {
        const next = nextPlayoffFixture(t);
        if (!next) fail('NO_FIXTURES', 'There are no scheduled fixtures to simulate.');
        changed = simulateFixtureInState(state, next.id, now);
      }
      if (!changed) fail('NO_FIXTURES', 'There are no scheduled fixtures to simulate.');
      return { state, changed: true };
    }

    case 'simulate_league': {
      requireHost(state, user);
      const t = state.tournament;
      if (!t) fail('NO_TOURNAMENT', 'Start the tournament first.');
      if (t.championId) fail('SEASON_COMPLETE', 'This season is complete.');
      const changed = simulateAllLeague(state, now) > 0;
      if (!changed) fail('NO_FIXTURES', 'All league matches are already complete.');
      return { state, changed: true };
    }

    case 'simulate_playoffs': {
      requireHost(state, user);
      const t = state.tournament;
      if (!t) fail('NO_TOURNAMENT', 'Start the tournament first.');
      if (t.championId) fail('SEASON_COMPLETE', 'The playoffs are already complete.');
      if (!leagueComplete(t.fixtures)) fail('LEAGUE_INCOMPLETE', 'Finish all league matches before simulating the playoffs.');
      let changed = false;
      try {
        changed = simulateAllPlayoffs(state, now) > 0;
      } catch (e) {
        if (e instanceof CommandError) throw e;
        throw e;
      }
      if (!changed) fail('NO_FIXTURES', 'There are no playoff fixtures to simulate.');
      return { state, changed: true };
    }

    default: {
      const exhaustive: never = command;
      fail('UNKNOWN_COMMAND', `Unknown command: ${JSON.stringify(exhaustive)}`);
    }
  }
}

// Re-export helpers that UI and tests may need without reaching into internals.
export { teamLites, squadsByTeam, aggregatePlayerStats, aggregateTeamStats, computeStandings };
export { requiredBid };
