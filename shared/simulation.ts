import type {
  BallEvent,
  BattingCard,
  BowlingCard,
  FallOfWicket,
  InningsResult,
  MatchResult,
  OverSummary,
  Partnership,
  Pitch,
  Player,
  Role,
  SimTeam,
  SquadFormat,
  SuperOverResult,
} from './types.ts';
import { ballsFromOvers, clamp, maxOversPerBowler, oversForFormat, oversFromBalls } from './format.ts';

// ---------------------------------------------------------------------------
// Deterministic RNG (mulberry32). Every match is a pure function of its seed.
// ---------------------------------------------------------------------------

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Final avalanche
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

export class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  int(maxExclusive: number): number {
    return Math.floor(this.next() * maxExclusive);
  }
  pick<T>(arr: T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  weighted<T>(items: T[], weights: number[]): T {
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) return items[Math.floor(this.next() * items.length)];
    let r = this.next() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }
}

// ---------------------------------------------------------------------------
// Pitch model
// ---------------------------------------------------------------------------

const PITCH_MODEL: Record<
  Pitch,
  { batMod: number; bowlMod: number; four: number; six: number; wicket: number; extra: number }
> = {
  flat: { batMod: 9, bowlMod: -5, four: 1.25, six: 1.4, wicket: 0.9, extra: 0.88 },
  balanced: { batMod: 0, bowlMod: 0, four: 1.0, six: 1.0, wicket: 1.0, extra: 1.0 },
  bowler: { batMod: -6, bowlMod: 7, four: 0.74, six: 0.73, wicket: 1.16, extra: 1.06 },
};

// ---------------------------------------------------------------------------
// Player ability helpers (exported for tests and analytics)
// ---------------------------------------------------------------------------

export function batterAbility(p: Player): number {
  return p.batting * 0.58 + p.power * 0.2 + p.rotation * 0.14 + p.consistency * 0.08;
}

export function bowlerAbility(p: Player): number {
  return p.bowling * 0.68 + Math.max(p.pace, p.spin) * 0.18 + p.consistency * 0.14;
}

/** A player at or above this form rating is shown as "In form". */
export const IN_FORM_THRESHOLD = 85;

function formFactor(form: number): number {
  // Form moves ability by roughly ±10%. A player in form has more confidence,
  // finds the boundary more often and loses fewer wickets.
  return 1 + ((clamp(form, 30, 100) - 68) / 100) * 0.32;
}

function roleOrder(role: Role): number {
  return { BAT: 0, WK: 1, AR: 2, BOWL: 3 }[role];
}

/** Pick a batting order: two best specialist batters open, then roles by finish. */
export function pickBattingOrder(team: SimTeam): Player[] {
  const players = [...team.players];
  const topOrderCandidates = players
    .filter((p) => p.primaryRole !== 'BOWL')
    .sort((a, b) => b.batting * 0.7 + b.power * 0.2 + b.rotation * 0.1 - (a.batting * 0.7 + a.power * 0.2 + a.rotation * 0.1));
  const openers = topOrderCandidates.slice(0, Math.min(2, players.length));
  const openerIds = new Set(openers.map((p) => p.id));
  const rest = players
    .filter((p) => !openerIds.has(p.id))
    .sort((a, b) => roleOrder(a.primaryRole) - roleOrder(b.primaryRole) || b.batting - a.batting);
  return [...openers, ...rest];
}

/** Select the bowlers and their over quotas. */
export function pickBowlingAttack(
  team: SimTeam,
  totalOvers: number,
  maxPerBowler: number,
  rng: Rng,
  pitch: Pitch,
): { attack: Player[]; sequence: Player[]; quotas: Record<string, number> } {
  const needed = Math.max(1, Math.ceil(totalOvers / maxPerBowler));
  const available = [...team.players].sort((a, b) => bowlerAbility(b) - bowlerAbility(a));
  // Prefer specialist bowlers and all-rounders, but everyone is allowed to bowl if needed.
  const attack = available.slice(0, Math.min(needed, available.length));

  const quotas: Record<string, number> = {};
  for (const p of attack) quotas[p.id] = Math.floor(totalOvers / attack.length);
  let extras = totalOvers - Object.values(quotas).reduce((a, b) => a + b, 0);
  for (let i = 0; extras > 0 && i < attack.length; i++, extras--) quotas[attack[i].id] += 1;

  const sequence: Player[] = [];
  let previousId: string | null = null;
  const powerplayOvers = totalOvers <= 5 ? 1 : Math.min(6, Math.ceil(totalOvers * 0.3));
  const deathStart = totalOvers - (totalOvers <= 5 ? 1 : 4);

  for (let over = 0; over < totalOvers; over++) {
    const eligible = attack.filter((p) => quotas[p.id] > 0);
    let pool = eligible.filter((p) => p.id !== previousId);
    if (pool.length === 0) pool = eligible;
    const weights = pool.map((p) => {
      let w = Math.pow(Math.max(10, bowlerAbility(p) - 35), 2);
      if (over < powerplayOvers) w *= 1 + p.pace / 160;
      else if (over >= deathStart) w *= 1.35 + p.pace / 100;
      else w *= 1 + p.spin / 180;
      if (p.primaryRole === 'BOWL') w *= 1.18;
      if (over === 0) w *= 1 + (p.experience / 200);
      // On a bowler-friendly pitch, trust the best wicket-taker at the death.
      if (over >= deathStart && pitch === 'bowler') w *= 1 + p.bowling / 140;
      return w;
    });
    // Slight deterministic randomness so the same attack does not always bowl the same pattern.
    const chosen = rng.weighted(pool, weights.map((w) => w * (0.85 + rng.next() * 0.3)));
    sequence.push(chosen);
    quotas[chosen.id] -= 1;
    previousId = chosen.id;
  }
  return { attack, sequence, quotas };
}

function teamSupport(team: SimTeam, attack: Player[]): { bat: number; bowl: number } {
  const batters = [...team.players]
    .sort((a, b) => batterAbility(b) - batterAbility(a))
    .slice(0, Math.max(1, Math.min(7, team.players.length)));
  const avgBat = batters.reduce((s, p) => s + batterAbility(p) * formFactor(p.form), 0) / batters.length;
  const avgBowl = attack.reduce((s, p) => s + bowlerAbility(p) * formFactor(p.form), 0) / Math.max(1, attack.length);
  return {
    bat: clamp((avgBat - 75) * 0.27, -8, 8),
    bowl: clamp((avgBowl - 77) * 0.27, -8, 8),
  };
}

