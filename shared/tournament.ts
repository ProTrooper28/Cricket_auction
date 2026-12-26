import type {
  Award,
  Fixture,
  FixtureStage,
  MatchResult,
  Pitch,
  Player,
  PlayerAggregate,
  SimTeam,
  SquadFormat,
  StandingRow,
  TeamAggregate,
  TeamColorKey,
  TournamentAwards,
  TournamentState,
} from './types.ts';
import { ballsFromOvers, formatNRR, oversFromBalls, squadSize } from './format.ts';
import { hashSeed } from './simulation.ts';

export interface TeamLite {
  id: string;
  name: string;
  shortName: string;
  color?: TeamColorKey;
}

// ---------------------------------------------------------------------------
// Fixture generation: double round robin using the circle method.
// ---------------------------------------------------------------------------

interface RoundPair {
  home: string | null;
  away: string | null;
}

function circleRounds(teamIds: string[]): RoundPair[][] {
  let ids: (string | null)[] = [...teamIds];
  if (ids.length % 2 === 1) ids.push(null);
  const n = ids.length;
  const rounds: RoundPair[][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: RoundPair[] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = ids[i];
      const b = ids[n - 1 - i];
      if (a !== null && b !== null) {
        // Alternate home advantage by round so no team has all home games first.
        if (r % 2 === 0) pairs.push({ home: a, away: b });
        else pairs.push({ home: b, away: a });
      }
    }
    rounds.push(pairs);
    // Rotate all but the first team.
    ids = [ids[0], ids[n - 1], ...ids.slice(1, n - 1)];
  }
  return rounds;
}

export function fixtureIdFor(matchNo: number, stage: FixtureStage): string {
  return `fx_${stage}_${matchNo}`;
}

export function makeFixture(
  stage: FixtureStage,
  matchNo: number,
  roundNo: number,
  homeTeamId: string,
  awayTeamId: string,
  seedBase: string,
  label?: string,
): Fixture {
  const stageLabel: Record<FixtureStage, string> = {
    league: `League · Round ${roundNo}`,
    qualifier1: 'Qualifier 1',
    eliminator: 'Eliminator',
    qualifier2: 'Qualifier 2',
    final: 'Final',
  };
  return {
    id: fixtureIdFor(matchNo, stage),
    matchNo,
    stage,
    roundNo,
    homeTeamId,
    awayTeamId,
    seed: hashSeed(`${seedBase}:${stage}:${matchNo}:${homeTeamId}:${awayTeamId}`),
    status: 'scheduled',
    result: null,
    label: label ?? stageLabel[stage],
  };
}

/**
 * Generate a double round-robin league:
 * every pair meets twice, in two halves, with home/away reversed in the second half.
 */
export function generateLeagueFixtures(teams: TeamLite[], seedBase: string): Fixture[] {
  if (teams.length < 2) return [];
  const firstHalf = circleRounds(teams.map((t) => t.id));
  const fixtures: Fixture[] = [];
  let matchNo = 1;
  const halfOneRoundCount = firstHalf.length;

  // First half.
  for (let r = 0; r < halfOneRoundCount; r++) {
    for (const pair of firstHalf[r]) {
      if (!pair.home || !pair.away) continue;
      fixtures.push(makeFixture('league', matchNo++, r + 1, pair.home, pair.away, seedBase));
    }
  }
  // Second half: same pairings, reverse order of rounds AND reverse home/away.
  for (let r = halfOneRoundCount - 1; r >= 0; r--) {
    const roundNo = halfOneRoundCount + (halfOneRoundCount - r);
    for (const pair of firstHalf[r]) {
      if (!pair.home || !pair.away) continue;
      fixtures.push(makeFixture('league', matchNo++, roundNo, pair.away, pair.home, seedBase));
    }
  }
  return fixtures;
}

// ---------------------------------------------------------------------------
// Points table and Net Run Rate
// ---------------------------------------------------------------------------

/** Overs used for NRR: an all-out team is treated as having faced its full quota. */
export function nrrOvers(innings: { allOut: boolean; legalBalls: number; totalOvers: number }): number {
  return innings.allOut ? innings.totalOvers : innings.legalBalls / 6;
}

