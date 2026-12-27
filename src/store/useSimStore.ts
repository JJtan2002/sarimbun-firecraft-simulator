import { create } from 'zustand';
import { getEnvironmentPreset } from '../engine/environment';
import {
  createPresetFuels,
  createSingleFuelItem,
  simRuntime,
  type FireLayPresetId,
  type GrabPosture,
} from '../engine/simRuntime';
import type {
  AirflowToolState,
  AppStage,
  DiegeticEvent,
  EnvironmentState,
  FuelInstance,
  FuelType,
  GraphicsQuality,
  InteractionMode,
  MatchstickState,
  WeatherPresetId,
} from '../engine/types';
import { SARIMBUN_SITE_MANIFEST } from '../world/sarimbunSiteManifest';

export interface SnapToast {
  id: number;
  message: string;
  isDry: boolean;
  moisturePct: number;
}

const DEFAULT_MATCHBOX_COUNT = 18;
const POSTURE_ORDER: GrabPosture[] = ['auto', 'flat', 'lean', 'roast'];

function createFreshMatchstickState(): MatchstickState {
  const rest = SARIMBUN_SITE_MANIFEST.zones.matchboxRest.center;
  return {
    active: false,
    struck: false,
    worldPosition: [rest[0], 0.04, rest[2]],
    tiltDeg: -20,
    remainingSeconds: 18,
    powerWatts: 65,
    remainingMatchesInBox: DEFAULT_MATCHBOX_COUNT,
    boxMoisture: 0,
    extinguishedReason: 'none',
  };
}

interface SimState {
  stage: AppStage;
  graphicsQuality: GraphicsQuality;
  /** Thermal simulation speed multiplier (1x real-time default; 5x/20x/60x fast-forward) */
  timeScale: number;
  interactionMode: InteractionMode;
  layPreset: FireLayPresetId;
  /** Incremented on pit/weather reset so FuelBody physics poses & vertex colors start fresh */
  resetEpoch: number;
  showPerf: boolean;
  /** Dev-only Thermal Inspector overlay toggle */
  showThermalInspector: boolean;
  /** Optional off-by-default Productive Failure Debrief Lens ("Why did it die?") */
  showDebriefLens: boolean;
  /** Discrete grab UI state (updated only on pickup/drop/posture change, never in useFrame) */
  grabStatus: {
    heldFuelId: string | null;
    heldLabel: string | null;
    posture: GrabPosture;
  };
  /** Target airflow speed preset in Blow / Fan mode (m/s) */
  airflowSpeedMs: number;

  environment: EnvironmentState;
  placedFuels: FuelInstance[];
  matchstick: MatchstickState;
  airflowTool: AirflowToolState;
  recentDiegeticEvents: DiegeticEvent[];
  snapToast: SnapToast | null;

  setStage: (stage: AppStage) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  setTimeScale: (scale: number) => void;
  setMode: (mode: InteractionMode) => void;
  setWeatherPreset: (preset: WeatherPresetId) => void;
  loadLayPreset: (layPreset: FireLayPresetId) => void;
  setPlacedFuels: (fuels: FuelInstance[]) => void;
  replaceFuelWithChildren: (parentId: string, children: FuelInstance[]) => void;
  spawnAndGrabFuel: (fuelType: FuelType) => void;
  removeFuelItem: (fuelId: string) => void;
  resetPit: () => void;
  setGrabStatus: (status: SimState['grabStatus']) => void;
  setGrabPosture: (posture: GrabPosture) => void;
  cycleGrabPosture: () => void;
  setAirflowSpeedMs: (speedMs: number) => void;
  /** Accessible refill: grab a fresh dry matchbox when empty or soaked */
  refillMatchbox: () => void;
  /** Sync discrete matchstick state changes (strike, extinguish, refill) to UI */
  syncMatchstickUI: (partial: Partial<MatchstickState>) => void;
  setAirflowTool: (partial: Partial<AirflowToolState>) => void;
  recordDiegeticEvents: (events: readonly DiegeticEvent[]) => void;
  clearDiegeticEvents: () => void;
  toggleDebriefLens: () => void;
  togglePerf: () => void;
  toggleThermalInspector: () => void;

  triggerSnapToast: (message: string, isDry: boolean, moisturePct: number) => void;
  clearSnapToast: () => void;
}

let toastCounter = 0;
let resetSeed = 1943;

const initialEnv = getEnvironmentPreset('humid_dusk');
const initialLayPreset: FireLayPresetId = 'ready_teepee';
const initialFuels = createPresetFuels(initialLayPreset, initialEnv.preset, resetSeed);
simRuntime.syncFuels(initialFuels);

