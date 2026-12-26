import { create } from 'zustand';
import type { SessionUser } from '../../shared/types';
import { getBackend, backendKindLabel } from '../lib/backendFactory';
import { errorMessage } from '../lib/backend';

interface AppStore {
  user: SessionUser | null;
  loading: boolean;
  ready: boolean;
  error: string | null;
  backendKind: 'local' | 'supabase';
  backendLabel: string;
  init: () => Promise<void>;
  refreshSession: (name?: string) => Promise<SessionUser>;
  setUser: (user: SessionUser | null) => void;
}

let initPromise: Promise<void> | null = null;

export const useAppStore = create<AppStore>((set, get) => ({
  user: null,
  loading: false,
  ready: false,
  error: null,
  backendKind: getBackend().kind,
  backendLabel: backendKindLabel(),
  init: async () => {
    if (get().ready) return;
    if (initPromise) return initPromise;
    set({ loading: true, error: null });
    initPromise = (async () => {
      try {
        const user = await getBackend().initSession();
        set({ user, loading: false, ready: true, error: null });
      } catch (e) {
        set({ loading: false, ready: false, error: errorMessage(e) });
      } finally {
        initPromise = null;
      }
    })();
    return initPromise;
  },
  refreshSession: async (name?: string) => {
    set({ loading: true, error: null });
    try {
      const user = await getBackend().initSession(name);
      set({ user, loading: false, ready: true, error: null });
      return user;
    } catch (e) {
      set({ loading: false, error: errorMessage(e) });
      throw e;
    }
  },
  setUser: (user) => set({ user }),
}));