export function computeStandings(teams: TeamLite[], fixtures: Fixture[]): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const t of teams) {
    rows.set(t.id, {
      teamId: t.id,
      played: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      points: 0,
      nrr: 0,
      runsFor: 0,
      ballsFaced: 0,
      runsAgainst: 0,
      ballsBowled: 0,
      form: [],
      position: 0,
    });
  }

  const league = fixtures
    .filter((f) => f.stage === 'league' && f.status === 'completed' && f.result)
    .sort((a, b) => a.matchNo - b.matchNo);

  for (const fx of league) {
    const result = fx.result as MatchResult;
    const home = rows.get(fx.homeTeamId);
    const away = rows.get(fx.awayTeamId);
    if (!home || !away) continue;

    // Points and results.
    for (const row of [home, away]) {
      row.played += 1;
    }
    if (result.winnerTeamId === null) {
      home.ties += 1;
      away.ties += 1;
      home.points += 1;
      away.points += 1;
      home.form.push('T');
      away.form.push('T');
    } else {
      const winner = rows.get(result.winnerTeamId);
      const loser = result.winnerTeamId === home.teamId ? away : home;
      if (winner) {
        winner.wins += 1;
        winner.points += 2;
        winner.form.push('W');
      }
      loser.losses += 1;
      loser.form.push('L');
    }

    // NRR totals. Super overs are not included in NRR.
    for (const inn of result.innings) {
      const batting = rows.get(inn.battingTeamId);
      const bowling = rows.get(inn.bowlingTeamId);
      if (!batting || !bowling) continue;
      const overs = nrrOvers(inn);
      const balls = Math.round(overs * 6);
      batting.runsFor += inn.runs;
      batting.ballsFaced += balls;
      bowling.runsAgainst += inn.runs;
      bowling.ballsBowled += balls;
    }
  }

  for (const row of rows.values()) {
    if (row.ballsFaced > 0) {
      row.nrr = row.runsFor / (row.ballsFaced / 6) - (row.ballsBowled > 0 ? row.runsAgainst / (row.ballsBowled / 6) : 0);
    }
    row.form = row.form.slice(-5);
  }

  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const sorted = [...rows.values()].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    // Compare NRR at 3 decimal places first, then exact, so tiny float noise never matters.
    const nrrA = Math.round(a.nrr * 1000);
    const nrrB = Math.round(b.nrr * 1000);
    if (nrrB !== nrrA) return nrrB - nrrA;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.runsFor !== a.runsFor) return b.runsFor - a.runsFor;
    return (teamName.get(a.teamId) ?? '').localeCompare(teamName.get(b.teamId) ?? '');
  });
  sorted.forEach((row, i) => {
    row.position = i + 1;
  });
  return sorted;
}

export function leagueComplete(fixtures: Fixture[]): boolean {
  const league = fixtures.filter((f) => f.stage === 'league');
  return league.length > 0 && league.every((f) => f.status === 'completed');
}

// ---------------------------------------------------------------------------
// Playoffs
// ---------------------------------------------------------------------------

function nextMatchNo(fixtures: Fixture[]): number {
  return fixtures.reduce((m, f) => Math.max(m, f.matchNo), 0) + 1;
}

/**
 * Create the first playoff fixtures once the league is complete.
 * - 4 qualifiers: Qualifier 1 (1 v 2) and Eliminator (3 v 4)
 * - 2 qualifiers: straight Final (1 v 2)
 */
