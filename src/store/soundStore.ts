import { create } from 'zustand';

const KEY = 'caa_sound_muted_v1';

function initialMuted(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

interface SoundStore {
  muted: boolean;
  toggle: () => void;
  setMuted: (muted: boolean) => void;
}

export const useSoundStore = create<SoundStore>((set, get) => ({
  muted: initialMuted(),
  toggle: () => {
    const next = !get().muted;
    set({ muted: next });
    try {
      window.localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      // ignore storage failures
    }
  },
  setMuted: (muted) => set({ muted }),
}));
