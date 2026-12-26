# 🏏 Cricket Auction Arena

A complete multiplayer IPL-style cricket auction and tournament simulator. Friends create private rooms, build franchises, bid for players in real time, then simulate a seeded ball-by-ball T20-style tournament with playoffs, a trophy presentation and full statistics.

- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS + Framer Motion + Zustand + Recharts + Lucide React
- **Rules engine (shared):** TypeScript, one authoritative implementation for both backends (`shared/`)
- **Default backend in this preview:** bundled Node server (`server/index.ts`) with file persistence, SSE live updates and a server-owned timer loop. No configuration needed.
- **Supabase backend:** PostgreSQL schema + RLS + atomic RPC + Edge Function (`supabase/`) using the same shared rules engine, with anonymous Auth and Realtime. Requires a Supabase project of your own (see below).

> **Player data notice:** Player names are real cricketers. Ratings, form and styles of play are gameplay values for this arena, not official career statistics. Every room generates its roster from this editable set, and hosts can edit ratings, change base prices, exclude players or add custom players.

---

## 1. Quick start (local mode)

Requirements: Node.js 18+ (20 recommended) and npm.

```bash
npm install
npm run dev
```

- App: <http://localhost:3000>
- Game API (authoritative): <http://localhost:8787>
- Vite proxies `/api` to the Node server.

If the Supabase environment variables are empty (the default), the app automatically uses the bundled local multiplayer backend. Open a **second browser tab** to act as a second participant: each tab keeps its own identity in `sessionStorage`, so you can test a full multiplayer flow on one computer.

### Other commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on port 3000 + authoritative Node API on 8787 |
| `npm run build` | Typechecks and builds the static site into `dist/` |
| `npm start` | Runs the production Node server (API + built site) on `PORT` (default 3000) |
| `npm test` | Runs the Vitest suite (32 tests: budget, bids, squads, auction flow, fixtures, standings, NRR, simulation) |
| `npm run typecheck` | TypeScript project build check |

### Production build with the bundled server

```bash
npm run build
NODE_ENV=production PORT=3000 npm start
```

This serves both the static app and `/api/*` from one process. Data is stored in `data/db.json` (set `DATA_DIR` to change the folder). This is a single-process server intended for a persistent Node host; it is not suitable for serverless platforms.

---

## 2. How to play

1. **Create a room** (`/create`): enter your name, franchise name, three-letter code, colour, squad format (5 vs 5 or 11 vs 11), auction mode (Open or Accelerated), timer, purse and increments. You get a 6-character room code and share link.
2. **Friends join** (`/join`): enter the room code, their name and their own franchise. Maximum 8 franchises.
3. **Lobby** (`/lobby/:code`): live list of franchises, host badge, ready states and settings summary. Only the host can edit settings, manage the player pool, remove participants or start. The host can edit squad composition, including the flexible slot, and the pool manager supports search, role/nationality/tier filters, include/exclude, randomize, add custom players and edit ratings and base prices.
4. **Auction** (`/auction/:code`): broadcast layout with the player card and attributes in the centre, franchises with purses on the left, live bid history, sold and unsold lists on the right, and bid/pass controls plus purse at the bottom. A host desk can pause/resume, close bidding (two-step confirm) and advance. Round 1 unsold players return in Round 2 when a franchise can still fit and afford them. Auto-complete fills any remaining gaps from unsold players first, then generated replacement players at base price, always respecting roles and budget.
5. **Results** (`/results/:code`): auction summary, spend, ratings, charts, head-to-head comparison and a squad inspector for every franchise. The host chooses the pitch (Flat, Balanced or Bowler-friendly) and playoff format, then starts the season.
6. **Tournament** (`/tournament/:code`): double round-robin (home and away reversed in the second half), points table with NRR, fixtures browser, host controls to simulate a round, all league matches, a single final or the remaining playoffs, and a new season. Playoffs are IPL-style for four teams: Qualifier 1, Eliminator, Qualifier 2, Final. With two teams the top two play a direct final.
7. **Match Centre** (`/match/:code/:fixtureId`): stored ball-by-ball replay with Slow (ball-by-ball), Normal (over-by-over) and Fast speeds, pause, scrub, skip-to-result, live scoreboard, batters/bowler cards, partnership and required run rate, over progression chart, commentary, scorecard and the final result overlay. Playback only replays stored events, so the result is the same at every speed.
8. **Statistics** (`/stats/:code`): overview, full sortable player table, Orange/Purple cap leaders, best strike rate/economy/sixes, team statistics and charts.

### Money and rules

