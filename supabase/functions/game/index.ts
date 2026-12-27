/**
 * Cricket Auction Arena — Supabase Edge Function `game`.
 *
 * This function is the only writer of authoritative game state. It reuses the
 * exact same rules engine as the bundled local server (shared/commands.ts):
 * host permissions, bid validation, budgets, squad composition, timers, seeded
 * match simulation, standings, NRR, playoffs and awards are all validated here.
 *
 * Endpoint: POST /functions/v1/game  (verify_jwt = true)
 * Actions: session | create_room | join_room | get_state | command | leave_room
 *
 * Persistence:
 *   - public.auction_rooms.state (jsonb) is the canonical snapshot.
 *   - Every commit goes through the apply_game_state RPC, which row-locks the
 *     room, checks the expected version and bumps the version atomically.
 *   - Normalized projection tables (participants, franchises, players, bids,
 *     squads, fixtures, innings, ball_events, statistics, awards) are updated
 *     after each commit for SQL analytics and inspection.
 *   - Realtime: Postgres Changes on auction_rooms (RLS-protected, participants
 *     only). Clients refetch state through this function on every change.
 *
 * Timers:
 *   - Expired countdowns are resolved server-side at the start of every
 *     get_state / command call, and clients also call resolve_timer when the
 *     clock reaches zero. No browser can decide a winner; the server clock
 *     (Date.now() inside this function) and the version check decide.
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  CommandError,
  aggregatePlayerStats,
  aggregateTeamStats,
  applyCommand,
  computeStandings,
  createRoomState,
  generateRoomCode,
  joinRoomState,
  squadsByTeam,
  teamLites,
} from '../../../shared/commands.ts';
import type {
  Command,
  CreateRoomInput,
  Fixture,
  GameSettings,
  InningsResult,
  JoinRoomInput,
  MatchResult,
  PlayerAggregate,
  RoomState,
  SessionUser,
  TeamAggregate,
  TournamentAwards,
} from '../../../shared/types.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const admin: SupabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  // Every response carries the server clock so clients can align countdowns
  // even when a device clock is ahead or behind.
  const payload =
    body && typeof body === 'object' && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>), serverNow: Date.now() }
      : body;
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function fail(status: number, code: string, message: string, state?: RoomState): Response {
  return json({ error: { code, message }, ...(state ? { state } : {}) }, status);
}

interface RoomRow {
  code: string;
  host_id: string;
  host_name: string;
  status: string;
  format: string;
  auction_mode: string;
  state: RoomState;
  version: number;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cleanName(value: unknown, fallback = 'Guest'): string {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s.length >= 2 && s.length <= 24 ? s : fallback;
}

function errorCode(e: unknown): string {
  if (e instanceof CommandError) return e.code;
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.includes('ROOM_NOT_FOUND')) return 'ROOM_NOT_FOUND';
  if (msg.includes('VERSION_CONFLICT')) return 'VERSION_CONFLICT';
  return 'INTERNAL';
}

function errorStatus(code: string): number {
  if (code === 'ROOM_NOT_FOUND') return 404;
  if (code === 'FORBIDDEN' || code === 'UNAUTHORIZED') return 403;
  if (code.includes('VALIDATION') || code.includes('BAD_')) return 400;
  return 409;
}

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------
async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const header = req.headers.get('Authorization') ?? '';
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const meta = (data.user.user_metadata ?? {}) as { display_name?: string; name?: string };
  const { data: profile } = await admin
    .from('profiles')
    .select('display_name')
    .eq('id', data.user.id)
    .maybeSingle();
  const name = profile?.display_name ?? cleanName(meta.display_name ?? meta.name, 'Guest');
  return { id: data.user.id, name };
}

async function ensureProfile(user: SessionUser, requestedName?: string): Promise<SessionUser> {
  const name = cleanName(requestedName ?? user.name, user.name);
  const { error } = await admin
    .from('profiles')
    .upsert({ id: user.id, display_name: name, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) console.error('[game] profile upsert failed:', error.message);
  return { id: user.id, name };
}

// ---------------------------------------------------------------------------
// Room loading and atomic commits
// ---------------------------------------------------------------------------
async function loadRoom(code: string): Promise<RoomRow | null> {
  const { data, error } = await admin.from('auction_rooms').select('*').eq('code', code).maybeSingle();
  if (error) throw new Error(`ROOM_LOAD_FAILED: ${error.message}`);
  return (data as RoomRow | null) ?? null;
}

function requireParticipant(state: RoomState, user: SessionUser): void {
  if (!state.franchises.some((f) => f.userId === user.id)) {
    throw new CommandError('FORBIDDEN', 'You are not a participant in this private room.', 403);
  }
}

/**
 * Commit a new snapshot with optimistic concurrency. Returns the committed row,
 * or null when another writer won the race (caller reloads and retries).
 */