// ---------------------------------------------------------------------------
// Commentary
// ---------------------------------------------------------------------------

const SIX_LINES = [
  '{bowler} goes for the length ball and {batter} launches it over {region}! That is HUGE. SIX!',
  'Clean strike! {batter} waits, transfers the weight and deposits {bowler} into the {region} stands.',
  'That ball is in the orbit! {batter} picks the slower one early and clears the ropes at {region}.',
  '{batter} stands tall and muscles it over {region}. The crowd is on its feet — SIX!',
  'No respect for the bowler! {batter} dances down and smashes {bowler} beyond {region}.',
];
const FOUR_LINES = [
  'Cracking shot! {batter} threads the gap through {region} — four runs.',
  '{bowler} drops it short and {batter} pulls it away with authority. FOUR.',
  'Timing! {batter} leans into the drive and beats the sweeper at {region}. Boundary.',
  'Beautifully placed by {batter}. Soft hands, fine gap, and the ball races to {region} for FOUR.',
  '{batter} makes room and carves it over the infield. No chance for the sweeper — four.',
];
const DOT_LINES = [
  'Tidy delivery from {bowler}, {batter} pushes it to the fielder. No run.',
  'Beaten! {bowler} finds the outside edge area and {batter} plays and misses.',
  'Good length ball, defended solidly by {batter}. Dot ball.',
  '{bowler} nails the yorker. {batter} digs it out, but there is no run.',
  'Pressure building — another dot ball as {batter} can only find mid-off.',
];
const ONE_LINES = [
  'Pushed into the covers, quick single taken by {batter}.',
  '{batter} works it off the pads to fine leg for one.',
  'Soft hands from {batter}, they scamper through for a single.',
  'Nudged behind square, easy one for {batter}.',
];
const TWO_LINES = [
  'Placed into the deep, {batter} comes back for the second. Good running.',
  '{batter} finds the gap and pushes hard — two runs.',
  'Excellent placement from {batter}, the fielder cuts it off but they take two.',
];
const THREE_LINES = [
  'Into the deep gap and {batter} runs hard — three runs!',
  'Great placement, lazy fielding, and {batter} picks up three.',
];
const REGIONS = ['long-on', 'long-off', 'deep midwicket', 'cow corner', 'third man', 'fine leg', 'cover', 'point', 'extra cover', 'midwicket', 'square leg', 'the sightscreen'];

function shortName(p: Player): string {
  const parts = p.name.split(' ');
  return parts[parts.length - 1];
}

// ---------------------------------------------------------------------------
// Innings simulation
// ---------------------------------------------------------------------------

interface InningsConfig {
  battingTeam: SimTeam;
  bowlingTeam: SimTeam;
  inningsNumber: 1 | 2 | 3 | 4;
  target: number | null;
  totalOvers: number;
  maxWickets: number;
  maxPerBowler: number;
  pitch: Pitch;
  format: SquadFormat;
  rng: Rng;
  batSupport: number;
  bowlSupport: number;
  superOver: boolean;
  /** Extra calm and tactical boost from the chosen captain and vice-captain. */
  leaderBoost?: number;
}