export const useSimStore = create<SimState>((set, get) => ({
  stage: 'lobby',
  graphicsQuality: 'ultra',
  timeScale: 1,
  interactionMode: 'grab',
  layPreset: initialLayPreset,
  resetEpoch: 0,
  showPerf: false,
  showThermalInspector: false,
  showDebriefLens: false,
  grabStatus: {
    heldFuelId: null,
    heldLabel: null,
    posture: 'auto',
  },
  airflowSpeedMs: 1.4,

  environment: initialEnv,
  placedFuels: initialFuels,
  matchstick: createFreshMatchstickState(),
  airflowTool: {
    active: false,
    originPosition: [0, 0.25, 0.7],
    direction: [0, -0.3, -1],
    speedMs: 1.4,
    coneHalfAngleDeg: 18,
  },
  recentDiegeticEvents: [],
  snapToast: null,

  setStage: (stage) => set({ stage }),
  setGraphicsQuality: (graphicsQuality) => set({ graphicsQuality }),
  setTimeScale: (timeScale) => set({ timeScale }),
  setMode: (interactionMode) => set({ interactionMode }),
  setWeatherPreset: (preset) => {
    const env = getEnvironmentPreset(preset);
    const layPreset = get().layPreset;
    resetSeed += 7;
    const fuels = createPresetFuels(layPreset, preset, resetSeed);
    simRuntime.reset(env.soilMoistureBase);
    simRuntime.syncFuels(fuels);
    set((state) => ({
      environment: env,
      resetEpoch: state.resetEpoch + 1,
      placedFuels: fuels,
      matchstick: createFreshMatchstickState(),
      recentDiegeticEvents: [],
      grabStatus: { heldFuelId: null, heldLabel: null, posture: 'auto' },
    }));
  },
  loadLayPreset: (layPreset) => {
    const env = get().environment;
    resetSeed += 11;
    const fuels = createPresetFuels(layPreset, env.preset, resetSeed);
    simRuntime.reset(env.soilMoistureBase);
    simRuntime.syncFuels(fuels);
    set((state) => ({
      layPreset,
      resetEpoch: state.resetEpoch + 1,
      placedFuels: fuels,
      matchstick: createFreshMatchstickState(),
      recentDiegeticEvents: [],
      grabStatus: { heldFuelId: null, heldLabel: null, posture: 'auto' },
    }));
  },
  setPlacedFuels: (placedFuels) => {
    simRuntime.syncFuels(placedFuels);
    set({ placedFuels });
  },
  replaceFuelWithChildren: (parentId, children) => {
    const next = get().placedFuels.filter((f) => f.id !== parentId).concat(children);
    simRuntime.syncFuels(next);
    set({ placedFuels: next });
  },
  spawnAndGrabFuel: (fuelType) => {
    const env = get().environment;
    const newItem = createSingleFuelItem(fuelType, env.preset, [0, 0.16, 0.08]);
    const next = [...get().placedFuels, newItem];
    simRuntime.syncFuels(next);
    simRuntime.pendingGrabFuelId = newItem.id;
    set({
      placedFuels: next,
      interactionMode: 'grab',
    });
  },
  removeFuelItem: (fuelId) => {
    const next = get().placedFuels.filter((f) => f.id !== fuelId);
    simRuntime.syncFuels(next);
    const wasHeld =
      simRuntime.heldFuelId === fuelId || get().grabStatus.heldFuelId === fuelId;
    if (simRuntime.pendingGrabFuelId === fuelId) {
      simRuntime.pendingGrabFuelId = null;
    }
    if (wasHeld) {
      simRuntime.heldFuelId = null;
      simRuntime.pointerBusy = false;
      set({
        placedFuels: next,
        grabStatus: { heldFuelId: null, heldLabel: null, posture: 'auto' },
      });
    } else {
      set({ placedFuels: next });
    }
  },
  resetPit: () => {
    const { layPreset } = get();
    get().loadLayPreset(layPreset);
  },
  setGrabStatus: (grabStatus) => set({ grabStatus }),
  setGrabPosture: (posture) =>
    set((state) => ({
      grabStatus: { ...state.grabStatus, posture },
    })),
  cycleGrabPosture: () =>
    set((state) => {
      const idx = POSTURE_ORDER.indexOf(state.grabStatus.posture);
      const next = POSTURE_ORDER[(idx + 1) % POSTURE_ORDER.length];
      return { grabStatus: { ...state.grabStatus, posture: next } };
    }),
  setAirflowSpeedMs: (airflowSpeedMs) => {
    const clamped = Math.max(0.5, Math.min(6.0, airflowSpeedMs));
    simRuntime.airflowTool.speedMs = clamped;
    set((state) => ({
      airflowSpeedMs: clamped,
      airflowTool: { ...state.airflowTool, speedMs: clamped },
    }));
  },
  refillMatchbox: () => {
    const fresh = createFreshMatchstickState();
    Object.assign(simRuntime.matchstick, fresh);
    set({ matchstick: fresh });
  },
  syncMatchstickUI: (partial) =>
    set((state) => ({
      matchstick: { ...state.matchstick, ...partial },
    })),
  setAirflowTool: (partial) => {
    Object.assign(simRuntime.airflowTool, partial);
    set((state) => ({
      airflowTool: { ...state.airflowTool, ...partial },
    }));
  },
  recordDiegeticEvents: (events) =>
    set((state) => ({
      recentDiegeticEvents: [...state.recentDiegeticEvents, ...events].slice(-12),
    })),
  clearDiegeticEvents: () => set({ recentDiegeticEvents: [] }),
  toggleDebriefLens: () =>
    set((state) => ({ showDebriefLens: !state.showDebriefLens })),
  togglePerf: () => set((state) => ({ showPerf: !state.showPerf })),
  toggleThermalInspector: () =>
    set((state) => ({ showThermalInspector: !state.showThermalInspector })),

  triggerSnapToast: (message, isDry, moisturePct) => {
    toastCounter += 1;
    set({
      snapToast: { id: toastCounter, message, isDry, moisturePct },
    });
  },
  clearSnapToast: () => set({ snapToast: null }),
}));
