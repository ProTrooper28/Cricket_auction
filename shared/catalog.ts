import type { Player, Role } from './types.ts';

/**
 * CRICKETER ROSTER
 * ----------------
 * Real cricketer names — legends and modern stars — each with a role and a
 * style of play (for example: Aggressive, Defensive, Elegant, Finisher,
 * Express Pace, Mystery Spin, Left-arm Swing).
 *
 * The ratings (overall, batting, bowling, power, etc.) and base prices are
 * gameplay values made for this arena. They are NOT official career statistics.
 * Hosts can edit any rating, style, base price or pool selection in the lobby.
 */

interface StyleProfile {
  bat?: { batting?: number; power?: number; rotation?: number; consistency?: number };
  bowl?: { bowling?: number; pace?: number; spin?: number; consistency?: number };
  keeping?: number;
  fielding?: number;
}

/** Attribute modifiers for each style of play. */
const STYLES: Record<string, StyleProfile> = {
  // Batting styles
  'Textbook Elegant': { bat: { batting: 3, power: -2, rotation: 4, consistency: 5 }, fielding: 1 },
  Elegant: { bat: { batting: 2, rotation: 4, consistency: 2 }, fielding: 1 },
  Balanced: { bat: { batting: 1, power: 1, rotation: 2, consistency: 2 } },
  Aggressive: { bat: { power: 8, rotation: -3, consistency: -3 }, bowl: { pace: 4, consistency: -2 } },
  'Power-hitter': { bat: { batting: -2, power: 12, rotation: -5, consistency: -6 }, bowl: { pace: 2 } },
  '360° Power': { bat: { batting: 2, power: 10, rotation: 2, consistency: 1 } },
  Flamboyant: { bat: { batting: 3, power: 6, rotation: 1, consistency: -3 } },
  Defensive: { bat: { power: -12, rotation: 3, consistency: 8 } },
  Anchor: { bat: { power: -6, rotation: 5, consistency: 8 } },
  Finisher: { bat: { power: 8, consistency: 4 } },
  Unorthodox: { bat: { batting: 4, power: 3, rotation: -2, consistency: 1 } },
  'Aggressive Finisher': { bat: { power: 9, rotation: 1, consistency: 6 }, keeping: 97 },
  'Aggressive Opener': { bat: { batting: 2, power: 8, rotation: 1, consistency: -2 } },
  'Defensive Keeper': { bat: { power: -8, rotation: 2, consistency: 7 }, keeping: 93 },
  'Power Keeper': { bat: { power: 9, rotation: -2, consistency: 1 } },

  // Bowling styles
  'Left-arm Swing': { bowl: { bowling: 3, pace: 1, consistency: 5 } },
  'Express Swing': { bowl: { bowling: 3, pace: 6, consistency: 2 } },
  'Express Pace': { bowl: { bowling: 2, pace: 10, consistency: -5 } },
  'Left-arm Express': { bowl: { bowling: 2, pace: 8, consistency: -3 } },
  'Express Bounce': { bowl: { bowling: 3, pace: 8, consistency: 3 } },
  'Mystery Off-spin': { bowl: { bowling: 4, spin: 9, consistency: -2 } },
  'Mystery Spin': { bowl: { bowling: 4, spin: 8 } },
  'Leg-spin Wizard': { bowl: { bowling: 5, spin: 10, consistency: 1 } },
  'Leg-spin': { bowl: { bowling: 2, spin: 6, consistency: -2 } },
  'Leg-spin Control': { bowl: { bowling: 3, spin: 6, consistency: 5 } },
  'Leg-spin Wicket-taker': { bowl: { bowling: 3, spin: 7, consistency: -1 } },
  'Wrist Spin': { bowl: { bowling: 3, spin: 8 } },
  'Off-spin Control': { bowl: { bowling: 2, spin: 5, consistency: 6 }, bat: { rotation: 3, consistency: 2 } },
  'Off-spin': { bowl: { bowling: 2, spin: 5, consistency: 4 } },
  'Left-arm Orthodox': { bowl: { bowling: 2, spin: 5, consistency: 6 }, bat: { rotation: 2, consistency: 2 } },
  'Yorker Specialist': { bowl: { bowling: 4, pace: 6, consistency: 4 } },
  'Death Specialist': { bowl: { bowling: 4, pace: 5, consistency: 3 } },
  'Line and Length': { bowl: { bowling: 3, pace: 2, consistency: 9 } },
  'Hit-the-deck Fast': { bowl: { bowling: 3, pace: 7, consistency: 4 } },
  'Aggressive Fast': { bowl: { bowling: 2, pace: 8, consistency: -2 } },
  'Control Seam': { bowl: { bowling: 2, pace: 1, consistency: 8 } },
  'Swing Control': { bowl: { bowling: 2, pace: 1, consistency: 8 } },
  'Swing Master': { bowl: { bowling: 3, pace: 1, consistency: 7 } },
  'Seam Swing': { bowl: { bowling: 3, pace: 3, consistency: 4 } },
  Swing: { bowl: { bowling: 2, consistency: 5 } },
  'Fast-medium': { bowl: { bowling: 1, pace: 3, consistency: 3 } },
  Cutters: { bowl: { bowling: 2, pace: -1, consistency: 3 } },
  'Left-arm Death': { bowl: { bowling: 2, pace: 4, consistency: 4 } },
};