export function simulateInnings(cfg: InningsConfig): InningsResult {
  const { battingTeam, bowlingTeam, target, totalOvers, maxWickets, maxPerBowler, pitch, rng, superOver } = cfg;
  const leaderBoost = Math.max(0, cfg.leaderBoost ?? 0);
  const totalBalls = totalOvers * 6;
  const pm = PITCH_MODEL[pitch];
  const battingOrder = superOver
    ? [...battingTeam.players].sort((a, b) => b.batting * 0.65 + b.power * 0.35 - (a.batting * 0.65 + a.power * 0.35)).slice(0, Math.min(3, battingTeam.players.length))
    : pickBattingOrder(battingTeam);

  const { attack, sequence } = pickBowlingAttack(bowlingTeam, totalOvers, maxPerBowler, rng, pitch);
  const bowlingAttack = superOver
    ? [...bowlingTeam.players].sort((a, b) => bowlerAbility(b) - bowlerAbility(a)).slice(0, 1)
    : attack;
  const bowlPlan = superOver ? [bowlingAttack[0]] : sequence;

  const keeper = [...bowlingTeam.players].sort((a, b) => {
    const ka = a.primaryRole === 'WK' ? 20 : 0;
    const kb = b.primaryRole === 'WK' ? 20 : 0;
    return b.keeping + kb - (a.keeping + ka);
  })[0];
  const fielders = bowlingTeam.players;

  const cards: BattingCard[] = battingOrder.map((p, i) => ({
    playerId: p.id,
    name: p.name,
    position: i + 1,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
    dismissal: 'not out',
    strikeRate: 0,
    didBat: false,
  }));
  const cardById: Record<string, BattingCard> = {};
  for (const c of cards) cardById[c.playerId] = c;

  const bowlingCards: BowlingCard[] = bowlingAttack.map((p) => ({
    playerId: p.id,
    name: p.name,
    balls: 0,
    runsConceded: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0,
    economy: 0,
    overs: '0.0',
  }));
  const bowlCardById: Record<string, BowlingCard> = {};
  for (const c of bowlingCards) bowlCardById[c.playerId] = c;
  // Part-timers who are not in the initial attack but become needed by super overs / small squads.
  const ensureBowlCard = (p: Player): BowlingCard => {
    if (!bowlCardById[p.id]) {
      const c: BowlingCard = { playerId: p.id, name: p.name, balls: 0, runsConceded: 0, wickets: 0, wides: 0, noBalls: 0, economy: 0, overs: '0.0' };
      bowlingCards.push(c);
      bowlCardById[p.id] = c;
    }
    return bowlCardById[p.id];
  };

  const balls: BallEvent[] = [];
  const overSummaries: OverSummary[] = [];
  const fallOfWickets: FallOfWicket[] = [];
  const partnerships: Partnership[] = [];

  let runs = 0;
  let wickets = 0;
  let extras = 0;
  let legalBalls = 0;
  let ballInOver = 0;
  let over = 0;
  let strikerIdx = 0;
  let nonStrikerIdx = Math.min(1, battingOrder.length - 1);
  let nextBatterIdx = Math.min(2, battingOrder.length);
  cards[0].didBat = true;
  if (cards[1]) cards[1].didBat = true;

  let overRuns = 0;
  let overWickets = 0;
  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let partnershipA = battingOrder[0].id;
  let partnershipB = battingOrder[Math.min(1, battingOrder.length - 1)].id;
  let partnershipActive = true;
  const recentWicketBalls: number[] = [];
  let lastEventWasWicket = false;

  const powerplayOvers = totalOvers <= 5 ? 1 : Math.min(6, Math.ceil(totalOvers * 0.3));
  const deathStart = totalOvers - (totalOvers <= 5 ? 1 : 4);
  const settleBalls = totalOvers <= 5 ? 2 : 5;
  // Five-over games are a sprint: batters take more risks and wickets cost more.
  const shortFormat = totalOvers <= 5;
  const shortBoundary = shortFormat ? 2.0 : 1;
  const shortWicket = shortFormat ? 1.0 : 1;

  // Match-day form: every player can have a hot or a cold day.
  const dayFactor = (): number => {
    const base = 0.94 + rng.next() * 0.12;
    const roll = rng.next();
    if (roll < 0.12) return base * 1.13;
    if (roll > 0.88) return base * 0.87;
    return base;
  };
  const batterDay = new Map<string, number>();
  for (const p of battingOrder) batterDay.set(p.id, dayFactor());
  const bowlerDay = new Map<string, number>();
  for (const p of bowlingTeam.players) bowlerDay.set(p.id, dayFactor());
  // Conditions can play a little faster or slower than the pitch label suggests.
  const boundaryMood = 0.94 + rng.next() * 0.12;

  const pushOverSummary = (bowler: Player) => {
    overSummaries.push({
      over,
      runs: overRuns,
      wickets: overWickets,
      cumulativeRuns: runs,
      cumulativeWickets: wickets,
      bowlerId: bowler.id,
      bowlerName: bowler.name,
    });
  };

  const closePartnership = (wicketNumber: number) => {
    if (!partnershipActive || (partnershipBalls === 0 && partnershipRuns === 0)) {
      partnershipActive = false;
      return;
    }
    partnerships.push({ batterAId: partnershipA, batterBId: partnershipB, runs: partnershipRuns, balls: partnershipBalls, wicketNumber });
    partnershipRuns = 0;
    partnershipBalls = 0;
    partnershipActive = false;
  };

  const finishInnings = (reason: 'overs' | 'allout' | 'target', lastBowler: Player) => {
    if (ballInOver > 0) {
      pushOverSummary(lastBowler);
      ballInOver = 0;
    }
    if (reason !== 'allout') closePartnership(wickets);
    // Did-not-bat players remain with their default card (not out, didBat=false).
  };

  let finished = false;
  let lastBowler = bowlPlan[0];
  let guard = 0;

  while (!finished && guard < totalBalls * 4 + 60) {
    guard++;
    if (legalBalls >= totalBalls) {
      finishInnings('overs', lastBowler);
      break;
    }
    if (wickets >= maxWickets) {
      finishInnings('allout', lastBowler);
      break;
    }
    if (target !== null && runs >= target) {
      finishInnings('target', lastBowler);
      break;
    }

    const overIndex = Math.min(over, totalOvers - 1);
    const bowler = bowlPlan[overIndex] ?? bowlPlan[bowlPlan.length - 1];
    lastBowler = bowler;
    const bCard = ensureBowlCard(bowler);
    const striker = battingOrder[strikerIdx];
    const nonStriker = battingOrder[nonStrikerIdx];
    const sCard = cardById[striker.id];

    const phase: 'powerplay' | 'middle' | 'death' = over < powerplayOvers ? 'powerplay' : over >= deathStart ? 'death' : 'middle';
    const ballsLeft = Math.max(1, totalBalls - legalBalls);
    const runsNeeded = target !== null ? target - runs : 0;

    // Extras: a wide or no-ball. It adds a run and does not count as a legal ball.
    const pExtra = clamp(0.02 * pm.extra * (1 + (72 - bowler.consistency) / 220), 0.006, 0.04);
    if (rng.chance(pExtra)) {
      const isWide = rng.next() < 0.74;
      const extraRuns = 1;
      runs += extraRuns;
      extras += extraRuns;
      bCard.runsConceded += extraRuns;
      if (isWide) bCard.wides += 1;
      else bCard.noBalls += 1;
      overRuns += extraRuns;
      partnershipRuns += extraRuns;
      const label = isWide ? 'wd' : 'nb';
      const commentary = isWide
        ? `Wide! ${shortName(bowler)} sprays it down the leg side. Extra run.`
        : `No-ball! ${shortName(bowler)} has overstepped. Free hit coming up.`;
      balls.push({
        innings: cfg.inningsNumber,
        over,
        ballInOver: ballInOver + 1,
        legalBall: legalBalls,
        batterId: striker.id,
        nonStrikerId: nonStriker.id,
        bowlerId: bowler.id,
        runsBat: 0,
        extras: extraRuns,
        extraType: isWide ? 'wide' : 'noball',
        totalRuns: extraRuns,
        isWicket: false,
        wicketType: null,
        dismissedId: null,
        fielderId: null,
        scoreRuns: runs,
        scoreWickets: wickets,
        legalBalls,
        label,
        commentary,
      });
      lastEventWasWicket = false;
      if (target !== null && runs >= target) {
        finishInnings('target', bowler);
        break;
      }
      continue;
    }

    // Batting and bowling ability for this delivery.
    const batRating = batterAbility(striker) * formFactor(striker.form) * (batterDay.get(striker.id) ?? 1) + cfg.batSupport + pm.batMod;
    const bowlRating = bowlerAbility(bowler) * formFactor(bowler.form) * (bowlerDay.get(bowler.id) ?? 1) + cfg.bowlSupport + pm.bowlMod;
    // Compress large ability gaps with tanh. A stronger player stays ahead,
    // but a mismatch does not make an upset impossible.
    const rawDiff = batRating - bowlRating;
    const diff = 16 * Math.tanh(rawDiff / 46);
    const boundaryBoost = Math.exp(diff / 50);
    const powerFactor = 0.55 + striker.power / 115;
    const placeFactor = 0.7 + striker.batting / 260;
    const rotationFactor = 0.55 + striker.rotation / 160;

    // Phase multipliers.
    let sixPhase = 1;
    let fourPhase = 1;
    let onePhase = 1;
    let twoPhase = 1;
    let wicketPhase = 1;
    if (phase === 'powerplay') {
      sixPhase = 0.9;
      fourPhase = 1.1;
      wicketPhase = 1.06;
    } else if (phase === 'middle') {
      sixPhase = 0.96;
      fourPhase = 0.95;
      onePhase = 1.05;
      twoPhase = 1.04;
      wicketPhase = 0.97;
    } else {
      sixPhase = 1.52;
      fourPhase = 1.2;
      onePhase = 0.94;
      twoPhase = 0.94;
      wicketPhase = 1.25;
    }

    let boundaryAgg = 1;
    let wicketAgg = 1;
    let rotationAgg = 1;
    const wkLeft = maxWickets - wickets;
    const parRate = pitch === 'flat' ? 10.2 : pitch === 'bowler' ? 7.6 : 8.6;

    if (target !== null) {
      const rrr = (runsNeeded / ballsLeft) * 6;
      // Fewer wickets in hand makes the same required rate harder to chase.
      // A strong leader keeps the side calm, so the pressure counts for less.
      const rawPressure = wkLeft <= 1 ? 1.8 : wkLeft <= 2 ? 1.0 : wkLeft <= 4 ? 0.4 : 0;
      const wicketPressure = Math.max(0, rawPressure - leaderBoost * 0.28);
      const delta = rrr + wicketPressure - parRate;
      boundaryAgg = clamp(1 + delta * 0.055, 0.94, 1.85);
      wicketAgg = clamp(1 + delta * 0.032, 0.8, 1.55);
      rotationAgg = clamp(1 - delta * 0.008, 0.93, 1.05);
      if (wkLeft <= 2 && rrr > parRate + 3) {
        // Tail exposed with the rate climbing: swing hard, wickets fall.
        // Good leadership keeps the tail calmer under the pump.
        boundaryAgg *= 1.12;
        wicketAgg *= Math.max(1.04, 1.2 - leaderBoost * 0.04);
      }
      if (runsNeeded <= 18) {
        // Close to the line: finish it, even with the tail exposed.
        boundaryAgg *= 1.2;
        wicketAgg *= 0.9;
      }
    } else {
      if (phase === 'death') {
        if (wkLeft >= 4) {
          boundaryAgg = 1.3;
          wicketAgg = 1.1;
        } else if (wkLeft >= 2) {
          boundaryAgg = 1.12;
          wicketAgg = 1.12;
        } else {
          boundaryAgg = 0.98;
          wicketAgg = 1.2;
        }
      }
      if (phase === 'middle') {
        boundaryAgg = 0.95;
        rotationAgg = 1.05;
        if (wkLeft >= 6) wicketAgg *= 0.94;
      }
    }
    if (wkLeft <= 1) {
      // Last recognised pair: swing harder, risk rises.
      boundaryAgg *= 1.08;
      wicketAgg *= 1.08;
    }
    if (lastEventWasWicket) {
      boundaryAgg *= 0.88;
      wicketAgg *= 1.1;
    }
    const bf = cardById[striker.id]?.balls ?? 0;
    if (bf < settleBalls) {
      // New batter at the crease.
      boundaryAgg *= 0.84 + bf * 0.03;
      wicketAgg *= 1.12 - bf * 0.015;
    } else if (bf >= 14) {
      // Set batter: timing and control improve.
      boundaryAgg *= 1.06;
      wicketAgg *= 0.93;
    }
    const recentWickets = recentWicketBalls.filter((b) => legalBalls - b <= 15).length;
    if (recentWickets >= 2) {
      boundaryAgg *= 0.86;
      wicketAgg *= 1.16;
    }
    if (recentWickets >= 3) {
      boundaryAgg *= 0.82;
      wicketAgg *= 1.22;
    }

    let pW = 0.04 * Math.exp(-diff / 48) * pm.wicket * wicketPhase * wicketAgg * shortWicket;
    pW = clamp(pW, 0.01, 0.3);

    // Decide wicket first.
    const isWicket = rng.chance(pW);

    let runsBat = 0;
    let label = '•';
    let commentary = '';
    let wicketType: string | null = null;
    let dismissedId: string | null = null;
    let fielderId: string | null = null;
    let dismissal = '';
    let wicketBatterName = striker.name;
    let nonStrikerRunOut = false;

    if (isWicket) {
      const isSpin = bowler.spin > bowler.pace + 5;
      const r = rng.next();
      let type: string;
      if (r < 0.21) type = 'bowled';
      else if (r < 0.62) type = 'caught';
      else if (r < 0.75) type = 'lbw';
      else if (r < 0.86) type = 'caught behind';
      else if (r < 0.93 && isSpin) type = 'stumped';
      else if (r < 0.955) type = 'hit wicket';
      else type = 'run out';

      const pickFielder = (): Player => {
        const pool = fielders.filter((p) => p.id !== bowler.id && p.id !== striker.id && p.id !== nonStriker.id);
        const candidates = pool.length > 0 ? pool : fielders.filter((p) => p.id !== bowler.id);
        return rng.weighted(candidates, candidates.map((p) => Math.pow(p.fielding, 2)));
      };

      if (type === 'run out') {
        nonStrikerRunOut = rng.next() < 0.22;
        const dismissed = nonStrikerRunOut ? nonStriker : striker;
        const fielder = pickFielder();
        dismissedId = dismissed.id;
        wicketBatterName = dismissed.name;
        fielderId = fielder.id;
        wicketType = 'run out';
        dismissal = `run out (${shortName(fielder)})`;
        label = 'W';
        commentary = `RUN OUT! Terrible mix-up between the batters. ${dismissed.name} has to go, ${shortName(fielder)} hits the stumps.`;
        // Score the completed run if batters had crossed (not modelled as runs).
      } else {
        dismissedId = striker.id;
        wicketType = type;
        label = 'W';
        if (type === 'bowled') {
          dismissal = `b ${shortName(bowler)}`;
          commentary = `BOWLED! ${shortName(bowler)} beats the defence of ${striker.name} and rattles the furniture.`;
        } else if (type === 'caught') {
          const f = pickFielder();
          fielderId = f.id;
          dismissal = `c ${shortName(f)} b ${shortName(bowler)}`;
          commentary = `OUT! ${striker.name} goes for the big one and finds ${f.name} in the deep. Safe hands!`;
        } else if (type === 'lbw') {
          dismissal = `lbw b ${shortName(bowler)}`;
          commentary = `LBW! ${shortName(bowler)} pins ${striker.name} on the pad. The finger goes up straight away.`;
        } else if (type === 'caught behind') {
          fielderId = keeper.id;
          dismissal = `c †${shortName(keeper)} b ${shortName(bowler)}`;
          commentary = `EDGED AND TAKEN! ${striker.name} feathers it through to ${shortName(keeper)}.`;
        } else if (type === 'stumped') {
          fielderId = keeper.id;
          dismissal = `st †${shortName(keeper)} b ${shortName(bowler)}`;
          commentary = `STUMPED! ${striker.name} charges, misses, and ${shortName(keeper)} does the rest in a flash.`;
        } else {
          dismissal = `hit wicket b ${shortName(bowler)}`;
          commentary = `HIT WICKET! ${striker.name} loses balance and clips the stumps. Unlucky dismissal.`;
        }
      }
    } else {
      // Boundary and run probabilities.
      const p6 = 0.05 * boundaryBoost * boundaryMood * pm.six * sixPhase * powerFactor * boundaryAgg * shortBoundary;
      const p4 = 0.118 * boundaryBoost * boundaryMood * pm.four * fourPhase * placeFactor * boundaryAgg * shortBoundary;
      const p3 = 0.008 * boundaryBoost * rotationAgg;
      const p2 = 0.052 * rotationAgg * twoPhase * (0.75 + striker.rotation / 220);
      const p1 = 0.322 * rotationAgg * onePhase * rotationFactor;
      let probs = [p6, p4, p3, p2, p1];
      const sum = probs.reduce((a, b) => a + b, 0);
      if (sum > 0.95) {
        const scale = 0.95 / sum;
        probs = probs.map((x) => x * scale);
      }
      const r = rng.next();
      if (r < probs[0]) runsBat = 6;
      else if (r < probs[0] + probs[1]) runsBat = 4;
      else if (r < probs[0] + probs[1] + probs[2]) runsBat = 3;
      else if (r < probs[0] + probs[1] + probs[2] + probs[3]) runsBat = 2;
      else if (r < probs[0] + probs[1] + probs[2] + probs[3] + probs[4]) runsBat = 1;
      else runsBat = 0;

      const region = rng.pick(REGIONS);
      if (runsBat === 6) {
        label = '6';
        commentary = rng.pick(SIX_LINES).replace('{bowler}', shortName(bowler)).replace('{batter}', striker.name).replace('{region}', region);
      } else if (runsBat === 4) {
        label = '4';
        commentary = rng.pick(FOUR_LINES).replace('{bowler}', shortName(bowler)).replace('{batter}', striker.name).replace('{region}', region);
      } else if (runsBat === 3) {
        label = '3';
        commentary = rng.pick(THREE_LINES).replace('{batter}', striker.name);
      } else if (runsBat === 2) {
        label = '2';
        commentary = rng.pick(TWO_LINES).replace('{batter}', striker.name);
      } else if (runsBat === 1) {
        label = '1';
        commentary = rng.pick(ONE_LINES).replace('{bowler}', shortName(bowler)).replace('{batter}', striker.name);
      } else {
        label = '•';
        commentary = rng.pick(DOT_LINES).replace('{bowler}', shortName(bowler)).replace('{batter}', striker.name);
      }
    }

    // Apply the legal delivery.
    legalBalls += 1;
    ballInOver += 1;
    const eventOver = over;
    const eventBallInOver = ballInOver;
    sCard.didBat = true;
    sCard.balls += 1;
    bCard.balls += 1;
    const totalRuns = runsBat;
    runs += totalRuns;
    overRuns += totalRuns;
    bCard.runsConceded += totalRuns;
    sCard.runs += runsBat;
    if (runsBat === 4) sCard.fours += 1;
    if (runsBat === 6) sCard.sixes += 1;
    partnershipRuns += totalRuns;
    partnershipBalls += 1;
    lastEventWasWicket = isWicket;

    if (isWicket) {
      wickets += 1;
      overWickets += 1;
      recentWicketBalls.push(legalBalls);
      const dismissedCard = cardById[dismissedId!];
      if (dismissedCard) {
        dismissedCard.out = true;
        dismissedCard.dismissal = dismissal;
      }
      if (wicketType !== 'run out') bCard.wickets += 1;
      fallOfWickets.push({
        wicket: wickets,
        runs,
        balls: legalBalls,
        over: oversFromBalls(legalBalls),
        batterId: dismissedId!,
      });
      closePartnership(wickets);

      if (wickets < maxWickets && nextBatterIdx < battingOrder.length) {
        const incoming = battingOrder[nextBatterIdx];
        cardById[incoming.id].didBat = true;
        if (nonStrikerRunOut) {
          nonStrikerIdx = nextBatterIdx;
          partnershipA = battingOrder[strikerIdx].id;
          partnershipB = incoming.id;
        } else {
          strikerIdx = nextBatterIdx;
          partnershipA = incoming.id;
          partnershipB = battingOrder[nonStrikerIdx].id;
        }
        nextBatterIdx += 1;
        partnershipActive = true;
      }
    } else if (runsBat % 2 === 1) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }

    balls.push({
      innings: cfg.inningsNumber,
      over: eventOver,
      ballInOver: eventBallInOver,
      legalBall: legalBalls - 1,
      batterId: striker.id,
      nonStrikerId: nonStriker.id,
      bowlerId: bowler.id,
      runsBat,
      extras: 0,
      extraType: null,
      totalRuns,
      isWicket,
      wicketType,
      dismissedId,
      fielderId,
      scoreRuns: runs,
      scoreWickets: wickets,
      legalBalls,
      label,
      commentary,
    });

    // End of over: summary, change strike, move on.
    if (ballInOver === 6) {
      pushOverSummary(bowler);
      overRuns = 0;
      overWickets = 0;
      ballInOver = 0;
      over += 1;
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }

    // End conditions checked at the top of the loop; the guard also stops insane loops.
    if (wickets >= maxWickets) {
      finishInnings('allout', bowler);
      finished = true;
    } else if (target !== null && runs >= target) {
      finishInnings('target', bowler);
      finished = true;
    } else if (legalBalls >= totalBalls) {
      finishInnings('overs', bowler);
      finished = true;
    }
  }

  if (!finished) finishInnings('overs', lastBowler);

  // Finalise cards.
  for (const c of cards) {
    c.strikeRate = c.balls > 0 ? Math.round((c.runs / c.balls) * 10000) / 100 : 0;
    if (!c.out) c.dismissal = c.didBat ? 'not out' : 'did not bat';
  }
  for (const c of bowlingCards) {
    c.overs = oversFromBalls(c.balls);
    c.economy = c.balls > 0 ? Math.round((c.runsConceded / (c.balls / 6)) * 100) / 100 : 0;
  }

  return {
    number: cfg.inningsNumber,
    battingTeamId: battingTeam.id,
    bowlingTeamId: bowlingTeam.id,
    runs,
    wickets,
    legalBalls,
    totalOvers,
    allOut: wickets >= maxWickets,
    target,
    extras,
    batting: cards,
    bowling: bowlingCards,
    fallOfWickets,
    overSummaries,
    partnerships,
    balls,
  };
}

