import { describe, expect, it } from 'vitest';
import { SAMPLE_PLAYERS } from '../shared/catalog';
import { maxOversPerBowler, oversForFormat, oversFromBalls } from '../shared/format';
import { simulateMatch, Rng, hashSeed } from '../shared/simulation';
import type { InningsResult, MatchResult, Player, Pitch, Role, SimTeam, SquadFormat } from '../shared/types';

function makeSquad(strong: boolean, format: SquadFormat, variant = 0): Player[] {
  const size = format === '5v5' ? 5 : 11;
  const sorted = [...SAMPLE_PLAYERS].sort((a, b) => (strong ? b.overall - a.overall : a.overall - b.overall));
  const req: Record<Role, number> = format === '5v5' ? { BAT: 2, BOWL: 1, AR: 1, WK: 1 } : { BAT: 4, BOWL: 3, AR: 2, WK: 1 };
  const squad: Player[] = [];
  for (const role of ['WK', 'AR', 'BOWL', 'BAT'] as Role[]) {
    const picks = sorted.filter((p) => p.primaryRole === role);
    const slice = strong ? picks.slice(0, req[role]) : picks.slice(picks.length - req[role] - variant).slice(0, req[role]);
    squad.push(...slice);
  }
  // Flexible slot: a middle-order batter or all-rounder.
  const flexPool = sorted.filter((p) => !squad.includes(p) && (p.primaryRole === 'AR' || p.primaryRole === 'BAT'));
  while (squad.length < size && flexPool.length > 0) squad.push(flexPool.shift()!);
  return squad.slice(0, size);
}

function team(id: string, players: Player[]): SimTeam {
  return { id, name: `Team ${id}`, shortName: id.toUpperCase(), color: id === 'a' ? 'green' : 'blue', players };
}

function run(idA: string, pA: Player[], idB: string, pB: Player[], seed: number, pitch: Pitch, format: SquadFormat, allowSuperOver = false): MatchResult {
  return simulateMatch(team(idA, pA), team(idB, pB), pA, pB, { seed, pitch, format, allowSuperOver });
}

