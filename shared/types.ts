// Shared domain types. All money is stored as integer LAKH (₹1 Lakh = 100,000 INR).
// ₹1 Crore = 100 Lakh. This avoids floating point errors in budgets and bids.

export type Role = 'BAT' | 'BOWL' | 'AR' | 'WK';
export type Pitch = 'flat' | 'balanced' | 'bowler';
export type AuctionMode = 'open' | 'accelerated';
export type SquadFormat = '5v5' | '11v11';
export type RoomStatus = 'lobby' | 'auction' | 'auction_complete' | 'tournament' | 'complete';
export type AuctionPhase = 'idle' | 'bidding' | 'sold' | 'unsold' | 'needs_completion' | 'complete';
export type TeamColorKey = 'green' | 'gold' | 'blue' | 'red' | 'purple' | 'cyan' | 'orange' | 'pink';
export type FixtureStage = 'league' | 'qualifier1' | 'eliminator' | 'qualifier2' | 'final';

export const ROLE_LABEL: Record<Role, string> = {
  BAT: 'Batter',
  BOWL: 'Bowler',
  AR: 'All-rounder',
  WK: 'Wicketkeeper',
};

export const ROLE_CATEGORY: Record<Role, string> = {
  BAT: 'Batsman',
  BOWL: 'Bowler',
  AR: 'All-rounder',
  WK: 'Wicketkeeper',
};

export const COLORS: Record<TeamColorKey, { from: string; to: string; text: string; hex: string }> = {
  green: { from: '#1db954', to: '#0b6b32', text: '#d8ffe4', hex: '#22c55e' },
  gold: { from: '#f5b21a', to: '#9a6200', text: '#fff5d6', hex: '#f5b21a' },
  blue: { from: '#2f7cf6', to: '#123a93', text: '#e1ecff', hex: '#3b82f6' },
  red: { from: '#ef4444', to: '#7f1010', text: '#ffe4e4', hex: '#ef4444' },
  purple: { from: '#a855f7', to: '#4c1d95', text: '#f3e8ff', hex: '#a855f7' },
  cyan: { from: '#06b6d4', to: '#0e5c75', text: '#dcfbff', hex: '#06b6d4' },
  orange: { from: '#f97316', to: '#8a3a05', text: '#ffedd5', hex: '#f97316' },
  pink: { from: '#ec4899', to: '#831843', text: '#ffe4f1', hex: '#ec4899' },
};

export const COLOR_KEYS = Object.keys(COLORS) as TeamColorKey[];

export interface PortraitStyle {
  skin: string;
  hair: string;
  kit: string;
  trim: string;
  headgear: 'helmet' | 'cap' | 'sunhat';
}

export interface Player {
  id: string;
  name: string;
  country: string;
  nationality: 'India' | 'Overseas';
  battingStyle: string;
  bowlingStyle: string;
  primaryRole: Role;
  secondaryRole: Role | null;
  category: 'Batsman' | 'Bowler' | 'All-rounder' | 'Wicketkeeper';
  overall: number;
  batting: number;
  bowling: number;
  power: number;
  rotation: number;
  pace: number;
  spin: number;
  fielding: number;
  keeping: number;
  form: number;
  consistency: number;
  experience: number;
  basePrice: number; // lakhs
  tier: 'Marquee' | 'Platinum' | 'Gold' | 'Silver' | 'Emerging';
  playStyle: string;
  isSample: boolean;
  isCustom?: boolean;
  isReplacement?: boolean;
  portrait: number; // index into the local SVG portrait variants
}

export interface BidIncrements {
  below1: number; // current bid < ₹1 Cr
  from1to5: number; // ₹1 Cr .. under ₹5 Cr
  from5to10: number; // ₹5 Cr .. under ₹10 Cr
  above10: number; // ₹10 Cr and above
}

export interface GameSettings {
  format: SquadFormat;
  composition: Record<Role, number>;
  flexible: number;
  auctionMode: AuctionMode;
  purse: number; // lakhs per franchise
  bidTimerSec: number;
  increments: BidIncrements;
  autoComplete: boolean;
  maxTeams: number;
  playoffTeams: 2 | 4;
  pitch: Pitch;
}

export interface Profile {
  id: string;
  displayName: string;
}

