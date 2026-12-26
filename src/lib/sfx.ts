/**
 * Tiny Web Audio synthesizer for the auctioneer and match sounds.
 * No audio files are needed, so the app works offline and installs instantly.
 */

export type SfxName =
  | 'click'
  | 'bid'
  | 'sold'
  | 'unsold'
  | 'whoosh'
  | 'four'
  | 'six'
  | 'wicket'
  | 'trophy'
  | 'tick'
  | 'countdown';

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return ctx;
  } catch {
    return null;
  }
}

function tone(audio: AudioContext, freq: number, start: number, duration: number, type: OscillatorType, gainValue: number, freqEnd?: number) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + Math.min(0.02, duration * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

function noise(audio: AudioContext, start: number, duration: number, gainValue: number, lowpass = 1200) {
  const frames = Math.floor(audio.sampleRate * duration);
  const buffer = audio.createBuffer(1, frames, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, 2);
  const src = audio.createBufferSource();
  src.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = lowpass;
  const gain = audio.createGain();
  gain.gain.value = gainValue;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(audio.destination);
  src.start(start);
}

export function playSfx(name: SfxName, muted: boolean): void {
  if (muted) return;
  const audio = getCtx();
  if (!audio) return;
  const t = audio.currentTime + 0.01;
  try {
    switch (name) {
      case 'click':
        tone(audio, 620, t, 0.05, 'triangle', 0.05);
        break;
      case 'tick':
        tone(audio, 920, t, 0.035, 'square', 0.025);
        break;
      case 'countdown':
        tone(audio, 1180, t, 0.06, 'square', 0.035);
        break;
      case 'bid':
        tone(audio, 540, t, 0.09, 'triangle', 0.09, 760);
        tone(audio, 820, t + 0.075, 0.12, 'triangle', 0.07, 1040);
        break;
      case 'whoosh':
        noise(audio, t, 0.22, 0.05, 900);
        tone(audio, 220, t, 0.22, 'sine', 0.035, 440);
        break;
      case 'sold':
        // Auctioneer's gavel and a bright three-note fanfare.
        noise(audio, t, 0.08, 0.16, 500);
        tone(audio, 120, t, 0.16, 'sine', 0.22, 60);
        noise(audio, t + 0.26, 0.07, 0.12, 500);
        tone(audio, 523.25, t + 0.3, 0.42, 'triangle', 0.075);
        tone(audio, 659.25, t + 0.38, 0.45, 'triangle', 0.07);
        tone(audio, 783.99, t + 0.46, 0.6, 'triangle', 0.08);
        tone(audio, 1046.5, t + 0.54, 0.55, 'sine', 0.055);
        break;
      case 'unsold':
        tone(audio, 330, t, 0.18, 'sawtooth', 0.055, 260);
        tone(audio, 240, t + 0.18, 0.26, 'sawtooth', 0.05, 120);
        break;
      case 'four':
        noise(audio, t, 0.14, 0.06, 1800);
        tone(audio, 560, t, 0.16, 'triangle', 0.085, 840);
        tone(audio, 880, t + 0.12, 0.22, 'triangle', 0.06, 990);
        break;
      case 'six':
        noise(audio, t, 0.18, 0.08, 2400);
        tone(audio, 440, t, 0.16, 'sawtooth', 0.045, 880);
        tone(audio, 760, t + 0.1, 0.22, 'triangle', 0.08, 1320);
        tone(audio, 1320, t + 0.24, 0.35, 'triangle', 0.07, 1600);
        break;
      case 'wicket':
        noise(audio, t, 0.12, 0.16, 700);
        tone(audio, 160, t, 0.3, 'sawtooth', 0.11, 70);
        tone(audio, 420, t + 0.04, 0.2, 'square', 0.035, 260);
        break;
      case 'trophy':
        noise(audio, t, 0.25, 0.07, 2200);
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, i) => {
          tone(audio, n, t + 0.08 + i * 0.12, 0.48, 'triangle', 0.075);
          tone(audio, n / 2, t + 0.08 + i * 0.12, 0.46, 'sine', 0.045);
        });
        break;
      default:
        break;
    }
  } catch {
    // Audio is cosmetic; never let it break gameplay.
  }
}