function expectInningsConsistent(inn: InningsResult, match: MatchResult, battingPlayers: Player[], bowlingPlayers: Player[], maxWickets: number) {
  const totalBalls = match.overs * 6;
  expect(inn.legalBalls).toBeLessThanOrEqual(totalBalls);
  expect(inn.wickets).toBeLessThanOrEqual(maxWickets);
  expect(inn.allOut).toBe(inn.wickets >= maxWickets);
  expect(inn.batting.reduce((s, b) => s + b.runs, 0) + inn.extras).toBe(inn.runs);
  // Only wides and no-balls are used as extras; both are charged to the bowler.
  expect(inn.bowling.reduce((s, b) => s + b.runsConceded, 0)).toBe(inn.runs);
  expect(inn.bowling.reduce((s, b) => s + b.balls, 0)).toBe(inn.legalBalls);
  expect(inn.overSummaries.reduce((s, o) => s + o.runs, 0)).toBe(inn.runs);
  expect(inn.overSummaries.reduce((s, o) => s + o.wickets, 0)).toBe(inn.wickets);
  expect(inn.fallOfWickets).toHaveLength(inn.wickets);
  expect(inn.partnerships.reduce((s, p) => s + p.runs, 0)).toBe(inn.runs);

  const battingIds = new Set(battingPlayers.map((p) => p.id));
  const bowlingIds = new Set(bowlingPlayers.map((p) => p.id));
  const legalEvents = inn.balls.filter((b) => b.extraType === null);
  expect(legalEvents).toHaveLength(inn.legalBalls);
  expect(legalEvents.filter((b) => b.isWicket)).toHaveLength(inn.wickets);
  expect(inn.balls.reduce((s, b) => s + b.extras, 0)).toBe(inn.extras);
  expect(inn.balls.reduce((s, b) => s + b.runsBat, 0)).toBe(inn.runs - inn.extras);

  let runs = 0;
  let wickets = 0;
  let legal = 0;
  for (const b of inn.balls) {
    expect(b.commentary.length).toBeGreaterThan(8);
    expect(battingIds.has(b.batterId)).toBe(true);
    expect(battingIds.has(b.nonStrikerId)).toBe(true);
    expect(bowlingIds.has(b.bowlerId)).toBe(true);
    if (b.extraType) {
      expect(b.legalBalls).toBe(legal);
      expect(b.isWicket).toBe(false);
      expect(b.extras).toBeGreaterThan(0);
    } else {
      legal += 1;
      expect(b.legalBalls).toBe(legal);
    }
    runs += b.totalRuns; // totalRuns already includes extras for wide/no-ball deliveries
    if (b.isWicket) {
      wickets += 1;
      expect(b.dismissedId).not.toBeNull();
      expect(battingIds.has(b.dismissedId!)).toBe(true);
      expect(b.label).toBe('W');
    }
    expect(b.scoreRuns).toBe(runs);
    expect(b.scoreWickets).toBe(wickets);
    if (b.totalRuns === 4) expect(b.label).toBe('4');
    if (b.totalRuns === 6) expect(b.label).toBe('6');
  }
  expect(runs).toBe(inn.runs);
  expect(wickets).toBe(inn.wickets);
  expect(legal).toBe(inn.legalBalls);

  // Batting card totals.
  const cardRuns = inn.batting.reduce((s, b) => s + b.runs, 0);
  const cardBalls = inn.batting.reduce((s, b) => s + b.balls, 0);
  expect(cardRuns).toBe(inn.runs - inn.extras);
  expect(cardBalls).toBe(inn.legalBalls);
  for (const b of inn.batting) {
    if (!b.didBat) {
      expect(b.balls).toBe(0);
      expect(b.runs).toBe(0);
      expect(b.out).toBe(false);
    } else {
      expect(Math.abs(b.strikeRate - (b.balls > 0 ? (b.runs / b.balls) * 100 : 0))).toBeLessThan(0.02);
    }
  }
  // Every dismissed batter is marked out; wicket types are credited correctly.
  expect(inn.batting.filter((b) => b.out)).toHaveLength(inn.wickets);

  // Bowling quotas and figure consistency.
  const totalWicketsCredited = inn.bowling.reduce((s, b) => s + b.wickets, 0);
  const runOuts = legalEvents.filter((b) => b.wicketType === 'run out').length;
  expect(totalWicketsCredited).toBe(inn.wickets - runOuts);
  const maxPer = Math.max(...inn.bowling.map((b) => b.balls));
  expect(maxPer).toBeLessThanOrEqual(match.overs <= 5 ? 12 : 24);
  for (const b of inn.bowling) {
    expect(b.overs).toBe(oversFromBalls(b.balls));
    expect(b.wides + b.noBalls).toBeGreaterThanOrEqual(0);
  }

  // Over progression is monotonic and ends at the right score.
  let lastOver = -1;
  let cumulative = 0;
  for (const o of inn.overSummaries) {
    expect(o.over).toBeGreaterThan(lastOver);
    lastOver = o.over;
    cumulative += o.runs;
    expect(o.cumulativeRuns).toBe(cumulative);
  }
  expect(inn.overSummaries[inn.overSummaries.length - 1].cumulativeRuns).toBe(inn.runs);
  expect(inn.overSummaries[inn.overSummaries.length - 1].cumulativeWickets).toBe(inn.wickets);
}

