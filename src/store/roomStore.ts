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
let retryTimer: number | null = null;
let visibilityHandler: (() => void) | null = null;
let inFlight = false;
let queuedRefresh = false;

function clearRetryTimer() {
  if (retryTimer !== null) {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function cleanupSubscription() {
  unsubscribe?.();
  unsubscribe = null;
  subscribedCode = null;
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  clearRetryTimer();
  queuedRefresh = false;
  if (visibilityHandler && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = null;
  }
}

export const useRoomStore = create<RoomStore>((set, get) => {
  const applyState = (incoming: RoomState, force = false) => {
    if (incoming.code !== get().code) return;
    const current = get().state;
    if (current && incoming.code === current.code) {
      // Never let a slow response or a rejected command's snapshot roll the room backwards.
      if (incoming.version < current.version) return;
      // A version number identifies one exact snapshot. Skip equal versions too,
      // so polling and duplicate live hints do not re-render the whole page.
      if (!force && incoming.version === current.version) {
        if (get().connection !== 'live') set({ connection: 'live' });
        return;
      }
    }
    clearRetryTimer();
    set({ state: incoming, loading: false, error: null, errorCode: null, connection: 'live' });
  };

  const scheduleRefresh = (code: string) => {
    if (get().code !== code) return;
    if (refreshTimer !== null) return;
    // Coalesce bursts of live hints (for example 4-5 friends bidding together)
    // into one state fetch.
    refreshTimer = window.setTimeout(() => {
      refreshTimer = null;
      void get().refresh(code);
    }, 100);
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
      const apiError = e instanceof ApiClientError ? e : null;
      if (apiError) {
        set({ loading: false, error: apiError.message, errorCode: apiError.code });
      } else {
        set({ loading: false, error: errorMessage(e), errorCode: 'UNKNOWN' });
      }
      const fatal = apiError && (apiError.status === 403 || apiError.status === 404);
      if (!fatal) {
        if (get().connection === 'live' || get().connection === 'connecting') set({ connection: 'reconnecting' });
        // Keep trying in the background so a brief network drop does not freeze the room.
        clearRetryTimer();
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          if (get().code === code) void get().refresh(code);
        }, 2000);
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
          (state) => {
            // Apply the pushed snapshot immediately; version guards prevent stale rollbacks.
            if (get().code === code) applyState(state);
          },
        );
      }
      if (!visibilityHandler && typeof document !== 'undefined') {
        visibilityHandler = () => {
          if (document.visibilityState !== 'visible') return;
          const active = get().code;
          // A background tab may have missed live hints; sync at once when the player returns.
          if (active) void get().refresh(active);
        };
        document.addEventListener('visibilitychange', visibilityHandler);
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
          // Use the fresh authoritative snapshot from the server, but never roll back a newer one.
          if (e.state && get().code === code) applyState(e.state, true);
          if (get().code === code) scheduleRefresh(code);
          throw e;
        }
        if (get().code === code) scheduleRefresh(code);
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
