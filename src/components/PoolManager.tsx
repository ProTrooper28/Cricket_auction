import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Edit3, Filter, Plus, RefreshCw, Save, Search, Shuffle, UserPlus, Users, X } from 'lucide-react';
import type { Player, Role, RoomState } from '../../shared/types';
import { ROLE_CATEGORY } from '../../shared/types';
import { money, roleLabel, squadSize } from '../../shared/format';
import { useRoomStore } from '../store/roomStore';
import { toast } from '../store/toastStore';
import { errorMessage } from '../lib/backend';
import { PlayerPortrait } from './PlayerPortrait';
import { PlayerFormModal } from './PlayerFormModal';
import { EmptyState, RoleBadge, Spinner } from './ui';

const ROLE_FILTERS: { key: 'ALL' | Role; label: string }[] = [
  { key: 'ALL', label: 'All roles' },
  { key: 'BAT', label: 'Batters' },
  { key: 'BOWL', label: 'Bowlers' },
  { key: 'AR', label: 'All-rounders' },
  { key: 'WK', label: 'Wicketkeepers' },
];

const NAT_FILTERS = [
  { key: 'ALL', label: 'All players' },
  { key: 'India', label: 'Indian' },
  { key: 'Overseas', label: 'Overseas' },
];

const TIER_FILTERS = ['ALL', 'Marquee', 'Platinum', 'Gold', 'Silver', 'Emerging'];

const POOL_VIEWS = [
  { key: 'all', label: 'All players' },
  { key: 'in', label: 'In pool' },
  { key: 'out', label: 'Excluded' },
] as const;

