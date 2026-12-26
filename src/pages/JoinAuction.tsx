import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, DoorOpen, KeyRound, ShieldCheck, UserRound, Users } from 'lucide-react';
import { AppHeader, PageContainer } from '../components/AppHeader';
import { ColorPicker } from '../components/SettingsEditor';
import { TeamBadge } from '../components/TeamBadge';
import { Spinner } from '../components/ui';
import { StadiumBackground } from '../components/StadiumBackground';
import { toast } from '../store/toastStore';
import { useAppStore } from '../store/appStore';
import { getBackend } from '../lib/backendFactory';
import { errorMessage } from '../lib/backend';
import { rememberRoom } from '../lib/resume';
import { shortNameOf } from '../../shared/format';
import type { TeamColorKey } from '../../shared/types';

export default function JoinAuction() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const init = useAppStore((s) => s.init);
  const refreshSession = useAppStore((s) => s.refreshSession);
  const user = useAppStore((s) => s.user);
  const ready = useAppStore((s) => s.ready);

  const [code, setCode] = useState((params.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
  const [displayName, setDisplayName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [shortName, setShortName] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [color, setColor] = useState<TeamColorKey>('gold');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (ready && user && user.name !== 'Guest' && !displayName) setDisplayName(user.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  const codeValid = /^[A-Z0-9]{6}$/.test(code);
  const nameValid = displayName.trim().length >= 2 && displayName.trim().length <= 24;
  const teamValid = teamName.trim().length >= 2 && teamName.trim().length <= 28;
  const teamCodeValid = /^[A-Z0-9]{2,5}$/.test(shortName);
  const valid = codeValid && nameValid && teamValid && teamCodeValid;

  const onTeamName = (value: string) => {
    setTeamName(value);
    if (!codeTouched) {
      const auto = shortNameOf(value);
      setShortName(auto.length >= 2 ? auto : value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase());
    }
  };

  const submit = async () => {
    setTouched(true);
    if (!valid || submitting) return;
    setSubmitting(true);
    setError(null);
    setErrorCode(null);
    try {
      await refreshSession(displayName.trim());
      const state = await getBackend().joinRoom(code, {
        displayName: displayName.trim(),
        teamName: teamName.trim(),
        shortName,
        color,
      });
      rememberRoom(state.code);
      toast.success(`Welcome to room ${state.code}.`);
      navigate(`/lobby/${state.code}`);
    } catch (e) {
      const msg = errorMessage(e);
      setError(msg);
      setErrorCode((e as { code?: string }).code ?? null);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[520px] opacity-40">
        <StadiumBackground />
        <div className="absolute inset-0 bg-gradient-to-b from-ink-950/40 via-ink-950/70 to-ink-950" />
      </div>
      <div className="relative">
        <AppHeader backTo="/" backLabel="Home" showRoom={false} />
        <PageContainer className="max-w-5xl">
          <div className="mb-7 max-w-2xl">
            <span className="eyebrow">Join with a room code</span>
            <h1 className="display mt-2 text-5xl text-white sm:text-6xl">
              ENTER THE <span className="text-green-grad">ARENA</span>
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-base">
              Type the code your host shared, then create your own franchise. One participant, one team. No account or password is needed.
            </p>
          </div>

          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="panel relative overflow-hidden">
            <div className="grid lg:grid-cols-[1fr_320px]">
              <div className="p-5 sm:p-7">
                <div className="mb-6">
                  <label className="field-label" htmlFor="room-code">
                    Room code
                  </label>
                  <div className="relative">
                    <KeyRound size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-pitch-400" />
                    <input
                      id="room-code"
                      className="field mono h-14 pl-11 text-center text-2xl font-bold uppercase tracking-[0.42em] placeholder:text-slate-700 sm:text-3xl"
                      placeholder="ABC123"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                      onBlur={() => setTouched(true)}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                    />
                  </div>
                  {touched && !codeValid && <p className="mt-1.5 text-xs text-red-300">A room code has exactly 6 letters or numbers.</p>}
                </div>

                <div className="divider mb-6" />

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="field-label" htmlFor="join-name">
                      Your display name
                    </label>
                    <div className="relative">
                      <UserRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input
                        id="join-name"
                        className="field pl-9"
                        placeholder="e.g. Meera"
                        maxLength={24}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        onBlur={() => setTouched(true)}
                        autoComplete="nickname"
                      />
                    </div>
                    {touched && !nameValid && <p className="mt-1.5 text-xs text-red-300">Enter a name with 2–24 characters.</p>}
                  </div>
                  <div>
                    <label className="field-label" htmlFor="join-team">
                      Franchise name
                    </label>
                    <div className="relative">
                      <Users size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input
                        id="join-team"
                        className="field pl-9"
                        placeholder="e.g. Desert Rangers"
                        maxLength={28}
                        value={teamName}
                        onChange={(e) => onTeamName(e.target.value)}
                        onBlur={() => setTouched(true)}
                      />
                    </div>
                    {touched && !teamValid && <p className="mt-1.5 text-xs text-red-300">Enter a team name with 2–28 characters.</p>}
                  </div>
                  <div>
                    <label className="field-label" htmlFor="join-code">
                      Team code <span className="normal-case tracking-normal text-slate-500">(on your badge)</span>
                    </label>
                    <input
                      id="join-code"
                      className="field mono uppercase tracking-[0.2em]"
                      placeholder="DES"
                      maxLength={5}
                      value={shortName}
                      onChange={(e) => {
                        setCodeTouched(true);
                        setShortName(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5));
                      }}
                      onBlur={() => setTouched(true)}
                    />
                    {touched && !teamCodeValid && <p className="mt-1.5 text-xs text-red-300">Use 2–5 letters or numbers.</p>}
                  </div>
                  <div>
                    <span className="field-label">Team colour</span>
                    <ColorPicker value={color} onChange={setColor} />
                    <p className="mt-2 text-[10px] text-slate-500">Colours must be unique in the room.</p>
                  </div>
                </div>

                {error && (
                  <div className="mt-5 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
                    <p>{error}</p>
                    {errorCode === 'ROOM_STARTED' && (
                      <p className="mt-2 text-xs text-red-200/80">
                        If you were already in this room, open it from the same tab or browser session. Otherwise ask the host to restart the room.
                      </p>
                    )}
                    {errorCode === 'DUPLICATE_TEAM' && <p className="mt-2 text-xs text-red-200/80">Change the franchise name, code or colour and try again.</p>}
                  </div>
                )}

                <button onClick={submit} disabled={!valid || submitting} className="btn btn-green btn-lg mt-6 w-full sm:w-auto">
                  {submitting ? <Spinner className="h-5 w-5 text-ink-950" /> : <DoorOpen size={18} />}
                  {submitting ? 'Joining room…' : 'Join the Lobby'}
                  {!submitting && <ArrowRight size={17} />}
                </button>
                {!valid && (
                  <p className="mt-2 text-[11px] text-slate-500">
                    {!codeValid ? 'Enter the 6-character room code from your host.' : 'Complete your name and franchise details.'}
                  </p>
                )}
              </div>

              <aside className="relative overflow-hidden border-t border-white/[0.07] bg-gradient-to-b from-ink-800/70 to-ink-950/70 p-5 sm:p-6 lg:border-l lg:border-t-0">
                <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-gold-400/10 blur-3xl" />
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-slate-500">Your franchise card</p>
                <div className="mt-5 flex flex-col items-center text-center">
                  <TeamBadge shortName={shortName || 'XI'} color={color} size={86} />
                  <p className="mt-3 text-xl font-extrabold text-white">{teamName.trim() || 'Your new franchise'}</p>
                  <p className="mt-1 text-xs text-slate-400">Owner · {displayName.trim() || 'You'}</p>
                </div>
                <div className="mt-6 space-y-3 border-t border-white/[0.07] pt-4 text-xs leading-relaxed text-slate-400">
                  <p className="flex items-start gap-2">
                    <ShieldCheck size={14} className="mt-0.5 shrink-0 text-pitch-400" />
                    Your purse and squad stay in sync with the host's room, live.
                  </p>
                  <p className="flex items-start gap-2">
                    <Users size={14} className="mt-0.5 shrink-0 text-gold-300" />
                    In the lobby, press Ready. The host starts the auction when everyone is ready.
                  </p>
                </div>
                <div className="mt-6 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5 text-[11px] leading-relaxed text-slate-400">
                  Already joined from this tab? Enter the same room code to reconnect to your franchise.
                </div>
              </aside>
            </div>
          </motion.div>

          <p className="mt-6 text-center text-sm text-slate-400">
            Hosting instead?{' '}
            <Link to="/create" className="font-semibold text-gold-300 transition hover:text-gold-200">
              Create a new auction
            </Link>
          </p>
        </PageContainer>
      </div>
    </div>
  );
}
