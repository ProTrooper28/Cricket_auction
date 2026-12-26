import { useEffect, useMemo, useState } from 'react';
import { Save, Shuffle, Trash2, UserPlus } from 'lucide-react';
import type { CustomPlayerInput, Player, Role } from '../../shared/types';
import { ROLE_CATEGORY } from '../../shared/types';
import { Modal, RoleBadge, Spinner } from './ui';
import { PlayerPortrait } from './PlayerPortrait';
import { useRoomStore } from '../store/roomStore';
import { toast } from '../store/toastStore';
import { ApiClientError, errorMessage } from '../lib/backend';

interface FormState {
  name: string;
  country: string;
  primaryRole: Role;
  secondaryRole: Role | null;
  battingStyle: string;
  bowlingStyle: string;
  playStyle: string;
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
  basePriceCr: string;
  portrait: number;
}

const RATING_FIELDS: { key: keyof Pick<FormState, 'batting' | 'bowling' | 'power' | 'rotation' | 'pace' | 'spin' | 'fielding' | 'keeping' | 'form' | 'consistency' | 'experience'>; label: string; hint: string }[] = [
  { key: 'batting', label: 'Batting', hint: 'Technique and shot selection' },
  { key: 'bowling', label: 'Bowling', hint: 'Overall bowling quality' },
  { key: 'power', label: 'Power hitting', hint: 'Boundary and six-hitting' },
  { key: 'rotation', label: 'Strike rotation', hint: 'Singles, twos and running' },
  { key: 'pace', label: 'Pace bowling', hint: 'Speed and seam' },
  { key: 'spin', label: 'Spin bowling', hint: 'Turn, drift and control' },
  { key: 'fielding', label: 'Fielding', hint: 'Ground fielding and catching' },
  { key: 'keeping', label: 'Wicketkeeping', hint: 'Gloves and stump work' },
  { key: 'form', label: 'Current form', hint: 'Short-term performance swing' },
  { key: 'consistency', label: 'Consistency', hint: 'Fewer bad days' },
  { key: 'experience', label: 'Experience', hint: 'Composure in pressure' },
];

const BATTING_STYLES = ['Right-hand bat', 'Left-hand bat'];
const BOWLING_STYLES = [
  'Does not bowl',
  'Right-arm fast',
  'Right-arm medium-fast',
  'Right-arm medium',
  'Right-arm offbreak',
  'Right-arm legbreak',
  'Left-arm fast-medium',
  'Left-arm medium',
  'Left-arm orthodox',
];

function computeOverall(role: Role, f: Pick<FormState, 'batting' | 'bowling' | 'power' | 'rotation' | 'pace' | 'spin' | 'fielding' | 'keeping' | 'consistency'>): number {
  let o: number;
  if (role === 'BAT') o = f.batting * 0.55 + f.power * 0.17 + f.rotation * 0.16 + f.consistency * 0.07 + f.fielding * 0.05;
  else if (role === 'BOWL') o = f.bowling * 0.6 + Math.max(f.pace, f.spin) * 0.16 + f.consistency * 0.11 + f.fielding * 0.08 + f.batting * 0.05;
  else if (role === 'AR') o = f.batting * 0.34 + f.bowling * 0.34 + f.power * 0.1 + f.consistency * 0.11 + f.fielding * 0.06 + Math.max(f.pace, f.spin) * 0.05;
  else o = f.batting * 0.55 + f.power * 0.12 + f.rotation * 0.13 + f.keeping * 0.12 + f.fielding * 0.08;
  return Math.max(1, Math.min(99, Math.round(o)));
}

function defaultForm(role: Role = 'BAT'): FormState {
  return {
    name: '',
    country: 'India',
    primaryRole: role,
    secondaryRole: null,
    battingStyle: 'Right-hand bat',
    bowlingStyle: role === 'BOWL' || role === 'AR' ? 'Right-arm medium-fast' : 'Does not bowl',
    playStyle: 'Balanced',
    batting: role === 'BOWL' ? 45 : 68,
    bowling: role === 'BOWL' ? 70 : role === 'AR' ? 66 : 35,
    power: role === 'BOWL' ? 48 : 68,
    rotation: role === 'BOWL' ? 45 : 66,
    pace: role === 'BOWL' || role === 'AR' ? 68 : 35,
    spin: 40,
    fielding: 62,
    keeping: role === 'WK' ? 84 : 30,
    form: 66,
    consistency: 64,
    experience: 52,
    basePriceCr: '0.30',
    portrait: 0,
  };
}