- All money is integer **Lakh** internally (₹1 Cr = 100 Lakh). Display is always in **₹ Crore / ₹ Lakh**, never millions, e.g. `₹0.20 Cr`, `₹2.75 Cr`, `₹100.00 Cr`.
- Minimum base price is ₹0.20 Cr. Default purse is ₹100.00 Cr.
- Bidding increments are configurable by band: below ₹1 Cr, ₹1–5 Cr, ₹5–10 Cr, above ₹10 Cr. Suggested defaults are ₹0.05 / ₹0.10 / ₹0.20 / ₹0.25 Cr. (The accelerated preset uses wider bands for faster play; the host can edit them in Lobby settings.)
- **Purse reserve rule:** a team's maximum bid = purse − ₹0.20 Cr × (open squad slots after this purchase). This guarantees enough money to complete the squad at base price.
- **Squad enforcement:** a team can never buy a player if its squad is full or the player's role would exceed the composition. Role counts include the flexible slot (flexible slots can be filled by any role).
- **5 vs 5:** 5 players, 5-over matches, 2 overs maximum per bowler. Default composition: 2 batters, 1 bowler, 1 all-rounder, 1 wicketkeeper.
- **11 vs 11:** 11 players, 20-over matches, 4 overs maximum per bowler. Default composition: 4 batters, 3 bowlers, 2 all-rounders, 1 wicketkeeper, 1 flexible.
- **Auction timing:** every valid bid resets the countdown. When it expires the highest bidder wins; with no bids the player is unsold. The server clock is authoritative; sold/unsold overlays are held briefly (2.8 s / 2.2 s) before the next player.
- **Tie handling:** league ties are 1 point each. Playoff ties are resolved by repeated one-over Super Overs (2 wickets, 3 batters). A tied final is settled the same way.
- **Seeded simulation:** every fixture has a stored seed. The ball-by-ball engine (`shared/simulation.ts`) uses player batting/bowling abilities, power, strike rotation, consistency, form, fielding, keeping, pitch multipliers, batting order, bowler allocation, partnerships, pressure and death-over effects. Stronger teams have an advantage, but upsets happen and the best squad on paper is not guaranteed to win.

---

## 3. Architecture

```
shared/                 Framework-agnostic authoritative game core (TypeScript)
  types.ts              Domain types; money in Lakh
  format.ts             ₹ formatting, overs formatting, IDs
  bidding.ts            Settings defaults, bid increments, validateBid, max bid, purchase
  catalog.ts            116 real cricketers (legends and modern stars) with styles of play, randomPool, replacement players
  simulation.ts         Seeded ball-by-ball match engine + scorecards
  tournament.ts         Fixtures, standings, NRR, playoffs, stats, awards
  commands.ts           applyCommand(): the single rules enforcement point + room creation/joining

server/index.ts         Bundled local multiplayer server (HTTP API, SSE, authoritative timer loop)
data/db.json            Local persistence (created at runtime, gitignored)

src/
  lib/                  Backend adapters: localBackend.ts, supabaseBackend.ts, backendFactory.ts
  store/                Zustand stores: app session, current room, toasts, sound
  hooks/                useRoom (fetch + live subscription), useNow (clock)
  components/           Broadcast UI: StadiumBackground, PlayerPortrait, TeamBadge, PoolManager,
                        SettingsEditor, TournamentSetup, PlayoffBracket, Confetti, Toaster, etc.
  pages/                Landing, Rules, CreateAuction, JoinAuction, Lobby, Auction, Results,
                        Tournament, MatchCentre, Stats
supabase/
  config.toml           Supabase project/function configuration
  migrations/20261226000100_cricket_auction_arena.sql   Full schema, RLS, RPC, Realtime
  functions/game/       Edge Function entry point + deno.json
tests/                  Vitest tests for core rules and simulation
```

### Backend abstraction

`src/lib/backend.ts` defines a small `GameBackend` interface. `backendFactory.ts` picks:

- **SupabaseBackend** when both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set at build time.
- **LocalBackend** otherwise.

Both expose the same operations: `initSession`, `createRoom`, `joinRoom`, `getState`, `sendCommand`, `leaveRoom`, `subscribe`. All game mutations are expressed as `Command` objects and passed to the shared `applyCommand`; the client never writes budgets, bids, squads or match results itself.

### Server-authoritative design

