import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Command, CreateRoomInput, JoinRoomInput, RoomState, SessionUser } from '../shared/types';
import {
  CommandError,
  applyCommand,
  createRoomState,
  generateRoomCode,
  joinRoomState,
} from '../shared/commands';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || (IS_PROD ? 3000 : 8787);
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const DIST_DIR = path.join(ROOT, 'dist');

interface DbUser {
  id: string;
  name: string;
  createdAt: number;
}

interface DbShape {
  users: Record<string, DbUser>;
  sessions: Record<string, string>; // token -> userId
  rooms: Record<string, RoomState>;
}

function loadDb(): DbShape {
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as DbShape;
      return { users: parsed.users ?? {}, sessions: parsed.sessions ?? {}, rooms: parsed.rooms ?? {} };
    }
  } catch (e) {
    console.error('[db] Could not read db.json, starting with an empty database.', e);
  }
  return { users: {}, sessions: {}, rooms: {} };
}

const db: DbShape = loadDb();
fs.mkdirSync(DATA_DIR, { recursive: true });

function saveDb(): void {
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cleanName(value: unknown, fallback = 'Guest'): string {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s.length >= 2 && s.length <= 24 ? s : fallback;
}

// ---------------------------------------------------------------------------
// SSE subscribers
// ---------------------------------------------------------------------------

const subscribers = new Map<string, Set<ServerResponse>>();

function broadcast(code: string, room: RoomState): void {
  const set = subscribers.get(code);
  if (!set) return;
  // Push the full committed snapshot so clients do not need another request.
  const payload = JSON.stringify({ code, version: room.version, updatedAt: room.updatedAt, state: room, at: Date.now() });
  for (const res of set) {
    try {
      res.write(`event: update\ndata: ${payload}\n\n`);
    } catch {
      // Connection is cleaned up by the close handler.
    }
  }
}

function persistChanged(room: RoomState, now = Date.now()): RoomState {
  room.version = (room.version ?? 0) + 1;
  room.updatedAt = now;
  db.rooms[room.code] = room;
  saveDb();
  broadcast(room.code, room);
  return room;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function cors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  // Every API response carries the server clock so clients can align timers.
  const payload =
    body && typeof body === 'object' && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>), serverNow: Date.now() }
      : body;
  const data = JSON.stringify(payload);
  cors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}

function sendError(res: ServerResponse, status: number, code: string, message: string, details?: unknown): void {
  sendJson(res, status, { error: { code, message, ...(details !== undefined ? { details } : {}) } });
}

