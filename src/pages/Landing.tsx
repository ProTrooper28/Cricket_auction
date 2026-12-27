import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleDot,
  Gavel,
  Globe2,
  Layers,
  Play,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { StadiumBackground } from '../components/StadiumBackground';
import { Logo, ArenaMark } from '../components/Logo';
import { SoundToggle } from '../components/SoundToggle';
import { PlayerPortrait } from '../components/PlayerPortrait';
import { TeamBadge } from '../components/TeamBadge';
import { Confetti } from '../components/Confetti';
import { useAppStore } from '../store/appStore';
import { getResumeRoom } from '../lib/resume';
import { SAMPLE_PLAYERS, SAMPLE_NOTE } from '../../shared/catalog';
import { money } from '../../shared/format';
import { incrementFor, DEFAULT_INCREMENTS } from '../../shared/bidding';
import type { Player } from '../../shared/types';

const fadeUp = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-80px' },
  transition: { duration: 0.55, ease: [0.22, 0.8, 0.3, 1] as const },
};

const DEMO_TEAMS = [
  { name: 'Coastal Kings', shortName: 'COK', color: 'cyan' as const },
  { name: 'Capital Titans', shortName: 'CAP', color: 'gold' as const },
  { name: 'Desert Rangers', shortName: 'DES', color: 'orange' as const },
  { name: 'Highland United', shortName: 'HIG', color: 'purple' as const },
];

function pickDemoPlayer(): Player {
  return [...SAMPLE_PLAYERS].sort((a, b) => b.overall - a.overall)[0];
}

