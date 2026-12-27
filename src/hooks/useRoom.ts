import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useRoomStore } from '../store/roomStore';

/** Starts the room subscription and returns authoritative room state + actions. */
export function useRoom(code: string | undefined) {
  const upper = (code ?? '').toUpperCase();
  const navigate = useNavigate();
  const location = useLocation();
  const state = useRoomStore((s) => s.state);
  const loading = useRoomStore((s) => s.loading);
  const error = useRoomStore((s) => s.error);
  const errorCode = useRoomStore((s) => s.errorCode);
  const connection = useRoomStore((s) => s.connection);
  const startRoom = useRoomStore((s) => s.startRoom);
  const stopRoom = useRoomStore((s) => s.stopRoom);
  const refresh = useRoomStore((s) => s.refresh);
  const execute = useRoomStore((s) => s.execute);
  const lastStatus = useRef<string | null>(null);

  useEffect(() => {
    if (!upper) return;
    startRoom(upper);
    return () => stopRoom(upper);
  }, [upper, startRoom, stopRoom]);

  const current = state && state.code === upper ? state : null;

  // Keep every client on the same screen when the room phase changes.
  useEffect(() => {
    if (!current) return;
    if (lastStatus.current === current.status) return;
    lastStatus.current = current.status;
    const path = location.pathname;
    if (current.status === 'lobby' && !path.includes('/lobby/')) {
      navigate(`/lobby/${current.code}`, { replace: true });
    } else if (current.status === 'auction' && !path.includes('/auction/')) {
      navigate(`/auction/${current.code}`, { replace: true });
    } else if (current.status === 'auction_complete' && !path.includes('/results/') && !path.includes('/tournament/') && !path.includes('/match/')) {
      navigate(`/results/${current.code}`, { replace: true });
    } else if ((current.status === 'tournament' || current.status === 'complete') && !path.includes('/tournament/') && !path.includes('/match/') && !path.includes('/stats/')) {
      navigate(`/tournament/${current.code}`, { replace: true });
    }
  }, [current?.status, current?.code, location.pathname, navigate]);

  return { state: current, loading: current ? false : loading, error: current ? null : error, errorCode: current ? null : errorCode, connection, refresh, execute };
}