async function commitState(code: string, expectedVersion: number, nextState: RoomState): Promise<boolean> {
  nextState.version = expectedVersion + 1;
  const { error } = await admin.rpc('apply_game_state', {
    p_code: code,
    p_expected_version: expectedVersion,
    p_state: nextState,
  });
  if (error) {
    if (error.message.includes('VERSION_CONFLICT')) return false;
    throw new Error(`COMMIT_FAILED: ${error.message}`);
  }
  return true;
}

/**
 * Resolve an expired countdown on the server clock. This uses the shared rules
 * engine with the host identity, exactly like the local server's timer loop.
 */
async function resolveExpired(row: RoomRow | null): Promise<RoomRow | null> {
  if (!row) return null;
  let current = row;
  for (let attempt = 0; attempt < 4; attempt++) {
    const state = current.state;
    if (!state || state.status !== 'auction') return current;
    const a = state.auction;
    if (a.paused || a.timerEndsAt === null || Date.now() < a.timerEndsAt) return current;
    if (a.phase !== 'bidding' && a.phase !== 'sold' && a.phase !== 'unsold') return current;

    const prev = clone(state);
    const next = clone(state);
    const host: SessionUser = { id: next.hostId, name: next.hostName };
    try {
      applyCommand(next, host, { type: 'resolve_timer' }, Date.now());
    } catch {
      return current;
    }
    if (JSON.stringify(prev.auction) === JSON.stringify(next.auction)) return current;

    const ok = await commitState(current.code, current.version, next);
    if (!ok) {
      current = (await loadRoom(current.code)) as RoomRow;
      continue;
    }
    await syncProjections(prev, next).catch((e) => console.error('[game] timer projection failed:', e));
    const reloaded = await loadRoom(current.code);
    return reloaded ?? { ...current, version: current.version + 1, state: next };
  }
  return current;
}