- **Local server:** Every `/api/rooms/:code/command` request loads the room, deep-clones state, runs `applyCommand`, and persists atomically (write temp file + rename). A 120 ms timer loop resolves bid expiry and SOLD/UNSOLD holds even when every browser is closed. SSE pushes version hints; clients refetch the full snapshot.
- **Supabase:** The `game` Edge Function verifies the user's Supabase Auth JWT, enforces room membership, resolves expired timers on the server clock, runs the same `applyCommand`, and commits via `apply_game_state(code, expected_version, state)`. That RPC locks the room row (`SELECT … FOR UPDATE`), rejects stale writes with `VERSION_CONFLICT` (clients/clients and Edge invocations retry with fresh state), and bumps `version`. Realtime Postgres Changes on `auction_rooms` (filtered by `code`) tells participants to refetch.
- **Concurrency:** Duplicate or stale bids are rejected by nonce, player ID and timer checks inside `applyCommand`; two franchises can never win the same player because only one serialized state transition can finalize a lot.
- **Reconnects:** The client subscribes to SSE/Realtime and also polls on an interval, so a missed event cannot leave a tab stale. A rejected command carries the fresh authoritative state for resync.

---

## 4. Supabase setup

> The bundled local backend is fully playable without Supabase. The Supabase path uses the same tested rules engine and SQL/Edge code, but it has **not been verified against a live Supabase project in this environment** (no project or keys were available). Follow the steps below on your own project.

### 4.1 Create the project and enable Anonymous Auth

1. Create a project at <https://supabase.com/dashboard>.
2. In **Authentication → Providers**, enable **Anonymous Sign-Ins**. The app signs each browser tab in anonymously (stored in `sessionStorage`) so friends can share one computer for testing and every participant has a real `auth.uid()`.
3. (Optional) In **Authentication → URL Configuration**, add your deployed site URL.

### 4.2 Apply the database migration

Using the Supabase CLI from the repository root:

```bash
supabase login
supabase link --project-ref <your-project-ref>
supabase db push
```

Or paste `supabase/migrations/20261226000100_cricket_auction_arena.sql` into the SQL Editor and run it once.

The migration creates: `profiles`, `auction_rooms`, `room_participants`, `game_settings`, `franchises`, `players`, `auction_player_pool`, `auction_state`, `bids`, `purchased_players`, `squads`, `tournament_seasons`, `fixtures`, `match_results`, `innings`, `ball_events`, `player_statistics`, `team_statistics`, `tournament_awards`; membership helper `is_room_participant`; atomic RPC `apply_game_state`; Row Level Security policies; and adds `auction_rooms` to the `supabase_realtime` publication.

**Security model**

- RLS is enabled on every table. Signed-in users can `SELECT` only rooms they have joined (`is_room_participant(code)`), and only their own profile row.
- There are no client `INSERT/UPDATE/DELETE` policies on game tables. Every write goes through the `game` Edge Function with the service role after `applyCommand` validation. A browser cannot change another team's purse, place an invalid bid, alter results or touch unrelated rooms.
- `apply_game_state` is executable only by `service_role`.
- Joining a room requires its 6-character code, which is checked by the Edge Function.

### 4.3 Deploy the Edge Function

```bash
supabase functions deploy game
```

Run this from the repository root. `supabase/functions/game/index.ts` imports the shared engine from `../../../shared/`, so deploy with the CLI (the dashboard editor cannot bundle files outside the function folder). `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase.

Optional: to resolve expired auction countdowns even with zero clients connected, schedule a Supabase Cron job that invokes the function via HTTP. In practice, any connected client calls `resolve_timer` when the countdown reaches zero, and every `get_state`/`command` request resolves due timers server-side before it runs.

### 4.4 Environment variables

Copy `.env.example` to `.env` and fill in:

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon public key>
```

| Variable | Used by | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Browser build | Project URL. Leave empty to use local mode. |
| `VITE_SUPABASE_ANON_KEY` | Browser build | Public anon key. Never put the service role key here. |
| `VITE_PUBLIC_URL` | Browser build | Optional. Public base URL for invite links. Defaults to the Vercel production domain (`VERCEL_PROJECT_PRODUCTION_URL`) on Vercel, otherwise the current origin. |
| `PORT` | Local server | API port; default 8787 in dev, 3000 in production. |
| `DATA_DIR` | Local server | Folder for `db.json`; default `./data`. |
| `SUPABASE_URL` | Edge Function | Injected automatically by Supabase. |
| `SUPABASE_ANON_KEY` | Edge Function / local tooling | Injected automatically. |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Function | Injected automatically. Never expose it to the browser. |

Restart `npm run dev` (or rebuild for deployment) after changing `.env`.

### 4.5 How the client uses Supabase

