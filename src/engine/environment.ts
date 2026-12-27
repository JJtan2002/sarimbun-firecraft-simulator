import type { EnvironmentState, WeatherPresetId } from './types';

/**
 * Geographic anchor for Sarimbun Scout Camp (1.43°N equatorial lighting baseline).
 * Exact clearing orientation & treeline sheltering live in `src/world/sarimbunSiteManifest.ts`.
 */
export const SARIMBUN_LATITUDE_DEG = 1.43;

export const WEATHER_PRESETS: Record<WeatherPresetId, EnvironmentState> = {
  humid_dusk: {
    preset: 'humid_dusk',
    ambientTempC: 28,
    relativeHumidityPct: 84,
    soilMoistureBase: 0.55,
    wind: {
      speedMs: 1.2,
      directionDeg: 45,
      gustStrength: 0.4,
    },
    sunElevationDeg: 11,
    sunAzimuthDeg: 262,
  },
  post_rain: {
    preset: 'post_rain',
    ambientTempC: 25,
    relativeHumidityPct: 94,
    soilMoistureBase: 0.85,
    wind: {
      speedMs: 1.8,
      directionDeg: 35,
      gustStrength: 0.8,
    },
    sunElevationDeg: 14,
    sunAzimuthDeg: 258,
  },
  dry_spell: {
    preset: 'dry_spell',
    ambientTempC: 31,
    relativeHumidityPct: 68,
    soilMoistureBase: 0.3,
    wind: {
      speedMs: 0.9,
      directionDeg: 55,
      gustStrength: 0.25,
    },
    sunElevationDeg: 18,
    sunAzimuthDeg: 266,
  },
};

export function getEnvironmentPreset(preset: WeatherPresetId): EnvironmentState {
  const base = WEATHER_PRESETS[preset];
  return {
    ...base,
    wind: { ...base.wind },
  };
}