// ---------------------------------------------------------------------------
// Normalized projection (queryable read model)
// ---------------------------------------------------------------------------
function rowsBatches<T>(rows: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

async function insertBatched(table: string, rows: Record<string, unknown>[]): Promise<void> {
  for (const batch of rowsBatches(rows)) {
    if (batch.length === 0) continue;
    const { error } = await admin.from(table).insert(batch);
    if (error) throw new Error(`${table} insert failed: ${error.message}`);
  }
}

async function deleteRoomRows(table: string, code: string): Promise<void> {
  const { error } = await admin.from(table).delete().eq('room_code', code);
  if (error) throw new Error(`${table} delete failed: ${error.message}`);
}

function playerStatRow(code: string, a: PlayerAggregate): Record<string, unknown> {
  return {
    room_code: code,
    player_id: a.playerId,
    name: a.name,
    team_id: a.teamId,
    matches: a.matches,
    innings: a.innings,
    runs: a.runs,
    balls_faced: a.ballsFaced,
    highest_score: a.highestScore,
    highest_not_out: a.highestNotOut,
    not_outs: a.notOuts,
    fours: a.fours,
    sixes: a.sixes,
    wickets: a.wickets,
    balls_bowled: a.ballsBowled,
    runs_conceded: a.runsConceded,
    best_wickets: a.bestWickets,
    best_runs: a.bestRuns,
    average: a.average,
    strike_rate: a.strikeRate,
    economy: a.economy,
    bowling_average: a.bowlingAverage,
  };
}

function teamStatRow(code: string, t: TeamAggregate): Record<string, unknown> {
  return {
    room_code: code,
    team_id: t.teamId,
    name: t.name,
    short_name: t.shortName,
    color: t.color,
    played: t.played,
    wins: t.wins,
    losses: t.losses,
    ties: t.ties,
    points: t.points,
    nrr: t.nrr,
    highest_total: t.highestTotal,
    lowest_total: t.lowestTotal,
    biggest_win: t.biggestWin,
    biggest_win_margin: t.biggestWinMargin,
    position: t.position,
  };
}

function inningsRow(code: string, fixtureId: string, inn: InningsResult): Record<string, unknown> {
  return {
    room_code: code,
    fixture_id: fixtureId,
    innings_number: inn.number,
    batting_team_id: inn.battingTeamId,
    bowling_team_id: inn.bowlingTeamId,
    runs: inn.runs,
    wickets: inn.wickets,
    legal_balls: inn.legalBalls,
    total_overs: inn.totalOvers,
    all_out: inn.allOut,
    target: inn.target,
    extras: inn.extras,
    batting: inn.batting,
    bowling: inn.bowling,
    fall_of_wickets: inn.fallOfWickets,
    over_summaries: inn.overSummaries,
    partnerships: inn.partnerships,
  };
}

function ballEventRows(code: string, fixtureId: string, inn: InningsResult): Record<string, unknown>[] {
  return inn.balls.map((b, index) => ({
    room_code: code,
    fixture_id: fixtureId,
    innings_number: inn.number,
    event_index: index,
    over: b.over,
    ball_in_over: b.ballInOver,
    legal_ball: b.legalBall,
    batter_id: b.batterId,
    non_striker_id: b.nonStrikerId,
    bowler_id: b.bowlerId,
    runs_bat: b.runsBat,
    extras: b.extras,
    extra_type: b.extraType,
    total_runs: b.totalRuns,
    is_wicket: b.isWicket,
    wicket_type: b.wicketType,
    dismissed_id: b.dismissedId,
    fielder_id: b.fielderId,
    score_runs: b.scoreRuns,
    score_wickets: b.scoreWickets,
    legal_balls: b.legalBalls,
    label: b.label,
    commentary: b.commentary,
  }));
}

async function writeMatchResult(code: string, fixture: Fixture, result: MatchResult): Promise<void> {
  const { error } = await admin.from('match_results').upsert(
    {
      room_code: code,
      fixture_id: fixture.id,
      seed: result.seed,
      pitch: result.pitch,
      overs: result.overs,
      format: result.format,
      toss_winner_id: result.tossWinnerId,
      toss_decision: result.tossDecision,
      winner_team_id: result.winnerTeamId,
      result_type: result.resultType,
      result_text: result.resultText,
      margin_runs: result.marginRuns,
      margin_wickets: result.marginWickets,
      balls_remaining: result.ballsRemaining,
      player_of_match_id: result.playerOfMatchId,
      super_over_count: result.superOverCount,
    },
    { onConflict: 'room_code,fixture_id' },
  );
  if (error) throw new Error(`match_results upsert failed: ${error.message}`);

  const allInnings: InningsResult[] = [...result.innings];
  let superOver: InningsResult[] = [];
  if (result.superOver) superOver = [...result.superOver.innings];

  for (const inn of [...allInnings, ...superOver]) {
    const { error: innErr } = await admin
      .from('innings')
      .upsert(inningsRow(code, fixture.id, inn), { onConflict: 'room_code,fixture_id,innings_number' });
    if (innErr) throw new Error(`innings upsert failed: ${innErr.message}`);

    const events = ballEventRows(code, fixture.id, inn);
    if (events.length > 0) {
      // Replace any previous attempt for this innings (Super Over replays).
      await admin
        .from('ball_events')
        .delete()
        .eq('room_code', code)
        .eq('fixture_id', fixture.id)
        .eq('innings_number', inn.number);
      await insertBatched('ball_events', events);
    }
  }
}

function tournamentSignature(t: RoomState['tournament']): string {
  if (!t) return 'none';
  return [
    t.startedAt,
    t.completedAt ?? '',
    t.fixtures.length,
    t.fixtures.filter((f) => f.status === 'completed').map((f) => f.id).join(','),
    t.championId ?? '',
    t.awards ? 'awards' : '',
  ].join('|');
}

async function syncTournament(code: string, prev: RoomState, next: RoomState): Promise<void> {
  const prevT = prev.tournament;
  const t = next.tournament;

  if (!t) {
    if (prevT) {
      await deleteRoomRows('tournament_awards', code);
      await deleteRoomRows('player_statistics', code);
      await deleteRoomRows('team_statistics', code);
      await deleteRoomRows('fixtures', code); // cascades match_results, innings, ball_events
      await deleteRoomRows('tournament_seasons', code);
    }
    return;
  }

  const newSeason = !prevT || prevT.startedAt !== t.startedAt;
  if (newSeason) {
    await deleteRoomRows('tournament_awards', code);
    await deleteRoomRows('player_statistics', code);
    await deleteRoomRows('team_statistics', code);
    await deleteRoomRows('fixtures', code); // cascades results, innings and ball events
    await deleteRoomRows('tournament_seasons', code);
  }

  const { error: seasonErr } = await admin.from('tournament_seasons').upsert(
    {
      room_code: code,
      pitch: t.pitch,
      seed_base: t.seedBase,
      started_at: t.startedAt,
      completed_at: t.completedAt,
      playoff_teams: t.playoffTeams,
      champion_id: t.championId,
      runner_up_id: t.runnerUpId,
      third_place_id: t.thirdPlaceId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'room_code' },
  );
  if (seasonErr) throw new Error(`tournament_seasons upsert failed: ${seasonErr.message}`);

  const fixtureRows = t.fixtures.map((f) => ({
    room_code: code,
    id: f.id,
    match_no: f.matchNo,
    stage: f.stage,
    round_no: f.roundNo,
    label: f.label,
    home_team_id: f.homeTeamId,
    away_team_id: f.awayTeamId,
    seed: f.seed,
    status: f.status,
    winner_team_id: f.result?.winnerTeamId ?? null,
    loser_team_id: f.loserTeamId ?? null,
    result: f.result ?? null,
  }));
  for (const batch of rowsBatches(fixtureRows)) {
    const { error } = await admin.from('fixtures').upsert(batch, { onConflict: 'room_code,id' });
    if (error) throw new Error(`fixtures upsert failed: ${error.message}`);
  }

  const keepIds = t.fixtures.map((f) => f.id);
  if (keepIds.length === 0) {
    await deleteRoomRows('fixtures', code);
  } else {
    await admin.from('fixtures').delete().eq('room_code', code).not('id', 'in', `(${keepIds.join(',')})`);
  }

  // Write full ball-by-ball data for fixtures completed since the previous snapshot.
  const previousCompleted = new Set(
    newSeason ? [] : (prevT?.fixtures ?? []).filter((f) => f.status === 'completed').map((f) => f.id),
  );
  for (const f of t.fixtures) {
    if (f.status === 'completed' && f.result && !previousCompleted.has(f.id)) {
      await writeMatchResult(code, f, f.result);
    }
  }

  // Aggregates: player stats, team stats and awards are derived from all
  // completed matches, excluding Super Overs, on every tournament change.
  if (newSeason || tournamentSignature(prevT) !== tournamentSignature(t)) {
    const teams = teamLites(next);
    const fixtures = t.fixtures;
    const squads = squadsByTeam(next);
    const standings = computeStandings(teams, fixtures);
    const playerStats = aggregatePlayerStats(fixtures, teams, next.roster, squads);
    const teamStats = aggregateTeamStats(standings, teams, fixtures);

    await deleteRoomRows('player_statistics', code);
    await insertBatched('player_statistics', playerStats.map((a) => playerStatRow(code, a)));
    await deleteRoomRows('team_statistics', code);
    await insertBatched('team_statistics', teamStats.map((x) => teamStatRow(code, x)));

    await deleteRoomRows('tournament_awards', code);
    const awards: TournamentAwards | null = t.awards;
    if (awards) {
      const entries = Object.entries(awards) as [keyof TournamentAwards, TournamentAwards[keyof TournamentAwards]][];
      const awardRows = entries
        .filter(([, a]) => !!a)
        .map(([key, a]) => ({
          room_code: code,
          award_key: key,
          player_id: a!.playerId,
          name: a!.name,
          team_id: a!.teamId,
          team_name: a!.teamName,
          value: a!.value,
        }));
      await insertBatched('tournament_awards', awardRows);
    }
  }
}

/**
 * Update the normalized read model from a committed snapshot. Failures are
 * logged and never roll back the authoritative state in auction_rooms.state.
 */
async function syncProjections(prev: RoomState, next: RoomState): Promise<void> {
  const code = next.code;
  const prevJson = JSON.stringify(prev);
  const nextJson = JSON.stringify(next);
  if (prevJson === nextJson) return;

  // Room summary columns (status, format, host name, version, updated_at) are
  // owned by apply_game_state, which already committed before this projection.

  // Profiles and participants.
  await deleteRoomRows('room_participants', code);
  await insertBatched(
    'room_participants',
    next.franchises.map((f) => ({
      room_code: code,
      user_id: f.userId,
      display_name: f.ownerName,
      role: f.userId === next.hostId ? 'host' : 'player',
      joined_at: f.joinedAt,
    })),
  );
  const profileRows = next.franchises.map((f) => ({
    id: f.userId,
    display_name: f.ownerName,
    updated_at: new Date().toISOString(),
  }));
  if (profileRows.length > 0) {
    const { error } = await admin.from('profiles').upsert(profileRows, { onConflict: 'id' });
    if (error) console.error('[game] profile projection failed:', error.message);
  }

  // Franchises.
  await deleteRoomRows('franchises', code);
  await insertBatched(
    'franchises',
    next.franchises.map((f) => ({
      room_code: code,
      id: f.id,
      user_id: f.userId,
      owner_name: f.ownerName,
      name: f.name,
      short_name: f.shortName,
      color: f.color,
      purse_initial: f.purseInitial,
      purse_remaining: f.purseRemaining,
      spent: f.spent,
      ready: f.ready,
      joined_at: f.joinedAt,
      last_seen: f.lastSeen,
    })),
  );

  // Settings.
  if (JSON.stringify(prev.settings) !== JSON.stringify(next.settings) || prevJson === '{}') {
    const settings: GameSettings = next.settings;
    const { error } = await admin.from('game_settings').upsert(
      {
        room_code: code,
        format: settings.format,
        composition: settings.composition,
        flexible: settings.flexible,
        auction_mode: settings.auctionMode,
        purse: settings.purse,
        bid_timer_sec: settings.bidTimerSec,
        increments: settings.increments,
        auto_complete: settings.autoComplete,
        max_teams: settings.maxTeams,
        playoff_teams: settings.playoffTeams,
        pitch: settings.pitch,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'room_code' },
    );
    if (error) throw new Error(`game_settings upsert failed: ${error.message}`);
  }

  // Players + auction pool only change in the lobby (pool edits / custom players).
  const rosterChanged = JSON.stringify(prev.roster) !== JSON.stringify(next.roster);
  const poolChanged = JSON.stringify(prev.poolIds) !== JSON.stringify(next.poolIds);
  if (rosterChanged) {
    const playerRows = next.roster.map((p) => ({
      room_code: code,
      id: p.id,
      name: p.name,
      country: p.country,
      nationality: p.nationality,
      batting_style: p.battingStyle,
      bowling_style: p.bowlingStyle,
      play_style: p.playStyle,
      primary_role: p.primaryRole,
      secondary_role: p.secondaryRole,
      category: p.category,
      overall: p.overall,
      batting: p.batting,
      bowling: p.bowling,
      power: p.power,
      rotation: p.rotation,
      pace: p.pace,
      spin: p.spin,
      fielding: p.fielding,
      keeping: p.keeping,
      form: p.form,
      consistency: p.consistency,
      experience: p.experience,
      base_price: p.basePrice,
      tier: p.tier,
      is_sample: p.isSample,
      is_custom: !!p.isCustom,
      is_replacement: !!p.isReplacement,
      portrait: p.portrait,
    }));
    for (const batch of rowsBatches(playerRows, 200)) {
      const { error } = await admin.from('players').upsert(batch, { onConflict: 'room_code,id' });
      if (error) throw new Error(`players upsert failed: ${error.message}`);
    }
    const ids = next.roster.map((p) => p.id);
    if (ids.length > 0) {
      await admin.from('players').delete().eq('room_code', code).not('id', 'in', `(${ids.join(',')})`);
    }
  }
  if (poolChanged || rosterChanged) {
    await deleteRoomRows('auction_player_pool', code);
    await insertBatched(
      'auction_player_pool',
      next.poolIds.map((playerId, position) => ({ room_code: code, player_id: playerId, position })),
    );
  }

  // Auction state.
  const a = next.auction;
  const { error: auctionErr } = await admin.from('auction_state').upsert(
    {
      room_code: code,
      phase: a.phase,
      round: a.round,
      queue: a.queue,
      current_index: a.index,
      current_player_id: a.currentPlayerId,
      current_bid: a.currentBid,
      current_bidder_id: a.currentBidderId,
      timer_ends_at: a.timerEndsAt,
      timer_remaining_ms: a.timerRemainingMs,
      paused: a.paused,
      passed: a.passed,
      nonce: a.nonce,
      started_at: a.startedAt,
      ended_at: a.endedAt,
      needs_completion: a.needsCompletion,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'room_code' },
  );
  if (auctionErr) throw new Error(`auction_state upsert failed: ${auctionErr.message}`);

  // Bids: append-only while history grows; rewrite when history is reset.
  if (JSON.stringify(prev.auction.history) !== JSON.stringify(a.history)) {
    const prevIds = new Set(prev.auction.history.map((b) => b.id));
    const nextIds = new Set(a.history.map((b) => b.id));
    const reset = prev.auction.history.some((b) => !nextIds.has(b.id));
    const mapBid = (b: (typeof a.history)[number]) => ({
      room_code: code,
      id: b.id,
      player_id: b.playerId,
      franchise_id: b.franchiseId,
      amount: b.amount,
      at: b.at,
      round: b.round,
      kind: b.kind,
    });
    if (reset) {
      await deleteRoomRows('bids', code);
      await insertBatched('bids', a.history.map(mapBid));
    } else {
      const fresh = a.history.filter((b) => !prevIds.has(b.id));
      if (fresh.length > 0) {
        const { error } = await admin.from('bids').upsert(fresh.map(mapBid), { onConflict: 'room_code,id' });
        if (error) throw new Error(`bids upsert failed: ${error.message}`);
      }
    }
  }

  // Squads and purchases.
  if (JSON.stringify(prev.squads) !== JSON.stringify(next.squads)) {
    await deleteRoomRows('squads', code);
    await deleteRoomRows('purchased_players', code);
    const squadRows: Record<string, unknown>[] = [];
    const purchaseRows: Record<string, unknown>[] = [];
    for (const [franchiseId, picks] of Object.entries(next.squads)) {
      for (const pick of picks) {
        squadRows.push({
          room_code: code,
          franchise_id: franchiseId,
          player_id: pick.playerId,
          price: pick.price,
          via: pick.via,
          acquired_at: pick.at,
        });
        purchaseRows.push({
          room_code: code,
          player_id: pick.playerId,
          franchise_id: franchiseId,
          price: pick.price,
          round: 1,
          via: pick.via,
          acquired_at: pick.at,
        });
      }
    }
    await insertBatched('squads', squadRows);
    await insertBatched('purchased_players', purchaseRows);
  }

  // Tournament + results + aggregates.
  if (tournamentSignature(prev.tournament) !== tournamentSignature(next.tournament)) {
    await syncTournament(code, prev, next);
  }
}

// ---------------------------------------------------------------------------
// Action handlers
// ---------------------------------------------------------------------------
async function handleCreateRoom(user: SessionUser, input: CreateRoomInput): Promise<Response> {
  if (!input) return fail(400, 'VALIDATION', 'Room details are required.');
  const now = Date.now();
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateRoomCode();
    const existing = await admin.from('auction_rooms').select('code').eq('code', code).maybeSingle();
    if (existing.data) continue;
    const host = await ensureProfile(user, input.hostName);
    const state = createRoomState(code, input, host, now);
    const { error } = await admin.from('auction_rooms').insert({
      code,
      host_id: host.id,
      host_name: state.hostName,
      status: state.status,
      format: state.settings.format,
      auction_mode: state.settings.auctionMode,
      state,
      version: 0,
    });
    if (error) {
      if (error.code === '23505') continue; // code or participant conflict: try another code
      throw new Error(`ROOM_INSERT_FAILED: ${error.message}`);
    }
    await syncProjections({ ...state, franchises: [], poolIds: [], roster: [], squads: {}, tournament: null, auction: state.auction, settings: state.settings } as RoomState, state).catch((e) =>
      console.error('[game] create projection failed:', e),
    );
    return json({ code, state }, 201);
  }
  return fail(500, 'CODE_COLLISION', 'Could not create a room code. Try again.');
}