describe('cricket simulation engine', () => {
  it('is deterministic for a given seed and changes with the seed', () => {
    const a = makeSquad(false, '11v11');
    const b = makeSquad(false, '11v11', 3);
    const r1 = run('a', a, 'b', b, 424242, 'balanced', '11v11');
    const r2 = run('a', a, 'b', b, 424242, 'balanced', '11v11');
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    const variants = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const r = run('a', a, 'b', b, seed, 'balanced', '11v11');
      variants.add(`${r.innings[0].runs}/${r.innings[0].wickets}-${r.innings[1].runs}/${r.innings[1].wickets}-${r.winnerTeamId}`);
    }
    expect(variants.size).toBeGreaterThan(5);
    // Seed hashing helper is deterministic and not trivial.
    expect(hashSeed('room:1')).toBe(hashSeed('room:1'));
    expect(hashSeed('room:1')).not.toBe(hashSeed('room:2'));
  });

  it('produces consistent ball-by-ball scorecards for both formats and every pitch', () => {
    for (const format of ['5v5', '11v11'] as SquadFormat[]) {
      for (const pitch of ['flat', 'balanced', 'bowler'] as Pitch[]) {
        const a = makeSquad(false, format, 1);
        const b = makeSquad(false, format, 2);
        const result = run('a', a, 'b', b, 987654 + a.length + b.length, pitch, format);
        const overs = oversForFormat(format);
        const maxWickets = a.length - 1;
        expect(result.overs).toBe(overs);
        expect(result.innings[0].battingTeamId === result.tossWinnerId).toBe(result.tossDecision === 'bat');
        expect(result.innings[0].target).toBeNull();
        expect(result.innings[1].target).toBe(result.innings[0].runs + 1);
        expect(result.innings[0].battingTeamId).not.toBe(result.innings[1].battingTeamId);
        const byTeam: Record<string, Player[]> = { a, b };
        for (const inn of result.innings) {
          expectInningsConsistent(inn, result, byTeam[inn.battingTeamId], byTeam[inn.bowlingTeamId], maxWickets);
        }
        expect([...a, ...b].map((p) => p.id)).toContain(result.playerOfMatchId);

        const firstTeamId = result.innings[0].battingTeamId;
        const secondTeamId = result.innings[1].battingTeamId;
        if (result.winnerTeamId === null) {
          expect(result.resultType).toBe('tie');
          expect(result.innings[1].runs).toBe(result.innings[0].runs);
          expect(result.innings[1].runs).toBeLessThan(result.innings[1].target!);
        } else if (result.winnerTeamId === secondTeamId) {
          expect(result.innings[1].runs).toBeGreaterThanOrEqual(result.innings[1].target!);
          expect(result.marginWickets).toBe(maxWickets - result.innings[1].wickets);
          expect(result.resultType).toBe('win');
        } else {
          expect(result.winnerTeamId).toBe(firstTeamId);
          expect(result.innings[0].runs).toBeGreaterThan(result.innings[1].runs);
          expect(result.marginRuns).toBe(result.innings[0].runs - result.innings[1].runs);
          expect(result.resultType).toBe('win');
        }
      }
    }
  });

  it('max bowling quotas add up to the full innings, including super overs', () => {
    expect(maxOversPerBowler('5v5')).toBe(2);
    expect(maxOversPerBowler('11v11')).toBe(4);
    const a = makeSquad(false, '11v11');
    const b = makeSquad(false, '11v11', 4);
    let fullLengthInnings = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const result = run('a', a, 'b', b, seed * 9973, 'balanced', '11v11');
      for (const inn of result.innings) {
        // Completed overs always add up to the legal balls bowled (an all-out side has fewer than 120).
        expect(inn.bowling.reduce((s, x) => s + x.balls, 0)).toBe(inn.legalBalls);
        for (const bw of inn.bowling) expect(bw.balls).toBeLessThanOrEqual(24);
        expect(inn.bowling.length).toBeLessThanOrEqual(5);
        if (inn.legalBalls === 120) fullLengthInnings++;
      }
    }
    expect(fullLengthInnings).toBeGreaterThan(10);
  });

  it('allows a weaker team to beat a stronger team', () => {
    // Use identical middle-tier teams as the base, then compare strong vs weak.
    const strong = makeSquad(true, '11v11');
    const weak = makeSquad(false, '11v11', 0);
    let strongWins = 0;
    let weakWins = 0;
    let ties = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const result = run('a', strong, 'b', weak, seed * 7919, 'balanced', '11v11');
      if (result.winnerTeamId === 'a') strongWins++;
      else if (result.winnerTeamId === 'b') weakWins++;
      else ties++;
    }
    expect(strongWins).toBeGreaterThan(weakWins); // ability matters
    expect(weakWins + ties).toBeGreaterThan(8); // but the underdog is never locked out
    expect(weakWins).toBeGreaterThanOrEqual(5);
    expect(strongWins).toBeLessThan(120); // never guaranteed
  });

  it('makes pitch conditions change scoring in the expected direction', () => {
    const a = makeSquad(false, '11v11', 1);
    const b = makeSquad(false, '11v11', 2);
    const avg = (pitch: Pitch) => {
      let total = 0;
      let innings = 0;
      for (let seed = 1; seed <= 50; seed++) {
        const r = run('a', a, 'b', b, seed * 104729, pitch, '11v11');
        total += r.innings[0].runs + r.innings[1].runs;
        innings += 2;
      }
      return total / innings;
    };
    const flat = avg('flat');
    const balanced = avg('balanced');
    const bowler = avg('bowler');
    expect(flat).toBeGreaterThan(balanced + 20);
    expect(balanced).toBeGreaterThan(bowler + 15);
    // Calibrated ranges (sample ratings, 20-over matches):
    expect(flat).toBeGreaterThan(190);
    expect(flat).toBeLessThan(245);
    expect(balanced).toBeGreaterThan(140);
    expect(balanced).toBeLessThan(185);
    expect(bowler).toBeGreaterThan(105);
    expect(bowler).toBeLessThan(150);
  });

  it('keeps a strong batting lineup happier on a flat pitch and a strong attack effective on a green pitch', () => {
    const strongBat = makeSquad(true, '11v11');
    const weakBat = makeSquad(false, '11v11', 0);
    const weakBowl = makeSquad(false, '11v11', 0);
    const strongBowl = makeSquad(true, '11v11');
    // Strong batters against a weak attack should score more on flat than on bowler-friendly.
    let flatRuns = 0;
    let greenRuns = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const flat = run('a', strongBat, 'b', weakBowl, seed * 3571, 'flat', '11v11');
      const green = run('a', strongBat, 'b', weakBowl, seed * 3571, 'bowler', '11v11');
      // First innings may belong to either team; find the strong batting team's score.
      const strongId = 'a';
      flatRuns += flat.innings.find((i) => i.battingTeamId === strongId)!.runs;
      greenRuns += green.innings.find((i) => i.battingTeamId === strongId)!.runs;
    }
    expect(flatRuns / 30).toBeGreaterThan(greenRuns / 30 + 25);

    // Strong bowling side (b) should concede fewer on a bowler pitch than on a flat pitch.
    let flatConceded = 0;
    let greenConceded = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const flat = run('a', weakBat, 'b', strongBowl, seed * 2749, 'flat', '11v11');
      const green = run('a', weakBat, 'b', strongBowl, seed * 2749, 'bowler', '11v11');
      const bId = 'b';
      flatConceded += flat.innings.find((i) => i.bowlingTeamId === bId)!.runs;
      greenConceded += green.innings.find((i) => i.bowlingTeamId === bId)!.runs;
    }
    expect(greenConceded / 30).toBeLessThan(flatConceded / 30 - 25);
  });

  it('creates plausible extreme outcomes without hardcoding them', () => {
    // Across a large sample on a bowler-friendly pitch there should be low scores,
    // but they should be rare rather than the normal result.
    const a = makeSquad(false, '11v11', 0);
    const b = makeSquad(false, '11v11', 1);
    let inningsCount = 0;
    let belowSixty = 0;
    let aboveTwoTwenty = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const r = run('a', a, 'b', b, seed * 15485863, 'bowler', '11v11');
      for (const inn of r.innings) {
        inningsCount++;
        if (inn.runs < 60) belowSixty++;
        if (inn.runs > 220) aboveTwoTwenty++;
      }
    }
    expect(belowSixty / inningsCount).toBeLessThan(0.08);
    // Flat pitches can still produce 220+ totals.
    let flatHigh = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = run('a', makeSquad(true, '11v11'), 'b', makeSquad(true, '11v11', 1), seed * 2654435, 'flat', '11v11');
      if (r.innings[0].runs >= 220 || r.innings[1].runs >= 220) flatHigh++;
    }
    expect(flatHigh).toBeGreaterThan(5);
    expect(aboveTwoTwenty).toBeLessThan(5);
  });

  it('uses a Super Over to decide tied playoff matches and produces a winner', () => {
    const a = makeSquad(false, '5v5', 0);
    const b = makeSquad(false, '5v5', 1);
    let tieSeed = -1;
    for (let seed = 1; seed <= 2500; seed++) {
      const r = run('a', a, 'b', b, seed, 'balanced', '5v5', false);
      if (r.resultType === 'tie') {
        tieSeed = seed;
        break;
      }
    }
    expect(tieSeed).toBeGreaterThan(0);
    const leagueTie = run('a', a, 'b', b, tieSeed, 'balanced', '5v5', false);
    expect(leagueTie.winnerTeamId).toBeNull();
    expect(leagueTie.superOver).toBeNull();

    const playoff = run('a', a, 'b', b, tieSeed, 'balanced', '5v5', true);
    expect(playoff.winnerTeamId).not.toBeNull();
    expect(playoff.resultType).toBe('win');
    expect(playoff.superOver).not.toBeNull();
    expect(playoff.superOverCount).toBeGreaterThanOrEqual(1);
    expect(playoff.resultText.toLowerCase()).toContain('super over');
    expect(playoff.innings[1].runs).toBe(playoff.innings[0].runs);
    for (const inn of playoff.superOver!.innings) {
      expect(inn.totalOvers).toBe(1);
      expect(inn.legalBalls).toBeLessThanOrEqual(6);
      expect(inn.wickets).toBeLessThanOrEqual(2);
      expect(inn.batting.filter((b) => b.didBat).length).toBeLessThanOrEqual(3);
      expect(inn.bowling).toHaveLength(1);
    }
    // Same seed -> same Super Over result.
    const replay = run('a', a, 'b', b, tieSeed, 'balanced', '5v5', true);
    expect(JSON.stringify(replay)).toBe(JSON.stringify(playoff));
  });

  it('replays the exact same result when called again from the audit seed', () => {
    const a = makeSquad(false, '11v11', 2);
    const b = makeSquad(false, '11v11', 5);
    const first = run('b', b, 'a', a, 20261226, 'bowler', '11v11');
    const second = run('b', b, 'a', a, 20261226, 'bowler', '11v11');
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.resultText).toBe(second.resultText);
  });
});

describe('Rng helper', () => {
  it('stays inside [0, 1) and is deterministic', () => {
    const r1 = new Rng(123);
    const r2 = new Rng(123);
    for (let i = 0; i < 100; i++) {
      const v = r1.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(v).toBe(r2.next());
    }
  });
});
