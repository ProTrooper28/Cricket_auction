/**
 * Game server clock alignment.
 *
 * Auction timestamps (timerEndsAt, sold/unsold holds) are created by the game
 * server. Comparing them against the device clock breaks when a device clock is
 * ahead or behind, which makes countdowns show zero and locks the bid button.
 * Every backend response carries `serverNow`; we keep an offset so the UI
 * always compares server timestamps against the server's clock.
 */
let offsetMs = 0;
let synced = false;

export function syncServerClock(serverNow: number, requestSentAt: number, responseReceivedAt: number): void {
  if (!Number.isFinite(serverNow) || serverNow <= 0) return;
  const midpoint = requestSentAt + (responseReceivedAt - requestSentAt) / 2;
  offsetMs = serverNow - midpoint;
  synced = true;
}

/** Current time on the game server, ticking at the local rate. */
export function serverNow(): number {
  return Date.now() + offsetMs;
}

export function serverClockSynced(): boolean {
  return synced;
}

export function resetServerClock(): void {
  offsetMs = 0;
  synced = false;
}
