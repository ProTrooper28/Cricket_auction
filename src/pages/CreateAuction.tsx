import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Gavel, Info, ShieldCheck, Sparkles, UserRound, Users, Wallet } from 'lucide-react';
import { AppHeader, PageContainer } from '../components/AppHeader';
import { SettingsEditor, ColorPicker } from '../components/SettingsEditor';
import { TeamBadge } from '../components/TeamBadge';
import { Spinner } from '../components/ui';
import { toast } from '../store/toastStore';
import { useAppStore } from '../store/appStore';
import { getBackend } from '../lib/backendFactory';
import { errorMessage } from '../lib/backend';
import { validateSettingsClient } from '../lib/settings';
import { rememberRoom } from '../lib/resume';
import { DEFAULT_SETTINGS } from '../../shared/bidding';
import { money, shortNameOf } from '../../shared/format';
import type { GameSettings, TeamColorKey } from '../../shared/types';

export default function CreateAuction() {
  const navigate = useNavigate();
  const init = useAppStore((s) => s.init);
  const refreshSession = useAppStore((s) => s.refreshSession);
  const user = useAppStore((s) => s.user);
  const ready = useAppStore((s) => s.ready);

  const [hostName, setHostName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [shortName, setShortName] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [color, setColor] = useState<TeamColorKey>('green');
  const [settings, setSettings] = useState<GameSettings>(() => ({ ...DEFAULT_SETTINGS, maxTeams: 4, playoffTeams: 4 }));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (ready && user && user.name !== 'Guest' && !hostName) setHostName(user.name);
    // Only prefill once when the session becomes ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  const settingsIssue = useMemo(() => validateSettingsClient(settings, 0), [settings]);
  const nameValid = hostName.trim().length >= 2 && hostName.trim().length <= 24;
  const teamValid = teamName.trim().length >= 2 && teamName.trim().length <= 28;
  const codeValid = /^[A-Z0-9]{2,5}$/.test(shortName);
  const valid = nameValid && teamValid && codeValid && !settingsIssue;

  const onTeamName = (value: string) => {
    setTeamName(value);
    if (!codeTouched) {
      const auto = shortNameOf(value);
      if (auto.length >= 2) setShortName(auto);
      else setShortName(value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase());
    }
  };

  const submit = async () => {
    setTouched(true);
    if (!valid || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await refreshSession(hostName.trim());
      const backend = getBackend();
      const res = await backend.createRoom({
        hostName: hostName.trim(),
        teamName: teamName.trim(),
        shortName,
        color,
        settings,
      });
      rememberRoom(res.code);
      toast.success(`Room ${res.code} created. Share the code with your friends.`);
      navigate(`/lobby/${res.code}`);
    } catch (e) {
      const msg = errorMessage(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen">
      <AppHeader backTo="/" backLabel="Home" showRoom={false} />
      <PageContainer className="max-w-[1320px]">
        <div className="mb-7 max-w-3xl">
          <span className="eyebrow">Host a private auction</span>
          <h1 className="display mt-2 text-5xl text-white sm:text-6xl">
            SET THE <span className="text-gold-grad">STAGE</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-base">
            Name your franchise, choose how the auction runs and create a private room. You will get a 6-character code to share. You can still change
            most settings in the lobby until the first bid.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="space-y-5">
            {/* Host + team */}
            <section className="panel p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-pitch-400/25 bg-pitch-400/10 text-pitch-400">
                  <UserRound size={16} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-white">Your host & franchise</h2>
                  <p className="text-xs text-slate-400">One participant represents one franchise.</p>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="field-label" htmlFor="host-name">
                    Your display name
                  </label>
                  <input
                    id="host-name"
                    className="field"
                    placeholder="e.g. Arjun"
                    maxLength={24}
                    value={hostName}
                    onChange={(e) => setHostName(e.target.value)}
                    onBlur={() => setTouched(true)}
                    autoComplete="nickname"
                  />
                  {touched && !nameValid && <p className="mt-1.5 text-xs text-red-300">Enter a name with 2–24 characters.</p>}
                </div>
                <div>
                  <label className="field-label" htmlFor="team-name">
                    Franchise name
                  </label>
                  <input
                    id="team-name"
                    className="field"
                    placeholder="e.g. Coastal Kings"
                    maxLength={28}
                    value={teamName}
                    onChange={(e) => onTeamName(e.target.value)}
                    onBlur={() => setTouched(true)}
                  />
                  {touched && !teamValid && <p className="mt-1.5 text-xs text-red-300">Enter a team name with 2–28 characters.</p>}
                </div>
                <div>
                  <label className="field-label" htmlFor="team-code">
                    Team code <span className="normal-case tracking-normal text-slate-500">(2–5 characters, on the badge)</span>
                  </label>
                  <input
                    id="team-code"
                    className="field mono uppercase tracking-[0.2em]"
                    placeholder="COK"
                    maxLength={5}
                    value={shortName}
                    onChange={(e) => {
                      setCodeTouched(true);
                      setShortName(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5));
                    }}
                    onBlur={() => setTouched(true)}
                  />
                  {touched && !codeValid && <p className="mt-1.5 text-xs text-red-300">Use 2–5 letters or numbers.</p>}
                </div>
                <div>
                  <span className="field-label">Team colour</span>
                  <ColorPicker value={color} onChange={setColor} />
                </div>
              </div>
            </section>

            {/* Settings */}
            <section className="panel p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-gold-400/25 bg-gold-400/10 text-gold-300">
                  <Gavel size={16} />
                </span>
                <div>
                  <h2 className="text-base font-bold text-white">Game settings</h2>
                  <p className="text-xs text-slate-400">Squad format, auction mode, purse and playing conditions.</p>
                </div>
              </div>
              <div className="mt-6">
                <SettingsEditor value={settings} onChange={setSettings} teamCount={0} />
              </div>
            </section>

            <div className="panel-soft flex items-start gap-3 p-4 text-xs leading-relaxed text-slate-400">
              <Info size={16} className="mt-0.5 shrink-0 text-sky-300" />
              <p>
                A pool of real cricketers (legends and modern stars) is generated automatically for your room. In the lobby you can search the roster, exclude players,
                edit ratings and base prices, add custom players, or randomize the pool. Ratings are gameplay values, not official statistics.
              </p>
            </div>

            {error && (
              <div className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
                {error}
              </div>
            )}
          </motion.div>

          {/* Summary */}
          <motion.aside initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: 0.08 }} className="lg:sticky lg:top-24 lg:self-start">
            <div className="panel relative overflow-hidden">
              <div className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, transparent, ${color === 'green' ? '#5cf23c' : color === 'gold' ? '#ffc94a' : color === 'blue' ? '#3b82f6' : color === 'red' ? '#ef4444' : color === 'purple' ? '#a855f7' : color === 'cyan' ? '#06b6d4' : color === 'orange' ? '#f97316' : '#ec4899'})` }} />
              <div className="p-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-slate-500">Host franchise preview</p>
                <div className="mt-4 flex items-center gap-3">
                  <TeamBadge shortName={shortName || 'XI'} color={color} size={52} />
                  <div className="min-w-0">
                    <p className="truncate text-lg font-extrabold text-white">{teamName.trim() || 'Your franchise'}</p>
                    <p className="truncate text-xs text-slate-400">Owner · {hostName.trim() || 'You'}</p>
                  </div>
                </div>
                <div className="mt-5 space-y-2.5 border-t border-white/[0.07] pt-4 text-sm">
                  {[
                    ['Squad format', settings.format === '5v5' ? '5 vs 5 · 5-over matches' : '11 vs 11 · 20-over matches'],
                    ['Auction mode', settings.auctionMode === 'accelerated' ? 'Accelerated' : 'Open auction'],
                    ['Bid countdown', `${settings.bidTimerSec} seconds`],
                    ['Starting purse', money(settings.purse)],
                    ['Max franchises', `${settings.maxTeams}`],
                    ['Playoffs', settings.playoffTeams === 4 ? 'Top 4 · IPL bracket' : 'Top 2 · direct Final'],
                    ['Auto-complete', settings.autoComplete ? 'Enabled' : 'Manual'],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-3">
                      <span className="text-slate-400">{k}</span>
                      <span className="text-right font-semibold text-slate-100">{v}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-5 flex items-start gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2.5 text-[11px] leading-relaxed text-slate-400">
                  <ShieldCheck size={14} className="mt-0.5 shrink-0 text-pitch-400" />
                  Everyone can bid, but only the host controls settings, the pool and the auction clock.
                </div>
                <button onClick={submit} disabled={!valid || submitting} className="btn btn-gold btn-lg mt-5 w-full">
                  {submitting ? <Spinner className="h-5 w-5 text-ink-950" /> : <Sparkles size={18} />}
                  {submitting ? 'Creating room…' : 'Create Private Room'}
                  {!submitting && <ArrowRight size={17} />}
                </button>
                {!valid && (
                  <p className="mt-2 text-center text-[11px] text-slate-500">
                    {!nameValid || !teamValid || !codeValid ? 'Complete your name and franchise details first.' : settingsIssue}
                  </p>
                )}
                <div className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <span>Already have a code?</span>
                  <Link to="/join" className="font-semibold text-pitch-300 hover:text-pitch-200">
                    Join an auction
                  </Link>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              {[
                [<Users size={15} key="u" />, 'Private room'],
                [<Wallet size={15} key="w" />, 'No payments'],
                [<Check size={15} key="c" />, 'Free to play'],
              ].map(([icon, label], i) => (
                <div key={i} className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-2 py-3">
                  <span className="mx-auto flex justify-center text-pitch-400">{icon}</span>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</p>
                </div>
              ))}
            </div>
          </motion.aside>
        </div>

        <div className="mt-6 flex justify-center lg:hidden">
          <button onClick={submit} disabled={!valid || submitting} className="btn btn-gold btn-lg w-full max-w-sm">
            {submitting ? <Spinner className="h-5 w-5 text-ink-950" /> : <Gavel size={18} />}
            {submitting ? 'Creating room…' : 'Create Private Room'}
          </button>
        </div>
      </PageContainer>
    </div>
  );
}