async function readBody(req: IncomingMessage, limit = 2_000_000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new CommandError('PAYLOAD_TOO_LARGE', 'Request body is too large.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new CommandError('BAD_JSON', 'Request body is not valid JSON.', 400));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function tokenFromReq(req: IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  return match ? match[1].trim() : null;
}

function authUser(req: IncomingMessage): { token: string; user: DbUser } | null {
  const token = tokenFromReq(req);
  if (!token) return null;
  const userId = db.sessions[token];
  if (!userId) return null;
  const user = db.users[userId];
  if (!user) return null;
  return { token, user };
}

function publicUser(user: DbUser): SessionUser {
  return { id: user.id, name: user.name };
}

function getRoom(code: string): RoomState | null {
  return db.rooms[String(code ?? '').toUpperCase()] ?? null;
}

function requireRoomParticipant(room: RoomState, user: DbUser): void {
  if (!room.franchises.some((f) => f.userId === user.id)) {
    throw new CommandError('FORBIDDEN', 'You are not a participant in this private room.', 403);
  }
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const method = req.method ?? 'GET';
  const pathname = url.pathname;

  if (method === 'OPTIONS') {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, mode: 'local', rooms: Object.keys(db.rooms).length, now: Date.now() });
    return;
  }

  // Session bootstrap: a tab keeps its own token in sessionStorage.
  if (method === 'POST' && pathname === '/api/session') {
    const body = (await readBody(req)) as { name?: string };
    let token = tokenFromReq(req);
    let user: DbUser | undefined;
    if (token && db.sessions[token]) {
      user = db.users[db.sessions[token]];
    }
    let created = false;
    if (!user) {
      token = token && token.length >= 16 ? token : randomUUID();
      user = { id: `u_${randomUUID().slice(0, 12)}`, name: cleanName(body.name, 'Guest'), createdAt: Date.now() };
      db.users[user.id] = user;
      db.sessions[token] = user.id;
      created = true;
      saveDb();
    } else if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      const nextName = cleanName(body.name, user.name);
      if (nextName !== user.name) {
        user.name = nextName;
        saveDb();
      }
    }
    sendJson(res, 200, { token, user: publicUser(user), created });
    return;
  }

  if (method === 'POST' && pathname === '/api/rooms') {
    const auth = authUser(req);
    if (!auth) return sendError(res, 401, 'UNAUTHORIZED', 'Start a session first.');
    const body = (await readBody(req)) as { input?: CreateRoomInput };
    const input = body.input;
    if (!input) return sendError(res, 400, 'VALIDATION', 'Room details are required.');
    let code = generateRoomCode();
    let tries = 0;
    while (db.rooms[code] && tries < 20) {
      code = generateRoomCode();
      tries++;
    }
    if (db.rooms[code]) return sendError(res, 500, 'CODE_COLLISION', 'Could not create a room code. Try again.');
    const now = Date.now();
    const room = createRoomState(code, input, publicUser(auth.user), now);
    auth.user.name = room.hostName;
    const saved = persistChanged(room, now);
    sendJson(res, 201, { code, state: saved });
    return;
  }

  if (method === 'POST' && pathname === '/api/rooms/join') {
    const auth = authUser(req);
    if (!auth) return sendError(res, 401, 'UNAUTHORIZED', 'Start a session first.');
    const body = (await readBody(req)) as { code?: string; input?: JoinRoomInput };
    const room = getRoom(body.code ?? '');
    if (!room) return sendError(res, 404, 'ROOM_NOT_FOUND', 'No room exists with that code.');
    const input = body.input;
    if (!input) return sendError(res, 400, 'VALIDATION', 'Team details are required.');
    const now = Date.now();
    const working = clone(room);
    const result = joinRoomState(working, publicUser(auth.user), input, now);
    let saved = room;
    if (result.changed) {
      auth.user.name = working.franchises.find((f) => f.userId === auth.user.id)?.ownerName ?? auth.user.name;
      saved = persistChanged(working, now);
    }
    sendJson(res, 200, { state: saved });
    return;
  }

  // /api/rooms/:code/... routes
  const roomMatch = /^\/api\/rooms\/([A-Za-z0-9]+)(?:\/(events|command|leave))?$/.exec(pathname);
  if (roomMatch) {
    const code = roomMatch[1].toUpperCase();
    const sub = roomMatch[2] ?? '';
    const room = getRoom(code);
    if (!room) return sendError(res, 404, 'ROOM_NOT_FOUND', 'No room exists with that code.');

    if (method === 'GET' && sub === 'events') {
      // EventSource cannot send headers, so the tab token travels in the query string.
      const token = url.searchParams.get('token') ?? '';
      const userId = db.sessions[token];
      const user = userId ? db.users[userId] : undefined;
      if (!user || !room.franchises.some((f) => f.userId === user.id)) {
        return sendError(res, 403, 'FORBIDDEN', 'You are not a participant in this private room.');
      }
      cors(res);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: 1500\n\n`);
      res.write(`event: hello\ndata: ${JSON.stringify({ version: room.version, updatedAt: room.updatedAt, state: room })}\n\n`);
      let set = subscribers.get(code);
      if (!set) {
        set = new Set();
        subscribers.set(code, set);
      }
      set.add(res);
      req.on('close', () => {
        set?.delete(res);
        if (set && set.size === 0) subscribers.delete(code);
      });
      return;
    }

    const auth = authUser(req);
    if (!auth) return sendError(res, 401, 'UNAUTHORIZED', 'Start a session first.');
    try {
      requireRoomParticipant(room, auth.user);
    } catch (e) {
      if (e instanceof CommandError) return sendError(res, e.status, e.code, e.message);
      throw e;
    }

    if (method === 'GET' && !sub) {
      sendJson(res, 200, { state: room });
      return;
    }

    if (method === 'POST' && sub === 'command') {
      const body = (await readBody(req)) as { command?: Command };
      if (!body.command) return sendError(res, 400, 'VALIDATION', 'A command is required.');
      const now = Date.now();
      const working = clone(room);
      const user = publicUser(auth.user);
      try {
        const result = applyCommand(working, user, body.command, now);
        if (!result.changed) {
          sendJson(res, 200, { state: room, unchanged: true });
          return;
        }
        const saved = persistChanged(result.state, now);
        sendJson(res, 200, { state: saved });
      } catch (e) {
        if (e instanceof CommandError) {
          // Return the fresh authoritative state alongside the error so clients can resync.
          return sendJson(res, e.status, { error: { code: e.code, message: e.message }, state: room });
        }
        throw e;
      }
      return;
    }

    if (method === 'POST' && sub === 'leave') {
      // Leaving a lobby is the same as the host removing a participant, except a player can remove themselves.
      // To keep the host in control, self-leave is only allowed in the lobby.
      if (room.hostId === auth.user.id) return sendError(res, 400, 'HOST_CANNOT_LEAVE', 'The host cannot leave the room.');
      if (room.status !== 'lobby') return sendError(res, 409, 'NOT_LOBBY', 'You cannot leave after the auction has started.');
      const working = clone(room);
      working.franchises = working.franchises.filter((f) => f.userId !== auth.user.id);
      const idx = Object.keys(working.squads).find((fid) => !working.franchises.some((f) => f.id === fid));
      if (idx) delete working.squads[idx];
      const saved = persistChanged(working, Date.now());
      sendJson(res, 200, { state: saved });
      return;
    }

    return sendError(res, 404, 'NOT_FOUND', 'API route not found.');
  }

  return sendError(res, 404, 'NOT_FOUND', 'API route not found.');
}

// ---------------------------------------------------------------------------
// Static files (production build)
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req: IncomingMessage, res: ServerResponse, url: URL): void {
  if (!IS_PROD) {
    sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'API route not found. In development the UI is served by Vite on port 3000.' } });
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback for client-side routes.
    if (path.extname(pathname) !== '') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(503, { 'Content-Type': 'text/plain' });
    res.end('Build output not found. Run "npm run build" first.');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const isAsset = filePath.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

// ---------------------------------------------------------------------------
// Server and authoritative timer loop
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url);
    }
  } catch (e) {
    if (e instanceof CommandError) {
      if (!res.headersSent) sendError(res, e.status, e.code, e.message);
    } else {
      console.error('[server] Unhandled error:', e);
      if (!res.headersSent) sendError(res, 500, 'INTERNAL', 'Something went wrong on the server. Please try again.');
    }
    if (!res.writableEnded) res.end();
  }
});

/**
 * The server clock is authoritative. This loop resolves bid timers, SOLD/UNSOLD
 * holds, and moves the auction to the next player even if every browser is closed.
 */
function tick(): void {
  const now = Date.now();
  for (const room of Object.values(db.rooms)) {
    if (room.status !== 'auction') continue;
    const a = room.auction;
    if (a.paused || a.timerEndsAt === null || now < a.timerEndsAt) continue;
    if (a.phase !== 'bidding' && a.phase !== 'sold' && a.phase !== 'unsold') continue;
    try {
      const working = clone(room);
      const host: SessionUser = { id: working.hostId, name: working.hostName };
      const before = JSON.stringify({ phase: working.auction.phase, index: working.auction.index, nonce: working.auction.nonce });
      const result = applyCommand(working, host, { type: 'resolve_timer' }, now);
      const after = JSON.stringify({ phase: result.state.auction.phase, index: result.state.auction.index, nonce: result.state.auction.nonce });
      if (result.changed || before !== after) persistChanged(result.state, now);
    } catch (e) {
      console.error(`[timer] Room ${room.code}:`, e instanceof Error ? e.message : e);
    }
  }
}

setInterval(tick, 120).unref?.();

// Keep SSE connections alive through proxies.
setInterval(() => {
  for (const set of subscribers.values()) {
    for (const res of set) {
      try {
        res.write(`: keep-alive ${Date.now()}\n\n`);
      } catch {
        // closed connections are removed on 'close'
      }
    }
  }
}, 15_000).unref?.();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[cricket-auction-arena] ${IS_PROD ? 'production' : 'development'} API listening on http://0.0.0.0:${PORT}`);
  console.log(`[cricket-auction-arena] data file: ${DB_FILE}`);
});
