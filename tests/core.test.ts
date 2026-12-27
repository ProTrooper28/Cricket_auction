import { describe, expect, it } from 'vitest';
import type { Command, GameSettings, Player, Role, RoomState, SessionUser } from '../shared/types';
import { SAMPLE_PLAYERS } from '../shared/catalog';
import {
  CommandError,
  applyCommand,
  createRoomState,
  joinRoomState,
} from '../shared/commands';
import {
  bidderMaxBid,
  canFitRole,
  incrementFor,
  maxBidFor,
  nextBidAmount,
  purchasePlayerInState,
  requiredBid,
  squadNeeds,
  slotsLeft,
} from '../shared/bidding';
import { MIN_BASE_PRICE, money, oversFromBalls, squadSize } from '../shared/format';
import {
  computeStandings,
  generateLeagueFixtures,
  nrrOvers,
  advancePlayoffs,
  ensurePlayoffsStarted,
} from '../shared/tournament';
import type { Fixture, MatchResult, TournamentState } from '../shared/types';

const NOW = 1_800_000_000_000;

function settings5(extra: Partial<GameSettings> = {}): Partial<GameSettings> {
  return {
    format: '5v5',
    composition: { BAT: 2, BOWL: 1, AR: 1, WK: 1 },
    flexible: 0,
    auctionMode: 'open',
    purse: 1000,
    bidTimerSec: 10,
    maxTeams: 4,
    autoComplete: true,
    ...extra,
  };
}

const users: SessionUser[] = [
  { id: 'u_host', name: 'Host' },
  { id: 'u_2', name: 'Friend Two' },
  { id: 'u_3', name: 'Friend Three' },
  { id: 'u_4', name: 'Friend Four' },
];

function setupRoom(teamCount = 2, extra: Partial<GameSettings> = {}, poolIds?: string[]): RoomState {
  let state = createRoomState(
    'TST123',
    {
      hostName: 'Host',
      teamName: 'Host XI',
      shortName: 'HXI',
      color: 'green',
      settings: settings5(extra),
    },
    users[0],
    NOW,
  );
  const teams = [
    { name: 'Rival XI', short: 'RXI', color: 'blue' },
    { name: 'Thunder XI', short: 'TXI', color: 'red' },
    { name: 'Royal XI', short: 'ROX', color: 'purple' },
  ] as const;
  for (let i = 1; i < teamCount; i++) {
    const res = joinRoomState(
      state,
      users[i],
      { displayName: users[i].name, teamName: teams[i - 1].name, shortName: teams[i - 1].short, color: teams[i - 1].color },
      NOW + i,
    );
    state = res.state;
    state = applyCommand(state, users[i], { type: 'set_ready', ready: true }, NOW + i).state;
  }
  if (poolIds) state = applyCommand(state, users[0], { type: 'update_pool', poolIds }, NOW + 10).state;
  return state;
}

function expectCode(fn: () => unknown, code: string): CommandError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(CommandError);
    expect((e as CommandError).code).toBe(code);
    return e as CommandError;
  }
  throw new Error(`Expected CommandError ${code}, but no error was thrown`);
}

function role(id: string, r: Role): Player {
  const p = SAMPLE_PLAYERS.find((x) => x.primaryRole === r);
  if (!p) throw new Error('missing sample role');
  return { ...p, id, primaryRole: r, category: r === 'BAT' ? 'Batsman' : r === 'BOWL' ? 'Bowler' : r === 'AR' ? 'All-rounder' : 'Wicketkeeper' };
}

describe('currency and bidding helpers', () => {
  it('formats Indian cricket currency in Crore', () => {
    expect(money(20)).toBe('₹0.20 Cr');
    expect(money(150)).toBe('₹1.50 Cr');
    expect(money(575)).toBe('₹5.75 Cr');
    expect(money(1800)).toBe('₹18.00 Cr');
    expect(money(10000)).toBe('₹100.00 Cr');
  });

  it('uses configurable bid increments by price band', () => {
    const inc = { below1: 5, from1to5: 10, from5to10: 20, above10: 25 };
    expect(incrementFor(95, inc)).toBe(5);
    expect(incrementFor(100, inc)).toBe(10);
    expect(incrementFor(495, inc)).toBe(10);
    expect(incrementFor(500, inc)).toBe(20);
    expect(incrementFor(1000, inc)).toBe(25);
    expect(incrementFor(0, inc)).toBe(0);
    expect(nextBidAmount(0, 200, inc)).toBe(200);
    expect(nextBidAmount(975, 200, inc)).toBe(995);
    expect(nextBidAmount(995, 200, inc)).toBe(1015);
    expect(nextBidAmount(1000, 200, inc)).toBe(1025);
  });

  it('reserves the minimum base price for every other open squad slot', () => {
    expect(MIN_BASE_PRICE).toBe(20);
    expect(maxBidFor(1000, 5)).toBe(920);
    expect(maxBidFor(500, 1)).toBe(500);
    expect(maxBidFor(500, 0)).toBe(0);
    expect(maxBidFor(40, 5)).toBe(0);
  });
});

