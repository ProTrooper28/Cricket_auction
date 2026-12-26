import { useEffect } from 'react';
import { useRoomStore } from '../store/roomStore';

/** Starts the room subscription and returns authoritative room state + actions. */
export function useRoom(code: string | undefined) {
  const upper = (code ?? '').toUpperCase();
  const state = useRoomStore((s) => s.state);
  const loading = useRoomStore((s) => s.loading);
  const error = useRoomStore((s) => s.error);
  const errorCode = useRoomStore((s) => s.errorCode);
  const connection = useRoomStore((s) => s.connection);
  const startRoom = useRoomStore((s) => s.startRoom);
  const stopRoom = useRoomStore((s) => s.stopRoom);
  const refresh = useRoomStore((s) => s.refresh);
  const execute = useRoomStore((s) => s.execute);

  useEffect(() => {
    if (!upper) return;
    startRoom(upper);
    return () => stopRoom(upper);
  }, [upper, startRoom, stopRoom]);

  const current = state && state.code === upper ? state : null;
  return { state: current, loading: current ? false : loading, error: current ? null : error, errorCode: current ? null : errorCode, connection, refresh, execute };
}