export function ensurePlayoffsStarted(t: TournamentState, teams: TeamLite[], seedBase: string): boolean {
  const league = t.fixtures.filter((f) => f.stage === 'league');
  if (league.length === 0 || league.some((f) => f.status !== 'completed')) return false;
  if (t.fixtures.some((f) => f.stage !== 'league')) return false;
  if (teams.length < 2) return false;

  const standings = computeStandings(teams, t.fixtures);
  const qualifiers = Math.min(t.playoffTeams, teams.length);
  let changed = false;
  const baseRound = 1000;

  if (qualifiers >= 4 && teams.length >= 4) {
    const top4 = standings.slice(0, 4).map((r) => r.teamId);
    const matchNo = nextMatchNo(t.fixtures);
    t.fixtures.push(
      makeFixture('qualifier1', matchNo, baseRound + 1, top4[0], top4[1], seedBase, 'Qualifier 1 · 1st vs 2nd'),
    );
    t.fixtures.push(
      makeFixture('eliminator', matchNo + 1, baseRound + 1, top4[2], top4[3], seedBase, 'Eliminator · 3rd vs 4th'),
    );
    changed = true;
  } else {
    const top2 = standings.slice(0, 2).map((r) => r.teamId);
    if (top2.length === 2) {
      const matchNo = nextMatchNo(t.fixtures);
      t.fixtures.push(makeFixture('final', matchNo, baseRound + 3, top2[0], top2[1], seedBase, 'Final · 1st vs 2nd'));
      changed = true;
    }
  }
  return changed;
}

function findFixture(fixtures: Fixture[], stage: FixtureStage): Fixture | undefined {
  return fixtures.find((f) => f.stage === stage);
}

function winnerOf(fx: Fixture): string | null {
  return fx.result?.winnerTeamId ?? null;
}

function loserOf(fx: Fixture): string | null {
  const w = winnerOf(fx);
  if (!w) return null;
  return w === fx.homeTeamId ? fx.awayTeamId : fx.homeTeamId;
}

/**
 * Advance the playoff bracket after a result. Creates Qualifier 2 and the Final
 * when their participants are known, and crowns the champion after the Final.
 * Returns true when the state changed.
 */
export function advancePlayoffs(t: TournamentState, teams: TeamLite[], seedBase: string): boolean {
  if (t.championId) return false;
  let changed = false;
  const q1 = findFixture(t.fixtures, 'qualifier1');
  const elim = findFixture(t.fixtures, 'eliminator');
  let q2 = findFixture(t.fixtures, 'qualifier2');
  let final = findFixture(t.fixtures, 'final');

  if (q1 && elim && !q2) {
    if (q1.status === 'completed' && elim.status === 'completed') {
      const loserQ1 = loserOf(q1);
      const winnerElim = winnerOf(elim);
      if (loserQ1 && winnerElim) {
        const matchNo = nextMatchNo(t.fixtures);
        q2 = makeFixture('qualifier2', matchNo, 1002, loserQ1, winnerElim, seedBase, 'Qualifier 2 · Loser Q1 vs Winner Eliminator');
        t.fixtures.push(q2);
        changed = true;
      }
    }
  }

  if (q1 && !final) {
    if (q2 && q2.status === 'completed') {
      const winnerQ1 = winnerOf(q1);
      const winnerQ2 = winnerOf(q2);
      if (winnerQ1 && winnerQ2) {
        const matchNo = nextMatchNo(t.fixtures);
        final = makeFixture('final', matchNo, 1003, winnerQ1, winnerQ2, seedBase, 'Final');
        t.fixtures.push(final);
        changed = true;
      }
    }
  }

  // Direct final for a two-qualifier bracket is already present; nothing to create.
  if (final && final.status === 'completed' && final.result?.winnerTeamId) {
    const championId = final.result.winnerTeamId;
    const runnerUpId = championId === final.homeTeamId ? final.awayTeamId : final.homeTeamId;
    t.championId = championId;
    t.runnerUpId = runnerUpId;
    t.thirdPlaceId = q2 ? loserOf(q2) : null;
    t.completedAt = Date.now();
    changed = true;
  }

  return changed;
}

/** Is there any scheduled playoff fixture that can be played right now? */
export function nextPlayoffFixture(t: TournamentState): Fixture | null {
  if (t.championId) return null;
  const order: FixtureStage[] = ['qualifier1', 'eliminator', 'qualifier2', 'final'];
  for (const stage of order) {
    const fx = t.fixtures.find((f) => f.stage === stage && f.status === 'scheduled');
    if (fx) return fx;
  }
  return null;
}