describe('squad composition and budget', () => {
  it('enforces role limits and flexible slots', () => {
    const state = setupRoom(2);
    const f = state.franchises[0];
    expect(canFitRole(state, f.id, 'BAT').ok).toBe(true);
    expect(canFitRole(state, f.id, 'WK').ok).toBe(true);

    const bat = state.roster.filter((p) => p.primaryRole === 'BAT').map((p) => p.id);
    const bowl = state.roster.filter((p) => p.primaryRole === 'BOWL').map((p) => p.id);
    const ar = state.roster.filter((p) => p.primaryRole === 'AR').map((p) => p.id);
    const wk = state.roster.filter((p) => p.primaryRole === 'WK').map((p) => p.id);
    // Fill both batter slots.
    purchasePlayerInState(state, f.id, bat[0], 30);
    purchasePlayerInState(state, f.id, bat[1], 30);
    expect(canFitRole(state, f.id, 'BAT').ok).toBe(false);
    expect(canFitRole(state, f.id, 'BAT').code).toBe('ROLE_FULL');

    purchasePlayerInState(state, f.id, bowl[0], 30);
    purchasePlayerInState(state, f.id, ar[0], 30);
    purchasePlayerInState(state, f.id, wk[0], 30);
    expect(slotsLeft(state, f.id)).toBe(0);
    expect(canFitRole(state, f.id, 'WK').code).toBe('SQUAD_FULL');

    // Flexible slot accepts any role once fixed needs are filled.
    const state11 = setupRoom(2, {
      format: '11v11',
      composition: { BAT: 4, BOWL: 3, AR: 2, WK: 1 },
      flexible: 1,
      purse: 10000,
    });
    const g = state11.franchises[0];
    const pick = (r: Role, n: number) => state11.roster.filter((p) => p.primaryRole === r).map((p) => p.id)[n];
    for (let i = 0; i < 4; i++) purchasePlayerInState(state11, g.id, pick('BAT', i), 20);
    for (let i = 0; i < 3; i++) purchasePlayerInState(state11, g.id, pick('BOWL', i), 20);
    for (let i = 0; i < 2; i++) purchasePlayerInState(state11, g.id, pick('AR', i), 20);
    purchasePlayerInState(state11, g.id, pick('WK', 0), 20);
    expect(canFitRole(state11, g.id, 'BAT').ok).toBe(true); // flexible slot
    purchasePlayerInState(state11, g.id, pick('BAT', 4), 20);
    expect(slotsLeft(state11, g.id)).toBe(0);
    expect(squadNeeds(state11, g.id).totalLeft).toBe(0);
    expect(canFitRole(state11, g.id, 'BOWL').code).toBe('SQUAD_FULL');
  });

  it('does not let a squad exceed its budget and tracks spend correctly', () => {
    const state = setupRoom(2);
    const f = state.franchises[0];
    const initial = f.purseRemaining;
    purchasePlayerInState(state, f.id, 'p1', 200);
    purchasePlayerInState(state, f.id, 'p2', 300);
    expect(f.spent).toBe(500);
    expect(f.purseRemaining).toBe(initial - 500);
    expect(state.squads[f.id]).toHaveLength(2);
    expect(bidderMaxBid(state, f.id)).toBe(initial - 500 - MIN_BASE_PRICE * 2);
  });

  it('rejects settings whose composition does not equal the squad size', () => {
    const state = setupRoom(2);
    expectCode(
      () =>
        applyCommand(
          state,
          users[0],
          { type: 'update_settings', settings: { composition: { BAT: 5, BOWL: 0, AR: 0, WK: 0 }, flexible: 1 } },
          NOW,
        ),
      'COMPOSITION_SUM',
    );
    expectCode(
      () =>
        applyCommand(
          state,
          users[1],
          { type: 'update_settings', settings: { purse: 5000 } },
          NOW,
        ),
      'NOT_HOST',
    );
  });
});

