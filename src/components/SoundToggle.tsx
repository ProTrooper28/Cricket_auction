import { Volume2, VolumeX } from 'lucide-react';
import { useSoundStore } from '../store/soundStore';
import { playSfx } from '../lib/sfx';

export function SoundToggle({ className = '' }: { className?: string }) {
  const muted = useSoundStore((s) => s.muted);
  const toggle = useSoundStore((s) => s.toggle);
  return (
    <button
      type="button"
      onClick={() => {
        toggle();
        if (muted) window.setTimeout(() => playSfx('click', false), 20);
      }}
      className={`btn btn-ghost btn-sm p-2 ${className}`}
      aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
      title={muted ? 'Sound off' : 'Sound on'}
    >
      {muted ? <VolumeX size={16} /> : <Volume2 size={16} className="text-pitch-300" />}
      <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound'}</span>
    </button>
  );
}
