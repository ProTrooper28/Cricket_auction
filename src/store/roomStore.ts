import { create } from 'zustand';
import type { Command, RoomState } from '../../shared/types';
import { getBackend } from '../lib/backendFactory';
import { ApiClientError, errorMessage, type ConnectionStatus } from '../lib/backend';

interface RoomStore {
  code: string | null;
  state: RoomState | null;
  loading: boolean;
  error: string | null;
  errorCode: string | null;
  connection: ConnectionStatus;
  startRoom: (code: string) => void;
  stopRoom: (code?: string) => void;
  refresh: (code?: string) => Promise<void>;
  execute: (command: Command) => Promise<RoomState>;
  setState: (state: RoomState | null) => void;
  clearError: () => void;
  clear: () => void;
}

let subscribedCode: string | null = null;
let unsubscribe: (() => void) | null = null;
let refreshTimer: number | null = null;
let inFlight = false;
let queuedRefresh = false;

function cleanupSubscription() {
  unsubscribe?.();
  unsubscribe = null;
  subscribedCode = null;
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

export const useRoomStore = create<RoomStore>((set, get) => {
  const applyState = (incoming: RoomState, force = false) => {
    if (incoming.code !== get().code) return;
    const current = get().state;
    // A version number identifies one exact snapshot. Skip equal versions too,
    // so polling and duplicate live hints do not re-render the whole page.
    if (!force && current && incoming.code === current.code && incoming.version <= current.version) return;
    set({ state: incoming, loading: false, error: null, errorCode: null });
  };

  const scheduleRefresh = (code: string) => {
    if (get().code !== code) return;
    if (refreshTimer !== null) return;
    // Coalesce bursts of live hints (for example 4-5 friends bidding together)
    // into one state fetch.
    refreshTimer = window.setTimeout(() => {
      refreshTimer = null;
      void get().refresh(code);
    }, 120);
  };

  const refresh = async (codeArg?: string) => {
    const code = (codeArg ?? get().code)?.toUpperCase();
    if (!code) return;
    if (inFlight) {
      queuedRefresh = true;
      return;
    }
    inFlight = true;
    try {
      const incoming = await getBackend().getState(code);
      applyState(incoming);
    } catch (e) {
      if (get().code !== code) return;
      if (e instanceof ApiClientError) {
        set({ loading: false, error: e.message, errorCode: e.code });
      } else {
        set({ loading: false, error: errorMessage(e), errorCode: 'UNKNOWN' });
      }
    } finally {
      inFlight = false;
      if (queuedRefresh) {
        queuedRefresh = false;
        const currentCode = get().code;
        if (currentCode) scheduleRefresh(currentCode);
      }
    }
  };

  return {
    code: null,
    state: null,
    loading: false,
    error: null,
    errorCode: null,
    connection: 'connecting',

    startRoom: (rawCode) => {
      const code = rawCode.toUpperCase();
      const currentCode = get().code;
      if (currentCode !== code) {
        cleanupSubscription();
        set({ code, state: null, loading: true, error: null, errorCode: null, connection: 'connecting' });
      } else {
        set({ loading: get().state ? get().loading : true, error: null, errorCode: null });
      }
      if (subscribedCode !== code) {
        cleanupSubscription();
        subscribedCode = code;
        unsubscribe = getBackend().subscribe(
          code,
          () => scheduleRefresh(code),
          (status) => {
            if (get().code === code) set({ connection: status });
          },
        );
      }
      void get().refresh(code);
    },

    stopRoom: (rawCode) => {
      const code = rawCode?.toUpperCase();
      if (code && get().code !== code) return;
      cleanupSubscription();
    },

    refresh: (code) => refresh(code),

    execute: async (command) => {
      const code = get().code;
      if (!code) throw new ApiClientError('NO_ROOM', 'No room is open.');
      try {
        const incoming = await getBackend().sendCommand(code, command);
        applyState(incoming);
        return incoming;
      } catch (e) {
        if (e instanceof ApiClientError) {
          if (e.state && get().code === code) applyState(e.state, true);
          throw e;
        }
        throw new ApiClientError('UNKNOWN', errorMessage(e));
      }
    },

    setState: (state) => set({ state, loading: false, error: null, errorCode: null }),

    clearError: () => set({ error: null, errorCode: null }),

    clear: () => {
      cleanupSubscription();
      set({ code: null, state: null, loading: false, error: null, errorCode: null, connection: 'connecting' });
    },
  };
});
