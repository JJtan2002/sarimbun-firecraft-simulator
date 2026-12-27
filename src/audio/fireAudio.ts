/**
 * Procedural Web Audio campfire soundscape for cozy fire-making atmosphere:
 * - Soft low-pass brown-noise flame roar modulated by live fire wattage.
 * - Occasional crisp high-frequency wood pops / crackles proportional to
 *   active flaming and ember intensity.
 * Zero external audio assets; unlocks gracefully on first user gesture.
 */

let fireCtx: AudioContext | null = null;
let rumbleGain: GainNode | null = null;
let rumbleFilter: BiquadFilterNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = false;

function ensureFireAudio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!fireCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    fireCtx = new AudioCtx();

    // Create 2s looping brown-noise buffer for warm flame rumble
    const len = fireCtx.sampleRate * 2;
    const buffer = fireCtx.createBuffer(1, len, fireCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 3.2;
    }

    // Create short white-noise buffer for crackle pops
    noiseBuf = fireCtx.createBuffer(1, Math.floor(fireCtx.sampleRate * 0.04), fireCtx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i += 1) {
      nd[i] = Math.random() * 2 - 1;
    }

    const src = fireCtx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    rumbleFilter = fireCtx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 180;

    rumbleGain = fireCtx.createGain();
    rumbleGain.gain.value = 0;

    src.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(fireCtx.destination);
    src.start();
  }

  if (fireCtx.state === 'suspended') {
    // Do not throw if browser autoplay policy blocks until gesture
    fireCtx.resume().catch(() => {});
  }
  return fireCtx;
}

export function setFireAudioMuted(nextMuted: boolean): void {
  muted = nextMuted;
  if (muted && rumbleGain && fireCtx) {
    rumbleGain.gain.setTargetAtTime(0, fireCtx.currentTime, 0.08);
  }
}

export function isFireAudioMuted(): boolean {
  return muted;
}

/**
 * Updates continuous flame roar and probabilistically emits warm wood crackles.
 * Call from `useFrame` with clamped `dt`.
 */
export function updateFireAudio(
  totalWatts: number,
  flamingOrEmberCount: number,
  dt: number,
): void {
  if (muted) return;
  if (totalWatts < 20 && flamingOrEmberCount === 0) {
    if (rumbleGain && fireCtx) {
      rumbleGain.gain.setTargetAtTime(0, fireCtx.currentTime, 0.15);
    }
    return;
  }

  const ctx = ensureFireAudio();
  if (!ctx || ctx.state !== 'running' || !rumbleGain || !rumbleFilter) return;

  const intensity = Math.min(1, totalWatts / 2200);
  const now = ctx.currentTime;
  rumbleGain.gain.setTargetAtTime(0.02 + intensity * 0.14, now, 0.12);
  rumbleFilter.frequency.setTargetAtTime(140 + intensity * 260, now, 0.12);

  // Random warm wood crackles
  const crackleRatePerSec = Math.min(7, 0.6 + flamingOrEmberCount * 0.25);
  if (noiseBuf && Math.random() < crackleRatePerSec * dt) {
    const pop = ctx.createBufferSource();
    pop.buffer = noiseBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400 + Math.random() * 2800, now);
    bp.Q.setValueAtTime(1.6 + Math.random() * 2.0, now);

    const g = ctx.createGain();
    const peak = (0.04 + Math.random() * 0.09) * (0.45 + 0.55 * intensity);
    const dur = 0.008 + Math.random() * 0.018;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    pop.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    pop.start(now);
    pop.stop(now + dur + 0.004);
  }
}