async function handleJoinRoom(user: SessionUser, codeRaw: unknown, input: JoinRoomInput): Promise<Response> {
  const code = String(codeRaw ?? '').toUpperCase();
  if (!input) return fail(400, 'VALIDATION', 'Team details are required.');
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await loadRoom(code);
    if (!row) return fail(404, 'ROOM_NOT_FOUND', 'No room exists with that code.');
    const freshUser = await ensureProfile(user, input.displayName);
    const prev = row.state;
    const next = clone(prev);
    try {
      const result = joinRoomState(next, freshUser, input, Date.now());
      if (!result.changed) return json({ state: prev });
      const ok = await commitState(code, row.version, next);
      if (!ok) continue;
      await syncProjections(prev, next).catch((e) => console.error('[game] join projection failed:', e));
      return json({ state: next });
    } catch (e) {
      if (e instanceof CommandError) return json({ error: { code: e.code, message: e.message }, state: prev });
      throw e;
    }
  }
  return fail(409, 'VERSION_CONFLICT', 'The room changed while you joined. Please try again.');
}

async function handleCommand(user: SessionUser, codeRaw: unknown, command: Command): Promise<Response> {
  const code = String(codeRaw ?? '').toUpperCase();
  if (!command || typeof command !== 'object' || !('type' in command)) {
    return fail(400, 'VALIDATION', 'A command is required.');
  }
  const now = Date.now();

  for (let attempt = 0; attempt < 10; attempt++) {
    let row = await loadRoom(code);
    if (!row) return fail(404, 'ROOM_NOT_FOUND', 'No room exists with that code.');
    row = await resolveExpired(row);
    if (!row) return fail(404, 'ROOM_NOT_FOUND', 'No room exists with that code.');

    const prev = row.state;
    try {
      requireParticipant(prev, user);
    } catch (e) {
      if (e instanceof CommandError) return fail(e.status, e.code, e.message, prev);
      throw e;
    }

    const next = clone(prev);
    try {
      const result = applyCommand(next, user, command, now);
      if (!result.changed) return json({ state: prev, unchanged: true });
      const ok = await commitState(code, row.version, next);
      if (!ok) continue;
      await syncProjections(prev, next).catch((e) => console.error('[game] command projection failed:', e));
      return json({ state: next });
    } catch (e) {
      if (e instanceof CommandError) {
        // Include the fresh authoritative state so a rejected client can resync.
        return json({ error: { code: e.code, message: e.message }, state: prev });
      }
      const codeName = errorCode(e);
      if (codeName === 'VERSION_CONFLICT') continue;
      throw e;
    }
  }
  return fail(409, 'VERSION_CONFLICT', 'Many moves happened at once. Please try again.');
}

