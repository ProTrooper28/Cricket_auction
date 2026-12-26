-- ============================================================================
-- Cricket Auction Arena — Supabase schema, RLS and authoritative state RPC
-- ============================================================================
-- Money is stored as integer LAKH (₹1 Crore = 100 Lakh) everywhere.
-- `auction_rooms.state` is the canonical, server-authoritative game snapshot.
-- The normalized tables below are a queryable projection of that snapshot,
-- written only by the `game` Edge Function (service role) and fanned out to
-- clients through Realtime. Clients can never write game tables directly.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Rooms, settings and participants
-- ---------------------------------------------------------------------------
create table if not exists public.auction_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references auth.users (id) on delete cascade,
  host_name text not null,
  status text not null default 'lobby'
    check (status in ('lobby', 'auction', 'auction_complete', 'tournament', 'complete')),
  format text not null check (format in ('5v5', '11v11')),
  auction_mode text not null check (auction_mode in ('open', 'accelerated')),
  state jsonb not null,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists auction_rooms_status_idx on public.auction_rooms (status);
create index if not exists auction_rooms_updated_idx on public.auction_rooms (updated_at desc);

create table if not exists public.room_participants (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null,
  role text not null check (role in ('host', 'player')),
  joined_at bigint not null,
  primary key (room_code, user_id)
);

create index if not exists room_participants_user_idx on public.room_participants (user_id);