export interface Franchise {
  id: string;
  userId: string;
  ownerName: string;
  name: string;
  shortName: string;
  color: TeamColorKey;
  purseInitial: number;
  purseRemaining: number;
  spent: number;
  ready: boolean;
  joinedAt: number;
  lastSeen: number;
  /** Chosen after the auction; boosts the team's calm and decision-making. */
  captainId?: string | null;
  viceCaptainId?: string | null;
}

export interface Bid {
  id: string;
  playerId: string;
  franchiseId: string;
  amount: number;
  at: number;
  round: number;
  kind: 'open' | 'raise';
}

export interface Sale {
  playerId: string;
  franchiseId: string;
  price: number;
  at: number;
  round: number;
}

export interface UnsoldRecord {
  playerId: string;
  round: number;
  at: number;
}

export interface AuctionState {
  phase: AuctionPhase;
  round: number;
  queue: string[];
  index: number;
  currentPlayerId: string | null;
  currentBid: number;
  currentBidderId: string | null;
  timerEndsAt: number | null;
  timerRemainingMs: number;
  paused: boolean;
  passed: string[];
  nonce: number;
  startedAt: number | null;
  endedAt: number | null;
  history: Bid[];
  sold: Sale[];
  unsold: UnsoldRecord[];
  lastSale: Sale | null;
  lastUnsold: UnsoldRecord | null;
  needsCompletion: boolean;
}

export interface SquadPick {
  playerId: string;
  price: number;
  via: 'auction' | 'auto';
  at: number;
}

export interface RoomState {
  code: string;
  hostId: string;
  hostName: string;
  status: RoomStatus;
  createdAt: number;
  updatedAt: number;
  version: number;
  settings: GameSettings;
  franchises: Franchise[];
  roster: Player[];
  poolIds: string[];
  auction: AuctionState;
  squads: Record<string, SquadPick[]>;
  tournament: TournamentState | null;
}

export interface RoomSummary {
  code: string;
  hostName: string;
  status: RoomStatus;
  teams: number;
  maxTeams: number;
  format: SquadFormat;
  auctionMode: AuctionMode;
  createdAt: number;
}

// ---------------------------------------------------------------------------
// Simulation types
// ---------------------------------------------------------------------------

export interface SimTeam {
  id: string;
  name: string;
  shortName: string;
  color: TeamColorKey;
  players: Player[];
}

export interface BallEvent {
  innings: 1 | 2 | 3 | 4;
  over: number; // 0-based over number
  ballInOver: number; // 1-based legal ball within the over
  legalBall: number; // 0-based legal ball in innings
  batterId: string;
  nonStrikerId: string;
  bowlerId: string;
  runsBat: number;
  extras: number;
  extraType: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  totalRuns: number;
  isWicket: boolean;
  wicketType: string | null;
  dismissedId: string | null;
  fielderId: string | null;
  scoreRuns: number;
  scoreWickets: number;
  legalBalls: number;
  label: string; // "4", "6", "W", "wd", "1" etc.
  commentary: string;
}

export interface BattingCard {
  playerId: string;
  name: string;
  position: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal: string;
  strikeRate: number;
  didBat: boolean;
}

export interface BowlingCard {
  playerId: string;
  name: string;
  balls: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
  overs: string;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  cumulativeRuns: number;
  cumulativeWickets: number;
  bowlerId: string;
  bowlerName: string;
}

export interface Partnership {
  batterAId: string;
  batterBId: string;
  runs: number;
  balls: number;
  wicketNumber: number;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  balls: number;
  over: string;
  batterId: string;
}