/** Recompute playoff participation after every result; returns true if bracket changed. */
export function progressPlayoffs(t: TournamentState, teams: TeamLite[], seedBase: string): boolean {
  let changed = ensurePlayoffsStarted(t, teams, seedBase);
  // advancePlayoffs can chain: Q2 creation then Final creation once Q2 is complete.
  for (let i = 0; i < 3; i++) {
    const c = advancePlayoffs(t, teams, seedBase);
    changed = changed || c;
    if (!c) break;
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Player and team statistics
// ---------------------------------------------------------------------------

export function emptyPlayerAggregate(player: Player, team: TeamLite): PlayerAggregate {
  return {
    playerId: player.id,
    name: player.name,
    teamId: team.id,
    teamName: team.name,
    matches: 0,
    innings: 0,
    runs: 0,
    ballsFaced: 0,
    highestScore: 0,
    highestNotOut: false,
    notOuts: 0,
    fours: 0,
    sixes: 0,
    wickets: 0,
    ballsBowled: 0,
    runsConceded: 0,
    bestWickets: 0,
    bestRuns: 0,
    average: 0,
    strikeRate: 0,
    economy: 0,
    bowlingAverage: 0,
  };
}

export function finalisePlayerAggregate(a: PlayerAggregate): PlayerAggregate {
  const dismissals = Math.max(0, a.innings - a.notOuts);
  a.average = dismissals > 0 ? Math.round((a.runs / dismissals) * 100) / 100 : 0;
  a.strikeRate = a.ballsFaced > 0 ? Math.round((a.runs / a.ballsFaced) * 10000) / 100 : 0;
  a.economy = a.ballsBowled > 0 ? Math.round((a.runsConceded / (a.ballsBowled / 6)) * 100) / 100 : 0;
  a.bowlingAverage = a.wickets > 0 ? Math.round((a.runsConceded / a.wickets) * 100) / 100 : 0;
  return a;
}

/**
 * Aggregate player statistics from completed matches. Super Overs are excluded,
 * as they are in official cricket statistics.
 */
export function aggregatePlayerStats(
  fixtures: Fixture[],
  teams: TeamLite[],
  roster: Player[],
  squadsByTeam: Record<string, string[]>,
): PlayerAggregate[] {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const playerMap = new Map(roster.map((p) => [p.id, p]));
  const stats = new Map<string, PlayerAggregate>();

  const ensure = (playerId: string, teamId: string): PlayerAggregate | null => {
    const existing = stats.get(playerId);
    if (existing) return existing;
    const p = playerMap.get(playerId);
    const t = teamMap.get(teamId);
    if (!p || !t) return null;
    const agg = emptyPlayerAggregate(p, t);
    stats.set(playerId, agg);
    return agg;
  };

  // Register every squad member, so matches count even when they did not bat or bowl.
  for (const team of teams) {
    for (const pid of squadsByTeam[team.id] ?? []) ensure(pid, team.id);
  }

  const completed = fixtures
    .filter((f) => f.status === 'completed' && f.result)
    .sort((a, b) => a.matchNo - b.matchNo);

  for (const fx of completed) {
    const result = fx.result as MatchResult;
    // Matches played: every player in either squad.
    for (const teamId of [fx.homeTeamId, fx.awayTeamId]) {
      for (const pid of squadsByTeam[teamId] ?? []) {
        const agg = ensure(pid, teamId);
        if (agg) agg.matches += 1;
      }
    }
    for (const inn of result.innings) {
      for (const bat of inn.batting) {
        if (!bat.didBat) continue;
        const p = playerMap.get(bat.playerId);
        if (!p) continue;
        const agg = ensure(bat.playerId, inn.battingTeamId);
        if (!agg) continue;
        agg.innings += 1;
        agg.runs += bat.runs;
        agg.ballsFaced += bat.balls;
        agg.fours += bat.fours;
        agg.sixes += bat.sixes;
        if (!bat.out) agg.notOuts += 1;
        if (bat.runs > agg.highestScore) {
          agg.highestScore = bat.runs;
          agg.highestNotOut = !bat.out;
        } else if (bat.runs === agg.highestScore) {
          agg.highestNotOut = agg.highestNotOut || !bat.out;
        }
      }
      for (const bowl of inn.bowling) {
        if (bowl.balls === 0) continue;
        const agg = ensure(bowl.playerId, inn.bowlingTeamId);
        if (!agg) continue;
        agg.wickets += bowl.wickets;
        agg.ballsBowled += bowl.balls;
        agg.runsConceded += bowl.runsConceded;
        if (bowl.wickets > agg.bestWickets || (bowl.wickets === agg.bestWickets && bowl.runsConceded < agg.bestRuns)) {
          agg.bestWickets = bowl.wickets;
          agg.bestRuns = bowl.runsConceded;
        }
      }
    }
  }

  return [...stats.values()].map(finalisePlayerAggregate);
}

export function aggregateTeamStats(
  standings: StandingRow[],
  teams: TeamLite[],
  fixtures: Fixture[],
): TeamAggregate[] {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const standingMap = new Map(standings.map((s) => [s.teamId, s]));
  const completed = fixtures.filter((f) => f.status === 'completed' && f.result);

  return teams
    .map((team) => {
      const s = standingMap.get(team.id);
      const totals: number[] = [];
      let highestTotal = 0;
      let lowestTotal = 0;
      let biggestWin = '—';
      let biggestWinScore = -1;

      for (const fx of completed) {
        const result = fx.result as MatchResult;
        for (const inn of result.innings) {
          if (inn.battingTeamId === team.id) {
            totals.push(inn.runs);
            highestTotal = Math.max(highestTotal, inn.runs);
            lowestTotal = lowestTotal === 0 ? inn.runs : Math.min(lowestTotal, inn.runs);
          }
        }
        if (result.winnerTeamId === team.id) {
          const marginRuns = result.marginRuns ?? 0;
          const marginWickets = result.marginWickets ?? 0;
          const score = marginRuns > 0 ? marginRuns : marginWickets * 20 + (result.ballsRemaining ?? 0);
          if (score > biggestWinScore) {
            biggestWinScore = score;
            const opponentId = fx.homeTeamId === team.id ? fx.awayTeamId : fx.homeTeamId;
            const opponent = teamMap.get(opponentId);
            let text = '';
            if (result.superOver) text = `Super Over vs ${opponent?.shortName ?? 'opponent'}`;
            else if (marginRuns > 0) text = `by ${marginRuns} run${marginRuns === 1 ? '' : 's'} vs ${opponent?.shortName ?? 'opponent'}`;
            else text = `by ${marginWickets} wicket${marginWickets === 1 ? '' : 's'} vs ${opponent?.shortName ?? 'opponent'}`;
            biggestWin = text;
          }
        }
      }

      return {
        teamId: team.id,
        name: team.name,
        shortName: team.shortName,
        color: team.color ?? 'green',
        played: s?.played ?? 0,
        wins: s?.wins ?? 0,
        losses: s?.losses ?? 0,
        ties: s?.ties ?? 0,
        points: s?.points ?? 0,
        nrr: s?.nrr ?? 0,
        highestTotal,
        lowestTotal,
        biggestWin,
        biggestWinMargin: Math.max(0, biggestWinScore),
        position: s?.position ?? 0,
      } satisfies TeamAggregate;
    })
    .sort((a, b) => a.position - b.position);
}

// ---------------------------------------------------------------------------
// Awards
// ---------------------------------------------------------------------------

export interface AwardPlayerContext {
  player: Player;
  teamId: string;
}

function awardOf(agg: PlayerAggregate, value: string): Award {
  return {
    playerId: agg.playerId,
    name: agg.name,
    teamId: agg.teamId,
    teamName: agg.teamName,
    value,
  };
}

export function computeAwards(
  fixtures: Fixture[],
  teams: TeamLite[],
  roster: Player[],
  squadsByTeam: Record<string, string[]>,
  format: SquadFormat,
): TournamentAwards {
  const all = aggregatePlayerStats(fixtures, teams, roster, squadsByTeam);
  const played = all.filter((a) => a.matches > 0);
  if (played.length === 0) {
    return { playerOfTournament: null, highestRuns: null, highestWickets: null, bestStrikeRate: null, bestEconomy: null, mostSixes: null };
  }

  const sortedBy = (fn: (a: PlayerAggregate) => number, tie?: (a: PlayerAggregate, b: PlayerAggregate) => number) =>
    [...played].sort((a, b) => fn(b) - fn(a) || (tie ? tie(a, b) : 0) || a.name.localeCompare(b.name));

  // Player of the Tournament: batting runs, wickets, boundaries and a bowling economy bonus.
  const impact = (a: PlayerAggregate) => {
    const econBonus = a.ballsBowled >= 12 ? Math.max(0, 9 - a.economy) * a.ballsBowled * 0.05 : 0;
    return a.runs + a.wickets * 24 + a.sixes * 2 + a.fours * 0.5 + econBonus + (a.runs >= 30 ? 10 : 0) + (a.wickets >= 3 ? 8 : 0);
  };
  const pott = sortedBy(impact)[0];

  const runsList = sortedBy((a) => a.runs, (a, b) => b.strikeRate - a.strikeRate).filter((a) => a.runs > 0);
  const wktsList = sortedBy((a) => a.wickets, (a, b) => a.economy - b.economy).filter((a) => a.wickets > 0);
  const sixList = sortedBy((a) => a.sixes).filter((a) => a.sixes > 0);

  const minBallsFaced = format === '5v5' ? 15 : 40;
  let srPool = played.filter((a) => a.ballsFaced >= minBallsFaced && a.runs >= 15);
  if (srPool.length === 0) srPool = played.filter((a) => a.ballsFaced > 0 && a.runs > 0);
  const bestSR = [...srPool].sort((a, b) => b.strikeRate - a.strikeRate || b.runs - a.runs || a.name.localeCompare(b.name))[0];

  const minBallsBowled = format === '5v5' ? 12 : 48;
  let econPool = played.filter((a) => a.ballsBowled >= minBallsBowled);
  if (econPool.length === 0) econPool = played.filter((a) => a.ballsBowled > 0);
  const bestEcon = [...econPool].sort((a, b) => a.economy - b.economy || b.wickets - a.wickets || a.name.localeCompare(b.name))[0];

  return {
    playerOfTournament: pott ? awardOf(pott, `Impact ${Math.round(impact(pott))}`) : null,
    highestRuns: runsList[0] ? awardOf(runsList[0], `${runsList[0].runs} runs`) : null,
    highestWickets: wktsList[0] ? awardOf(wktsList[0], `${wktsList[0].wickets} wickets`) : null,
    bestStrikeRate: bestSR ? awardOf(bestSR, `SR ${bestSR.strikeRate.toFixed(2)}`) : null,
    bestEconomy: bestEcon ? awardOf(bestEcon, `Econ ${bestEcon.economy.toFixed(2)}`) : null,
    mostSixes: sixList[0] ? awardOf(sixList[0], `${sixList[0].sixes} sixes`) : null,
  };
}

// ---------------------------------------------------------------------------
// Convenience views and helpers used by UI and commands.
// ---------------------------------------------------------------------------

export function fixturesForTeam(fixtures: Fixture[], teamId: string): Fixture[] {
  return fixtures.filter((f) => f.homeTeamId === teamId || f.awayTeamId === teamId);
}

export function matchScoreSummary(result: MatchResult): { first: string; second: string } {
  return {
    first: `${result.innings[0].runs}/${result.innings[0].wickets} (${oversFromBalls(result.innings[0].legalBalls)})`,
    second: `${result.innings[1].runs}/${result.innings[1].wickets} (${oversFromBalls(result.innings[1].legalBalls)})`,
  };
}

export function tournamentChampion(t: TournamentState, teams: TeamLite[]): TeamLite | null {
  return teams.find((x) => x.id === t.championId) ?? null;
}

export function buildSimTeams(
  teams: { id: string; name: string; shortName: string; color: TeamColorKey; players: Player[] }[],
): SimTeam[] {
  return teams.map((t) => ({ id: t.id, name: t.name, shortName: t.shortName, color: t.color, players: t.players }));
}

export const DEFAULT_PLAYOFF_ROUND = 1000;
export const DEFAULT_PITCH: Pitch = 'balanced';
export const nrrDisplay = formatNRR;