async function handleLeaveRoom(user: SessionUser, codeRaw: unknown): Promise<Response> {
  const code = String(codeRaw ?? '').toUpperCase();
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await loadRoom(code);
    if (!row) return fail(404, 'ROOM_NOT_FOUND', 'No room exists with that code.');
    const prev = row.state;
    if (!prev.franchises.some((f) => f.userId === user.id)) {
      return fail(403, 'FORBIDDEN', 'You are not a participant in this private room.');
    }
    if (prev.hostId === user.id) {
      return json({ error: { code: 'HOST_CANNOT_LEAVE', message: 'The host cannot leave the room.' } });
    }
    if (prev.status !== 'lobby') {
      return json({ error: { code: 'NOT_LOBBY', message: 'You cannot leave after the auction has started.' } });
    }
    const next = clone(prev);
    next.franchises = next.franchises.filter((f) => f.userId !== user.id);
    for (const fid of Object.keys(next.squads)) {
      if (!next.franchises.some((f) => f.id === fid)) delete next.squads[fid];
    }
    next.updatedAt = Date.now();
    const ok = await commitState(code, row.version, next);
    if (!ok) continue;
    await syncProjections(prev, next).catch((e) => console.error('[game] leave projection failed:', e));
    return json({ state: next });
  }
  return fail(409, 'VERSION_CONFLICT', 'The room changed while you left. Please try again.');
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.');

  try {
    const user = await getSessionUser(req);
    if (!user) return fail(401, 'UNAUTHORIZED', 'Start a Supabase session first.');

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return fail(400, 'BAD_JSON', 'Request body is not valid JSON.');
    }
    const action = String(body.action ?? '');

    switch (action) {
      case 'session': {
        const named = await ensureProfile(user, typeof body.name === 'string' ? body.name : user.name);
        return json({ user: named });
      }
      case 'create_room': {
        return await handleCreateRoom(user, body.input as CreateRoomInput);
      }
      case 'join_room': {
        return await handleJoinRoom(user, body.code, body.input as JoinRoomInput);
      }
      case 'get_state': {
        const code = String(body.code ?? '').toUpperCase();
        const row = await resolveExpired(await loadRoom(code));
        if (!row) return fail(404, 'ROOM_NOT_FOUND', 'No room exists with that code.');
        try {
          requireParticipant(row.state, user);
        } catch (e) {
          if (e instanceof CommandError) return fail(e.status, e.code, e.message);
          throw e;
        }
        return json({ state: row.state });
      }
      case 'command': {
        return await handleCommand(user, body.code, body.command as Command);
      }
      case 'leave_room': {
        return await handleLeaveRoom(user, body.code);
      }
      default:
        return fail(400, 'UNKNOWN_ACTION', `Unknown action "${action}".`);
    }
  } catch (e) {
    console.error('[game] unhandled error:', e);
    const code = errorCode(e);
    const message =
      e instanceof CommandError
        ? e.message
        : code === 'ROOM_NOT_FOUND'
          ? 'No room exists with that code.'
          : 'The game server could not complete that request. Please try again.';
    return fail(errorStatus(code), code, message);
  }
});
