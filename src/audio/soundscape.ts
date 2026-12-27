import type { WeatherPresetId } from '../engine/types';

export interface SoundscapeController {
  start(preset: WeatherPresetId): Promise<void>;
  setWindIntensity(normalized: number): void;
  setPreset(preset: WeatherPresetId): void;
  stop(): void;
}

/**
 * Placeholder controller for layered Sarimbun dusk ambience
 * (evening cicadas, canopy breeze, post-rain drips).
 */
export const soundscapeStub: SoundscapeController = {
  async start() {
    // TODO(stage-audio): Load and loop Web Audio ambience stems.
  },
  setWindIntensity() {
    // TODO(stage-audio): Modulate coastal breeze gain/filter cutoff.
  },
  setPreset() {
    // TODO(stage-audio): Crossfade weather ambience layers.
  },
  stop() {
    // TODO(stage-audio): Fade out and suspend audio nodes.
  },
};