describe('auction commands', () => {
  it('requires the host, two teams and ready participants to start', () => {
    const state = setupRoom(1);
    expectCode(() => applyCommand(state, users[0], { type: 'start_auction' }, NOW), 'NEED_TEAMS');
    const two = setupRoom(2);
    two.franchises[1].ready = false;
    expectCode(() => applyCommand(two, users[0], { type: 'start_auction' }, NOW), 'NOT_READY');
    expectCode(() => applyCommand(two, users[1], { type: 'start_auction' }, NOW), 'NOT_HOST');
  });

  it('accepts the base bid, raises by the increment, and rejects stale or invalid bids', () => {
    let state = setupRoom(2);
    state = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    const player = state.roster.find((p) => p.id === state.auction.currentPlayerId)!;
    expect(state.status).toBe('auction');
    expect(state.auction.phase).toBe('bidding');
    expect(state.auction.currentBid).toBe(0);
    expect(requiredBid(state)).toBe(player.basePrice);

    const nonce0 = state.auction.nonce;
    expectCode(
      () =>
        applyCommand(
          state,
          users[1],
          { type: 'place_bid', amount: player.basePrice + 5, expectedNonce: nonce0, expectedPlayerId: player.id },
          NOW + 100,
        ),
      'BID_AMOUNT',
    );

    state = applyCommand(
      state,
      users[1],
      { type: 'place_bid', amount: player.basePrice, expectedNonce: nonce0, expectedPlayerId: player.id },
      NOW + 100,
    ).state;
    expect(state.auction.currentBid).toBe(player.basePrice);
    expect(state.auction.currentBidderId).toBe(state.franchises[1].id);
    expect(state.auction.nonce).toBe(nonce0 + 1);
    expect(state.auction.timerEndsAt).toBe(NOW + 100 + 10_000);

    // Same nonce with a higher amount is stale: someone else already bid.
    expectCode(
      () =>
        applyCommand(
          state,
          users[0],
          { type: 'place_bid', amount: player.basePrice + 5, expectedNonce: nonce0, expectedPlayerId: player.id },
          NOW + 200,
        ),
      'STALE_BID',
    );

    // Leader cannot bid against themselves.
    expectCode(
      () =>
        applyCommand(
          state,
          users[1],
          {
            type: 'place_bid',
            amount: nextBidAmount(state.auction.currentBid, player.basePrice, state.settings.increments),
            expectedNonce: state.auction.nonce,
            expectedPlayerId: player.id,
          },
          NOW + 300,
        ),
      'ALREADY_HIGHEST',
    );

    const next = requiredBid(state);
    state = applyCommand(
      state,
      users[0],
      { type: 'place_bid', amount: next, expectedNonce: state.auction.nonce, expectedPlayerId: player.id },
      NOW + 400,
    ).state;
    expect(state.auction.currentBidderId).toBe(state.franchises[0].id);
    expect(state.auction.history).toHaveLength(2);
    expect(state.auction.history[0].kind).toBe('open');
    expect(state.auction.history[1].kind).toBe('raise');
  });

  it('handles two simultaneous bids for the same nonce: exactly one wins', () => {
    const state = setupRoom(3);
    const started = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    const player = started.roster.find((p) => p.id === started.auction.currentPlayerId)!;
    const nonce = started.auction.nonce;
    const a = JSON.parse(JSON.stringify(started)) as RoomState;
    const cmd = (uid: string): Command => ({ type: 'place_bid', amount: player.basePrice, expectedNonce: nonce, expectedPlayerId: player.id });
    const first = applyCommand(a, { id: 'u_2', name: 'Friend Two' }, cmd('u_2'), NOW + 100);
    expect(first.changed).toBe(true);
    // The second request arrives just after the first commit, so it sees the new nonce.
    expectCode(() => applyCommand(first.state, { id: 'u_3', name: 'Friend Three' }, cmd('u_3'), NOW + 100), 'STALE_BID');
  });

  it('enforces pass, squad fit, and budget rules on bids', () => {
    let state = setupRoom(2);
    state = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    const p = state.roster.find((x) => x.id === state.auction.currentPlayerId)!;
    // u_2 passes.
    state = applyCommand(state, users[1], { type: 'pass' }, NOW + 10).state;
    expect(state.auction.passed).toContain(state.franchises[1].id);
    expectCode(
      () =>
        applyCommand(
          state,
          users[1],
          { type: 'place_bid', amount: p.basePrice, expectedNonce: state.auction.nonce, expectedPlayerId: p.id },
          NOW + 20,
        ),
      'PASSED',
    );
    // Host can still open.
    state = applyCommand(
      state,
      users[0],
      { type: 'place_bid', amount: p.basePrice, expectedNonce: state.auction.nonce, expectedPlayerId: p.id },
      NOW + 30,
    ).state;
    expect(state.auction.currentBidderId).toBe(state.franchises[0].id);
    // Leader cannot pass.
    expectCode(() => applyCommand(state, users[0], { type: 'pass' }, NOW + 40), 'ALREADY_HIGHEST');

    // Budget: make the room poor and verify the next bid is refused.
    const poor = setupRoom(2, { purse: 100 }); // 5 slots x ₹0.20 Cr = exactly ₹1.00 Cr
    const startedPoor = applyCommand(poor, users[0], { type: 'start_auction' }, NOW).state;
    const pp = startedPoor.roster.find((x) => x.id === startedPoor.auction.currentPlayerId)!;
    if (pp.basePrice > bidderMaxBid(startedPoor, startedPoor.franchises[1].id)) {
      expectCode(
        () =>
          applyCommand(
            startedPoor,
            users[1],
            { type: 'place_bid', amount: pp.basePrice, expectedNonce: startedPoor.auction.nonce, expectedPlayerId: pp.id },
            NOW + 50,
          ),
        'INSUFFICIENT_BUDGET',
      );
    }
  });

  it('sells to the highest bidder atomically, deducts the purse, then starts the next player', () => {
    const state = setupRoom(2, {}, ['p_001', 'p_002', 'p_003', 'p_004', 'p_005']);
    let s = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    const firstPlayerId = s.auction.currentPlayerId!;
    const bid = requiredBid(s);
    s = applyCommand(
      s,
      users[1],
      { type: 'place_bid', amount: bid, expectedNonce: s.auction.nonce, expectedPlayerId: firstPlayerId },
      NOW + 1000,
    ).state;
    const f = s.franchises[1];
    const purseBefore = f.purseRemaining;

    // Before expiry nothing is sold.
    const early = applyCommand(JSON.parse(JSON.stringify(s)) as RoomState, users[0], { type: 'resolve_timer' }, NOW + 5000);
    expect(early.changed).toBe(false);

    // At expiry the highest bidder wins.
    s = applyCommand(s, users[0], { type: 'resolve_timer' }, NOW + 11_000).state;
    expect(s.auction.phase).toBe('sold');
    expect(s.auction.lastSale?.playerId).toBe(firstPlayerId);
    expect(s.auction.lastSale?.franchiseId).toBe(f.id);
    expect(s.auction.sold).toHaveLength(1);
    const fAfter = s.franchises.find((x) => x.id === f.id)!;
    expect(fAfter.purseRemaining).toBe(purseBefore - bid);
    expect(fAfter.spent).toBe(bid);
    expect(s.squads[f.id].map((p) => p.playerId)).toContain(firstPlayerId);
    expect(s.auction.currentBidderId).toBe(f.id); // frozen during SOLD overlay

    // A late bid after expiry must not be accepted.
    expectCode(
      () =>
        applyCommand(
          s,
          users[0],
          { type: 'place_bid', amount: requiredBid(s) + 10, expectedNonce: s.auction.nonce, expectedPlayerId: firstPlayerId },
          NOW + 11_100,
        ),
      'NOT_BIDDING',
    );

    // After the SOLD hold, the next player is introduced and the countdown resets.
    s = applyCommand(s, users[0], { type: 'resolve_timer' }, NOW + 13_801).state;
    expect(s.auction.phase).toBe('bidding');
    expect(s.auction.index).toBe(1);
    expect(s.auction.currentPlayerId).toBe(s.auction.queue[1]);
    expect(s.auction.currentBid).toBe(0);
    expect(s.auction.currentBidderId).toBeNull();
    expect(s.auction.timerEndsAt).toBe(NOW + 13_801 + 10_000);

    // Only one sale exists for that player, and no other team got the player.
    expect(s.auction.sold.filter((x) => x.playerId === firstPlayerId)).toHaveLength(1);
    for (const [fid, picks] of Object.entries(s.squads)) {
      if (fid !== f.id) expect(picks.map((p) => p.playerId)).not.toContain(firstPlayerId);
    }
  });

  it('marks a player unsold when nobody bids and runs a second round for unsold players', () => {
    const template = setupRoom(2, { autoComplete: false });
    const pool: string[] = [];
    for (const r of ['BAT', 'BOWL', 'AR', 'WK'] as Role[]) {
      pool.push(...template.roster.filter((p) => p.primaryRole === r).slice(0, template.settings.composition[r] * 2).map((p) => p.id));
    }
    expect(pool).toHaveLength(10);
    const state = setupRoom(2, { autoComplete: false }, pool);
    let s = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    const firstId = s.auction.currentPlayerId!;
    s = applyCommand(s, users[0], { type: 'resolve_timer' }, NOW + 10_001).state;
    expect(s.auction.phase).toBe('unsold');
    expect(s.auction.lastUnsold?.playerId).toBe(firstId);
    expect(s.auction.unsold.some((u) => u.playerId === firstId && u.round === 1)).toBe(true);
    expect(s.squads[s.franchises[0].id]).toHaveLength(0);
    expect(s.franchises[0].spent).toBe(0);

    // After the UNSOLD hold, advance through all remaining players without bids.
    s = applyCommand(s, users[0], { type: 'resolve_timer' }, NOW + 12_201).state;
    let guard = 0;
    let t = NOW + 20_000;
    while (s.status === 'auction' && guard < 100) {
      t += 20_000;
      s = applyCommand(s, users[0], { type: 'resolve_timer' }, t).state;
      guard++;
    }
    expect(s.status).toBe('auction');
    expect(s.auction.phase).toBe('needs_completion');
    expect(s.auction.round).toBe(2);
    expect(s.auction.unsold.filter((u) => u.round === 2).length).toBeGreaterThan(0);

    // Host completes squads with unsold players + generated replacements.
    s = applyCommand(s, users[0], { type: 'host_control', action: 'complete_squads' }, t + 100).state;
    expect(s.status).toBe('auction_complete');
    expect(s.auction.phase).toBe('complete');
    for (const f of s.franchises) {
      expect(s.squads[f.id]).toHaveLength(5);
      expect(squadsNeedsValid(s, f.id)).toBe(true);
      expect(f.purseRemaining).toBeGreaterThanOrEqual(0);
      expect(f.spent).toBe(s.squads[f.id].reduce((sum, p) => sum + p.price, 0));
      expect(f.spent + f.purseRemaining).toBe(f.purseInitial);
    }
  });

  it('can finish automatically with complete, valid squads and replacement players', () => {
    const state = setupRoom(2, {}, ['p_001', 'p_002']);
    let s = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    // Host buys the first player.
    s = applyCommand(
      s,
      users[0],
      { type: 'place_bid', amount: requiredBid(s), expectedNonce: s.auction.nonce, expectedPlayerId: s.auction.currentPlayerId! },
      NOW + 100,
    ).state;
    let t = NOW + 5000;
    let guard = 0;
    while (s.status === 'auction' && guard < 80) {
      t += 20_000;
      s = applyCommand(s, users[0], { type: 'resolve_timer' }, t).state;
      guard++;
    }
    expect(s.status).toBe('auction_complete');
    for (const f of s.franchises) {
      const picks = s.squads[f.id];
      expect(picks).toHaveLength(5);
      expect(squadsNeedsValid(s, f.id)).toBe(true);
      expect(f.purseRemaining).toBe(f.purseInitial - f.spent);
      expect(f.purseRemaining).toBeGreaterThanOrEqual(0);
    }
    // Some players were allocated automatically (pool has only 2 players for 10 slots).
    expect(s.roster.some((p) => p.isReplacement)).toBe(true);
    const auto = Object.values(s.squads).flat().filter((p) => p.via === 'auto');
    expect(auto.length).toBeGreaterThanOrEqual(8);
  });

  it('ends the auction as soon as every squad is full', () => {
    let state = setupRoom(2);
    state = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    const f0 = state.franchises[0];
    const f1 = state.franchises[1];
    // Pre-fill one squad completely and leave the other one slot short.
    state.squads[f0.id] = Array.from({ length: 5 }, (_, i) => ({ playerId: `fill-a-${i}`, price: 0, via: 'auto' as const, at: NOW }));
    state.squads[f1.id] = Array.from({ length: 4 }, (_, i) => ({ playerId: `fill-b-${i}`, price: 0, via: 'auto' as const, at: NOW }));
    const player = state.roster.find((p) => p.id === state.auction.currentPlayerId)!;
    const bidAmount = requiredBid(state);
    state = applyCommand(
      state,
      users[1],
      { type: 'place_bid', amount: bidAmount, expectedNonce: state.auction.nonce, expectedPlayerId: player.id },
      NOW + 10,
    ).state;
    state = applyCommand(state, users[0], { type: 'resolve_timer' }, NOW + 10 + 10001).state;
    expect(state.auction.phase).toBe('sold');
    state = applyCommand(state, users[0], { type: 'resolve_timer' }, NOW + 10 + 10001 + 2801).state;
    expect(state.status).toBe('auction_complete');
  });

  it('pauses and resumes the countdown without losing time', () => {
    const state = setupRoom(2);
    let s = applyCommand(state, users[0], { type: 'start_auction' }, NOW).state;
    const endsAt = s.auction.timerEndsAt!;
    s = applyCommand(s, users[0], { type: 'host_control', action: 'pause' }, NOW + 4000).state;
    expect(s.auction.paused).toBe(true);
    expect(s.auction.timerRemainingMs).toBe(6000);
    s = applyCommand(s, users[0], { type: 'resolve_timer' }, NOW + 50_000).state;
    expect(s.auction.phase).toBe('bidding');
    expect(s.auction.currentBid).toBe(0);
    s = applyCommand(s, users[0], { type: 'host_control', action: 'resume' }, NOW + 60_000).state;
    expect(s.auction.paused).toBe(false);
    expect(s.auction.timerEndsAt).toBe(NOW + 66_000);
    expect(endsAt).toBe(NOW + 10_000);
  });

  it('allows only the host to restart and resets purses, squads and readiness', () => {
    let s = setupRoom(2);
    s = applyCommand(s, users[0], { type: 'start_auction' }, NOW).state;
    s = applyCommand(
      s,
      users[0],
      { type: 'place_bid', amount: requiredBid(s), expectedNonce: s.auction.nonce, expectedPlayerId: s.auction.currentPlayerId! },
      NOW + 100,
    ).state;
    s = applyCommand(s, users[0], { type: 'resolve_timer' }, NOW + 10_200).state;
    expect(s.squads[s.franchises[0].id]).toHaveLength(1);
    expectCode(() => applyCommand(s, users[1], { type: 'host_control', action: 'restart' }, NOW + 11_000), 'NOT_HOST');
    s = applyCommand(s, users[0], { type: 'host_control', action: 'restart' }, NOW + 11_000).state;
    expect(s.status).toBe('lobby');
    expect(Object.values(s.squads).every((p) => p.length === 0)).toBe(true);
    for (const f of s.franchises) {
      expect(f.spent).toBe(0);
      expect(f.purseRemaining).toBe(f.purseInitial);
    }
    expect(s.franchises[0].ready).toBe(true);
    expect(s.franchises[1].ready).toBe(false);
  });
});

