import type { Command, CreateRoomInput, JoinRoomInput, RoomState, SessionUser } from '../../shared/types';
import { ApiClientError, type ConnectionStatus, type GameBackend } from './backend';
import { syncServerClock } from './serverClock';

const TOKEN_KEY = 'caa_local_token_v1';

/**
 * Local multiplayer backend.
 * The browser talks to the bundled Node server (server/index.ts), which owns the
 * authoritative game state and resolves timers. Used when Supabase env vars are
 * not configured, so the app is playable immediately in this preview.
 */
export class LocalBackend implements GameBackend {
  kind = 'local' as const;
  private token: string | null = null;
  private user: SessionUser | null = null;

  private async ensureToken(): Promise<string | null> {
    if (this.token) return this.token;
    try {
      this.token = window.sessionStorage.getItem(TOKEN_KEY);
    } catch {
      this.token = null;
    }
    return this.token;
  }

  private saveToken(token: string): void {
    this.token = token;
    try {
      window.sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      // sessionStorage can be blocked by privacy settings; the in-memory token still works.
    }
  }

  private headers(hasBody = true): Record<string, string> {
    const h: Record<string, string> = {};
    if (hasBody) h['Content-Type'] = 'application/json';
    if (this.token) h.Authorization = `Bearer ${this.token}`;
    return h;
  }

  private errorFromPayload(
    payload: { error?: { code?: string; message?: string }; state?: RoomState } | null,
    status: number,
  ): ApiClientError {
    return new ApiClientError(
      payload?.error?.code ?? `HTTP_${status}`,
      payload?.error?.message ?? `Request failed (${status}). Please try again.`,
      status,
      payload?.state,
    );
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    const sentAt = Date.now();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      res = await fetch(path, { ...init, signal: controller.signal });
    } catch {
      throw new ApiClientError('NETWORK', 'Cannot reach the game server. Check that the server is running and try again.');
    } finally {
      window.clearTimeout(timeout);
    }
    const payload = (await res.json().catch(() => null)) as
      | (T & { serverNow?: number; error?: { code?: string; message?: string }; state?: RoomState })
      | null;
    const receivedAt = Date.now();
    if (payload && typeof payload === 'object' && typeof payload.serverNow === 'number') {
      syncServerClock(payload.serverNow, sentAt, receivedAt);
    }
    if (!res.ok) throw this.errorFromPayload(payload, res.status);
    return (payload ?? {}) as T;
  }

  async initSession(name?: string): Promise<SessionUser> {
    await this.ensureToken();
    const data = await this.request<{ token: string; user: SessionUser }>('/api/session', {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ name }),
    });
    this.saveToken(data.token);
    this.user = data.user;
    return data.user;
  }

  rememberName(name: string): void {
    if (this.user) this.user = { ...this.user, name };
  }

  currentUser(): SessionUser | null {
    return this.user;
  }

  async createRoom(input: CreateRoomInput): Promise<{ code: string; state: RoomState }> {
    return this.request<{ code: string; state: RoomState }>('/api/rooms', {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ input }),
    });
  }

  async joinRoom(code: string, input: JoinRoomInput): Promise<RoomState> {
    const data = await this.request<{ state: RoomState }>('/api/rooms/join', {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ code: code.toUpperCase(), input }),
    });
    return data.state;
  }

  async getState(code: string): Promise<RoomState> {
    const data = await this.request<{ state: RoomState }>(`/api/rooms/${encodeURIComponent(code.toUpperCase())}`, {
      method: 'GET',
      headers: this.headers(false),
    });
    return data.state;
  }

  async sendCommand(code: string, command: Command): Promise<RoomState> {
    const data = await this.request<{ state: RoomState }>(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/command`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ command }),
    });
    return data.state;
  }

  async leaveRoom(code: string): Promise<void> {
    await this.request(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/leave`, {
      method: 'POST',
      headers: this.headers(),
      body: '{}',
    });
  }

  subscribe(code: string, onHint: () => void, onStatus: (status: ConnectionStatus) => void, onState?: (state: RoomState) => void): () => void {
    const upper = code.toUpperCase();
    let closed = false;
    let source: EventSource | null = null;
    onStatus('connecting');

    const applyPushed = (raw: string) => {
      try {
        const data = JSON.parse(raw) as { state?: RoomState; version?: number };
        if (data?.state && typeof data.state.version === 'number' && onState) {
          onState(data.state);
          return;
        }
      } catch {
        // Fall back to a normal refetch if the pushed payload is not usable.
      }
      onHint();
    };

    // Server-Sent Events give instant updates; a slow poll is a safety net.
    const connect = () => {
      if (closed) return;
      this.ensureToken().then((token) => {
        if (closed) return;
        source = new EventSource(`/api/rooms/${encodeURIComponent(upper)}/events?token=${encodeURIComponent(token ?? '')}`);
        source.addEventListener('hello', (event) => {
          if (closed) return;
          onStatus('live');
          applyPushed((event as MessageEvent).data ?? '');
        });
        source.addEventListener('update', (event) => {
          if (closed) return;
          onStatus('live');
          applyPushed((event as MessageEvent).data ?? '');
        });
        source.onopen = () => {
          if (!closed) onStatus('live');
        };
        source.onerror = () => {
          if (!closed) onStatus('reconnecting');
        };
      });
    };
    connect();
    const poll = window.setInterval(() => {
      if (!closed) onHint();
    }, 4000);

    return () => {
      closed = true;
      window.clearInterval(poll);
      source?.close();
    };
  }
}