create table if not exists public.game_settings (
  room_code text primary key references public.auction_rooms (code) on delete cascade,
  format text not null check (format in ('5v5', '11v11')),
  composition jsonb not null default '{}'::jsonb,
  flexible integer not null default 0 check (flexible >= 0),
  auction_mode text not null check (auction_mode in ('open', 'accelerated')),
  purse integer not null check (purse > 0),
  bid_timer_sec integer not null check (bid_timer_sec between 3 and 60),
  increments jsonb not null,
  auto_complete boolean not null default true,
  max_teams integer not null check (max_teams between 2 and 8),
  playoff_teams integer not null default 4 check (playoff_teams in (2, 4)),
  pitch text not null default 'balanced' check (pitch in ('flat', 'balanced', 'bowler')),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Franchises and squads
-- ---------------------------------------------------------------------------
create table if not exists public.franchises (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  owner_name text not null,
  name text not null,
  short_name text not null,
  color text not null,
  purse_initial integer not null check (purse_initial >= 0),
  purse_remaining integer not null check (purse_remaining >= 0),
  spent integer not null default 0 check (spent >= 0),
  ready boolean not null default false,
  joined_at bigint not null default 0,
  last_seen bigint not null default 0,
  primary key (room_code, id),
  unique (room_code, user_id),
  constraint franchises_purse_math check (spent + purse_remaining = purse_initial)
);

create unique index if not exists franchises_room_name_idx on public.franchises (room_code, lower(name));
create unique index if not exists franchises_room_short_idx on public.franchises (room_code, upper(short_name));
create unique index if not exists franchises_room_color_idx on public.franchises (room_code, color);

-- ---------------------------------------------------------------------------
-- Player database, pool and auction state
-- ---------------------------------------------------------------------------
create table if not exists public.players (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  id text not null,
  name text not null,
  country text not null,
  nationality text not null check (nationality in ('India', 'Overseas')),
  batting_style text not null,
  bowling_style text not null,
  play_style text not null default 'Balanced',
  primary_role text not null check (primary_role in ('BAT', 'BOWL', 'AR', 'WK')),
  secondary_role text check (secondary_role in ('BAT', 'BOWL', 'AR', 'WK')),
  category text not null check (category in ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper')),
  overall integer not null,
  batting integer not null,
  bowling integer not null,
  power integer not null,
  rotation integer not null,
  pace integer not null,
  spin integer not null,
  fielding integer not null,
  keeping integer not null,
  form integer not null,
  consistency integer not null,
  experience integer not null,
  base_price integer not null check (base_price >= 20),
  tier text not null,
  is_sample boolean not null default true,
  is_custom boolean not null default false,
  is_replacement boolean not null default false,
  portrait integer not null default 0,
  primary key (room_code, id)
);

create index if not exists players_role_idx on public.players (room_code, primary_role);
create index if not exists players_nationality_idx on public.players (room_code, nationality);

create table if not exists public.auction_player_pool (
  room_code text not null,
  player_id text not null,
  position integer not null check (position >= 0),
  primary key (room_code, player_id),
  foreign key (room_code, player_id) references public.players (room_code, id) on delete cascade
);

create table if not exists public.auction_state (
  room_code text primary key references public.auction_rooms (code) on delete cascade,
  phase text not null check (phase in ('idle', 'bidding', 'sold', 'unsold', 'needs_completion', 'complete')),
  round integer not null default 0,
  queue jsonb not null default '[]'::jsonb,
  current_index integer not null default 0,
  current_player_id text,
  current_bid integer not null default 0,
  current_bidder_id text,
  timer_ends_at bigint,
  timer_remaining_ms integer not null default 0,
  paused boolean not null default false,
  passed jsonb not null default '[]'::jsonb,
  nonce integer not null default 0,
  started_at bigint,
  ended_at bigint,
  needs_completion boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.bids (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  id text not null,
  player_id text not null,
  franchise_id text not null,
  amount integer not null check (amount > 0),
  at bigint not null,
  round integer not null,
  kind text not null check (kind in ('open', 'raise')),
  primary key (room_code, id),
  foreign key (room_code, franchise_id) references public.franchises (room_code, id) on delete cascade,
  foreign key (room_code, player_id) references public.players (room_code, id) on delete cascade
);

create index if not exists bids_room_player_idx on public.bids (room_code, player_id, at desc);

create table if not exists public.purchased_players (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  player_id text not null,
  franchise_id text not null,
  price integer not null check (price > 0),
  round integer not null default 1,
  via text not null check (via in ('auction', 'auto')),
  acquired_at bigint not null default 0,
  primary key (room_code, player_id),
  foreign key (room_code, franchise_id) references public.franchises (room_code, id) on delete cascade,
  foreign key (room_code, player_id) references public.players (room_code, id) on delete cascade
);

create table if not exists public.squads (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  franchise_id text not null,
  player_id text not null,
  price integer not null check (price > 0),
  via text not null check (via in ('auction', 'auto')),
  acquired_at bigint not null default 0,
  primary key (room_code, franchise_id, player_id),
  foreign key (room_code, franchise_id) references public.franchises (room_code, id) on delete cascade,
  foreign key (room_code, player_id) references public.players (room_code, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Tournament season, fixtures and ball-by-ball results
-- ---------------------------------------------------------------------------
create table if not exists public.tournament_seasons (
  room_code text primary key references public.auction_rooms (code) on delete cascade,
  pitch text not null check (pitch in ('flat', 'balanced', 'bowler')),
  seed_base text not null,
  started_at bigint not null,
  completed_at bigint,
  playoff_teams integer not null default 4 check (playoff_teams in (2, 4)),
  champion_id text,
  runner_up_id text,
  third_place_id text,
  updated_at timestamptz not null default now()
);

create table if not exists public.fixtures (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  id text not null,
  match_no integer not null,
  stage text not null check (stage in ('league', 'qualifier1', 'eliminator', 'qualifier2', 'final')),
  round_no integer not null default 0,
  label text not null default '',
  home_team_id text not null,
  away_team_id text not null,
  seed bigint not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'completed')),
  winner_team_id text,
  loser_team_id text,
  result jsonb,
  primary key (room_code, id),
  foreign key (room_code, home_team_id) references public.franchises (room_code, id),
  foreign key (room_code, away_team_id) references public.franchises (room_code, id)
);

create index if not exists fixtures_room_stage_idx on public.fixtures (room_code, stage, round_no, match_no);

create table if not exists public.match_results (
  room_code text not null,
  fixture_id text not null,
  seed bigint not null,
  pitch text not null,
  overs integer not null,
  format text not null,
  toss_winner_id text not null,
  toss_decision text not null check (toss_decision in ('bat', 'bowl')),
  winner_team_id text,
  result_type text not null check (result_type in ('win', 'tie')),
  result_text text not null,
  margin_runs integer,
  margin_wickets integer,
  balls_remaining integer,
  player_of_match_id text not null,
  super_over_count integer not null default 0,
  primary key (room_code, fixture_id),
  foreign key (room_code, fixture_id) references public.fixtures (room_code, id) on delete cascade
);

create table if not exists public.innings (
  room_code text not null,
  fixture_id text not null,
  innings_number integer not null check (innings_number in (1, 2, 3, 4)),
  batting_team_id text not null,
  bowling_team_id text not null,
  runs integer not null,
  wickets integer not null,
  legal_balls integer not null,
  total_overs integer not null,
  all_out boolean not null default false,
  target integer,
  extras integer not null default 0,
  batting jsonb not null default '[]'::jsonb,
  bowling jsonb not null default '[]'::jsonb,
  fall_of_wickets jsonb not null default '[]'::jsonb,
  over_summaries jsonb not null default '[]'::jsonb,
  partnerships jsonb not null default '[]'::jsonb,
  primary key (room_code, fixture_id, innings_number),
  foreign key (room_code, fixture_id) references public.match_results (room_code, fixture_id) on delete cascade
);

create table if not exists public.ball_events (
  room_code text not null,
  fixture_id text not null,
  innings_number integer not null,
  event_index integer not null check (event_index >= 0),
  over integer not null,
  ball_in_over integer not null,
  legal_ball integer not null,
  batter_id text not null,
  non_striker_id text not null,
  bowler_id text not null,
  runs_bat integer not null,
  extras integer not null default 0,
  extra_type text check (extra_type in ('wide', 'noball', 'bye', 'legbye')),
  total_runs integer not null,
  is_wicket boolean not null default false,
  wicket_type text,
  dismissed_id text,
  fielder_id text,
  score_runs integer not null,
  score_wickets integer not null,
  legal_balls integer not null,
  label text not null,
  commentary text not null,
  primary key (room_code, fixture_id, innings_number, event_index),
  foreign key (room_code, fixture_id, innings_number) references public.innings (room_code, fixture_id, innings_number) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Aggregated statistics and awards
-- ---------------------------------------------------------------------------
create table if not exists public.player_statistics (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  player_id text not null,
  name text not null,
  team_id text not null,
  matches integer not null default 0,
  innings integer not null default 0,
  runs integer not null default 0,
  balls_faced integer not null default 0,
  highest_score integer not null default 0,
  highest_not_out boolean not null default false,
  not_outs integer not null default 0,
  fours integer not null default 0,
  sixes integer not null default 0,
  wickets integer not null default 0,
  balls_bowled integer not null default 0,
  runs_conceded integer not null default 0,
  best_wickets integer not null default 0,
  best_runs integer not null default 0,
  average numeric(8, 2) not null default 0,
  strike_rate numeric(8, 2) not null default 0,
  economy numeric(8, 2) not null default 0,
  bowling_average numeric(8, 2) not null default 0,
  primary key (room_code, player_id),
  foreign key (room_code, team_id) references public.franchises (room_code, id)
);

create table if not exists public.team_statistics (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  team_id text not null,
  name text not null,
  short_name text not null,
  color text not null,
  played integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  ties integer not null default 0,
  points integer not null default 0,
  nrr numeric(8, 3) not null default 0,
  highest_total integer not null default 0,
  lowest_total integer not null default 0,
  biggest_win text not null default '—',
  biggest_win_margin integer not null default 0,
  position integer not null default 0,
  primary key (room_code, team_id),
  foreign key (room_code, team_id) references public.franchises (room_code, id)
);

create table if not exists public.tournament_awards (
  room_code text not null references public.auction_rooms (code) on delete cascade,
  award_key text not null check (award_key in (
    'playerOfTournament', 'highestRuns', 'highestWickets',
    'bestStrikeRate', 'bestEconomy', 'mostSixes'
  )),
  player_id text,
  name text,
  team_id text,
  team_name text,
  value text,
  primary key (room_code, award_key)
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
-- Security-definer membership check avoids recursive RLS between
-- auction_rooms and room_participants.
create or replace function public.is_room_participant(target_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.room_participants p
    where p.room_code = target_code
      and p.user_id = auth.uid()
  );
$$;

revoke all on function public.is_room_participant(text) from public;
grant execute on function public.is_room_participant(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.auction_rooms enable row level security;
alter table public.room_participants enable row level security;
alter table public.game_settings enable row level security;
alter table public.franchises enable row level security;
alter table public.players enable row level security;
alter table public.auction_player_pool enable row level security;
alter table public.auction_state enable row level security;
alter table public.bids enable row level security;
alter table public.purchased_players enable row level security;
alter table public.squads enable row level security;
alter table public.tournament_seasons enable row level security;
alter table public.fixtures enable row level security;
alter table public.match_results enable row level security;
alter table public.innings enable row level security;
alter table public.ball_events enable row level security;
alter table public.player_statistics enable row level security;
alter table public.team_statistics enable row level security;
alter table public.tournament_awards enable row level security;

-- Profiles: a user reads and edits only their own profile.
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Private rooms: only joined participants can read anything. There are
-- deliberately no INSERT/UPDATE/DELETE policies: every game mutation goes
-- through the `game` Edge Function using the service role, which validates
-- participants, host-only actions, bids, budgets and squads authoritatively.
create policy auction_rooms_select_participant on public.auction_rooms
  for select to authenticated using (public.is_room_participant(code));

create policy room_participants_select_participant on public.room_participants
  for select to authenticated using (public.is_room_participant(room_code));

create policy game_settings_select_participant on public.game_settings
  for select to authenticated using (public.is_room_participant(room_code));

create policy franchises_select_participant on public.franchises
  for select to authenticated using (public.is_room_participant(room_code));

create policy players_select_participant on public.players
  for select to authenticated using (public.is_room_participant(room_code));

create policy auction_player_pool_select_participant on public.auction_player_pool
  for select to authenticated using (public.is_room_participant(room_code));

create policy auction_state_select_participant on public.auction_state
  for select to authenticated using (public.is_room_participant(room_code));

create policy bids_select_participant on public.bids
  for select to authenticated using (public.is_room_participant(room_code));

create policy purchased_players_select_participant on public.purchased_players
  for select to authenticated using (public.is_room_participant(room_code));

create policy squads_select_participant on public.squads
  for select to authenticated using (public.is_room_participant(room_code));

create policy tournament_seasons_select_participant on public.tournament_seasons
  for select to authenticated using (public.is_room_participant(room_code));

create policy fixtures_select_participant on public.fixtures
  for select to authenticated using (public.is_room_participant(room_code));

create policy match_results_select_participant on public.match_results
  for select to authenticated using (public.is_room_participant(room_code));

create policy innings_select_participant on public.innings
  for select to authenticated using (public.is_room_participant(room_code));

create policy ball_events_select_participant on public.ball_events
  for select to authenticated using (public.is_room_participant(room_code));

create policy player_statistics_select_participant on public.player_statistics
  for select to authenticated using (public.is_room_participant(room_code));

create policy team_statistics_select_participant on public.team_statistics
  for select to authenticated using (public.is_room_participant(room_code));

create policy tournament_awards_select_participant on public.tournament_awards
  for select to authenticated using (public.is_room_participant(room_code));

-- Table-level read grants for signed-in users; RLS decides which rows.
grant select on all tables in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- Atomic, version-checked state commit (called only by the Edge Function)
-- ---------------------------------------------------------------------------
-- Locks the room row, rejects stale writes with VERSION_CONFLICT, and bumps
-- the version that drives Realtime updates and optimistic concurrency.
create or replace function public.apply_game_state(
  p_code text,
  p_expected_version integer,
  p_state jsonb
)
returns public.auction_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  room public.auction_rooms;
begin
  select * into room
  from public.auction_rooms
  where code = p_code
  for update;

  if not found then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;

  if room.version <> p_expected_version then
    raise exception 'VERSION_CONFLICT' using errcode = '40001';
  end if;

  update public.auction_rooms
  set
    state = p_state,
    status = p_state ->> 'status',
    format = p_state -> 'settings' ->> 'format',
    auction_mode = p_state -> 'settings' ->> 'auctionMode',
    host_name = coalesce(p_state ->> 'hostName', host_name),
    version = room.version + 1,
    updated_at = now()
  where code = p_code
  returning * into room;

  return room;
end;
$$;

revoke all on function public.apply_game_state(text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.apply_game_state(text, integer, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
alter table public.auction_rooms replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'auction_rooms'
     ) then
    alter publication supabase_realtime add table public.auction_rooms;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: ensure the service role (Edge Function writer) and clients have
-- table access on fresh databases, so writes are not blocked by missing grants.
-- ---------------------------------------------------------------------------
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select on all tables in schema public to anon, authenticated;
grant usage on all sequences in schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant select on tables to anon, authenticated;
alter default privileges in schema public grant usage on sequences to anon, authenticated;
