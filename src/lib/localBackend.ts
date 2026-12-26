import type { Command, CreateRoomInput, JoinRoomInput, RoomState, SessionUser } from '../../shared/types';
import { ApiClientError, type ConnectionStatus, type GameBackend } from './backend';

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

  private async parseError(res: Response): Promise<ApiClientError> {
    let payload: { error?: { code?: string; message?: string }; state?: RoomState } | null = null;
    try {
      payload = (await res.json()) as { error?: { code?: string; message?: string }; state?: RoomState };
    } catch {
      payload = null;
    }
    return new ApiClientError(
      payload?.error?.code ?? `HTTP_${res.status}`,
      payload?.error?.message ?? `Request failed (${res.status}). Please try again.`,
      res.status,
      payload?.state,
    );
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(path, init);
    } catch {
      throw new ApiClientError('NETWORK', 'Cannot reach the game server. Check that the server is running and try again.');
    }
    if (!res.ok) throw await this.parseError(res);
    return (await res.json()) as T;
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

  subscribe(code: string, onHint: () => void, onStatus: (status: ConnectionStatus) => void): () => void {
    const upper = code.toUpperCase();
    let closed = false;
    let source: EventSource | null = null;
    onStatus('connecting');

    // Server-Sent Events give instant updates; a slow poll is a safety net.
    const connect = () => {
      if (closed) return;
      this.ensureToken().then((token) => {
        if (closed) return;
        source = new EventSource(`/api/rooms/${encodeURIComponent(upper)}/events?token=${encodeURIComponent(token ?? '')}`);
        source.addEventListener('hello', () => {
          if (!closed) onStatus('live');
          onHint();
        });
        source.addEventListener('update', () => {
          if (!closed) onStatus('live');
          onHint();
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