interface EntryOpts {
  hand?: 'L';
  bowl?: string;
  kind?: 'pace' | 'spin';
  sec?: Role;
  keep?: number;
}

type Entry = [name: string, country: string, role: Role, style: string, target: number, opts?: EntryOpts];

const ROSTER: Entry[] = [
  // -------------------------------------------------------------------------
  // Batters (40)
  // -------------------------------------------------------------------------
  ['Sachin Tendulkar', 'India', 'BAT', 'Textbook Elegant', 97, { bowl: 'Right-arm legbreak' }],
  ['Sunil Gavaskar', 'India', 'BAT', 'Defensive', 93],
  ['Rahul Dravid', 'India', 'BAT', 'Defensive', 92, { bowl: 'Right-arm offbreak' }],
  ['Virat Kohli', 'India', 'BAT', 'Elegant', 96, { bowl: 'Right-arm medium' }],
  ['Rohit Sharma', 'India', 'BAT', 'Aggressive', 94, { bowl: 'Right-arm offbreak' }],
  ['Sourav Ganguly', 'India', 'BAT', 'Elegant', 89, { hand: 'L', bowl: 'Right-arm medium' }],
  ['Virender Sehwag', 'India', 'BAT', 'Aggressive', 92, { bowl: 'Right-arm offbreak' }],
  ['VVS Laxman', 'India', 'BAT', 'Elegant', 89, { bowl: 'Right-arm offbreak' }],
  ['Gautam Gambhir', 'India', 'BAT', 'Balanced', 87],
  ['Shikhar Dhawan', 'India', 'BAT', 'Aggressive', 84, { hand: 'L' }],
  ['Ajinkya Rahane', 'India', 'BAT', 'Balanced', 80],
  ['Cheteshwar Pujara', 'India', 'BAT', 'Defensive', 80],
  ['Shubman Gill', 'India', 'BAT', 'Elegant', 89],
  ['Yashasvi Jaiswal', 'India', 'BAT', 'Aggressive', 88, { hand: 'L', bowl: 'Right-arm legbreak' }],
  ['Suryakumar Yadav', 'India', 'BAT', '360° Power', 91],
  ['KL Rahul', 'India', 'BAT', 'Elegant', 89, { sec: 'WK' }],
  ['Shreyas Iyer', 'India', 'BAT', 'Aggressive', 84],
  ['Tilak Varma', 'India', 'BAT', 'Elegant', 84, { hand: 'L', bowl: 'Right-arm offbreak' }],
  ['Abhishek Sharma', 'India', 'BAT', 'Aggressive', 84, { hand: 'L', bowl: 'Left-arm orthodox' }],
  ['Sai Sudharsan', 'India', 'BAT', 'Elegant', 82, { hand: 'L' }],
  ['Brian Lara', 'West Indies', 'BAT', 'Flamboyant', 95, { hand: 'L' }],
  ['Chris Gayle', 'West Indies', 'BAT', 'Power-hitter', 92, { hand: 'L', bowl: 'Right-arm offbreak' }],
  ['Shivnarine Chanderpaul', 'West Indies', 'BAT', 'Defensive', 86, { hand: 'L' }],
  ['Ricky Ponting', 'Australia', 'BAT', 'Aggressive', 95],
  ['Matthew Hayden', 'Australia', 'BAT', 'Aggressive', 91, { hand: 'L' }],
  ['Steve Smith', 'Australia', 'BAT', 'Unorthodox', 93, { bowl: 'Right-arm legbreak' }],
  ['Michael Clarke', 'Australia', 'BAT', 'Elegant', 89, { bowl: 'Left-arm orthodox' }],
  ['David Warner', 'Australia', 'BAT', 'Aggressive', 90, { hand: 'L' }],
  ['Travis Head', 'Australia', 'BAT', 'Aggressive', 88, { hand: 'L', bowl: 'Right-arm offbreak' }],
  ['AB de Villiers', 'South Africa', 'BAT', '360° Power', 95],
  ['Aiden Markram', 'South Africa', 'BAT', 'Balanced', 83, { bowl: 'Right-arm offbreak' }],
  ['David Miller', 'South Africa', 'BAT', 'Finisher', 84, { hand: 'L' }],
  ['Kane Williamson', 'New Zealand', 'BAT', 'Elegant', 92, { bowl: 'Right-arm offbreak' }],
  ['Daryl Mitchell', 'New Zealand', 'BAT', 'Balanced', 84, { bowl: 'Right-arm medium' }],
  ['Joe Root', 'England', 'BAT', 'Balanced', 92, { bowl: 'Right-arm offbreak' }],
  ['Kevin Pietersen', 'England', 'BAT', 'Aggressive', 90, { bowl: 'Right-arm offbreak' }],
  ['Phil Salt', 'England', 'BAT', 'Aggressive', 84],
  ['Babar Azam', 'Pakistan', 'BAT', 'Elegant', 91],
  ['Fakhar Zaman', 'Pakistan', 'BAT', 'Aggressive', 82, { hand: 'L' }],
  ['Ibrahim Zadran', 'Afghanistan', 'BAT', 'Balanced', 79],

  // -------------------------------------------------------------------------
  // Wicketkeepers (14)
  // -------------------------------------------------------------------------
  ['MS Dhoni', 'India', 'WK', 'Aggressive Finisher', 96, { keep: 97 }],
  ['Adam Gilchrist', 'Australia', 'WK', 'Aggressive Opener', 94, { hand: 'L', keep: 93 }],
  ['Kumar Sangakkara', 'Sri Lanka', 'WK', 'Elegant', 94, { hand: 'L', keep: 90 }],
  ['Andy Flower', 'Zimbabwe', 'WK', 'Defensive Keeper', 90, { hand: 'L', keep: 91 }],
  ['Brendon McCullum', 'New Zealand', 'WK', 'Aggressive Opener', 89, { keep: 86 }],
  ['Jos Buttler', 'England', 'WK', 'Aggressive Opener', 91, { keep: 88 }],
  ['Quinton de Kock', 'South Africa', 'WK', 'Aggressive Opener', 90, { hand: 'L', keep: 90 }],
  ['Rishabh Pant', 'India', 'WK', 'Aggressive', 89, { hand: 'L', keep: 84 }],
  ['Heinrich Klaasen', 'South Africa', 'WK', 'Power Keeper', 88, { keep: 86 }],
  ['Sanju Samson', 'India', 'WK', 'Elegant', 84, { keep: 85 }],
  ['Jonny Bairstow', 'England', 'WK', 'Aggressive', 86, { keep: 86 }],
  ['Glenn Phillips', 'New Zealand', 'WK', 'Aggressive', 81, { keep: 84 }],
  ['Kusal Mendis', 'Sri Lanka', 'WK', 'Balanced', 80, { keep: 84 }],
  ['Mark Boucher', 'South Africa', 'WK', 'Defensive Keeper', 84, { keep: 95 }],

  // -------------------------------------------------------------------------
  // All-rounders (22)
  // -------------------------------------------------------------------------
  ['Kapil Dev', 'India', 'AR', 'Aggressive', 94, { bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Imran Khan', 'Pakistan', 'AR', 'Balanced', 93, { bowl: 'Right-arm fast', kind: 'pace' }],
  ['Ian Botham', 'England', 'AR', 'Aggressive', 92, { bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Richard Hadlee', 'New Zealand', 'AR', 'Swing Master', 93, { bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Jacques Kallis', 'South Africa', 'AR', 'Anchor', 94, { bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Andrew Flintoff', 'England', 'AR', 'Aggressive', 90, { bowl: 'Right-arm fast', kind: 'pace' }],
  ['Chris Cairns', 'New Zealand', 'AR', 'Aggressive', 86, { bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Yuvraj Singh', 'India', 'AR', 'Aggressive', 88, { hand: 'L', bowl: 'Left-arm orthodox', kind: 'spin' }],
  ['Hardik Pandya', 'India', 'AR', 'Aggressive Finisher', 88, { bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Ravindra Jadeja', 'India', 'AR', 'Left-arm Orthodox', 91, { hand: 'L', bowl: 'Left-arm orthodox', kind: 'spin', sec: 'BOWL' }],
  ['Ravichandran Ashwin', 'India', 'AR', 'Off-spin Control', 92, { bowl: 'Right-arm offbreak', kind: 'spin', sec: 'BOWL' }],
  ['Shakib Al Hasan', 'Bangladesh', 'AR', 'Balanced', 90, { hand: 'L', bowl: 'Left-arm orthodox', kind: 'spin' }],
  ['Ben Stokes', 'England', 'AR', 'Aggressive', 91, { hand: 'L', bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Glenn Maxwell', 'Australia', 'AR', 'Power-hitter', 89, { bowl: 'Right-arm offbreak', kind: 'spin' }],
  ['Mitchell Marsh', 'Australia', 'AR', 'Aggressive', 84, { bowl: 'Right-arm medium-fast', kind: 'pace' }],
  ['Rachin Ravindra', 'New Zealand', 'AR', 'Elegant', 82, { hand: 'L', bowl: 'Left-arm orthodox', kind: 'spin' }],
  ['Andre Russell', 'West Indies', 'AR', 'Power-hitter', 90, { bowl: 'Right-arm fast-medium', kind: 'pace' }],
  ['Dwayne Bravo', 'West Indies', 'AR', 'Death Specialist', 86, { bowl: 'Right-arm medium-fast', kind: 'pace' }],
  ['Kieron Pollard', 'West Indies', 'AR', 'Power-hitter', 88, { bowl: 'Right-arm medium', kind: 'pace' }],
  ['Rashid Khan', 'Afghanistan', 'AR', 'Mystery Spin', 92, { bowl: 'Right-arm legbreak', kind: 'spin', sec: 'BOWL' }],
  ['Axar Patel', 'India', 'AR', 'Left-arm Orthodox', 84, { hand: 'L', bowl: 'Left-arm orthodox', kind: 'spin' }],
  ['Marcus Stoinis', 'Australia', 'AR', 'Aggressive', 82, { bowl: 'Right-arm medium', kind: 'pace' }],

  // -------------------------------------------------------------------------
  // Bowlers (40)
  // -------------------------------------------------------------------------
  ['Wasim Akram', 'Pakistan', 'BOWL', 'Left-arm Swing', 95, { hand: 'L', bowl: 'Left-arm fast' }],
  ['Waqar Younis', 'Pakistan', 'BOWL', 'Express Swing', 93, { bowl: 'Right-arm fast' }],
  ['Shoaib Akhtar', 'Pakistan', 'BOWL', 'Express Pace', 92, { bowl: 'Right-arm fast' }],
  ['Shaheen Afridi', 'Pakistan', 'BOWL', 'Left-arm Express', 90, { hand: 'L', bowl: 'Left-arm fast' }],
  ['Saqlain Mushtaq', 'Pakistan', 'BOWL', 'Mystery Off-spin', 88, { bowl: 'Right-arm offbreak' }],
  ['Curtly Ambrose', 'West Indies', 'BOWL', 'Express Bounce', 94, { bowl: 'Right-arm fast' }],
  ['Malcolm Marshall', 'West Indies', 'BOWL', 'Express Pace', 94, { bowl: 'Right-arm fast' }],
  ['Michael Holding', 'West Indies', 'BOWL', 'Express Pace', 93, { bowl: 'Right-arm fast' }],
  ['Courtney Walsh', 'West Indies', 'BOWL', 'Control Seam', 92, { bowl: 'Right-arm fast' }],
  ['Sunil Narine', 'West Indies', 'BOWL', 'Mystery Spin', 88, { hand: 'L', bowl: 'Right-arm offbreak' }],
  ['Glenn McGrath', 'Australia', 'BOWL', 'Line and Length', 95, { bowl: 'Right-arm fast-medium' }],
  ['Shane Warne', 'Australia', 'BOWL', 'Leg-spin Wizard', 96, { bowl: 'Right-arm legbreak' }],
  ['Brett Lee', 'Australia', 'BOWL', 'Express Pace', 91, { bowl: 'Right-arm fast' }],
  ['Mitchell Starc', 'Australia', 'BOWL', 'Left-arm Express', 90, { hand: 'L', bowl: 'Left-arm fast' }],
  ['Pat Cummins', 'Australia', 'BOWL', 'Hit-the-deck Fast', 93, { bowl: 'Right-arm fast' }],
  ['Josh Hazlewood', 'Australia', 'BOWL', 'Line and Length', 89, { bowl: 'Right-arm fast-medium' }],
  ['Adam Zampa', 'Australia', 'BOWL', 'Leg-spin', 84, { bowl: 'Right-arm legbreak' }],
  ['Muttiah Muralitharan', 'Sri Lanka', 'BOWL', 'Mystery Off-spin', 96, { bowl: 'Right-arm offbreak' }],
  ['Lasith Malinga', 'Sri Lanka', 'BOWL', 'Yorker Specialist', 93, { bowl: 'Right-arm fast' }],
  ['Chaminda Vaas', 'Sri Lanka', 'BOWL', 'Swing Control', 87, { hand: 'L', bowl: 'Left-arm fast-medium' }],
  ['Wanindu Hasaranga', 'Sri Lanka', 'BOWL', 'Leg-spin Wicket-taker', 86, { bowl: 'Right-arm legbreak' }],
  ['Anil Kumble', 'India', 'BOWL', 'Leg-spin Control', 93, { bowl: 'Right-arm legbreak' }],
  ['Zaheer Khan', 'India', 'BOWL', 'Left-arm Swing', 89, { bowl: 'Left-arm fast-medium' }],
  ['Harbhajan Singh', 'India', 'BOWL', 'Off-spin Control', 87, { bowl: 'Right-arm offbreak' }],
  ['Jasprit Bumrah', 'India', 'BOWL', 'Death Specialist', 96, { bowl: 'Right-arm fast' }],
  ['Mohammed Shami', 'India', 'BOWL', 'Seam Swing', 90, { bowl: 'Right-arm fast-medium' }],
  ['Mohammed Siraj', 'India', 'BOWL', 'Aggressive Fast', 86, { bowl: 'Right-arm fast' }],
  ['Bhuvneshwar Kumar', 'India', 'BOWL', 'Swing', 84, { bowl: 'Right-arm medium-fast' }],
  ['Kuldeep Yadav', 'India', 'BOWL', 'Wrist Spin', 87, { hand: 'L', bowl: 'Left-arm wrist spin' }],
  ['Yuzvendra Chahal', 'India', 'BOWL', 'Leg-spin Wicket-taker', 85, { bowl: 'Right-arm legbreak' }],
  ['Arshdeep Singh', 'India', 'BOWL', 'Left-arm Death', 84, { hand: 'L', bowl: 'Left-arm medium-fast' }],
  ['Dale Steyn', 'South Africa', 'BOWL', 'Express Swing', 95, { bowl: 'Right-arm fast' }],
  ['Allan Donald', 'South Africa', 'BOWL', 'Express Pace', 93, { bowl: 'Right-arm fast' }],
  ['Kagiso Rabada', 'South Africa', 'BOWL', 'Aggressive Fast', 90, { bowl: 'Right-arm fast' }],
  ['James Anderson', 'England', 'BOWL', 'Swing Master', 93, { bowl: 'Right-arm fast-medium' }],
  ['Jofra Archer', 'England', 'BOWL', 'Express Pace', 88, { bowl: 'Right-arm fast' }],
  ['Trent Boult', 'New Zealand', 'BOWL', 'Left-arm Swing', 90, { bowl: 'Left-arm fast-medium' }],
  ['Daniel Vettori', 'New Zealand', 'BOWL', 'Left-arm Orthodox', 88, { hand: 'L', bowl: 'Left-arm orthodox' }],
  ['Stuart Broad', 'England', 'BOWL', 'Seam Swing', 89, { hand: 'L', bowl: 'Right-arm fast-medium' }],
  ['Graeme Swann', 'England', 'BOWL', 'Off-spin', 88, { bowl: 'Right-arm offbreak' }],
];

function hash32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IN_FIRST = [
  'Aarav', 'Vihaan', 'Ishaan', 'Kabir', 'Arjun', 'Rohan', 'Dev', 'Yash', 'Rishabh', 'Karan',
  'Siddharth', 'Manav', 'Aditya', 'Naveen', 'Pranav', 'Tejas', 'Harsh', 'Varun', 'Aniket', 'Samarth',
  'Rudra', 'Dhruv', 'Kunal', 'Om', 'Sahil', 'Raghav', 'Naman', 'Parth', 'Vedant', 'Jay',
];

const IN_LAST = [
  'Deshmukh', 'Kulkarni', 'Patil', 'Joshi', 'Nair', 'Menon', 'Iyer', 'Chauhan', 'Bhandari', 'Rathore',
  'Sinha', 'Kapadia', 'Mehta', 'Shetty', 'Reddy', 'Bhatt', 'Dubey', 'Tiwari', 'Naik', 'Pawar',
  'Chandel', 'Mahajan', 'Sethi', 'Grover', 'Varma', 'Saluja', 'Bhatia', 'Pillai', 'Raut', 'Sanghvi',
];

const CATEGORY: Record<Role, Player['category']> = {
  BAT: 'Batsman',
  BOWL: 'Bowler',
  AR: 'All-rounder',
  WK: 'Wicketkeeper',
};

function clampRating(n: number): number {
  return Math.round(Math.min(97, Math.max(28, n)));
}

function overallFor(
  role: Role,
  v: { batting: number; bowling: number; power: number; rotation: number; pace: number; spin: number; fielding: number; keeping: number; consistency: number },
): number {
  let overall: number;
  if (role === 'BAT') overall = Math.round(v.batting * 0.55 + v.power * 0.17 + v.rotation * 0.16 + v.consistency * 0.07 + v.fielding * 0.05);
  else if (role === 'BOWL') overall = Math.round(v.bowling * 0.6 + Math.max(v.pace, v.spin) * 0.16 + v.consistency * 0.11 + v.fielding * 0.08 + v.batting * 0.05);
  else if (role === 'AR') overall = Math.round(v.batting * 0.34 + v.bowling * 0.34 + v.power * 0.1 + v.consistency * 0.11 + v.fielding * 0.06 + Math.max(v.pace, v.spin) * 0.05);
  else overall = Math.round(v.batting * 0.55 + v.power * 0.12 + v.rotation * 0.13 + v.keeping * 0.12 + v.fielding * 0.08);
  return clampRating(overall);
}

function tierFor(overall: number): Player['tier'] {
  if (overall >= 88) return 'Marquee';
  if (overall >= 82) return 'Platinum';
  if (overall >= 75) return 'Gold';
  if (overall >= 67) return 'Silver';
  return 'Emerging';
}

function baseFor(tier: Player['tier']): number {
  return { Marquee: 200, Platinum: 150, Gold: 100, Silver: 50, Emerging: 30 }[tier];
}

function buildPlayer(seq: number, entry: Entry): Player {
  const [name, country, role, style, target, opts = {}] = entry;
  const profile = STYLES[style] ?? {};
  const rng = mulberry32(hash32(`${name}|${role}|${style}`));
  const jitter = (amp: number) => Math.round((rng() - 0.5) * amp);
  const isSpin = opts.kind ? opts.kind === 'spin' : /spin|orthodox|wrist/i.test(style);

  let batting: number;
  let bowling: number;
  let power: number;
  let rotation: number;
  let pace: number;
  let spin: number;
  let fielding: number;
  let keeping: number;
  let consistency: number;

  if (role === 'BAT') {
    batting = target + 1;
    power = target - 4;
    rotation = target - 2;
    consistency = target - 2;
    bowling = 24;
    pace = 24;
    spin = 24;
    keeping = 24;
    fielding = target - 7;
  } else if (role === 'WK') {
    batting = target + 1;
    power = target - 3;
    rotation = target - 1;
    consistency = target - 2;
    bowling = 22;
    pace = 22;
    spin = 22;
    keeping = opts.keep ?? profile.keeping ?? 86 + jitter(5);
    fielding = target - 2;
  } else if (role === 'AR') {
    batting = target - 3;
    bowling = target - 2;
    power = target + 1;
    rotation = target - 5;
    consistency = target - 1;
    fielding = target - 6;
    keeping = 26;
    if (isSpin) {
      spin = target + 1;
      pace = 28;
    } else {
      pace = target + 1;
      spin = 28;
    }
  } else {
    batting = target - 26;
    power = target - 25;
    rotation = target - 29;
    consistency = target - 2;
    bowling = target + 1;
    fielding = target - 12;
    keeping = 22;
    if (isSpin) {
      spin = target + 2;
      pace = 26;
    } else {
      pace = target + 2;
      spin = 24;
    }
  }

  // Apply the style-of-play modifiers.
  const bat = profile.bat ?? {};
  const bowl = profile.bowl ?? {};
  batting += bat.batting ?? 0;
  power += bat.power ?? 0;
  rotation += bat.rotation ?? 0;
  consistency += (bat.consistency ?? 0) + (bowl.consistency ?? 0);
  bowling += bowl.bowling ?? 0;
  pace += bowl.pace ?? 0;
  spin += bowl.spin ?? 0;
  fielding += profile.fielding ?? 0;

  const attrs = {
    batting: clampRating(batting),
    bowling: clampRating(bowling),
    power: clampRating(power),
    rotation: clampRating(rotation),
    pace: clampRating(pace),
    spin: clampRating(spin),
    fielding: clampRating(fielding + jitter(3)),
    keeping: clampRating(keeping),
    consistency: clampRating(consistency + jitter(3)),
  };

  const overall = overallFor(role, attrs);
  const tier = tierFor(overall);
  let basePrice = baseFor(tier);
  if (overall < 67) basePrice = 20;

  return {
    id: `p_${String(seq).padStart(3, '0')}`,
    name,
    country,
    nationality: country === 'India' ? 'India' : 'Overseas',
    battingStyle: opts.hand === 'L' ? 'Left-hand bat' : 'Right-hand bat',
    bowlingStyle: opts.bowl ?? (role === 'BOWL' || role === 'AR' ? (isSpin ? 'Right-arm offbreak' : 'Right-arm medium-fast') : 'Does not bowl'),
    primaryRole: role,
    secondaryRole: opts.sec ?? (role === 'AR' || role === 'WK' ? 'BAT' : null),
    category: CATEGORY[role],
    overall,
    ...attrs,
    form: clampRating(62 + rng() * 28),
    experience: clampRating(overall - 2 + jitter(8)),
    basePrice,
    tier,
    playStyle: style,
    isSample: true,
    portrait: Math.floor(rng() * 8),
  };
}

const DEPTH_PLAY_STYLES: Record<Role, string[]> = {
  BAT: ['Balanced', 'Aggressive', 'Defensive', 'Anchor', 'Finisher'],
  BOWL: ['Line and Length', 'Swing Control', 'Fast-medium', 'Off-spin Control', 'Cutters'],
  AR: ['Balanced', 'Aggressive', 'Finisher', 'Off-spin Control'],
  WK: ['Balanced', 'Aggressive Opener', 'Defensive Keeper'],
};

/**
 * Academy and depth players. They are weaker than the stars and some are badly
 * out of form, so the pool always has cheap picks and risky picks.
 */
function buildDepthPlayer(seq: number, role: Role, slot: number, usedNames: Set<string>): Player {
  const rng = mulberry32(hash32(`depth:${seq}:${role}:${slot}`));
  // Every fifth player is a talented name in poor form; every next one is a solid pro; the rest are raw.
  const outOfForm = slot % 5 === 0;
  const solid = slot % 5 === 1;
  let overall: number;
  let form: number;
  if (outOfForm) {
    overall = 68 + Math.floor(rng() * 12);
    form = 38 + Math.floor(rng() * 20);
  } else if (solid) {
    overall = 66 + Math.floor(rng() * 10);
    form = 66 + Math.floor(rng() * 22);
  } else {
    overall = 50 + Math.floor(rng() * 17);
    form = 42 + Math.floor(rng() * 34);
  }
  let first = IN_FIRST[(slot * 7 + 11) % IN_FIRST.length];
  let last = IN_LAST[(slot * 13 + 7) % IN_LAST.length];
  let bump = 0;
  while (usedNames.has(`${first} ${last}`)) {
    bump++;
    last = IN_LAST[(slot * 13 + 7 + bump * 3) % IN_LAST.length];
  }
  const name = `${first} ${last}`;
  usedNames.add(name);

  let batting: number;
  let bowling: number;
  let power: number;
  let rotation: number;
  let pace: number;
  let spin: number;
  let fielding: number;
  let keeping: number;
  let consistency: number;
  if (role === 'BAT') {
    batting = overall + 1;
    power = overall - 4;
    rotation = overall - 2;
    consistency = overall - 3;
    bowling = 22;
    pace = 22;
    spin = 22;
    keeping = 22;
    fielding = overall - 7;
  } else if (role === 'WK') {
    batting = overall + 1;
    power = overall - 4;
    rotation = overall - 1;
    consistency = overall - 2;
    bowling = 22;
    pace = 22;
    spin = 22;
    keeping = 76 + Math.floor(rng() * 10);
    fielding = overall - 3;
  } else if (role === 'AR') {
    batting = overall - 3;
    bowling = overall - 2;
    power = overall;
    rotation = overall - 5;
    consistency = overall - 2;
    fielding = overall - 6;
    keeping = 24;
    if (rng() < 0.5) {
      spin = overall + 1;
      pace = 26;
    } else {
      pace = overall + 1;
      spin = 26;
    }
  } else {
    batting = overall - 25;
    power = overall - 24;
    rotation = overall - 26;
    consistency = overall - 2;
    bowling = overall + 1;
    fielding = overall - 11;
    keeping = 22;
    if (rng() < 0.45) {
      spin = overall + 2;
      pace = 26;
    } else {
      pace = overall + 2;
      spin = 24;
    }
  }
  const isSpin = rng() < 0.45;
  const styles = DEPTH_PLAY_STYLES[role];
  const tier = tierFor(overall);
  return {
    id: `d_${String(seq).padStart(3, '0')}`,
    name,
    country: 'India',
    nationality: 'India',
    battingStyle: rng() < 0.25 ? 'Left-hand bat' : 'Right-hand bat',
    bowlingStyle: role === 'BOWL' || role === 'AR' ? (isSpin ? 'Right-arm offbreak' : 'Right-arm medium-fast') : 'Does not bowl',
    primaryRole: role,
    secondaryRole: role === 'AR' || role === 'WK' ? 'BAT' : null,
    category: CATEGORY[role],
    overall,
    batting: clampRating(batting),
    bowling: clampRating(bowling),
    power: clampRating(power),
    rotation: clampRating(rotation),
    pace: clampRating(pace),
    spin: clampRating(spin),
    fielding: clampRating(fielding),
    keeping: clampRating(keeping),
    consistency: clampRating(consistency),
    form: clampRating(form),
    experience: clampRating(35 + rng() * 35),
    basePrice: overall < 67 ? 20 : baseFor(tier),
    tier,
    playStyle: styles[Math.floor(rng() * styles.length)],
    isSample: true,
    portrait: Math.floor(rng() * 8),
  };
}

function buildCatalog(): Player[] {
  const stars = ROSTER.map((entry, index) => buildPlayer(index + 1, entry));
  const usedNames = new Set(stars.map((p) => p.name));
  const depthRoles: Role[] = [
    ...Array.from({ length: 18 }, () => 'BAT' as Role),
    ...Array.from({ length: 16 }, () => 'BOWL' as Role),
    ...Array.from({ length: 12 }, () => 'AR' as Role),
    ...Array.from({ length: 8 }, () => 'WK' as Role),
  ];
  const depth = depthRoles.map((role, i) => buildDepthPlayer(i + 1, role, i, usedNames));
  return [...stars, ...depth];
}

export const SAMPLE_PLAYERS: Player[] = buildCatalog();

/** Seeded random order for the auction: stars and lesser names arrive in any order. */
export function auctionOrder(players: Player[], seed: number): Player[] {
  const rng = mulberry32(seed);
  const out = [...players];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Pick a random but role-balanced pool with a mix of stars, role players and weak or out-of-form names. */
export function randomPool(roster: Player[], teamCount: number, format: '5v5' | '11v11', seed = Date.now()): string[] {
  const rng = mulberry32(seed);
  const shuffle = <T,>(arr: T[]): T[] => {
    for (let j = arr.length - 1; j > 0; j--) {
      const k = Math.floor(rng() * (j + 1));
      [arr[j], arr[k]] = [arr[k], arr[j]];
    }
    return arr;
  };
  const wanted = format === '5v5'
    ? Math.min(roster.length, Math.max(26, teamCount * 6 + 8))
    : Math.min(roster.length, Math.max(48, Math.min(roster.length, teamCount * 12 + 12)));
  const roleMinimum: Record<Role, number> = format === '5v5'
    ? { BAT: teamCount * 2, BOWL: teamCount * 2, AR: teamCount * 2, WK: teamCount * 2 }
    : { BAT: teamCount * 5, BOWL: teamCount * 4, AR: teamCount * 3, WK: teamCount * 2 };

  // Out-of-form players count below their rating, so a cold star can slip into the value group.
  const bandOf = (p: Player): 'elite' | 'mid' | 'low' => {
    const effective = p.overall - (p.form < 60 ? 10 : p.form < 68 ? 5 : 0);
    return effective >= 82 ? 'elite' : effective >= 67 ? 'mid' : 'low';
  };

  const chosen = new Set<string>();
  for (const role of ['WK', 'AR', 'BOWL', 'BAT'] as Role[]) {
    const rolePlayers = shuffle(roster.filter((p) => p.primaryRole === role));
    const need = roleMinimum[role];
    // Each role gets roughly 20% stars, 34% solid players and 46% cheap / out-of-form picks.
    const eliteQuota = Math.max(1, Math.round(need * 0.2));
    const midQuota = Math.max(1, Math.round(need * 0.34));
    const quotas: Record<'elite' | 'mid' | 'low', number> = {
      elite: eliteQuota,
      mid: midQuota,
      low: Math.max(0, need - eliteQuota - midQuota),
    };
    for (const band of ['elite', 'mid', 'low'] as const) {
      let taken = 0;
      for (const p of rolePlayers) {
        if (taken >= quotas[band]) break;
        if (chosen.has(p.id) || bandOf(p) !== band) continue;
        chosen.add(p.id);
        taken++;
      }
    }
    let roleCount = rolePlayers.filter((p) => chosen.has(p.id)).length;
    for (const p of rolePlayers) {
      if (roleCount >= need) break;
      if (chosen.has(p.id)) continue;
      chosen.add(p.id);
      roleCount++;
    }
  }
  // Fill remaining slots with a fully random mix from everyone left.
  const rest = shuffle(roster.filter((p) => !chosen.has(p.id)));
  for (const p of rest) {
    if (chosen.size >= wanted) break;
    chosen.add(p.id);
  }
  return auctionOrder(roster.filter((p) => chosen.has(p.id)), seed + 7).map((p) => p.id);
}

/** Deterministic replacement player for auto squad completion (fictional academy pick). */
export function makeReplacementPlayer(seq: number, role: Role, basePrice: number): Player {
  const rng = mulberry32(hash32(`replacement:${seq}:${role}:${Date.now()}`));
  const first = IN_FIRST[(seq * 3 + 5) % IN_FIRST.length];
  const last = IN_LAST[(seq * 5 + 9) % IN_LAST.length];
  const id = `r_${String(seq).padStart(3, '0')}_${Math.floor(rng() * 1e6).toString(36)}`;
  const overall = 56 + Math.floor(rng() * 9);
  return {
    id,
    name: `${first} ${last}`,
    country: 'India',
    nationality: 'India',
    battingStyle: rng() < 0.25 ? 'Left-hand bat' : 'Right-hand bat',
    bowlingStyle: role === 'BOWL' || role === 'AR' ? 'Right-arm medium-fast' : 'Does not bowl',
    primaryRole: role,
    secondaryRole: role === 'AR' ? 'BAT' : null,
    category: CATEGORY[role],
    overall,
    batting: clampRating(overall + (role === 'BOWL' ? -16 : 0)),
    bowling: clampRating(overall + (role === 'BAT' || role === 'WK' ? -22 : 2)),
    power: clampRating(overall + 2),
    rotation: clampRating(overall - 4),
    pace: clampRating(role === 'BOWL' || role === 'AR' ? overall + 2 : 38),
    spin: clampRating(role === 'BOWL' || role === 'AR' ? 55 : 36),
    fielding: clampRating(overall + 2),
    keeping: role === 'WK' ? 82 : 30,
    form: clampRating(44 + rng() * 32),
    consistency: clampRating(52 + rng() * 20),
    experience: clampRating(40 + rng() * 30),
    basePrice,
    tier: 'Emerging',
    playStyle: 'Balanced',
    isSample: true,
    isReplacement: true,
    portrait: Math.floor(rng() * 8),
  };
}

export const SAMPLE_NOTE =
  'Star names are real cricketers. Academy and depth players are fictional. Ratings, form and styles of play are gameplay values for this arena, not official career statistics.';
