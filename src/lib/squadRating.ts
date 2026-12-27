import type { Player, Role, SquadFormat, TeamColorKey } from '../../shared/types';
import { maxOversPerBowler, oversForFormat, squadSize } from '../../shared/format';
import { batterAbility, bowlerAbility } from '../../shared/simulation';

export interface SquadStrength {
  batting: number;
  bowling: number;
  allRounder: number;
  wicketkeeping: number;
  fielding: number;
  overall: number;
}

function formBoost(p: Player): number {
  return 1 + ((p.form - 68) / 100) * 0.12;
}

/** A transparent, sample-rating squad projection — never a guaranteed result predictor. */
export function computeSquadStrength(players: Player[], format: SquadFormat): SquadStrength {
  if (players.length === 0) return { batting: 0, bowling: 0, allRounder: 0, wicketkeeping: 0, fielding: 0, overall: 0 };
  const batPool = [...players].sort((a, b) => batterAbility(b) * formBoost(b) - batterAbility(a) * formBoost(a));
  const batTake = Math.min(batPool.length, format === '5v5' ? 4 : 7);
  const batting = batPool.slice(0, batTake).reduce((s, p) => s + batterAbility(p) * formBoost(p), 0) / batTake;

  const bowlPool = [...players].sort((a, b) => bowlerAbility(b) * formBoost(b) - bowlerAbility(a) * formBoost(a));
  const neededBowlers = Math.max(1, Math.ceil(oversForFormat(format) / maxOversPerBowler(format)));
  const bowlTake = Math.min(bowlPool.length, neededBowlers);
  const bowlers = bowlPool.slice(0, bowlTake);
  // If the squad lacks specialist bowlers, part-timers are weaker; average with a small penalty.
  const bowling = bowlers.reduce((s, p) => s + bowlerAbility(p) * formBoost(p), 0) / bowlTake - (players.length >= neededBowlers ? 0 : (neededBowlers - players.length) * 5);

  const ars = players.filter((p) => p.primaryRole === 'AR').sort((a, b) => b.batting + b.bowling - (a.batting + a.bowling));
  const allRounder = ars.length > 0 ? ars.slice(0, 2).reduce((s, p) => s + (batterAbility(p) + bowlerAbility(p)) / 2, 0) / Math.min(2, ars.length) : 0;

  const keepers = [...players].sort((a, b) => (b.primaryRole === 'WK' ? 15 : 0) + b.keeping - ((a.primaryRole === 'WK' ? 15 : 0) + a.keeping));
  const bestKeeper = keepers[0];
  const wicketkeeping = bestKeeper ? bestKeeper.keeping * 0.62 + bestKeeper.batting * 0.24 + bestKeeper.fielding * 0.14 : 35;

  const fielding = players.reduce((s, p) => s + p.fielding, 0) / players.length;

  // Overall is a weighted team projection. Missing all-rounders are not punished twice.
  const hasAR = ars.length > 0;
  const weights = hasAR
    ? { bat: 0.34, bowl: 0.31, ar: 0.12, wk: 0.08, field: 0.15 }
    : { bat: 0.4, bowl: 0.37, ar: 0, wk: 0.08, field: 0.15 };
  const overall = batting * weights.bat + bowling * weights.bowl + allRounder * weights.ar + wicketkeeping * weights.wk + fielding * weights.field;

  const r = (n: number) => Math.max(0, Math.min(100, Math.round(n * 10) / 10));
  return {
    batting: r(batting),
    bowling: r(bowling),
    allRounder: r(allRounder),
    wicketkeeping: r(wicketkeeping),
    fielding: r(fielding),
    overall: r(overall),
  };
}

export function roleCounts(players: Player[]): Record<Role, number> {
  const counts: Record<Role, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
  for (const p of players) counts[p.primaryRole] += 1;
  return counts;
}

export interface TeamStrengthRow {
  teamId: string;
  name: string;
  shortName: string;
  color: TeamColorKey;
  strength: SquadStrength;
  spent: number;
  purseRemaining: number;
  players: { player: Player; price: number; via: 'auction' | 'auto' }[];
}

export function squadPlayers(state: { roster: Player[]; squads: Record<string, { playerId: string; price: number; via: 'auction' | 'auto' }[]> }, franchiseId: string): { player: Player; price: number; via: 'auction' | 'auto' }[] {
  const picks = state.squads[franchiseId] ?? [];
  return picks
    .map((pick) => {
      const player = state.roster.find((p) => p.id === pick.playerId);
      return player ? { player, price: pick.price, via: pick.via } : null;
    })
    .filter((x): x is { player: Player; price: number; via: 'auction' | 'auto' } => !!x);
}

export function buildTeamStrengthRows(
  state: {
    roster: Player[];
    squads: Record<string, { playerId: string; price: number; via: 'auction' | 'auto' }[]>;
    franchises: { id: string; name: string; shortName: string; color: TeamColorKey; spent: number; purseRemaining: number }[];
    settings: { format: SquadFormat };
  },
): TeamStrengthRow[] {
  return state.franchises.map((f) => {
    const squad = squadPlayers(state, f.id);
    return {
      teamId: f.id,
      name: f.name,
      shortName: f.shortName,
      color: f.color,
      strength: computeSquadStrength(squad.map((x) => x.player), state.settings.format),
      spent: f.spent,
      purseRemaining: f.purseRemaining,
      players: squad,
    };
  });
}

/**
 * Estimated title chances from squad ratings. Uses a softmax over overall team
 * rating with temperature 12, so stronger squads are favoured and upsets stay
 * likely. Values are whole percentages that add up to exactly 100.
 */
export function titleOdds(rows: { teamId: string; strength: { overall: number } }[]): Map<string, number> {
  const out = new Map<string, number>();
  if (rows.length === 0) return out;
  const top = Math.max(...rows.map((r) => r.strength.overall));
  const weights = rows.map((r) => Math.exp((r.strength.overall - top) / 12));
  const total = weights.reduce((a, b) => a + b, 0);
  const rawPct = weights.map((w) => (w / total) * 100);
  const floors = rawPct.map((p) => Math.floor(p));
  let remaining = 100 - floors.reduce((a, b) => a + b, 0);
  // Largest remainder method keeps the displayed percentages summing to 100.
  const order = rawPct.map((p, i) => ({ i, frac: p - floors[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < order.length && remaining > 0; k++, remaining--) floors[order[k].i] += 1;
  rows.forEach((r, i) => out.set(r.teamId, floors[i]));
  return out;
}

export const EXPECTED_SQUAD_SIZE = squadSize;
