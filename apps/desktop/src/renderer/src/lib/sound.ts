let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine'
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const now = ctx.currentTime + startOffset;

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * Plays a gentle synthesized starry chime using Web Audio API (zero audio files needed).
 */
export function playPetSound(kind: 'done' | 'error' | 'pat'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (kind === 'done') {
    // Pleasant ascending crystal chime (C6 -> E6 -> G6)
    playTone(ctx, 1046.5, 0, 0.24, 0.09, 'sine');
    playTone(ctx, 1318.5, 0.09, 0.28, 0.08, 'sine');
    playTone(ctx, 1567.98, 0.18, 0.42, 0.09, 'triangle');
  } else if (kind === 'error') {
    // Soft gentle descending two-note alert
    playTone(ctx, 523.25, 0, 0.18, 0.09, 'triangle');
    playTone(ctx, 392.0, 0.13, 0.28, 0.09, 'triangle');
  } else if (kind === 'pat') {
    // Tiny cute sparkle ping
    playTone(ctx, 1396.91, 0, 0.14, 0.06, 'sine');
    playTone(ctx, 1760.0, 0.06, 0.18, 0.05, 'sine');
  }
}