function ballsFacedFor(cards: Record<string, BattingCard>, playerId: string): number {
  return cards[playerId]?.balls ?? 0;
}

// ---------------------------------------------------------------------------
// Match simulation
// ---------------------------------------------------------------------------

export interface SimMatchOptions {
  seed: number;
  pitch: Pitch;
  format: SquadFormat;
  overs?: number;
  /** Playoffs must produce a winner, so ties go to a Super Over. */
  allowSuperOver?: boolean;
  /** Chosen leaders; their experience and consistency calm the team. */
  homeCaptainId?: string | null;
  awayCaptainId?: string | null;
  homeViceCaptainId?: string | null;
  awayViceCaptainId?: string | null;
}

/** Leadership value from decision-making traits: experience, consistency and overall. */
function leaderValue(players: Player[], captainId?: string | null, viceId?: string | null): number {
  const valueOf = (p: Player | undefined, weight: number) => {
    if (!p) return 0;
    return weight * clamp((p.experience - 55) * 0.05 + (p.consistency - 55) * 0.04 + (p.overall - 70) * 0.03, 0, 3.2);
  };
  const captain = captainId ? players.find((p) => p.id === captainId) : undefined;
  const vice = viceId ? players.find((p) => p.id === viceId) : undefined;
  return valueOf(captain, 1) + valueOf(vice, 0.55);
}