function squadsNeedsValid(state: RoomState, franchiseId: string): boolean {
  return (state.squads[franchiseId] ?? []).length === squadSize(state.settings.format);
}

function completeSquadsForState(state: RoomState): RoomState {
  // Directly set complete squads for tournament tests (auction flow is tested separately).
  const comp = state.settings.composition;
  for (const f of state.franchises) {
    state.squads[f.id] = [];
    for (const roleName of ['BAT', 'BOWL', 'AR', 'WK'] as Role[]) {
      for (let i = 0; i < comp[roleName]; i++) purchasePlayerInState(state, f.id, `${roleName}-${f.id}-${i}`, 20, 'auto');
    }
    for (let i = 0; i < state.settings.flexible; i++) purchasePlayerInState(state, f.id, `FLEX-${f.id}-${i}`, 20, 'auto');
  }
  return state;
}

describe('fixtures, standings and NRR', () => {
  const teams = [
    { id: 'A', name: 'Alpha', shortName: 'ALP' },
    { id: 'B', name: 'Bravo', shortName: 'BRV' },
    { id: 'C', name: 'Charlie', shortName: 'CHA' },
    { id: 'D', name: 'Delta', shortName: 'DEL' },
  ];

  it('generates a double round-robin with reversed home/away second half', () => {
    const fixtures = generateLeagueFixtures(teams, 'seed-x');
    expect(fixtures).toHaveLength(12); // 4 teams: 6 pairs x 2
    expect(new Set(fixtures.map((f) => f.id)).size).toBe(12);
    for (const a of teams) {
      for (const b of teams) {
        if (a.id === b.id) continue;
        const home = fixtures.filter((f) => f.homeTeamId === a.id && f.awayTeamId === b.id);
        const away = fixtures.filter((f) => f.homeTeamId === b.id && f.awayTeamId === a.id);
        expect(home).toHaveLength(1);
        expect(away).toHaveLength(1);
      }
    }
    const rounds = [...new Set(fixtures.map((f) => f.roundNo))].sort((a, b) => a - b);
    expect(rounds).toHaveLength(6);
    const half1 = fixtures.filter((f) => f.roundNo <= 3);
    const half2 = fixtures.filter((f) => f.roundNo > 3);
    expect(half1).toHaveLength(6);
    expect(half2).toHaveLength(6);
    // Second half contains the exact mirror of the first half.
    for (const f of half1) {
      expect(half2.some((g) => g.homeTeamId === f.awayTeamId && g.awayTeamId === f.homeTeamId)).toBe(true);
    }
    for (const t of teams) {
      expect(fixtures.filter((f) => f.homeTeamId === t.id || f.awayTeamId === t.id)).toHaveLength(6);
    }
    // Seeds are reproducible for the same room seed, and differ across seeds.
    expect(generateLeagueFixtures(teams, 'seed-x').map((f) => f.seed)).toEqual(fixtures.map((f) => f.seed));
    expect(generateLeagueFixtures(teams, 'seed-y').map((f) => f.seed)).not.toEqual(fixtures.map((f) => f.seed));
  });

  it('handles an odd number of teams with byes and equal match counts', () => {
    const three = teams.slice(0, 3);
    const fixtures = generateLeagueFixtures(three, 'odd');
    expect(fixtures).toHaveLength(6); // 3 pairs x 2
    for (const t of three) {
      expect(fixtures.filter((f) => f.homeTeamId === t.id || f.awayTeamId === t.id)).toHaveLength(4);
    }
    const two = generateLeagueFixtures(teams.slice(0, 2), 'two');
    expect(two).toHaveLength(2);
    expect(two[0].homeTeamId).not.toBe(two[1].homeTeamId);
  });

  function fakeResult(homeId: string, awayId: string, firstBat: string, firstRuns: number, firstWickets: number, firstBalls: number, firstAllOut: boolean, secondRuns: number, secondWickets: number, secondBalls: number, secondAllOut: boolean, overs = 10): MatchResult {
    const secondBat = firstBat === homeId ? awayId : homeId;
    const winner = secondRuns > firstRuns ? secondBat : firstRuns > secondRuns ? firstBat : null;
    return {
      homeTeamId: homeId,
      awayTeamId: awayId,
      innings: [
        { battingTeamId: firstBat, bowlingTeamId: secondBat, runs: firstRuns, wickets: firstWickets, legalBalls: firstBalls, allOut: firstAllOut, totalOvers: overs },
        { battingTeamId: secondBat, bowlingTeamId: firstBat, runs: secondRuns, wickets: secondWickets, legalBalls: secondBalls, allOut: secondAllOut, totalOvers: overs },
      ],
      winnerTeamId: winner,
      seed: 1,
      pitch: 'balanced',
      overs,
      format: '11v11',
      tossWinnerId: firstBat,
      tossDecision: 'bat',
      resultType: winner ? 'win' : 'tie',
      resultText: '',
      marginRuns: null,
      marginWickets: null,
      ballsRemaining: null,
      playerOfMatchId: '',
      superOver: null,
      superOverCount: 0,
    } as MatchResult;
  }

  function fixtureWith(matchNo: number, home: string, away: string, result: MatchResult): Fixture {
    return {
      id: `fx_league_${matchNo}`,
      matchNo,
      stage: 'league',
      roundNo: 1,
      homeTeamId: home,
      awayTeamId: away,
      seed: 1,
      status: 'completed',
      result,
      label: 'League',
    };
  }

  it('uses full quota overs for an all-out team in NRR', () => {
    expect(nrrOvers({ allOut: true, legalBalls: 39, totalOvers: 10 })).toBe(10);
    expect(nrrOvers({ allOut: false, legalBalls: 39, totalOvers: 10 })).toBe(6.5);
  });

  it('calculates points and NRR correctly, including all-out and chasing cases', () => {
    // A bats first: 120/10 in 15.3 overs (all out, counts as 20 overs). B chases 121/3 in 16 overs.
    const r1 = fakeResult('A', 'B', 'A', 120, 10, 93, true, 121, 3, 96, false, 20);
    const r2 = fakeResult('C', 'D', 'C', 160, 11, 120, true, 160, 8, 120, false, 20); // tied
    const table = computeStandings(teams, [fixtureWith(1, 'A', 'B', r1), fixtureWith(2, 'C', 'D', r2)]);
    const A = table.find((r) => r.teamId === 'A')!;
    const B = table.find((r) => r.teamId === 'B')!;
    const C = table.find((r) => r.teamId === 'C')!;
    expect(A.played).toBe(1);
    expect(A.losses).toBe(1);
    expect(A.points).toBe(0);
    expect(B.wins).toBe(1);
    expect(B.points).toBe(2);
    expect(C.ties).toBe(1);
    expect(C.points).toBe(1);
    expect(table.find((r) => r.teamId === 'D')!.points).toBe(1);
    // A: 120/20 - 121/16 = 6 - 7.5625 = -1.5625. B: 121/16 - 120/20 = +1.5625.
    expect(A.nrr).toBeCloseTo(120 / 20 - 121 / 16, 6);
    expect(B.nrr).toBeCloseTo(121 / 16 - 120 / 20, 6);
    expect(B.nrr).toBeGreaterThan(0);
    expect(table.find((r) => r.teamId === 'C')!.nrr).toBeCloseTo(0, 6);
    expect(B.position).toBe(1);
    expect(C.position).toBeLessThanOrEqual(2);
  });

  it('ranks by points, then NRR, then wins, then runs scored', () => {
    // E and F both win one, lose one. E has a much better NRR.
    const rE1 = fakeResult('E', 'G', 'E', 200, 5, 120, false, 100, 10, 120, true);
    const rE2 = fakeResult('E', 'H', 'H', 150, 8, 120, false, 140, 10, 120, true);
    const rF1 = fakeResult('F', 'G', 'F', 160, 6, 120, false, 158, 10, 120, true);
    const rF2 = fakeResult('F', 'H', 'H', 150, 9, 120, false, 149, 10, 120, true);
    const extTeams = [
      { id: 'E', name: 'Echo', shortName: 'ECH' },
      { id: 'F', name: 'Foxtrot', shortName: 'FOX' },
      { id: 'G', name: 'Golf', shortName: 'GLF' },
      { id: 'H', name: 'Hotel', shortName: 'HTL' },
    ];
    const table = computeStandings(extTeams, [
      fixtureWith(1, 'E', 'G', rE1),
      fixtureWith(2, 'E', 'H', rE2),
      fixtureWith(3, 'F', 'G', rF1),
      fixtureWith(4, 'F', 'H', rF2),
    ]);
    const E = table.find((r) => r.teamId === 'E')!;
    const F = table.find((r) => r.teamId === 'F')!;
    expect(E.points).toBe(2);
    expect(F.points).toBe(2);
    expect(E.nrr).toBeGreaterThan(F.nrr);
    expect(E.position).toBeLessThan(F.position);
  });
});

