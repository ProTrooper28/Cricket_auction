import { useEffect, useRef, useState } from 'react';
import { serverNow } from '../lib/serverClock';

/** A ticking clock aligned to the game server clock, for authoritative countdowns. */
export function useServerNow(intervalMs = 100, active = true): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    setTick((n) => n + 1);
    const id = window.setInterval(() => setTick((n) => n + 1), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, active]);
  return serverNow();
}

/** A ticking clock for countdowns and playback. */
export function useNow(intervalMs = 100, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, active]);
  return now;
}

/** Stable interval callback that always sees the latest values. */
export function useInterval(callback: () => void, delay: number | null): void {
  const saved = useRef(callback);
  useEffect(() => {
    saved.current = callback;
  }, [callback]);
  useEffect(() => {
    if (delay === null) return;
    const id = window.setInterval(() => saved.current(), delay);
    return () => window.clearInterval(id);
  }, [delay]);
}
