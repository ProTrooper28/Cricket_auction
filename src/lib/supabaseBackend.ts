import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Command, CreateRoomInput, JoinRoomInput, RoomState, SessionUser } from '../../shared/types';
import { ApiClientError, type ConnectionStatus, type GameBackend } from './backend';
import { syncServerClock } from './serverClock';

/**
 * Supabase backend.
 * Auth: anonymous Supabase Auth sessions (one per browser tab via sessionStorage,
 * so friends can use different tabs on one computer to test multiplayer).
 * State + validation: the `game` Edge Function, using the same shared rules engine
 * as the local server. Bids, budgets, squads and match results are never trusted
 * from the browser. Realtime: Postgres changes on public.auction_rooms, filtered
 * by room code and protected by Row Level Security.
 */
export class SupabaseBackend implements GameBackend {
  kind = 'supabase' as const;
  private client: SupabaseClient;
  private user: SessionUser | null = null;

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey, {
      auth: {
        storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }

  private async invoke<T>(body: Record<string, unknown>): Promise<T> {
    let result: Awaited<ReturnType<SupabaseClient['functions']['invoke']>>;
    const sentAt = Date.now();
    try {
      result = await this.client.functions.invoke('game', { body });
    } catch {
      throw new ApiClientError('NETWORK', 'Cannot reach Supabase. Check your connection and project keys.');
    }
    const receivedAt = Date.now();
    const { data, error } = result;
    if (error) {
      let payload: { error?: { code?: string; message?: string }; state?: RoomState; serverNow?: number } | null = null;
      try {
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') payload = await ctx.json();
      } catch {
        payload = null;
      }
      if (payload && typeof payload.serverNow === 'number') syncServerClock(payload.serverNow, sentAt, receivedAt);
      const code = payload?.error?.code ?? 'FUNCTION_ERROR';
      const message =
        payload?.error?.message ??
        (error instanceof Error ? error.message : 'The game function failed. Make sure the "game" Edge Function is deployed.');
      throw new ApiClientError(code, message, 400, payload?.state);
    }
    if (data && typeof data === 'object' && typeof (data as { serverNow?: number }).serverNow === 'number') {
      syncServerClock((data as { serverNow: number }).serverNow, sentAt, receivedAt);
    }
    if (data && typeof data === 'object' && 'error' in data && (data as { error?: { message?: string } }).error) {
      const d = data as { error: { code?: string; message?: string }; state?: RoomState };
      throw new ApiClientError(d.error.code ?? 'FUNCTION_ERROR', d.error.message ?? 'Request rejected.', 400, d.state);
    }
    return data as T;
  }

  async initSession(name?: string): Promise<SessionUser> {
    const { data: sessionData } = await this.client.auth.getSession();
    if (!sessionData.session) {
      const { error } = await this.client.auth.signInAnonymously({
        options: { data: { display_name: name || 'Guest' } },
      });
      if (error) {
        throw new ApiClientError(
          'AUTH_FAILED',
          `Supabase sign-in failed: ${error.message}. Enable Anonymous Sign-Ins in Supabase Auth settings.`,
        );
      }
    }
    const res = await this.invoke<{ user: SessionUser }>({ action: 'session', name });
    this.user = res.user;
    return res.user;
  }

  rememberName(name: string): void {
    if (this.user) this.user = { ...this.user, name };
  }

  currentUser(): SessionUser | null {
    return this.user;
  }

  async createRoom(input: CreateRoomInput): Promise<{ code: string; state: RoomState }> {
    return this.invoke<{ code: string; state: RoomState }>({ action: 'create_room', input });
  }

  async joinRoom(code: string, input: JoinRoomInput): Promise<RoomState> {
    const res = await this.invoke<{ state: RoomState }>({ action: 'join_room', code: code.toUpperCase(), input });
    return res.state;
  }

  async getState(code: string): Promise<RoomState> {
    const res = await this.invoke<{ state: RoomState }>({ action: 'get_state', code: code.toUpperCase() });
    return res.state;
  }

  async sendCommand(code: string, command: Command): Promise<RoomState> {
    const res = await this.invoke<{ state: RoomState }>({ action: 'command', code: code.toUpperCase(), command });
    return res.state;
  }

  async leaveRoom(code: string): Promise<void> {
    await this.invoke({ action: 'leave_room', code: code.toUpperCase() });
  }

  subscribe(code: string, onHint: () => void, onStatus: (status: ConnectionStatus) => void, onState?: (state: RoomState) => void): () => void {
    const upper = code.toUpperCase();
    let closed = false;
    onStatus('connecting');
    const channel = this.client
      .channel(`auction-room:${upper}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'auction_rooms', filter: `code=eq.${upper}` },
        (payload) => {
          if (closed) return;
          onStatus('live');
          const next = (payload?.new as { state?: RoomState } | null)?.state;
          // The committed snapshot travels in the row update, so we can apply it
          // directly instead of paying for another Edge Function round trip.
          if (next && typeof next.version === 'number' && onState) {
            onState(next);
          } else {
            onHint();
          }
        },
      )
      .subscribe((status) => {
        if (closed) return;
        if (status === 'SUBSCRIBED') {
          onStatus('live');
          onHint();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          onStatus('reconnecting');
        }
      });
    // Polling fallback keeps reconnecting clients in sync even if Realtime is blocked.
    const poll = window.setInterval(() => {
      if (!closed) onHint();
    }, 2000);
    return () => {
      closed = true;
      window.clearInterval(poll);
      void this.client.removeChannel(channel);
    };
  }
}
