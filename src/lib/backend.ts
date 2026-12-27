import type {
  ApiError,
  Command,
  CreateRoomInput,
  JoinRoomInput,
  RoomState,
  SessionUser,
} from '../../shared/types';

export class ApiClientError extends Error {
  code: string;
  status: number;
  state?: RoomState;
  constructor(code: string, message: string, status = 0, state?: RoomState) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.state = state;
  }
}

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface GameBackend {
  kind: 'local' | 'supabase';
  initSession(name?: string): Promise<SessionUser>;
  createRoom(input: CreateRoomInput): Promise<{ code: string; state: RoomState }>;
  joinRoom(code: string, input: JoinRoomInput): Promise<RoomState>;
  getState(code: string): Promise<RoomState>;
  sendCommand(code: string, command: Command): Promise<RoomState>;
  leaveRoom(code: string): Promise<void>;
  subscribe(code: string, onHint: () => void, onStatus: (status: ConnectionStatus) => void, onState?: (state: RoomState) => void): () => void;
  rememberName?(name: string): void;
  currentUser(): SessionUser | null;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiClientError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong. Please try again.';
}

export function isApiError(e: unknown): e is ApiClientError {
  return e instanceof ApiClientError;
}

export type { ApiError };