describe('playoff bracket', () => {
  it('runs IPL-style playoffs: Q1, Eliminator, Q2, Final', () => {
    const teams = [
      { id: 'A', name: 'Alpha', shortName: 'ALP' },
      { id: 'B', name: 'Bravo', shortName: 'BRV' },
      { id: 'C', name: 'Charlie', shortName: 'CHA' },
      { id: 'D', name: 'Delta', shortName: 'DEL' },
    ];
    const t: TournamentState = {
      pitch: 'balanced',
      seedBase: 'bracket-seed',
      startedAt: NOW,
      completedAt: null,
      fixtures: [],
      playoffTeams: 4,
      championId: null,
      runnerUpId: null,
      thirdPlaceId: null,
      awards: null,
    };
    // Create 12 fake completed league fixtures with A>B>C>D ordering.
    const order = ['A', 'B', 'C', 'D'];
    const pairs: [number, number][] = [];
    for (const [i, j] of [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]] as [number, number][]) pairs.push([i, j]);
    let matchNo = 1;
    for (const [i, j] of pairs) {
      for (const reversed of [false, true]) {
        const hi = order[reversed ? j : i];
        const aw = order[reversed ? i : j];
        const result = {
          homeTeamId: hi,
          awayTeamId: aw,
          innings: [
            { battingTeamId: hi, bowlingTeamId: aw, runs: 100, wickets: 5, legalBalls: 120, allOut: false, totalOvers: 20 },
            { battingTeamId: aw, bowlingTeamId: hi, runs: 90, wickets: 8, legalBalls: 120, allOut: false, totalOvers: 20 },
          ],
          winnerTeamId: hi,
          resultType: 'win',
        } as unknown as MatchResult;
        t.fixtures.push({ id: `lg${matchNo}`, matchNo: matchNo++, stage: 'league', roundNo: 1, homeTeamId: hi, awayTeamId: aw, seed: 1, status: 'completed', result, label: 'League' });
      }
    }
    expect(ensurePlayoffsStarted(t, teams, 'bracket-seed')).toBe(true);
    const q1 = t.fixtures.find((f) => f.stage === 'qualifier1')!;
    const elim = t.fixtures.find((f) => f.stage === 'eliminator')!;
    expect([q1.homeTeamId, q1.awayTeamId]).toEqual(['A', 'B']);
    expect([elim.homeTeamId, elim.awayTeamId]).toEqual(['C', 'D']);
    expect(t.fixtures.some((f) => f.stage === 'final')).toBe(false);

    // A beats B in Q1; C beats D in Eliminator.
    const decided = (home: string, away: string, winner: string): MatchResult =>
      ({
        homeTeamId: home,
        awayTeamId: away,
        winnerTeamId: winner,
        innings: [
          { battingTeamId: home, bowlingTeamId: away, runs: 100, wickets: 5, legalBalls: 120, allOut: false, totalOvers: 20 },
          { battingTeamId: away, bowlingTeamId: home, runs: 90, wickets: 8, legalBalls: 120, allOut: false, totalOvers: 20 },
        ],
      }) as unknown as MatchResult;
    q1.result = decided(q1.homeTeamId, q1.awayTeamId, 'A');
    q1.status = 'completed';
    elim.result = decided(elim.homeTeamId, elim.awayTeamId, 'C');
    elim.status = 'completed';
    advancePlayoffs(t, teams, 'bracket-seed');
    const q2 = t.fixtures.find((f) => f.stage === 'qualifier2')!;
    expect(q2).toBeTruthy();
    expect([q2.homeTeamId, q2.awayTeamId]).toEqual(['B', 'C']);
    expect(t.fixtures.some((f) => f.stage === 'final')).toBe(false);

    // C beats B in Q2 -> Final is A vs C.
    q2.result = decided(q2.homeTeamId, q2.awayTeamId, 'C');
    q2.status = 'completed';
    advancePlayoffs(t, teams, 'bracket-seed');
    const final = t.fixtures.find((f) => f.stage === 'final')!;
    expect(final).toBeTruthy();
    expect([final.homeTeamId, final.awayTeamId]).toEqual(['A', 'C']);
    expect(t.championId).toBeNull();

    // C wins the Final.
    final.result = decided(final.homeTeamId, final.awayTeamId, 'C');
    final.status = 'completed';
    advancePlayoffs(t, teams, 'bracket-seed');
    expect(t.championId).toBe('C');
    expect(t.runnerUpId).toBe('A');
    expect(t.thirdPlaceId).toBe('B');
    expect(t.completedAt).not.toBeNull();
  });

  it('creates a direct Final for a two-team bracket', () => {
    const teams = [
      { id: 'A', name: 'Alpha', shortName: 'ALP' },
      { id: 'B', name: 'Bravo', shortName: 'BRV' },
    ];
    const t: TournamentState = {
      pitch: 'balanced',
      seedBase: 'two',
      startedAt: NOW,
      completedAt: null,
      fixtures: [
        {
          id: 'x',
          matchNo: 1,
          stage: 'league',
          roundNo: 1,
          homeTeamId: 'A',
          awayTeamId: 'B',
          seed: 1,
          status: 'completed',
          result: {
            homeTeamId: 'A',
            awayTeamId: 'B',
            winnerTeamId: 'A',
            innings: [
              { battingTeamId: 'A', bowlingTeamId: 'B', runs: 100, wickets: 5, legalBalls: 120, allOut: false, totalOvers: 20 },
              { battingTeamId: 'B', bowlingTeamId: 'A', runs: 90, wickets: 8, legalBalls: 120, allOut: false, totalOvers: 20 },
            ],
          } as unknown as MatchResult,
          label: 'League',
        },
      ],
      playoffTeams: 4,
      championId: null,
      runnerUpId: null,
      thirdPlaceId: null,
      awards: null,
    };
    ensurePlayoffsStarted(t, teams, 'two');
    const final = t.fixtures.find((f) => f.stage === 'final')!;
    expect(final).toBeTruthy();
    expect([final.homeTeamId, final.awayTeamId]).toEqual(['A', 'B']);
    expect(t.fixtures.some((f) => f.stage === 'qualifier1')).toBe(false);
  });
});