function HeroAuctionPreview() {
  const demo = useMemo(() => pickDemoPlayer(), []);
  const [bid, setBid] = useState(820);
  const [bidder, setBidder] = useState(1);
  const [tick, setTick] = useState(0);
  const [sold, setSold] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((t) => t + 1);
    }, 2300);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (tick === 0) return;
    if (tick % 14 === 0) {
      setSold(true);
      return;
    }
    if (tick % 14 === 1) {
      setSold(false);
      setBid(820);
      setBidder(1);
      return;
    }
    setSold(false);
    setBid((b) => b + incrementFor(b, DEFAULT_INCREMENT_DEMO));
    setBidder((b) => (b + 1) % DEMO_TEAMS.length);
  }, [tick]);

  const leader = DEMO_TEAMS[bidder];

  return (
    <motion.div
      initial={{ opacity: 0, y: 40, rotate: 1.5 }}
      animate={{ opacity: 1, y: 0, rotate: 1.5 }}
      transition={{ delay: 0.35, duration: 0.8, ease: [0.22, 0.8, 0.3, 1] }}
      className="relative mx-auto w-full max-w-[430px]"
    >
      <div className="absolute -inset-8 rounded-full bg-pitch-400/10 blur-3xl" />
      <div className="panel relative overflow-hidden border-white/15 bg-ink-900/80 shadow-[0_40px_90px_-30px_rgba(0,0,0,.95)]">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <span className="chip chip-red">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" /> Live preview
          </span>
          <span className="font-mono text-[10px] font-bold tracking-[0.2em] text-slate-400">ROUND 1 · MARQUEE</span>
        </div>
        <div className="relative grid grid-cols-[140px_1fr] gap-3 p-4 sm:grid-cols-[165px_1fr]">
          <div className="relative h-[180px] overflow-hidden rounded-xl border border-white/10 sm:h-[212px]">
            <PlayerPortrait player={demo} teamColor="green" className="h-full w-full" />
            <div className="absolute left-2 top-2 rounded-lg bg-ink-950/80 px-2 py-1 font-mono text-[11px] font-bold text-gold-300 backdrop-blur">
              {demo.overall} OVR
            </div>
            <div className="absolute bottom-2 left-2 right-2 rounded-lg bg-ink-950/75 px-2 py-1 text-center text-[9px] font-bold uppercase tracking-[0.15em] text-pitch-300 backdrop-blur">
              {demo.primaryRole === 'BAT' ? 'Batter' : demo.primaryRole === 'BOWL' ? 'Bowler' : demo.primaryRole === 'AR' ? 'All-rounder' : 'Wicketkeeper'} · {demo.country}
            </div>
          </div>
          <div className="flex min-w-0 flex-col">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-pitch-400">On the block</p>
            <h3 className="mt-1 text-xl font-extrabold leading-tight text-white sm:text-2xl">{demo.name}</h3>
            <p className="mt-1 text-[11px] text-slate-400">Base price {money(demo.basePrice)}</p>
            <div className="mt-3 grid grid-cols-2 gap-1.5 text-[10px]">
              {[
                ['Batting', demo.batting],
                ['Power', demo.power],
                ['Bowling', demo.bowling],
                ['Fielding', demo.fielding],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-white/[0.07] bg-white/[0.035] px-2 py-1.5">
                  <div className="flex justify-between text-slate-400">
                    <span>{label}</span>
                    <span className="mono font-bold text-slate-100">{value}</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-gradient-to-r from-pitch-400 to-emerald-500" style={{ width: `${value}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-auto pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">{sold ? 'Final price' : 'Current bid'}</span>
                <span className="font-mono text-[10px] text-slate-500">{String(tick).padStart(2, '0')}</span>
              </div>
              <AnimatePresence mode="popLayout">
                <motion.div
                  key={bid}
                  initial={{ opacity: 0, y: 10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, position: 'absolute' }}
                  className="mono text-3xl font-bold leading-none text-gold-300 sm:text-4xl"
                >
                  {money(bid)}
                </motion.div>
              </AnimatePresence>
              <div className="mt-2 flex items-center gap-2">
                <TeamBadge shortName={leader.shortName} color={leader.color} size={24} />
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-white">{leader.name}</p>
                  <p className="text-[10px] text-slate-400">{sold ? 'Winning bid' : 'Highest bidder'}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <AnimatePresence>
          {sold && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-ink-950/82 backdrop-blur-[3px]"
            >
              <Confetti count={38} origin="center" duration={2.2} />
              <div className="sold-stamp display text-7xl text-gold-grad drop-shadow-[0_0_30px_rgba(255,201,74,.45)] sm:text-8xl">SOLD!</div>
              <p className="mt-1 text-sm font-semibold text-white">
                {leader.name} <span className="text-gold-300">· {money(bid)}</span>
              </p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.25em] text-pitch-300">Preview · gameplay ratings</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="absolute -bottom-5 -left-4 hidden rotate-[-5deg] rounded-2xl border border-white/10 bg-ink-900/95 px-4 py-2.5 shadow-xl backdrop-blur sm:block">
        <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Every bid. Every ball.</p>
        <p className="text-sm font-bold text-white">One shared live room.</p>
      </div>
    </motion.div>
  );
}

const DEFAULT_INCREMENT_DEMO = { below1: 5, from1to5: 10, from5to10: 20, above10: 25 };

export default function Landing() {
  const navigate = useNavigate();
  const init = useAppStore((s) => s.init);
  const backendLabel = useAppStore((s) => s.backendLabel);
  const [resume] = useState(() => getResumeRoom());

  useEffect(() => {
    void init();
  }, [init]);

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="relative min-h-screen overflow-x-hidden">
      {/* ---------------------------------------------------------------- Hero */}
      <section className="relative isolate flex min-h-[100svh] flex-col overflow-hidden">
        <StadiumBackground className="absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-950 via-ink-950/82 to-ink-950/25" />
        <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-ink-950 to-transparent" />

        <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-5 sm:px-6 lg:px-8">
          <Logo />
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-300 lg:flex">
            <button onClick={() => scrollTo('how')} className="transition hover:text-pitch-300">
              How it works
            </button>
            <button onClick={() => scrollTo('features')} className="transition hover:text-pitch-300">
              Features
            </button>
            <Link to="/rules" className="transition hover:text-pitch-300">
              Game rules
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <span className="hidden xl:inline-flex">
              <span className="chip chip-slate" title="Active backend">
                <Globe2 size={11} /> {backendLabel}
              </span>
            </span>
            <SoundToggle />
            {resume ? (
              <Link to={`/lobby/${resume}`} className="btn btn-outline btn-sm hidden sm:inline-flex">
                Resume {resume}
              </Link>
            ) : null}
            <Link to="/join" className="btn btn-ghost btn-sm hidden sm:inline-flex">
              Join room
            </Link>
          </div>
        </header>

        <div className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-8 lg:px-8 lg:pb-28 lg:pt-6">
          <div>
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="flex flex-wrap items-center gap-2">
              <span className="chip chip-green">
                <Sparkles size={11} /> Multiplayer auction night
              </span>
              <span className="chip chip-gold">
                <Trophy size={11} /> IPL-style season
              </span>
              <span className="chip chip-slate hidden sm:inline-flex">
                <Zap size={11} /> Live multiplayer server
              </span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, duration: 0.65, ease: [0.22, 0.8, 0.3, 1] }}
              className="display mt-5 text-[clamp(4.2rem,11.5vw,9rem)] leading-[0.82]"
            >
              <span className="block text-white">CRICKET</span>
              <span className="block text-gold-grad drop-shadow-[0_0_40px_rgba(255,201,74,.22)]">AUCTION</span>
              <span className="block text-green-grad drop-shadow-[0_0_40px_rgba(92,242,60,.2)]">ARENA</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.55 }}
              className="mt-6 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg"
            >
              Create a private room with your friends. Outbid them for the players you want. Then watch your squad play a full season of
              ball-by-ball cricket — with every result decided on the pitch, not on paper.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.32, duration: 0.55 }}
              className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap"
            >
              <button onClick={() => navigate('/create')} className="btn btn-gold btn-lg group w-full sm:w-auto">
                <Gavel size={19} /> Create a New Auction
                <ArrowRight size={17} className="transition-transform group-hover:translate-x-0.5" />
              </button>
              <button onClick={() => navigate('/join')} className="btn btn-outline btn-lg w-full sm:w-auto">
                <Users size={18} /> Join an Existing Auction
              </button>
              <Link to="/demo" className="btn btn-ghost btn-lg w-full sm:w-auto">
                <PlayCircle size={18} /> Watch demo match
              </Link>
            </motion.div>

            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5, duration: 0.6 }} className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
              <Link to="/rules" className="inline-flex items-center gap-1.5 font-semibold text-slate-200 transition hover:text-pitch-300">
                <BookOpen size={14} /> View Game Rules
              </Link>
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-pitch-400" /> No sign-up needed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-pitch-400" /> Works on mobile & desktop
              </span>
            </motion.div>

            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6, duration: 0.6 }} className="mt-10 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['₹100 Cr', 'Default purse'],
                ['5v5 · 11v11', 'Squad formats'],
                ['3 pitches', 'Match conditions'],
                ['Up to 8', 'Franchises'],
              ].map(([big, small]) => (
                <div key={small} className="rounded-2xl border border-white/[0.07] bg-white/[0.035] px-3.5 py-3 backdrop-blur-sm">
                  <p className="display text-2xl text-white">{big}</p>
                  <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">{small}</p>
                </div>
              ))}
            </motion.div>
          </div>

          <div className="relative">
            <HeroAuctionPreview />
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-2 text-slate-500 lg:flex">
          <span className="text-[9px] font-bold uppercase tracking-[0.3em]">Scroll to explore</span>
          <span className="h-8 w-px bg-gradient-to-b from-pitch-400/70 to-transparent" />
        </div>
      </section>

      {/* ------------------------------------------------------------- Ticker */}
      <div className="relative overflow-hidden border-y border-white/[0.07] bg-ink-900/80 py-3.5">
        <div className="ticker-track">
          {[0, 1].map((copy) => (
            <div key={copy} className="flex items-center" aria-hidden={copy === 1}>
              {[
                'LIVE MULTIPLAYER BIDDING',
                '₹0.20 CR TO ₹50+ CR',
                'OPEN & ACCELERATED AUCTIONS',
                'SMART SQUAD RULES',
                'BALL-BY-BALL SIMULATION',
                'DOUBLE ROUND-ROBIN',
                'IPL-STYLE PLAYOFFS',
                'SUPER OVERS',
                'EVERY RESULT SEEDED & REPLAYABLE',
              ].map((text) => (
                <span key={text} className="flex items-center gap-8 px-6 text-[11px] font-bold uppercase tracking-[0.28em] text-slate-300">
                  {text}
                  <CircleDot size={13} className="text-pitch-400" />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* ------------------------------------------------------------- How it works */}
      <section id="how" className="relative mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <motion.div {...fadeUp} className="max-w-2xl">
          <p className="eyebrow">From group chat to final</p>
          <h2 className="display mt-3 text-5xl text-white sm:text-6xl">
            HOW THE NIGHT <span className="text-green-grad">UNFOLDS</span>
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-400">
            Four simple steps stand between your friend group and a full IPL-style season. One person hosts, everyone else joins with a room code.
          </p>
        </motion.div>

        <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            {
              n: '01',
              icon: <Gavel size={22} />,
              title: 'Open the room',
              text: 'Name your franchise, pick a colour and set the purse, squad format and auction speed. You get a private 6-character room code.',
            },
            {
              n: '02',
              icon: <Users size={22} />,
              title: 'Friends join',
              text: 'Each friend enters the code and creates one franchise. The lobby updates live: teams, owners and ready status all in sync.',
            },
            {
              n: '03',
              icon: <Wallet size={22} />,
              title: 'Auction night',
              text: 'Players come under the hammer one by one. Bid, raise or pass. The timer resets on every valid bid and the server decides every sale.',
            },
            {
              n: '04',
              icon: <Trophy size={22} />,
              title: 'Play the season',
              text: 'Pick the pitch, simulate a double round-robin, then watch the playoffs. Every match is stored ball-by-ball with a full scorecard.',
            },
          ].map((step, i) => (
            <motion.article
              key={step.n}
              {...fadeUp}
              transition={{ ...fadeUp.transition, delay: i * 0.08 }}
              className="panel group relative overflow-hidden p-6 transition-transform duration-300 hover:-translate-y-1"
            >
              <div className="absolute -right-3 -top-5 display text-[110px] leading-none text-white/[0.04] transition-colors group-hover:text-pitch-400/[0.08]">{step.n}</div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-pitch-400/25 bg-pitch-400/10 text-pitch-300">{step.icon}</div>
              <h3 className="mt-5 text-lg font-bold text-white">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{step.text}</p>
              <div className="mt-5 h-px w-full bg-gradient-to-r from-pitch-400/40 via-white/10 to-transparent" />
            </motion.article>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------- Features */}
      <section id="features" className="relative border-y border-white/[0.06] bg-gradient-to-b from-ink-950 via-[#071322] to-ink-950 py-20 lg:py-28">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-40" />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <motion.div {...fadeUp} className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="eyebrow">Built for bragging rights</p>
              <h2 className="display mt-3 text-5xl text-white sm:text-6xl">
                MORE THAN A <span className="text-gold-grad">PRICE TAG</span>
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-400">
                A real auction room, a squad builder that respects cricket roles, and a match engine that can turn a superstar XI into an upset headline.
              </p>
            </div>
            <Link to="/rules" className="btn btn-outline shrink-0">
              <BookOpen size={16} /> Read the full rulebook
            </Link>
          </motion.div>

          <div className="mt-10 grid gap-4 lg:grid-cols-12">
            <motion.article {...fadeUp} className="panel relative overflow-hidden p-6 sm:p-8 lg:col-span-7">
              <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold-400/70 to-transparent" />
              <span className="chip chip-gold">
                <ShieldCheck size={11} /> Server-authoritative
              </span>
              <h3 className="display mt-4 text-4xl text-white sm:text-5xl">ONE ROOM. ONE TRUTH.</h3>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
                Two friends can tap “bid” at the same instant. Only one request can win. Every bid is checked against the live nonce, the timer, squad
                roles and the remaining purse on the server — never in the browser.
              </p>
              <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
                {[
                  ['Atomic bids', 'A stale bid is rejected. The price on screen is always the price on the server.'],
                  ['Safe budgets', 'A ₹0.20 Cr reserve stays for every open slot, so no squad gets stranded.'],
                  ['Reconnect ready', 'Refresh your tab or lose Wi-Fi. The room waits for you and catches you up.'],
                ].map(([title, text]) => (
                  <div key={title} className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
                    <p className="text-sm font-bold text-white">{title}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{text}</p>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                {['Open auction', 'Accelerated auction', 'Auto-complete squads', 'Unsold re-auction', 'Pause & resume'].map((f) => (
                  <span key={f} className="chip chip-slate">
                    <Check size={11} className="text-pitch-400" /> {f}
                  </span>
                ))}
              </div>
            </motion.article>

            <motion.article {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.08 }} className="panel relative overflow-hidden p-6 sm:p-8 lg:col-span-5">
              <span className="chip chip-green">
                <Layers size={11} /> Smart squads
              </span>
              <h3 className="display mt-4 text-4xl text-white sm:text-5xl">NO INVALID XIs.</h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                Set role requirements for 5v5 or 11v11. The room blocks bids that do not fit. If the pool runs dry, unsold players or generated replacements
                complete every squad within budget — never silently, never invalid.
              </p>
              <div className="mt-6 space-y-2.5">
                {[
                  ['Batters', 4, 4, 'sky'],
                  ['Bowlers', 3, 3, 'rose'],
                  ['All-rounders', 2, 2, 'gold'],
                  ['Wicketkeeper', 1, 1, 'green'],
                  ['Flexible', 1, 0, 'slate'],
                ].map(([role, req, have, tone]) => (
                  <div key={role as string} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5">
                    <span className="w-24 text-xs font-semibold text-slate-300">{role}</span>
                    <div className="flex flex-1 gap-1.5">
                      {Array.from({ length: req as number }, (_, i) => (
                        <span
                          key={i}
                          className={`h-2 flex-1 rounded-full ${
                            tone === 'gold'
                              ? 'bg-gold-400'
                              : tone === 'green'
                                ? 'bg-pitch-400'
                                : tone === 'sky'
                                  ? 'bg-sky-400'
                                  : tone === 'rose'
                                    ? 'bg-rose-400'
                                    : i < (have as number)
                                      ? 'bg-slate-400'
                                      : 'bg-white/10'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="mono text-xs text-slate-400">
                      {have}/{req}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[11px] text-slate-500">Example: default 11v11 composition. Every role requirement is editable in the lobby.</p>
            </motion.article>

            <motion.article {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.12 }} className="panel relative overflow-hidden p-6 sm:p-8 lg:col-span-12">
              <div className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
                <div>
                  <span className="chip chip-blue">
                    <CircleDot size={11} /> Ball-by-ball engine
                  </span>
                  <h3 className="display mt-4 text-4xl text-white sm:text-5xl">
                    RATINGS SET THE ODDS. <span className="text-green-grad">CRICKET DECIDES.</span>
                  </h3>
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
                    Every delivery is simulated from batter and bowler ability, current form, match situation, pitch, strike rotation, power, tail
                    vulnerability and a seeded roll of the dice. A weaker XI can absolutely win. A flat pitch can turn a 200 into 250. A green top can
                    bowl a star side out for 49.
                  </p>
                  <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
                    {[
                      ['Flat pitch', 'Boundaries flow. Batting and power hitting decide the night.', 'from-gold-400/20 to-transparent border-gold-400/25 text-gold-300'],
                      ['Balanced pitch', 'A fair fight. Partnerships and execution matter most.', 'from-pitch-400/15 to-transparent border-pitch-400/25 text-pitch-300'],
                      ['Bowler-friendly', 'Seam, swing and spin. Low totals and collapses are live.', 'from-sky-400/15 to-transparent border-sky-400/25 text-sky-300'],
                    ].map(([title, text, cls]) => (
                      <div key={title} className={`rounded-2xl border bg-gradient-to-b p-4 ${cls}`}>
                        <p className="text-sm font-bold text-white">{title}</p>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{text}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ['Up to 20 overs', 'Full 11v11 T20-style innings, or fast 5-over 5v5 sprints.'],
                    ['Super Overs', 'Playoff ties are settled on the pitch, never by a coin toss.'],
                    ['Audit seeds', 'Each match stores its seed. Replay it and get the same scorecard.'],
                    ['Full scorecards', 'Batting, bowling, partnerships, over progression and commentary.'],
                  ].map(([title, text], i) => (
                    <div key={title} className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
                      <span className="display text-2xl text-pitch-300">0{i + 1}</span>
                      <p className="mt-1 text-sm font-bold text-white">{title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">{text}</p>
                    </div>
                  ))}
                </div>
              </div>
            </motion.article>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- Final CTA */}
      <section className="relative overflow-hidden py-20 lg:py-28">
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[460px] w-[820px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-pitch-500/[0.08] blur-3xl" />
        <motion.div {...fadeUp} className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl border border-gold-400/30 bg-gold-400/10 text-gold-300 shadow-gold">
            <Trophy size={30} />
          </div>
          <p className="eyebrow">The auction floor is open</p>
          <h2 className="display mt-3 text-5xl text-white sm:text-7xl">
            READY TO GO UNDER THE <span className="text-gold-grad">HAMMER?</span>
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-400">
            Grab your friends, pick a purse and start building. The game server runs the room, the clock and every result — the host creates the room,
            everyone else brings their best poker face.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <button onClick={() => navigate('/create')} className="btn btn-gold btn-lg">
              <Gavel size={18} /> Create a New Auction
            </button>
            <button onClick={() => navigate('/join')} className="btn btn-outline btn-lg">
              <Play size={17} /> Join with a room code
            </button>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Globe2 size={13} /> {backendLabel}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={13} /> Private rooms, invite-only access
            </span>
            <Link to="/rules" className="inline-flex items-center gap-1.5 font-semibold text-slate-300 transition hover:text-pitch-300">
              <BookOpen size={13} /> Game rules
            </Link>
          </div>
        </motion.div>
      </section>

      <footer className="relative border-t border-white/[0.06] bg-ink-950/80">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div className="flex items-center gap-3">
            <ArenaMark size={34} />
            <div>
              <p className="display text-lg tracking-[0.08em] text-white">CRICKET AUCTION ARENA</p>
              <p className="text-[11px] text-slate-500">A multiplayer cricket auction & tournament simulator.</p>
            </div>
          </div>
          <p className="max-w-2xl text-[11px] leading-relaxed text-slate-500">{SAMPLE_NOTE}</p>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <Link to="/rules" className="transition hover:text-pitch-300">
              Rules
            </Link>
            <Link to="/create" className="transition hover:text-pitch-300">
              Create
            </Link>
            <Link to="/join" className="transition hover:text-pitch-300">
              Join
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
