import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Banknote,
  BookOpen,
  CircleDot,
  Gavel,
  Layers,
  Scale,
  ShieldCheck,
  Sparkles,
  Timer,
  Trophy,
  Users,
} from 'lucide-react';
import { AppHeader, PageContainer } from '../components/AppHeader';
import { SoundToggle } from '../components/SoundToggle';
import { PITCH_META, money } from '../../shared/format';
import { ROLE_CATEGORY } from '../../shared/types';
import { DEFAULT_INCREMENTS } from '../../shared/bidding';
import { SAMPLE_NOTE } from '../../shared/catalog';

const SECTIONS = [
  {
    id: 'basics',
    icon: <BookOpen size={18} />,
    title: 'The basics',
    body: [
      'One host creates a private room and shares the 6-character room code (or invite link). Every participant owns exactly one franchise.',
      'The lobby is synchronized live. Only the host can edit settings, remove participants, manage the player pool, or start the auction. Every franchise must press Ready before the auction can begin.',
      'The host can pause, resume, restart or advance the auction. If the host disconnects, the room and timer keep running on the server and the host can rejoin from the same tab or browser session.',
    ],
  },
  {
    id: 'squads',
    icon: <Layers size={18} />,
    title: 'Squad formats & role rules',
    body: [
      '5v5: each franchise buys exactly 5 players. Suggested composition: 2 batters, 1 bowler, 1 all-rounder, 1 wicketkeeper. Matches are 5 overs per side.',
      '11v11: each franchise buys exactly 11 players. Suggested composition: 4 batters, 3 bowlers, 2 all-rounders, 1 wicketkeeper and 1 flexible slot. Matches are 20 overs per side.',
      'The host can edit every role count and the number of flexible slots. The composition must always add up to the exact squad size. A flexible slot accepts any role once the fixed role needs are filled.',
      'A franchise cannot bid on a player who does not fit its remaining role slots or open squad places. It also cannot bid more than its remaining purse minus a ₹0.20 Cr reserve for every other open slot. This reserve guarantees a squad can always be completed.',
    ],
  },
  {
    id: 'auction',
    icon: <Gavel size={18} />,
    title: 'Open & Accelerated auctions',
    body: [
      'Open auction: players are presented one at a time with a traditional countdown. Every valid bid resets the timer. When the timer expires, the highest bidder wins; if nobody bid, the player is unsold.',
      'Accelerated auction: fewer seconds on the clock, faster player introductions and larger default increments. The host can set a 3–20 second timer and custom increments.',
      'Standard increments: below ₹1 Cr add ₹0.05 Cr; from ₹1 Cr to under ₹5 Cr add ₹0.10 Cr; from ₹5 Cr to under ₹10 Cr add ₹0.20 Cr; from ₹10 Cr upward add ₹0.25 Cr. All four bands are editable.',
      'You cannot bid against yourself while you hold the highest bid. A Pass is final for that player and that round — you cannot bid again until the next player. The leading bidder cannot pass.',
    ],
  },
  {
    id: 'unsold',
    icon: <CircleDot size={18} />,
    title: 'Unsold players & squad completion',
    body: [
      'If nobody bids, the player is UNSOLD and returns in a second round at the end of the main round. Round-two prices start again from the player’s base price.',
      'If squads are still incomplete after the re-auction, the host can complete them. With Auto-complete enabled, the server does this automatically at the end of the auction.',
      'Auto-completion first allocates eligible unsold pool players at their base price. If no eligible player is available or affordable, the server creates a replacement player for the required role at the minimum base price of ₹0.20 Cr. Budget and role rules are always respected. The host can also disable auto-complete and trigger completion manually.',
    ],
  },
  {
    id: 'season',
    icon: <Trophy size={18} />,
    title: 'Season, points & playoffs',
    body: [
      'After the auction, the host picks the pitch and generates a double round-robin league: every franchise plays every other franchise twice. The second half reverses the home/away order of the first half.',
      'Points: win = 2, loss = 0, tie or no result = 1 each. Teams are ranked by points, then Net Run Rate, then wins, then runs scored, then name.',
      'Net Run Rate = (runs scored ÷ overs faced) − (runs conceded ÷ overs bowled). If a team is all out, it is treated as having faced its full overs quota.',
      'With four or more qualifiers, the playoffs are: Qualifier 1 (1st vs 2nd), Eliminator (3rd vs 4th), Qualifier 2 (loser of Qualifier 1 vs winner of Eliminator), and the Final (winner of Qualifier 1 vs winner of Qualifier 2). With fewer teams, the host can choose a direct Final between the top two. Tied playoff matches go to a Super Over.',
      'Tie-breakers after NRR: more wins, then more runs scored, then team name. Every team plays the same number of league matches, including when the number of franchises is odd.',
    ],
  },
  {
    id: 'engine',
    icon: <Sparkles size={18} />,
    title: 'How each match is simulated',
    body: [
      'Every delivery is simulated ball by ball. The outcome depends on the batter’s batting, power, strike rotation, consistency and form; the bowler’s bowling, pace or spin, consistency and form; team support; match phase; pressure; wickets in hand; and the pitch.',
      'Batting order: the two best specialist batters open, followed by wicketkeeper, all-rounders, bowlers and any remaining batters. Bowling quotas respect the format: 2 overs maximum per bowler in 5v5, 4 overs maximum in 11v11. Part-timers are used if a squad lacks specialist bowlers.',
      'A stronger team has an advantage, especially over many matches, but never a guarantee. Upsets, batting collapses, death-over swings and last-pair resistance are all possible. A lower-rated team can beat a stronger one.',
      'Each match uses a seeded random generator based on the room, fixture and match number. The same seed and squads always reproduce the same scorecard. Playback speed (Slow, Normal, Fast) only changes how the stored result is revealed — never the result itself.',
    ],
  },
  {
    id: 'data',
    icon: <ShieldCheck size={18} />,
    title: 'Ratings, fairness & data',
    body: [
      SAMPLE_NOTE,
      'Sample ratings are deterministic, editable scouting values — not real career statistics. The host can edit any rating or base price, exclude players from the pool, add custom players, or randomize the pool.',
      'All money is stored as whole Lakh (₹1 Crore = 100 Lakh) to avoid rounding errors. Prices are always displayed in Crore, never millions.',
      'Auction sales, budgets, squads, player-of-the-match awards, points and Net Run Rate are computed and validated on the server. The browser never decides a winner.',
      'A squad rating in the results dashboard is a transparent projection for comparison only. It does not guarantee tournament performance.',
    ],
  },
];