function fromPlayer(p: Player): FormState {
  return {
    name: p.name,
    country: p.country,
    primaryRole: p.primaryRole,
    secondaryRole: p.secondaryRole,
    battingStyle: p.battingStyle,
    bowlingStyle: p.bowlingStyle,
    playStyle: p.playStyle,
    batting: p.batting,
    bowling: p.bowling,
    power: p.power,
    rotation: p.rotation,
    pace: p.pace,
    spin: p.spin,
    fielding: p.fielding,
    keeping: p.keeping,
    form: p.form,
    consistency: p.consistency,
    experience: p.experience,
    basePriceCr: (p.basePrice / 100).toFixed(2),
    portrait: p.portrait,
  };
}

export function PlayerFormModal({
  open,
  mode,
  player,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: 'add' | 'edit';
  player?: Player | null;
  onClose: () => void;
  onSaved?: (playerId?: string) => void;
}) {
  const execute = useRoomStore((s) => s.execute);
  const [form, setForm] = useState<FormState>(() => defaultForm());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    if (mode === 'edit' && player) setForm(fromPlayer(player));
    else setForm(defaultForm());
  }, [open, mode, player]);

  const overall = useMemo(() => computeOverall(form.primaryRole, form), [form]);
  const previewPlayer = useMemo(
    () => ({
      name: form.name || 'Custom Player',
      primaryRole: form.primaryRole,
      portrait: form.portrait,
    }),
    [form.name, form.primaryRole, form.portrait],
  );

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setRole = (role: Role) => {
    setForm((f) => ({
      ...f,
      primaryRole: role,
      secondaryRole: f.secondaryRole === role ? null : f.secondaryRole,
      keeping: role === 'WK' ? Math.max(f.keeping, 80) : f.keeping,
      bowlingStyle: role === 'BOWL' || role === 'AR' ? (f.bowlingStyle === 'Does not bowl' ? 'Right-arm medium-fast' : f.bowlingStyle) : f.bowlingStyle,
    }));
  };

  const save = async () => {
    if (saving) return;
    const name = form.name.trim();
    if (name.length < 2) return setError('Player name must be at least 2 characters.');
    const price = Number(form.basePriceCr);
    if (!Number.isFinite(price) || price < 0.2 || price > 50) return setError('Base price must be between ₹0.20 Cr and ₹50.00 Cr.');
    for (const f of RATING_FIELDS) {
      const v = form[f.key];
      if (!Number.isInteger(v) || v < 1 || v > 99) return setError(`${f.label} must be a whole number from 1 to 99.`);
    }
    const payload = {
      name,
      country: form.country.trim() || 'India',
      nationality: (form.country.trim() || 'India') === 'India' ? ('India' as const) : ('Overseas' as const),
      primaryRole: form.primaryRole,
      secondaryRole: form.secondaryRole === form.primaryRole ? null : form.secondaryRole,
      battingStyle: form.battingStyle,
      bowlingStyle: form.bowlingStyle,
      playStyle: form.playStyle,
      batting: form.batting,
      bowling: form.bowling,
      power: form.power,
      rotation: form.rotation,
      pace: form.pace,
      spin: form.spin,
      fielding: form.fielding,
      keeping: form.keeping,
      form: form.form,
      consistency: form.consistency,
      experience: form.experience,
      basePrice: Math.round(price * 100),
      portrait: form.portrait,
    };
    setSaving(true);
    setError(null);
    try {
      if (mode === 'add') {
        const state = await execute({ type: 'add_custom_player', player: payload as CustomPlayerInput });
        // The server appends the new custom player and puts it straight into the pool.
        const created = [...state.roster].reverse().find((p) => p.isCustom && p.name === name);
        toast.success(`${name} was added to the roster and auction pool.`);
        onSaved?.(created?.id);
      } else if (player) {
        await execute({ type: 'edit_player', playerId: player.id, patch: payload });
        toast.success(`${name}'s ratings were saved.`);
        onSaved?.(player.id);
      }
      onClose();
    } catch (e) {
      const msg = errorMessage(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const removeCustom = async () => {
    if (!player || saving) return;
    if (!window.confirm(`Remove ${player.name} from this room roster? This cannot be undone.`)) return;
    setSaving(true);
    setError(null);
    try {
      await execute({ type: 'remove_custom_player', playerId: player.id });
      toast.info(`${player.name} was removed from the roster.`);
      onSaved?.();
      onClose();
    } catch (e) {
      const msg = e instanceof ApiClientError ? e.message : errorMessage(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const bowlingOptions = BOWLING_STYLES.includes(form.bowlingStyle) ? BOWLING_STYLES : [form.bowlingStyle, ...BOWLING_STYLES];

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={mode === 'add' ? 'Add a custom player' : `Edit ${player?.name ?? 'player'}`}
      subtitle={mode === 'add' ? 'Custom players live only in this room and can be removed before the auction.' : 'Changes apply to this room only. Ratings are gameplay values, not official statistics.'}
      size="xl"
      footer={
        <>
          {mode === 'edit' && player?.isCustom && (
            <button onClick={removeCustom} disabled={saving} className="btn btn-danger btn-sm mr-auto">
              <Trash2 size={14} /> Remove custom player
            </button>
          )}
          <button onClick={onClose} disabled={saving} className="btn btn-ghost">
            Cancel
          </button>
          <button onClick={save} disabled={saving} className="btn btn-gold">
            {saving ? <Spinner className="h-4 w-4 text-ink-950" /> : mode === 'add' ? <UserPlus size={16} /> : <Save size={16} />}
            {saving ? 'Saving…' : mode === 'add' ? 'Add player' : 'Save changes'}
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200" role="alert">
          {error}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Portrait + identity */}
        <div>
          <div className="relative mx-auto h-[270px] w-full max-w-[250px] overflow-hidden rounded-2xl border border-white/10 bg-ink-950">
            <PlayerPortrait player={previewPlayer} className="h-full w-full" />
            <div className="absolute left-2.5 top-2.5 rounded-lg border border-white/10 bg-ink-950/80 px-2 py-1 font-mono text-xs font-bold text-gold-300 backdrop-blur">{overall} OVR</div>
            {player?.isSample && <div className="absolute right-2.5 top-2.5 rounded-lg bg-ink-950/80 px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-slate-300 backdrop-blur">Roster</div>}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Illustrated portrait</span>
            <button
              type="button"
              onClick={() => set('portrait', (form.portrait + 1) % 8)}
              className="btn btn-ghost btn-sm"
              aria-label="Next portrait style"
            >
              <Shuffle size={12} /> Style {form.portrait + 1}/8
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            The overall rating is recalculated from the role ratings on save. Edit any rating below to reshape this player.
          </p>
          <div className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Base price</p>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">₹</span>
              <input
                className="field pl-7 pr-10"
                type="number"
                min={0.2}
                max={50}
                step={0.05}
                value={form.basePriceCr}
                onChange={(e) => set('basePriceCr', e.target.value)}
                aria-label="Base price in Crore"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">Cr</span>
            </div>
            <p className="mt-1.5 text-[10px] text-slate-500">Minimum ₹0.20 Cr. Stored as exact Lakh on the server.</p>
          </div>
        </div>

        {/* Fields */}
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="field-label" htmlFor="pf-name">
                Player name
              </label>
              <input id="pf-name" className="field" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={40} placeholder="e.g. Virat Kohli" />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label" htmlFor="pf-style">
                Style of play
              </label>
              <input
                id="pf-style"
                className="field"
                value={form.playStyle}
                onChange={(e) => set('playStyle', e.target.value)}
                maxLength={40}
                placeholder="e.g. Aggressive, Defensive, Elegant, Finisher, Express Pace"
                list="pf-style-options"
              />
              <datalist id="pf-style-options">
                {['Aggressive', 'Defensive', 'Elegant', 'Balanced', 'Anchor', 'Finisher', 'Power-hitter', '360° Power', 'Express Pace', 'Left-arm Swing', 'Off-spin Control', 'Leg-spin Wizard', 'Mystery Spin', 'Death Specialist', 'Yorker Specialist'].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <p className="mt-1 text-[10px] text-slate-500">Shown on the player card. The style is a label for how the player bats or bowls.</p>
            </div>
            <div>
              <label className="field-label" htmlFor="pf-country">
                Country
              </label>
              <input id="pf-country" className="field" value={form.country} onChange={(e) => set('country', e.target.value)} maxLength={30} placeholder="India" />
              <p className="mt-1 text-[10px] text-slate-500">Any country other than India counts as overseas.</p>
            </div>
            <div>
              <label className="field-label" htmlFor="pf-role">
                Primary role
              </label>
              <select id="pf-role" className="field" value={form.primaryRole} onChange={(e) => setRole(e.target.value as Role)}>
                {(['BAT', 'BOWL', 'AR', 'WK'] as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_CATEGORY[r]}
                  </option>
                ))}
              </select>
              <div className="mt-1.5 flex items-center gap-2">
                <RoleBadge role={form.primaryRole} />
                <span className="text-[10px] text-slate-500">Determines which squad slot this player can fill.</span>
              </div>
            </div>
            <div>
              <label className="field-label" htmlFor="pf-secondary">
                Secondary role <span className="normal-case tracking-normal text-slate-500">(optional)</span>
              </label>
              <select id="pf-secondary" className="field" value={form.secondaryRole ?? ''} onChange={(e) => set('secondaryRole', (e.target.value || null) as Role | null)}>
                <option value="">None</option>
                {(['BAT', 'BOWL', 'AR', 'WK'] as Role[])
                  .filter((r) => r !== form.primaryRole)
                  .map((r) => (
                    <option key={r} value={r}>
                      {ROLE_CATEGORY[r]}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="pf-batstyle">
                Batting style
              </label>
              <select id="pf-batstyle" className="field" value={form.battingStyle} onChange={(e) => set('battingStyle', e.target.value)}>
                {BATTING_STYLES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="pf-bowlstyle">
                Bowling style
              </label>
              <select id="pf-bowlstyle" className="field" value={form.bowlingStyle} onChange={(e) => set('bowlingStyle', e.target.value)}>
                {bowlingOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="mb-2.5 flex items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-white">Ratings</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">1–99. Drag a slider or type an exact value.</p>
              </div>
              <span className="chip chip-gold">
                Overall <span className="mono ml-1 text-sm">{overall}</span>
              </span>
            </div>
            <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              {RATING_FIELDS.map((f) => (
                <div key={f.key} title={f.hint}>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`pf-${f.key}`} className="text-xs font-semibold text-slate-300">
                      {f.label}
                    </label>
                    <input
                      id={`pf-${f.key}`}
                      type="number"
                      min={1}
                      max={99}
                      step={1}
                      value={Number.isFinite(form[f.key]) ? form[f.key] : 1}
                      onChange={(e) => set(f.key, Math.max(1, Math.min(99, Math.round(Number(e.target.value) || 1))))}
                      className="mono w-14 rounded-lg border border-white/10 bg-ink-950/70 px-2 py-1 text-right text-xs font-bold text-white outline-none focus:border-pitch-400/60"
                    />
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={99}
                    step={1}
                    value={Number.isFinite(form[f.key]) ? form[f.key] : 1}
                    onChange={(e) => set(f.key, Number(e.target.value))}
                    className="mt-1.5 w-full accent-pitch-400"
                    aria-label={`${f.label} slider`}
                  />
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              The match engine uses these values with current form, pitch, match situation and seeded randomness. Higher ratings help, but never guarantee a win.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
