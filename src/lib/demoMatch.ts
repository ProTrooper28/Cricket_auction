import { COMPOSITION_PRESETS, DEFAULT_SETTINGS } from '../../shared/bidding';
import { SAMPLE_PLAYERS } from '../../shared/catalog';
import { simulateMatch } from '../../shared/simulation';
import type { Fixture, Franchise, Player, RoomState, SquadPick, TournamentState } from '../../shared/types';

export const DEMO_MATCH_ID = 'demo-match';

/** Five sample players for one demo side: two batters, a keeper, an all-rounder and a bowler. */
function pickTeam(offset: number): Player[] {
  const byRole = (role: Player['primaryRole']) =>
    [...SAMPLE_PLAYERS].filter((p) => p.primaryRole === role).sort((a, b) => b.overall - a.overall);
  const bat = byRole('BAT');
  const wk = byRole('WK');
  const ar = byRole('AR');
  const bowl = byRole('BOWL');
  const picks = [bat[offset], bat[offset + 2], wk[offset], ar[offset], bowl[offset]];
  return picks.filter((p): p is Player => !!p).map((p) => ({ ...p }));
}

/**
 * A self-contained demo match for the Match Centre animation.
 * It uses the same seeded simulation as a real room, but needs no auction,
 * no account and no server round trip.
 */
export function buildDemoRoom(): { state: RoomState; fixture: Fixture } {
  const now = Date.now();
  const homePlayers = pickTeam(0);
  const awayPlayers = pickTeam(1);
  // Demo: two players come into this match in good form from their last game.
  if (homePlayers[0]) homePlayers[0].form = 93;
  if (awayPlayers[0]) awayPlayers[0].form = 91;
  const seed = 20261226;
  const pitch = 'balanced' as const;

  const home: Franchise = {
    id: 'demo-home',
    userId: 'demo-user-1',
    ownerName: 'Demo Host',
    name: 'Coastal Kings',
    shortName: 'CST',
    color: 'green',
    purseInitial: 10000,
    purseRemaining: 8650,
    spent: 1350,
    ready: true,
    joinedAt: now,
    lastSeen: now,
  };
  const away: Franchise = {
    id: 'demo-away',
    userId: 'demo-user-2',
    ownerName: 'Demo Friend',
    name: 'Desert Falcons',
    shortName: 'DSF',
    color: 'blue',
    purseInitial: 10000,
    purseRemaining: 8420,
    spent: 1580,
    ready: true,
    joinedAt: now,
    lastSeen: now,
  };

  const result = simulateMatch(
    { id: home.id, name: home.name, shortName: home.shortName, color: home.color },
    { id: away.id, name: away.name, shortName: away.shortName, color: away.color },
    homePlayers,
    awayPlayers,
    { seed, pitch, format: '5v5', overs: 5, allowSuperOver: false },
  );

  const fixture: Fixture = {
    id: DEMO_MATCH_ID,
    matchNo: 1,
    stage: 'league',
    roundNo: 1,
    homeTeamId: home.id,
    awayTeamId: away.id,
    seed,
    status: 'completed',
    result,
    label: 'Demo match',
    winnerTeamId: result.winnerTeamId,
    loserTeamId: result.winnerTeamId === home.id ? away.id : result.winnerTeamId === away.id ? home.id : null,
  };

  const tournament: TournamentState = {
    pitch,
    seedBase: 'demo-seed',
    startedAt: now,
    completedAt: null,
    fixtures: [fixture],
    playoffTeams: 2,
    championId: null,
    runnerUpId: null,
    thirdPlaceId: null,
    awards: null,
  };

  const picks = (players: Player[]): SquadPick[] =>
    players.map((p) => ({ playerId: p.id, price: p.basePrice, via: 'auto' as const, at: now }));

  const state: RoomState = {
    code: 'DEMO',
    hostId: home.userId,
    hostName: home.ownerName,
    status: 'tournament',
    createdAt: now,
    updatedAt: now,
    version: 1,
    settings: { ...DEFAULT_SETTINGS, ...COMPOSITION_PRESETS['5v5'], format: '5v5', purse: 10000, bidTimerSec: 15 },
    franchises: [home, away],
    roster: [...homePlayers, ...awayPlayers],
    poolIds: [...homePlayers, ...awayPlayers].map((p) => p.id),
    auction: {
      phase: 'complete',
      round: 2,
      queue: [],
      index: 0,
      currentPlayerId: null,
      currentBid: 0,
      currentBidderId: null,
      timerEndsAt: null,
      timerRemainingMs: 0,
      paused: false,
      passed: [],
      nonce: 0,
      startedAt: now,
      endedAt: now,
      history: [],
      sold: [],
      unsold: [],
      lastSale: null,
      lastUnsold: null,
      needsCompletion: false,
    },
    squads: { [home.id]: picks(homePlayers), [away.id]: picks(awayPlayers) },
    tournament,
  };

  return { state, fixture };
}
