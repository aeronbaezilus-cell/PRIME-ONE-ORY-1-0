import { Track } from '../types/music';

// Helper to generate a realistic audio density waveform (normalized between 0.15 and 0.98)
export function generateRealisticWaveform(seed: string, barCount = 36): number[] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }

  const bars: number[] = [];
  const freq1 = 1.8 + Math.abs((hash % 7) * 0.3);
  const freq2 = 4.2 + Math.abs(((hash >> 3) % 9) * 0.4);

  for (let i = 0; i < barCount; i++) {
    const t = i / (barCount - 1);
    const envelope = Math.sin(t * Math.PI) * 0.65 + 0.35;
    const wave1 = Math.sin(t * Math.PI * freq1);
    const wave2 = Math.cos(t * Math.PI * freq2) * 0.4;
    const noise = (((hash * (i + 13)) % 100) / 100 - 0.5) * 0.25;

    let amp = (0.5 + wave1 * 0.3 + wave2 * 0.2 + noise) * envelope;
    amp = Math.max(0.12, Math.min(0.98, amp));
    bars.push(Number(amp.toFixed(3)));
  }
  return bars;
}

// Clean start: no pre-loaded AI or demo soundtracks
export const INITIAL_TRACKS: Track[] = [];