- **Auth:** anonymous sign-in per tab, persisted in `sessionStorage`. No email or password needed for a game night.
- **Data + commands:** `supabaseBackend.ts` invokes the `game` function for session, room creation, joining, fetching state and sending commands.
- **Realtime:** subscribes to `postgres_changes` on `auction_rooms` filtered by `code`, then refetches the full state through the Edge Function. A 5-second polling fallback covers blocked WebSocket connections.
- **Read model:** normalized tables (`bids`, `squads`, `fixtures`, `match_results`, `innings`, `ball_events`, `player_statistics`, `team_statistics`, `tournament_awards`) are kept in sync by the Edge Function for SQL/analytics use. The canonical game state is `auction_rooms.state`.

---

## 5. Deployment

### Option A — static frontend + Supabase (recommended for the Supabase path)

1. Apply the migration and deploy the `game` function (section 4).
2. Build the frontend with the two `VITE_SUPABASE_*` variables set in your hosting provider:
   ```bash
   npm ci
   npm run build
   ```
3. Deploy `dist/` to Vercel, Netlify, Cloudflare Pages or any static host. Configure an SPA rewrite so every path serves `index.html`. The repository includes `vercel.json` with this rewrite. Netlify uses `/* /index.html 200`.
4. Add your site URL to Supabase Auth URL configuration and confirm Anonymous Sign-Ins are enabled.

**Vercel checklist for public invite links**

- Share the production domain (`https://<project>.vercel.app` or your custom domain), never a preview or deployment URL with a hash or `-git-` in it.
- In the Vercel project, open **Settings → Deployment Protection**. Preview and deployment URLs require a Vercel login by default. Set **Vercel Authentication** to **Standard Protection** (or **Disabled**) so the production domain stays public. **All Deployments** also locks production and forces friends to sign in to Vercel.
- Invite links use `VERCEL_PROJECT_PRODUCTION_URL` at build time, so the host's copied link always points to the public production domain.

### Option B — single Node process (bundled local server)

```bash
npm ci
npm run build
NODE_ENV=production PORT=3000 npm start
```

Serve behind a TLS reverse proxy (Caddy, Nginx, a Node host, etc.). State lives in `data/db.json`; back up that file. Use one process (not a serverless/multi-instance setup) because the timer loop and persistence are in-process. Set `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` only when building if you want the Supabase backend instead.

---

## 6. Error handling and edge cases covered

- Host disconnect / participant disconnect: state lives on the server; clients reconnect via SSE/Realtime or polling; the host can pause or restart from the host desk.
- Simultaneous bids: rejected by nonce/timer with the fresh state returned; no duplicate winner possible.
- Countdown expiry: server resolves it even without a leading bidder.
- Insufficient budget, squad full, wrong role, already highest bidder, passed: disabled bid button with a clear reason; server rejects the same cases independently.
- Duplicate franchise name, code or colour: rejected when joining.
- Missing pool roles / infeasible pool: lobby shows pool health and blocks the start until the pool covers every required role (unless auto-complete is on); auto-complete fills remaining slots from unsold players first, then generated replacements at base price.
- Unsold players return in Round 2 only if a franchise can still fit and afford them.
- Incomplete tournaments, ties, Super Overs, equal points and equal NRR: standings use points → NRR (3 decimals, all-out teams charged full overs quota) → wins → runs scored → name; Super Overs repeat until a winner exists.
- Auction restart, new season: host controls reset cleanly; old season data is replaced.
- Unknown rooms, non-participants and stale requests return useful error messages.

---

## 7. Tests

```bash
npm test
```

`tests/core.test.ts` and `tests/simulation.test.ts` cover auction budget maths, the purse reserve rule, bid validation and increments, squad role constraints, auction winner determination and round 2, auto-completion, fixture generation, points table and NRR, seeded simulation consistency, pitch effects, scorecard validity and Super Over handling.

The local multiplayer flow was also exercised end to end in a browser with two participants: create room, edit settings, shrink pool, join, ready up, start auction, live bidding with increments and budget deduction, role/squad enforcement, unsold → Round 2, auto-completion, results, pitch selection, league simulation, final, awards, match replay controls and statistics.

The Supabase SQL and Edge Function are provided as a complete reference implementation of the same rules but could not be integration-tested here without a live project.

---

## 8. Design and accessibility

- Dark navy/ink background, stadium green and gold accents, broadcast typography, glass panels used selectively, animated stadium lights and SVG player portraits (original art, no external image dependencies).
- Framer Motion page fades, bid flashes, SOLD/UNSOLD overlays, confetti, trophy celebrations and bracket transitions.
- Reduced-motion support through `MotionConfig reducedMotion="user"` and CSS `prefers-reduced-motion` rules; sound effects have a persistent mute control in the header.
- Responsive layouts for desktop and mobile (stacked franchise panels and compact host controls on small screens, horizontal scroll tables).