export interface InningsResult {
  number: 1 | 2 | 3 | 4;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  totalOvers: number;
  allOut: boolean;
  target: number | null;
  extras: number;
  batting: BattingCard[];
  bowling: BowlingCard[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
  partnerships: Partnership[];
  balls: BallEvent[];
}

export interface SuperOverResult {
  attempt: number;
  innings: [InningsResult, InningsResult];
  winnerTeamId: string | null;
}

export interface MatchResult {
  homeTeamId: string;
  awayTeamId: string;
  seed: number;
  pitch: Pitch;
  overs: number;
  format: SquadFormat;
  tossWinnerId: string;
  tossDecision: 'bat' | 'bowl';
  innings: [InningsResult, InningsResult];
  winnerTeamId: string | null;
  resultType: 'win' | 'tie';
  resultText: string;
  marginRuns: number | null;
  marginWickets: number | null;
  ballsRemaining: number | null;
  playerOfMatchId: string;
  superOver: SuperOverResult | null;
  superOverCount: number;
}

export interface Fixture {
  id: string;
  matchNo: number;
  stage: FixtureStage;
  roundNo: number;
  homeTeamId: string;
  awayTeamId: string;
  seed: number;
  status: 'scheduled' | 'completed';
  result: MatchResult | null;
  label: string;
  winnerTeamId?: string | null;
  loserTeamId?: string | null;
}

export interface StandingRow {
  teamId: string;
  played: number;
  wins: number;
  losses: number;
  ties: number;
  points: number;
  nrr: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  form: ('W' | 'L' | 'T')[];
  position: number;
}

export interface PlayerAggregate {
  playerId: string;
  name: string;
  teamId: string;
  teamName: string;
  matches: number;
  innings: number;
  runs: number;
  ballsFaced: number;
  highestScore: number;
  highestNotOut: boolean;
  notOuts: number;
  fours: number;
  sixes: number;
  wickets: number;
  ballsBowled: number;
  runsConceded: number;
  bestWickets: number;
  bestRuns: number;
  average: number;
  strikeRate: number;
  economy: number;
  bowlingAverage: number;
}

export interface TeamAggregate {
  teamId: string;
  name: string;
  shortName: string;
  color: TeamColorKey;
  played: number;
  wins: number;
  losses: number;
  ties: number;
  points: number;
  nrr: number;
  highestTotal: number;
  lowestTotal: number;
  biggestWin: string;
  biggestWinMargin: number;
  position: number;
}

export interface Award {
  playerId: string;
  name: string;
  teamId: string;
  teamName: string;
  value: string;
}

export interface TournamentAwards {
  playerOfTournament: Award | null;
  highestRuns: Award | null;
  highestWickets: Award | null;
  bestStrikeRate: Award | null;
  bestEconomy: Award | null;
  mostSixes: Award | null;
}

export interface TournamentState {
  pitch: Pitch;
  seedBase: string;
  startedAt: number;
  completedAt: number | null;
  fixtures: Fixture[];
  playoffTeams: 2 | 4;
  championId: string | null;
  runnerUpId: string | null;
  thirdPlaceId: string | null;
  awards: TournamentAwards | null;
}

// ---------------------------------------------------------------------------
// Backend command protocol
// ---------------------------------------------------------------------------

export interface CustomPlayerInput {
  id?: string;
  name: string;
  country: string;
  battingStyle: string;
  bowlingStyle: string;
  primaryRole: Role;
  secondaryRole: Role | null;
  overall?: number;
  batting: number;
  bowling: number;
  power: number;
  rotation: number;
  pace: number;
  spin: number;
  fielding: number;
  keeping: number;
  form?: number;
  consistency?: number;
  experience?: number;
  basePrice: number;
  playStyle?: string;
  portrait?: number;
}

export type Command =
  | { type: 'update_settings'; settings: Partial<GameSettings> }
  | { type: 'update_franchise'; name?: string; shortName?: string; color?: TeamColorKey }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'remove_participant'; userId: string }
  | { type: 'update_pool'; poolIds: string[] }
  | { type: 'edit_player'; playerId: string; patch: Partial<Player> }
  | { type: 'add_custom_player'; player: CustomPlayerInput }
  | { type: 'remove_custom_player'; playerId: string }
  | { type: 'randomize_pool'; size?: number }
  | { type: 'start_auction' }
  | { type: 'place_bid'; amount: number; expectedNonce: number; expectedPlayerId: string }
  | { type: 'pass' }
  | { type: 'resolve_timer' }
  | { type: 'host_control'; action: 'pause' | 'resume' | 'advance' | 'complete_squads' | 'restart' }
  | { type: 'start_tournament'; pitch: Pitch; playoffTeams?: 2 | 4; newSeason?: boolean }
  | { type: 'set_leadership'; captainId?: string | null; viceCaptainId?: string | null }
  | { type: 'simulate_fixture'; fixtureId: string }
  | { type: 'simulate_round' }
  | { type: 'simulate_league' }
  | { type: 'simulate_playoffs' };

export interface CreateRoomInput {
  hostName: string;
  teamName: string;
  shortName: string;
  color: TeamColorKey;
  settings: Partial<GameSettings>;
}

export interface JoinRoomInput {
  displayName: string;
  teamName: string;
  shortName: string;
  color: TeamColorKey;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export interface SessionUser {
  id: string;
  name: string;
}

export interface RoomEventPayload {
  code: string;
  version: number;
}