export function PoolManager({ state }: { state: RoomState }) {
  const execute = useRoomStore((s) => s.execute);
  const [selectedIds, setSelectedIds] = useState<string[]>(state.poolIds);
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const [natFilter, setNatFilter] = useState<'ALL' | 'India' | 'Overseas'>('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [view, setView] = useState<(typeof POOL_VIEWS)[number]['key']>('all');
  const [pending, setPending] = useState<string | null>(null);
  const [modal, setModal] = useState<{ mode: 'add' | 'edit'; player: Player | null } | null>(null);

  const poolKey = state.poolIds.join(',');
  useEffect(() => {
    if (!dirty) setSelectedIds(state.poolIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolKey, dirty]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const teamCount = Math.max(1, state.franchises.length);
  const size = squadSize(state.settings.format);
  const totalSlotsNeeded = size * teamCount;

  const roleStats = useMemo(() => {
    const need: Record<Role, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
    const have: Record<Role, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
    for (const r of ['BAT', 'BOWL', 'AR', 'WK'] as Role[]) need[r] = state.settings.composition[r] * teamCount;
    for (const p of state.roster) {
      if (selectedSet.has(p.id)) have[p.primaryRole] += 1;
    }
    return { need, have };
  }, [state.roster, state.settings.composition, teamCount, selectedSet]);

  const shortages: string[] = [];
  for (const r of ['BAT', 'BOWL', 'AR', 'WK'] as Role[]) {
    if (roleStats.have[r] < roleStats.need[r]) {
      shortages.push(`${roleStats.have[r]} ${ROLE_CATEGORY[r].toLowerCase()}${roleStats.have[r] === 1 ? '' : 's'} in the pool for ${roleStats.need[r]} required fixed slots`);
    }
  }
  if (selectedIds.length < totalSlotsNeeded) shortages.push(`${selectedIds.length} players selected for ${totalSlotsNeeded} total squad places`);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.roster.filter((p) => {
      if (roleFilter !== 'ALL' && p.primaryRole !== roleFilter) return false;
      if (natFilter !== 'ALL' && p.nationality !== natFilter) return false;
      if (tierFilter !== 'ALL' && p.tier !== tierFilter) return false;
      const inPool = selectedSet.has(p.id);
      if (view === 'in' && !inPool) return false;
      if (view === 'out' && inPool) return false;
      if (q && !`${p.name} ${p.country} ${p.tier} ${p.primaryRole} ${p.playStyle}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [state.roster, roleFilter, natFilter, tierFilter, view, search, selectedSet]);

  const toggle = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setDirty(true);
  };

  const savePool = async () => {
    if (pending) return;
    if (selectedIds.length < 2) {
      toast.error('Keep at least two players in the auction pool.');
      return;
    }
    setPending('save');
    try {
      const ordered = state.roster.filter((p) => selectedSet.has(p.id)).map((p) => p.id);
      const next = await execute({ type: 'update_pool', poolIds: ordered });
      setSelectedIds(next.poolIds);
      setDirty(false);
      toast.success(`Auction pool saved with ${next.poolIds.length} players.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPending(null);
    }
  };

  const randomize = async () => {
    if (pending) return;
    setPending('randomize');
    try {
      const next = await execute({ type: 'randomize_pool' });
      setSelectedIds(next.poolIds);
      setDirty(false);
      setView('all');
      toast.success(`New pool generated: ${next.poolIds.length} players. Review it before you start.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPending(null);
    }
  };

  const afterModalSave = (addedId?: string) => {
    const latest = useRoomStore.getState().state;
    if (!latest) return;
    const validIds = new Set(latest.roster.map((p) => p.id));
    setSelectedIds((prev) => {
      if (!dirty && !addedId) return latest.poolIds;
      const base = dirty ? prev : latest.poolIds;
      const merged = addedId ? Array.from(new Set([...base, addedId])) : base;
      return merged.filter((id) => validIds.has(id));
    });
    if (!dirty && !addedId) {
      setDirty(false);
    } else if (addedId) {
      setDirty(true);
    }
    // When unsaved toggles exist, keep them dirty; when a custom player is removed, stay dirty only if other unsaved changes remain.
  };

  const inPoolCount = selectedSet.size;
  const shortageBlocking = shortages.length > 0;

  return (
    <div className="space-y-5">
      {/* Summary */}
      <div className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-500">Auction pool health</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="display text-4xl text-white">{inPoolCount}</span>
              <span className="text-sm text-slate-400">players selected for {teamCount} franchise{teamCount === 1 ? '' : 's'}</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {state.roster.length} players in the room roster · {state.roster.filter((p) => p.isCustom).length} custom. Need at least {totalSlotsNeeded} squad places covered.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={randomize} disabled={!!pending} className="btn btn-ghost btn-sm">
              {pending === 'randomize' ? <Spinner className="h-4 w-4" /> : <Shuffle size={14} />} Randomize pool
            </button>
            <button onClick={() => setModal({ mode: 'add', player: null })} disabled={!!pending} className="btn btn-outline btn-sm">
              <UserPlus size={14} /> Add custom player
            </button>
            <button onClick={savePool} disabled={!dirty || !!pending} className="btn btn-green btn-sm">
              {pending === 'save' ? <Spinner className="h-4 w-4 text-ink-950" /> : <Save size={14} />} {dirty ? 'Save pool' : 'Pool saved'}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(['BAT', 'BOWL', 'AR', 'WK'] as Role[]).map((r) => {
            const have = roleStats.have[r];
            const need = roleStats.need[r];
            const ok = have >= need;
            return (
              <div key={r} className={`rounded-xl border px-3 py-2.5 ${ok ? 'border-pitch-400/20 bg-pitch-400/[0.05]' : 'border-red-400/25 bg-red-500/[0.06]'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{roleLabel(r)}</span>
                  <span className={`mono text-xs font-bold ${ok ? 'text-pitch-300' : 'text-red-300'}`}>
                    {have}/{need}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                  <div className={`h-full rounded-full ${ok ? 'bg-gradient-to-r from-pitch-400 to-emerald-500' : 'bg-gradient-to-r from-red-400 to-rose-500'}`} style={{ width: `${need > 0 ? Math.min(100, (have / need) * 100) : 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        {shortageBlocking ? (
          <div className={`mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs leading-relaxed ${state.settings.autoComplete ? 'border-gold-400/25 bg-gold-400/[0.06] text-gold-100/90' : 'border-red-400/30 bg-red-500/[0.08] text-red-100'}`}>
            <AlertTriangle size={15} className={`mt-0.5 shrink-0 ${state.settings.autoComplete ? 'text-gold-300' : 'text-red-300'}`} />
            <div>
              <p className="font-semibold">{state.settings.autoComplete ? 'The pool is short in some areas — replacements will cover it.' : 'The pool is too small to start with manual completion.'}</p>
              <p className="mt-0.5 opacity-90">
                {shortages.join('; ')}.{' '}
                {state.settings.autoComplete
                  ? 'Auto-complete squads is ON: eligible unsold players or generated ₹0.20 Cr replacements will fill the remaining slots at the end of the auction.'
                  : 'Add players, randomize the pool, reduce a role requirement in settings, or enable Auto-complete squads.'}
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-4 flex items-center gap-2 text-xs text-pitch-300">
            <Check size={14} /> The selected pool covers every required role and all squad places.
          </p>
        )}
      </div>

      {/* Toolbar */}
      <div className="panel p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="relative min-w-0 flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              className="field pl-9"
              placeholder="Search players, countries, tiers…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search players"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:flex xl:flex-wrap">
            <select className="field py-2 text-xs" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as 'ALL' | Role)} aria-label="Filter by role">
              {ROLE_FILTERS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            <select className="field py-2 text-xs" value={natFilter} onChange={(e) => setNatFilter(e.target.value as 'ALL' | 'India' | 'Overseas')} aria-label="Filter by nationality">
              {NAT_FILTERS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            <select className="field py-2 text-xs" value={tierFilter} onChange={(e) => setTierFilter(e.target.value)} aria-label="Filter by tier">
              {TIER_FILTERS.map((t) => (
                <option key={t} value={t}>
                  {t === 'ALL' ? 'All tiers' : t}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-ink-950/70 p-1">
              {POOL_VIEWS.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setView(v.key)}
                  className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${view === v.key ? 'bg-pitch-400/15 text-pitch-200' : 'text-slate-400 hover:text-white'}`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Filter size={12} /> Showing {filtered.length} of {state.roster.length} players
          </span>
          <span>
            Click a card’s tick to include or exclude it.{' '}
            {dirty && (
              <span className="font-semibold text-gold-300">
                You have unsaved pool changes{dirty ? ' — press Save pool.' : '.'}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Player list */}
      {filtered.length === 0 ? (
        <EmptyState title="No players match these filters" text="Clear the search or switch the filter to see more of the roster." icon={<Users size={22} />} />
      ) : (
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((p) => {
            const inPool = selectedSet.has(p.id);
            const tierCls =
              p.tier === 'Marquee'
                ? 'text-gold-300'
                : p.tier === 'Platinum'
                  ? 'text-slate-200'
                  : p.tier === 'Gold'
                    ? 'text-amber-300'
                    : p.tier === 'Silver'
                      ? 'text-slate-400'
                      : 'text-emerald-300';
            return (
              <div
                key={p.id}
                className={`group relative flex items-center gap-3 overflow-hidden rounded-2xl border p-2.5 transition-all duration-200 ${
                  inPool ? 'border-pitch-400/30 bg-pitch-400/[0.045]' : 'border-white/[0.06] bg-white/[0.02] opacity-70 hover:opacity-100'
                }`}
              >
                <div className="relative h-[66px] w-[54px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-ink-950">
                  <PlayerPortrait player={p} className="h-full w-full" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-white">{p.name}</p>
                    {p.isCustom && <span className="chip chip-gold !px-1.5 !py-0.5 !text-[8px]">Custom</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-400">
                    <span>{p.country}</span>
                    <span className="text-slate-600">·</span>
                    <span className={tierCls}>{p.tier}</span>
                    <span className="text-slate-600">·</span>
                    <span>{p.nationality}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <RoleBadge role={p.primaryRole} className="!px-1.5 !py-0.5 !text-[9px]" />
                    <span className="truncate text-[9px] font-bold uppercase tracking-wide text-gold-300/90">{p.playStyle}</span>
                    <span className="mono text-[11px] font-bold text-gold-300">{money(p.basePrice)}</span>
                    <span className="mono ml-auto text-[11px] font-bold text-slate-200">{p.overall}<span className="text-[9px] font-medium text-slate-500"> OVR</span></span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggle(p.id)}
                    aria-label={inPool ? `Exclude ${p.name} from pool` : `Include ${p.name} in pool`}
                    title={inPool ? 'In auction pool — click to exclude' : 'Excluded — click to include'}
                    className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                      inPool ? 'border-pitch-400/50 bg-pitch-400/15 text-pitch-300 hover:bg-pitch-400/25' : 'border-white/10 bg-white/[0.04] text-slate-500 hover:border-pitch-400/40 hover:text-pitch-300'
                    }`}
                  >
                    {inPool ? <Check size={15} strokeWidth={3} /> : <Plus size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModal({ mode: 'edit', player: p })}
                    aria-label={`Edit ${p.name}`}
                    title="Edit ratings and base price"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-400 transition hover:border-white/25 hover:text-white"
                  >
                    <Edit3 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="panel-soft flex items-start gap-2.5 p-4 text-[11px] leading-relaxed text-slate-500">
        <RefreshCw size={14} className="mt-0.5 shrink-0 text-slate-400" />
        <p>
          Editing a roster player changes only this room’s copy. Excluded players stay in the roster and can be re-included at any time before the auction starts. The auction presents players
          roughly by tier (Marquee first), with a seeded shuffle inside small blocks. Ratings are gameplay values, not official statistics.
        </p>
      </div>

      {modal && (
        <PlayerFormModal
          open={!!modal}
          mode={modal.mode}
          player={modal.player}
          onClose={() => setModal(null)}
          onSaved={afterModalSave}
        />
      )}
      <span className="hidden">
        <X size={1} />
      </span>
    </div>
  );
}