function buildSimTeam(team: { id: string; name: string; shortName: string; color: SimTeam['color'] }, players: Player[]): SimTeam {
  return { id: team.id, name: team.name, shortName: team.shortName, color: team.color, players };
}

export function simulateMatch(
  home: { id: string; name: string; shortName: string; color: SimTeam['color'] },
  away: { id: string; name: string; shortName: string; color: SimTeam['color'] },
  homePlayers: Player[],
  awayPlayers: Player[],
  options: SimMatchOptions,
): MatchResult {
  const overs = options.overs ?? oversForFormat(options.format);
  const maxPerBowler = options.overs ? Math.max(1, Math.ceil(overs / 5)) : options.format === '5v5' ? 2 : 4;
  const maxWickets = Math.max(1, Math.min(homePlayers.length, awayPlayers.length) - 1);
  const rng = new Rng(options.seed ^ 0x9e3779b9);
  const homeTeam = buildSimTeam(home, homePlayers);
  const awayTeam = buildSimTeam(away, awayPlayers);

  // Toss.
  const tossWinner = rng.chance(0.5) ? homeTeam : awayTeam;
  const tossLoser = tossWinner.id === homeTeam.id ? awayTeam : homeTeam;
  const batFirstProb = options.pitch === 'flat' ? 0.68 : options.pitch === 'bowler' ? 0.36 : 0.5;
  const tossDecision: 'bat' | 'bowl' = rng.chance(batFirstProb) ? 'bat' : 'bowl';
  const firstTeam = tossDecision === 'bat' ? tossWinner : tossLoser;
  const secondTeam = firstTeam.id === homeTeam.id ? awayTeam : homeTeam;
  // Day luck: a seeded team-level swing. Most days are close to normal,
  // but a team can have a hot day or a poor day that changes the match.
  const dayShift = (): number => {
    const base = (rng.next() - 0.5) * 3.4;
    const roll = rng.next();
    if (roll < 0.12) return base + 6;
    if (roll > 0.88) return base - 5;
    return base;
  };
  const luckByTeam: Record<string, number> = {
    [homeTeam.id]: dayShift(),
    [awayTeam.id]: dayShift(),
  };
  const luckOf = (teamId: string) => luckByTeam[teamId] ?? 0;

  const dummyRng = new Rng(options.seed ^ 0x1234abcd);
  const firstAttack = pickBowlingAttack(secondTeam, overs, maxPerBowler, dummyRng, options.pitch).attack;
  const secondAttack = pickBowlingAttack(firstTeam, overs, maxPerBowler, dummyRng, options.pitch).attack;
  const firstSupport = teamSupport(firstTeam, secondAttack);
  const secondSupport = teamSupport(secondTeam, firstAttack);
  // Captains and vice-captains are chosen from each squad. Good leaders add
  // calm and tactical clarity; the boost depends on their experience and consistency.
  const homeLeader = leaderValue(homePlayers, options.homeCaptainId, options.homeViceCaptainId);
  const awayLeader = leaderValue(awayPlayers, options.awayCaptainId, options.awayViceCaptainId);
  const leaderOf = (teamId: string) => (teamId === homeTeam.id ? homeLeader : awayLeader);

  const firstInnings = simulateInnings({
    battingTeam: firstTeam,
    bowlingTeam: secondTeam,
    inningsNumber: 1,
    target: null,
    totalOvers: overs,
    maxWickets,
    maxPerBowler,
    pitch: options.pitch,
    format: options.format,
    rng,
    batSupport: firstSupport.bat + luckOf(firstTeam.id) + leaderOf(firstTeam.id),
    bowlSupport: secondSupport.bowl + luckOf(secondTeam.id) + leaderOf(secondTeam.id),
    superOver: false,
    leaderBoost: leaderOf(firstTeam.id),
  });
  const secondInnings = simulateInnings({
    battingTeam: secondTeam,
    bowlingTeam: firstTeam,
    inningsNumber: 2,
    target: firstInnings.runs + 1,
    totalOvers: overs,
    maxWickets,
    maxPerBowler,
    pitch: options.pitch,
    format: options.format,
    rng,
    batSupport: secondSupport.bat + luckOf(secondTeam.id) + leaderOf(secondTeam.id),
    bowlSupport: firstSupport.bowl + luckOf(firstTeam.id) + leaderOf(firstTeam.id),
    superOver: false,
    leaderBoost: leaderOf(secondTeam.id),
  });

  let winnerTeamId: string | null = null;
  let resultType: 'win' | 'tie' = 'tie';
  let resultText = 'Match tied';
  let marginRuns: number | null = null;
  let marginWickets: number | null = null;
  let ballsRemaining: number | null = null;
  let superOver: SuperOverResult | null = null;
  let superOverCount = 0;

  if (secondInnings.runs >= firstInnings.runs + 1) {
    winnerTeamId = secondTeam.id;
    resultType = 'win';
    marginWickets = maxWickets - secondInnings.wickets;
    ballsRemaining = overs * 6 - secondInnings.legalBalls;
    resultText = `${secondTeam.name} won by ${marginWickets} wicket${marginWickets === 1 ? '' : 's'}${
      ballsRemaining > 0 ? ` (${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'} to spare)` : ''
    }`;
  } else if (firstInnings.runs > secondInnings.runs) {
    winnerTeamId = firstTeam.id;
    resultType = 'win';
    marginRuns = firstInnings.runs - secondInnings.runs;
    resultText = `${firstTeam.name} won by ${marginRuns} run${marginRuns === 1 ? '' : 's'}`;
  }

  if (resultType === 'tie' && options.allowSuperOver) {
    // Super Over: one over, three batters, two wickets. Repeat if still tied.
    let soBatFirstTeam = secondTeam; // team that batted second gets first hit in the Super Over
    let soBatSecondTeam = firstTeam;
    for (let attempt = 1; attempt <= 8; attempt++) {
      superOverCount = attempt;
      const soRng = new Rng((options.seed ^ (0x51f15e + attempt * 7919)) >>> 0);
      const soBatSupport = teamSupport(soBatFirstTeam, secondAttack);
      const soBowlSupport = teamSupport(soBatSecondTeam, secondAttack);
      const soFirst = simulateInnings({
        battingTeam: soBatFirstTeam,
        bowlingTeam: soBatSecondTeam,
        inningsNumber: 3,
        target: null,
        totalOvers: 1,
        maxWickets: 2,
        maxPerBowler: 1,
        pitch: options.pitch,
        format: '5v5',
        rng: soRng,
        batSupport: soBatSupport.bat + luckOf(soBatFirstTeam.id),
        bowlSupport: soBowlSupport.bowl + luckOf(soBatSecondTeam.id),
        superOver: true,
      });
      const soSecond = simulateInnings({
        battingTeam: soBatSecondTeam,
        bowlingTeam: soBatFirstTeam,
        inningsNumber: 4,
        target: soFirst.runs + 1,
        totalOvers: 1,
        maxWickets: 2,
        maxPerBowler: 1,
        pitch: options.pitch,
        format: '5v5',
        rng: soRng,
        batSupport: teamSupport(soBatSecondTeam, secondAttack).bat + luckOf(soBatSecondTeam.id),
        bowlSupport: teamSupport(soBatFirstTeam, secondAttack).bowl + luckOf(soBatFirstTeam.id),
        superOver: true,
      });
      let soWinner: string | null = null;
      if (soSecond.runs >= soFirst.runs + 1) soWinner = soBatSecondTeam.id;
      else if (soFirst.runs > soSecond.runs) soWinner = soBatFirstTeam.id;
      superOver = { attempt, innings: [soFirst, soSecond], winnerTeamId: soWinner };
      if (soWinner) break;
      // Swap batting order for the next Super Over attempt.
      [soBatFirstTeam, soBatSecondTeam] = [soBatSecondTeam, soBatFirstTeam];
    }
    if (superOver && !superOver.winnerTeamId) {
      // Extremely rare: decide on Super Over boundaries, then on the seeded coin.
      const so = superOver;
      const boundaryCount = (teamId: string) =>
        so.innings.reduce((sum, inn) => {
          if (inn.battingTeamId !== teamId) return sum;
          return sum + inn.batting.reduce((s, b) => s + b.fours + b.sixes, 0);
        }, 0);
      const firstId = so.innings[0].battingTeamId;
      const secondId = so.innings[1].battingTeamId;
      const b1 = boundaryCount(firstId);
      const b2 = boundaryCount(secondId);
      const tieRng = new Rng(options.seed ^ 0xfeed);
      const tieWinner = b1 !== b2 ? (b1 > b2 ? firstId : secondId) : tieRng.chance(0.5) ? firstId : secondId;
      so.winnerTeamId = tieWinner;
    }
    if (superOver?.winnerTeamId) {
      const so = superOver;
      const team = so.winnerTeamId === homeTeam.id ? homeTeam : awayTeam;
      winnerTeamId = team.id;
      resultType = 'win';
      resultText = `Match tied · ${team.name} won the Super Over`;
      marginRuns = null;
      marginWickets = null;
      ballsRemaining = null;
    }
  }

  const playerOfMatchId = pickPlayerOfMatch([firstInnings, secondInnings], homeTeam, awayTeam, homePlayers, awayPlayers);

  return {
    homeTeamId: home.id,
    awayTeamId: away.id,
    seed: options.seed,
    pitch: options.pitch,
    overs,
    format: options.format,
    tossWinnerId: tossWinner.id,
    tossDecision,
    innings: [firstInnings, secondInnings],
    winnerTeamId,
    resultType,
    resultText,
    marginRuns,
    marginWickets,
    ballsRemaining,
    playerOfMatchId,
    superOver,
    superOverCount,
  };
}

/**
 * Update player form after a match, like confidence carried into the next game.
 * A fifty or a hundred lifts the batter's form; cheap dismissals pull it down.
 * Wickets and tight spells lift bowlers; expensive spells pull them down.
 * Form drifts slowly back to the base value of 68 for players who do not play.
 */
export function updateFormFromMatch(roster: Player[], result: MatchResult): void {
  const delta = new Map<string, number>();
  const played = new Set<string>();
  const add = (id: string, v: number) => delta.set(id, (delta.get(id) ?? 0) + v);

  for (const inn of result.innings) {
    for (const b of inn.batting) {
      if (!b.didBat) continue;
      played.add(b.playerId);
      let d = 0;
      if (b.runs >= 100) d += 22;
      else if (b.runs >= 50) d += 16;
      else if (b.runs >= 30) d += 8;
      else if (b.runs >= 15) d += 3;
      else if (b.runs === 0 && b.out) d -= 7;
      else d -= 1;
      if (b.balls >= 6) {
        const sr = (b.runs / b.balls) * 100;
        if (sr >= 150 && b.runs >= 20) d += 3;
        else if (sr < 75 && b.runs < 20) d -= 2;
      }
      add(b.playerId, d);
    }
    for (const bw of inn.bowling) {
      if (bw.balls === 0) continue;
      played.add(bw.playerId);
      const econ = bw.runsConceded / (bw.balls / 6);
      let d = 0;
      if (bw.wickets >= 4) d += 20;
      else if (bw.wickets === 3) d += 14;
      else if (bw.wickets === 2) d += 8;
      else if (bw.wickets === 1) d += 3;
      else d -= 2;
      if (econ <= 6) d += 4;
      else if (econ >= 10) d -= 4;
      add(bw.playerId, d);
    }
  }

  for (const p of roster) {
    if (!played.has(p.id)) {
      if (delta.size > 0) p.form = Math.round(clamp(p.form + (68 - p.form) * 0.04, 30, 100));
      continue;
    }
    p.form = Math.round(clamp(p.form + (68 - p.form) * 0.12 + (delta.get(p.id) ?? 0), 30, 100));
  }
}

function pickPlayerOfMatch(
  innings: InningsResult[],
  home: SimTeam,
  away: SimTeam,
  homePlayers: Player[],
  awayPlayers: Player[],
): string {
  const all = new Map<string, Player>();
  for (const p of [...homePlayers, ...awayPlayers]) all.set(p.id, p);
  const impact = new Map<string, number>();
  const add = (id: string, v: number) => impact.set(id, (impact.get(id) ?? 0) + v);

  for (const inn of innings) {
    const battingTeam = inn.battingTeamId === home.id ? home : away;
    for (const b of inn.batting) {
      if (!b.didBat) continue;
      add(b.playerId, b.runs + b.sixes * 2 + b.fours * 0.5 + (b.runs >= 50 ? 8 : 0));
    }
    for (const b of inn.bowling) {
      if (b.balls === 0) continue;
      const econ = b.runsConceded / (b.balls / 6);
      add(b.playerId, b.wickets * 24 - b.runsConceded * 0.2 + Math.max(0, 9 - econ) * 2);
    }
    // Fielding credit.
    for (const ball of inn.balls) {
      if (ball.fielderId && ball.wicketType && ['caught', 'caught behind', 'run out', 'stumped'].includes(ball.wicketType)) {
        if (ball.wicketType === 'caught' || ball.wicketType === 'caught behind') add(ball.fielderId, 6);
        if (ball.wicketType === 'run out') add(ball.fielderId, 5);
      }
    }
    // Winning-team bonus is tiny and only breaks close ties.
    if (inn.battingTeamId === battingTeam.id) {
      // no-op; keeps the type used
    }
  }
  let bestId = '';
  let best = -Infinity;
  for (const [id, value] of impact) {
    if (value > best || (value === best && id < bestId)) {
      best = value;
      bestId = id;
    }
  }
  if (!bestId) bestId = all.keys().next().value ?? '';
  return bestId;
}

/** Short performance line for the Player of the Match: runs, and wickets for runs given. */
export function playerOfMatchPerformance(result: MatchResult, playerId: string): string {
  const innings = [...result.innings, ...(result.superOver?.innings ?? [])];
  let runs = 0;
  let balls = 0;
  let fours = 0;
  let sixes = 0;
  let batted = false;
  let wickets = 0;
  let conceded = 0;
  let bowlBalls = 0;
  for (const inn of innings) {
    const bat = inn.batting.find((b) => b.playerId === playerId && b.didBat);
    if (bat) {
      batted = true;
      runs += bat.runs;
      balls += bat.balls;
      fours += bat.fours;
      sixes += bat.sixes;
    }
    const bowl = inn.bowling.find((b) => b.playerId === playerId && b.balls > 0);
    if (bowl) {
      wickets += bowl.wickets;
      conceded += bowl.runsConceded;
      bowlBalls += bowl.balls;
    }
  }
  const parts: string[] = [];
  if (batted) {
    const extras: string[] = [];
    if (fours > 0) extras.push(`${fours} four${fours === 1 ? '' : 's'}`);
    if (sixes > 0) extras.push(`${sixes} six${sixes === 1 ? '' : 'es'}`);
    parts.push(`${runs} run${runs === 1 ? '' : 's'} off ${balls} ball${balls === 1 ? '' : 's'}${extras.length ? ` (${extras.join(', ')})` : ''}`);
  }
  if (bowlBalls > 0) {
    parts.push(`${wickets}/${conceded} in ${oversFromBalls(bowlBalls)} overs`);
  }
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Replay helper: derive the full scorecard again from the stored seed/options.
// ---------------------------------------------------------------------------

export function replayMatch(
  home: { id: string; name: string; shortName: string; color: SimTeam['color'] },
  away: { id: string; name: string; shortName: string; color: SimTeam['color'] },
  homePlayers: Player[],
  awayPlayers: Player[],
  seed: number,
  pitch: Pitch,
  format: SquadFormat,
  allowSuperOver = false,
): MatchResult {
  return simulateMatch(home, away, homePlayers, awayPlayers, {
    seed,
    pitch,
    format,
    allowSuperOver,
    overs: oversForFormat(format),
  });
}

/** Quick probability-free summary helper for tests and UI. */
export function matchScoreLine(inn: InningsResult): string {
  return `${inn.runs}/${inn.wickets} (${oversFromBalls(inn.legalBalls)} ov)`;
}

/** Convert a squad and format into the overs used for a match. */
export function matchOvers(format: SquadFormat): number {
  return ballsFromOvers(oversForFormat(format)) / 6;
}

export { maxOversPerBowler };
