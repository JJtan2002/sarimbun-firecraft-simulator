/**
 * Procedural Web Audio Foley synthesizer for the Scout "Snap Test".
 * - Moisture < 25%: sharp, high-frequency crisp snap (dry deadwood).
 * - Moisture >= 25%: muted, low-frequency damp bend / thud (wet tropical wood).
 */

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Plays an audibly distinct Snap Test sound based on fuel moisture percentage.
 * Returns true if the wood snapped dry (< 25% moisture), false if damp.
 */
export function playSnapTestAudio(moisturePct: number): boolean {
  const isDry = moisturePct < 25;
  const ctx = getAudioContext();
  if (!ctx) return isDry;

  const now = ctx.currentTime;

  if (isDry) {
    const crackOffsets = [0, 0.012];
    crackOffsets.forEach((offset, idx) => {
      const start = now + offset;
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.06);

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(idx === 0 ? 3100 : 4200, start);
      bandpass.Q.setValueAtTime(1.8, start);

      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.setValueAtTime(1400, start);

      const gain = ctx.createGain();
      const peak = idx === 0 ? 0.85 : 0.42;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.045);

      noise.connect(bandpass);
      bandpass.connect(highpass);
      highpass.connect(gain);
      gain.connect(ctx.destination);

      noise.start(start);
      noise.stop(start + 0.055);
    });

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.025);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.28, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.032);
  } else {
    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, 0.19);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(460, now);
    lowpass.frequency.exponentialRampToValueAtTime(180, now + 0.16);
    lowpass.Q.setValueAtTime(0.9, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(0.45, now + 0.022);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

    noise.connect(lowpass);
    lowpass.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.185);

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(155, now);
    thud.frequency.exponentialRampToValueAtTime(62, now + 0.14);

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(0.35, now + 0.015);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    thud.connect(thudGain);
    thudGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.16);
  }

  return isDry;
}

/**
 * Procedural matchbox strike sound (raspy friction scratch + sulfur flare pop).
 */
export function playMatchStrikeAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  const noise = ctx.createBufferSource();
  noise.buffer = createNoiseBuffer(ctx, 0.22);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1800, now);
  bp.frequency.exponentialRampToValueAtTime(3400, now + 0.14);
  bp.Q.setValueAtTime(1.4, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.42, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.65, now + 0.13);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

  noise.connect(bp);
  bp.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.22);
}

/**
 * Sharp breath / wind whoosh when a fragile flame or match blows out.
 */
export function playBlowoutAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  const noise = ctx.createBufferSource();
  noise.buffer = createNoiseBuffer(ctx, 0.26);

  const lp = ctx.createBiquadFilter();
  lp.type = 'bandpass';
  lp.frequency.setValueAtTime(900, now);
  lp.frequency.exponentialRampToValueAtTime(280, now + 0.22);
  lp.Q.setValueAtTime(0.8, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.35, now + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

  noise.connect(lp);
  lp.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.25);
}

/**
 * Subtle dry wood creak warning before structural twig collapse.
 */
export function playWoodCreakAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(210, now);
  osc.frequency.linearRampToValueAtTime(165, now + 0.12);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(620, now);
  bp.Q.setValueAtTime(3.0, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.18, now + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

  osc.connect(bp);
  bp.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.14);
}

/**
 * Soft wet hiss for boiling steam on wet leaves/bark.
 */
export function playSteamHissAudio(intensity = 0.5): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  const noise = ctx.createBufferSource();
  noise.buffer = createNoiseBuffer(ctx, 0.28);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(2600, now);

  const gain = ctx.createGain();
  const peak = Math.min(0.2, 0.06 + intensity * 0.12);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(peak, now + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

  noise.connect(hp);
  hp.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.27);
}