export default function Rules() {
  return (
    <div className="min-h-screen">
      <div className="lg:hidden">
        <AppHeader backTo="/" backLabel="Home" showRoom={false} />
      </div>
      <div className="relative overflow-hidden border-b border-white/[0.06]">
        <div className="pointer-events-none absolute inset-0 bg-pitch-grad" />
        <div className="relative mx-auto flex max-w-5xl flex-col px-4 py-10 sm:px-6 lg:py-16">
          <div className="mb-8 flex items-center justify-between">
            <Link to="/" className="btn btn-ghost btn-sm">
              <ArrowLeft size={15} /> Back to arena
            </Link>
            <SoundToggle />
          </div>
          <span className="eyebrow">The rulebook</span>
          <h1 className="display mt-3 text-6xl text-white sm:text-7xl">
            HOW THE <span className="text-gold-grad">ARENA</span> WORKS
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-400">
            Everything you need to run an auction night and a full season — from purse rules and role limits to Net Run Rate and Super Overs.
          </p>
          <div className="mt-7 flex flex-wrap gap-2">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="chip chip-slate transition hover:border-pitch-400/40 hover:text-pitch-300">
                {s.title}
              </a>
            ))}
          </div>
        </div>
      </div>

      <PageContainer className="max-w-5xl pt-8">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="panel p-5">
            <div className="flex items-center gap-2 text-pitch-300">
              <Banknote size={18} />
              <h2 className="font-bold text-white">Currency cheat sheet</h2>
            </div>
            <div className="mt-4 space-y-2 text-sm">
              {[
                ['₹1 Lakh', '0.01 Cr'],
                ['₹10 Lakh', '0.10 Cr'],
                ['₹1 Crore', '100 Lakh'],
                ['₹0.20 Cr', 'Minimum base / slot reserve'],
                ['₹100.00 Cr', 'Default starting purse'],
              ].map(([a, b]) => (
                <div key={a} className="flex items-center justify-between gap-3 border-b border-white/[0.05] pb-2 last:border-0">
                  <span className="text-slate-300">{a}</span>
                  <span className="mono text-xs text-slate-400">{b}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="panel p-5">
            <div className="flex items-center gap-2 text-gold-300">
              <Timer size={18} />
              <h2 className="font-bold text-white">Standard bid ladder</h2>
            </div>
            <div className="mt-4 space-y-2 text-sm">
              {[
                ['Below ₹1 Cr', DEFAULT_INCREMENTS.below1],
                ['₹1 Cr – under ₹5 Cr', DEFAULT_INCREMENTS.from1to5],
                ['₹5 Cr – under ₹10 Cr', DEFAULT_INCREMENTS.from5to10],
                ['₹10 Cr and above', DEFAULT_INCREMENTS.above10],
              ].map(([band, inc]) => (
                <div key={band as string} className="flex items-center justify-between gap-3 border-b border-white/[0.05] pb-2 last:border-0">
                  <span className="text-slate-300">{band}</span>
                  <span className="mono text-xs font-bold text-gold-300">+{money(inc as number)}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Increment is chosen from the current highest bid. All bands can be changed by the host.</p>
          </div>
          <div className="panel p-5">
            <div className="flex items-center gap-2 text-sky-300">
              <Scale size={18} />
              <h2 className="font-bold text-white">Role limits at a glance</h2>
            </div>
            <div className="mt-4 space-y-2 text-sm">
              {Object.entries(ROLE_CATEGORY).map(([role, label]) => (
                <div key={role} className="flex items-center justify-between gap-3 border-b border-white/[0.05] pb-2 last:border-0">
                  <span className="text-slate-300">{label}</span>
                  <span className="mono text-xs text-slate-400">{role === 'BAT' ? 'Top order' : role === 'BOWL' ? 'Attack' : role === 'AR' ? 'Both ways' : 'Gloves'}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Hosts choose the exact counts for their room. Flexible slots cover any role that is still needed.</p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {(Object.keys(PITCH_META) as (keyof typeof PITCH_META)[]).map((pitch) => {
            const meta = PITCH_META[pitch];
            return (
              <div key={pitch} className="panel-soft p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-white">{meta.label}</h3>
                  <span className="h-3 w-3 rounded-full" style={{ background: meta.accent, boxShadow: `0 0 14px ${meta.accent}88` }} />
                </div>
                <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: meta.accent }}>
                  {meta.short}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{meta.blurb}</p>
                <p className="mt-3 text-[11px] text-slate-500">
                  {pitch === 'flat' ? 'Typical 11v11 totals: 180–240+; big scores can reach 250+.' : pitch === 'balanced' ? 'Typical 11v11 totals: 140–195.' : 'Typical 11v11 totals: 105–155; very low all-outs are rare but possible.'}
                </p>
              </div>
            );
          })}
        </div>

        <div className="mt-8 space-y-4">
          {SECTIONS.map((section, idx) => (
            <motion.section
              key={section.id}
              id={section.id}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.4 }}
              className="panel scroll-mt-24 p-5 sm:p-7"
            >
              <div className="flex items-start gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-pitch-400/25 bg-pitch-400/10 text-pitch-300">{section.icon}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-3">
                    <span className="display text-3xl text-white/[0.16]">{String(idx + 1).padStart(2, '0')}</span>
                    <h2 className="text-xl font-bold text-white sm:text-2xl">{section.title}</h2>
                  </div>
                  <div className="mt-3 space-y-3">
                    {section.body.map((p) => (
                      <p key={p} className="text-sm leading-relaxed text-slate-300">
                        {p}
                      </p>
                    ))}
                  </div>
                </div>
              </div>
            </motion.section>
          ))}
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-4 rounded-3xl border border-pitch-400/20 bg-gradient-to-r from-pitch-500/10 via-ink-900/50 to-gold-400/[0.06] p-6 sm:flex-row">
          <div>
            <p className="display text-3xl text-white">RULES READ. FRIENDS READY?</p>
            <p className="mt-1 text-sm text-slate-400">Create a room and send the code. The auction floor is waiting.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/create" className="btn btn-gold">
              <Gavel size={16} /> Create Auction
            </Link>
            <Link to="/join" className="btn btn-outline">
              <Users size={16} /> Join Auction
            </Link>
          </div>
        </div>

        <div className="mt-10 hidden justify-center lg:flex">
          <Link to="/" className="btn btn-ghost btn-sm">
            <ArrowLeft size={14} /> Back to landing page
          </Link>
        </div>
      </PageContainer>
    </div>
  );
}
