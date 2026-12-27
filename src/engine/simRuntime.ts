import { FUEL_CATALOG } from '../assets/fuelCatalog';
import { SARIMBUN_SITE_MANIFEST } from '../world/sarimbunSiteManifest';
import { bodyRegistry } from './bodyRegistry';
import { CombustionEngine, type CombustionSnapshot } from './combustion';
import { GroundGrid } from './groundGrid';
import type {
  AirflowToolState,
  FractureCause,
  FuelItem,
  FuelType,
  MatchstickState,
  ThermalNode,
  Vec3Tuple,
  WeatherPresetId,
} from './types';

export type FireLayPresetId = 'ready_teepee' | 'log_cabin' | 'empty_pit';

export type GrabPosture = 'auto' | 'flat' | 'lean' | 'roast';

/**
 * Physics-vs-thermal mass decoupling:
 * Keep true 0.03–0.05 kg thermodynamic mass inside `CombustionEngine`,
 * but clamp Rapier dynamic collider mass to >= 0.15 kg so the heaviest
 * thick_branch (0.85 kg) stays within a <= 6:1 mass ratio (0.85 / 0.15 = 5.67).
 */
export const PHYSICS_MASS_FLOOR_KG = 0.15;

export function getRapierPhysicsMassKg(item: FuelItem): number {
  return Math.max(PHYSICS_MASS_FLOOR_KG, item.massKg * Math.max(0.25, item.remainingMassFraction));
}

function createPitGroundGrid(initialSoilMoisture = 0.55): GroundGrid {
  const { pit } = SARIMBUN_SITE_MANIFEST;
  return new GroundGrid({
    sizeM: 3.6,
    resolution: 40,
    initialSoilMoisture,
    pit: {
      centerX: pit.center[0],
      centerZ: pit.center[2],
      widthM: pit.widthM,
      lengthM: pit.lengthM,
      depthM: pit.depthM,
    },
  });
}

function createDefaultMatchstick(): MatchstickState {
  const rest = SARIMBUN_SITE_MANIFEST.zones.matchboxRest.center;
  return {
    active: false,
    struck: false,
    worldPosition: [rest[0], 0.04, rest[2]],
    tiltDeg: -20,
    remainingSeconds: 18,
    powerWatts: 65,
    remainingMatchesInBox: 18,
    boxMoisture: 0,
    extinguishedReason: 'none',
  };
}

function createDefaultAirflow(): AirflowToolState {
  return {
    active: false,
    originPosition: [0, 0.28, 0.65],
    direction: [0, -0.35, -1],
    speedMs: 1.4,
    coneHalfAngleDeg: 18,
  };
}

/** Deterministic PRNG (Mulberry32) so staging piles have natural but reproducible variance. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure Euler `XYZ` rotation mapping a capsule's local `+Y` axis to `(dx, dy, dz)`
 * with zero yaw (`ry = 0`), matching `eulerXYZToQuaternion` in `combustion.ts`.
 */
export function axisToEulerXYZ(dx: number, dy: number, dz: number): Vec3Tuple {
  const len = Math.hypot(dx, dy, dz) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const nz = dz / len;
  const rz = Math.asin(Math.max(-1, Math.min(1, -nx)));
  const rx = Math.atan2(nz, ny);
  return [rx, 0, rz];
}

const WEATHER_MOISTURE_DELTA: Record<WeatherPresetId, number> = {
  dry_spell: -5,
  humid_dusk: 0,
  post_rain: 14,
};

const TEEPEE_MOISTURE_DELTA: Record<WeatherPresetId, number> = {
  dry_spell: -4,
  humid_dusk: 0,
  post_rain: 6,
};

interface StagingPlanEntry {
  type: FuelType;
  count: number;
  dx: number;
  dz: number;
  spreadX: number;
  spreadZ: number;
  yawBase: number;
}

const FULL_STAGING_PLAN: StagingPlanEntry[] = [
  // Tinder cluster (front-left of staging pile, closest to pit)
  { type: 'dry_lalang', count: 3, dx: -0.22, dz: -0.22, spreadX: 0.14, spreadZ: 0.14, yawBase: 0.4 },
  { type: 'dry_leaves', count: 3, dx: -0.25, dz: 0.08, spreadX: 0.14, spreadZ: 0.16, yawBase: 0.9 },
  { type: 'fresh_green_leaves', count: 2, dx: -0.18, dz: 0.3, spreadX: 0.12, spreadZ: 0.1, yawBase: -0.5 },
  // Kindling twigs (8 pieces — plenty for a 6-stick teepee)
  { type: 'hanging_twig', count: 8, dx: 0.04, dz: -0.1, spreadX: 0.18, spreadZ: 0.24, yawBase: 0.18 },
  // Medium damp ground sticks
  { type: 'damp_ground_stick', count: 4, dx: 0.22, dz: 0.05, spreadX: 0.16, spreadZ: 0.22, yawBase: -0.15 },
  // Heavy structural branches (back of pile)
  { type: 'thick_branch', count: 3, dx: 0.34, dz: 0.18, spreadX: 0.14, spreadZ: 0.2, yawBase: 0.08 },
];

function buildStagingPile(
  plan: readonly StagingPlanEntry[],
  preset: WeatherPresetId,
  seed: number,
  idPrefix: string,
): FuelItem[] {
  const rand = mulberry32(seed);
  const signed = () => rand() * 2 - 1;
  const center = SARIMBUN_SITE_MANIFEST.zones.stagingPile.center;
  const moistureOffset = WEATHER_MOISTURE_DELTA[preset];

  const items: FuelItem[] = [];
  let idx = 0;

  for (const group of plan) {
    const spec = FUEL_CATALOG[group.type];
    for (let i = 0; i < group.count; i += 1) {
      idx += 1;
      const lenScale = 1 + signed() * spec.variance.lengthScale;
      const radScale = 1 + signed() * spec.variance.radiusScale;
      const lengthM = Number((spec.lengthM * lenScale).toFixed(3));
      const radiusM = Number((spec.radiusM * radScale).toFixed(4));
      const massKg = Number((spec.massKg * lenScale * radScale * radScale).toFixed(4));
      const barkMoisturePct = Math.round(
        Math.min(88, Math.max(6, spec.barkMoisturePct + moistureOffset + signed() * spec.variance.moisturePct)),
      );
      const coreMoisturePct = Math.round(
        Math.min(84, Math.max(6, spec.coreMoisturePct + moistureOffset * 0.4 + signed() * spec.variance.moisturePct * 0.5)),
      );

      // Lay capsule horizontally (rotation Z = PI/2) with natural yaw jitter
      const rowOffset = group.count > 1 ? i / (group.count - 1) - 0.5 : 0;
      const px = center[0] + group.dx + signed() * group.spreadX * 0.45 + rowOffset * 0.06;
      const pz = center[2] + group.dz + rowOffset * group.spreadZ + signed() * 0.04;
      const py = radiusM + 0.015 + (i % 3) * (radiusM * 1.45);
      const yaw = group.yawBase + signed() * 0.35;

      items.push({
        id: `${idPrefix}${group.type}_${idx}`,
        fuelType: group.type,
        position: [px, py, pz],
        rotation: [0, yaw, Math.PI / 2],
        radiusM,
        lengthM,
        massKg,
        crossSection: 'whole',
        processingState: 'raw',
        shavingCurlCount: 0,
        compressionRatio: 0,
        barkMoisturePct,
        coreMoisturePct,
        remainingMassFraction: 1,
      });
    }
  }

  return items;
}

let fractureCounter = 0;
let spawnCounter = 0;

/**
 * Generates a natural spread of gathered Sarimbun fuels arranged physically
 * in the staging pile beside the recessed rectangular pit.
 */
export function createInitialStagingFuels(
  preset: WeatherPresetId = 'humid_dusk',
  seed = 1943,
): FuelItem[] {
  return buildStagingPile(FULL_STAGING_PLAN, preset, seed, '');
}

/**
 * Generates a physically self-supporting, ready-to-light Scout teepee lay inside
 * the dug rectangular pit plus a tidy reserve staging pile beside it:
 * - Layer 1: two dry hearth rails leaving a 10.4 cm match channel underneath.
 * - Layer 2: elevated dry lalang + dry leaves tinder nest bridged across the rails.
 * - Layer 3: 6 chiral pinwheel hanging twigs (`rPin = 0.0385 m`) leaning together
 *   with zero initial collider overlap so they settle cleanly under gravity.
 */
export function createReadyTeepeeFuels(
  preset: WeatherPresetId = 'humid_dusk',
  _seed = 1943,
): FuelItem[] {
  const floorY = -SARIMBUN_SITE_MANIFEST.pit.depthM;
  const mDelta = TEEPEE_MOISTURE_DELTA[preset];
  const clampM = (v: number) => Math.round(Math.min(88, Math.max(6, v + mDelta)));

  const items: FuelItem[] = [];

  // Layer 1 — Two dry hearth rails (9.4 cm clear match channel at x = 0)
  const railOffsets: [string, number][] = [
    ['teepee_rail_1', -0.06],
    ['teepee_rail_2', 0.06],
  ];
  for (const [id, x] of railOffsets) {
    items.push({
      id,
      fuelType: 'hanging_twig',
      position: [x, floorY + 0.0135, 0],
      rotation: axisToEulerXYZ(0, 0, 1),
      radiusM: 0.013,
      lengthM: 0.22,
      massKg: 0.09,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(14),
      coreMoisturePct: clampM(12),
      remainingMassFraction: 1,
    });
  }

  // Layer 2 — Elevated tinder nest bridged across the hearth rails
  items.push(
    {
      id: 'teepee_lalang_1',
      fuelType: 'dry_lalang',
      position: [0, floorY + 0.044, 0],
      rotation: axisToEulerXYZ(Math.cos(0.12), 0, Math.sin(0.12)),
      radiusM: 0.017,
      lengthM: 0.22,
      massKg: 0.045,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(11),
      coreMoisturePct: clampM(10),
      remainingMassFraction: 1,
    },
    {
      id: 'teepee_lalang_2',
      fuelType: 'dry_lalang',
      position: [0, floorY + 0.044, 0.042],
      rotation: axisToEulerXYZ(Math.cos(-0.12), 0, Math.sin(-0.12)),
      radiusM: 0.017,
      lengthM: 0.22,
      massKg: 0.045,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(11),
      coreMoisturePct: clampM(10),
      remainingMassFraction: 1,
    },
    {
      id: 'teepee_leaves_1',
      fuelType: 'dry_leaves',
      position: [0, floorY + 0.084, 0],
      rotation: axisToEulerXYZ(Math.cos(0.55), 0, Math.sin(0.55)),
      radiusM: 0.025,
      lengthM: 0.16,
      massKg: 0.03,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(13),
      coreMoisturePct: clampM(11),
      remainingMassFraction: 1,
    },
  );

  // Layer 3 — 6 self-supporting chiral teepee twigs
  const twigLen = 0.44;
  const twigRad = 0.0135;
  const seg = twigLen - 2 * twigRad; // 0.413 m
  const halfSeg = seg / 2; // 0.2065 m
  const rButt = 0.175;
  const sNeck = 0.75;
  const distBN = sNeck * seg;
  const rPin = 0.038;

  for (let k = 0; k < 6; k += 1) {
    const theta = (k * Math.PI * 2) / 6 + 0.22;
    const bx = rButt * Math.cos(theta);
    const by = floorY + twigRad + 0.001;
    const bz = rButt * Math.sin(theta);

    const nx = -Math.sin(theta) * rPin;
    const nz = Math.cos(theta) * rPin;
    const horiz = Math.hypot(nx - bx, nz - bz);
    const rise = Math.sqrt(Math.max(0.01, distBN * distBN - horiz * horiz));
    const ny = by + rise;

    const vx = nx - bx;
    const vy = ny - by;
    const vz = nz - bz;
    const vLen = Math.hypot(vx, vy, vz) || 1;
    const dx = vx / vLen;
    const dy = vy / vLen;
    const dz = vz / vLen;

    items.push({
      id: `teepee_twig_${k + 1}`,
      fuelType: 'hanging_twig',
      position: [bx + dx * halfSeg, by + dy * halfSeg, bz + dz * halfSeg],
      rotation: axisToEulerXYZ(dx, dy, dz),
      radiusM: twigRad,
      lengthM: twigLen,
      massKg: 0.14,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(15),
      coreMoisturePct: clampM(12),
      remainingMassFraction: 1,
    });
  }

  // Focused cozy simulator: no cluttered reserve staging pile by default.
  return items;
}

/**
 * Generates a rock-solid criss-cross Log Cabin fire arrangement inside the dug pit:
 * - Hearth rails + elevated dry lalang/leaves tinder nest in the center channel.
 * - Heavy base logs -> medium damp sticks -> kindling collar -> 3 roof twigs.
 * Fire spreads cleanly upward from tinder -> kindling -> heavy cabin logs and collapses
 * naturally as wood burns through.
 */
export function createLogCabinFuels(preset: WeatherPresetId = 'humid_dusk'): FuelItem[] {
  const floorY = -SARIMBUN_SITE_MANIFEST.pit.depthM;
  const mDelta = TEEPEE_MOISTURE_DELTA[preset];
  const clampM = (v: number) => Math.round(Math.min(88, Math.max(6, v + mDelta)));

  const items: FuelItem[] = [];

  // Layer 1: two heavy base logs flanking the pit center
  for (const [id, x] of [['cabin_base_1', -0.16], ['cabin_base_2', 0.16]] as [string, number][]) {
    items.push({
      id,
      fuelType: 'thick_branch',
      position: [x, floorY + 0.032, 0],
      rotation: axisToEulerXYZ(0, 0, 1),
      radiusM: 0.032,
      lengthM: 0.44,
      massKg: 0.55,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(24),
      coreMoisturePct: clampM(16),
      remainingMassFraction: 1,
    });
  }

  // Hearth rails creating a clean match channel underneath the tinder
  for (const [id, x] of [['cabin_rail_1', -0.055], ['cabin_rail_2', 0.055]] as [string, number][]) {
    items.push({
      id,
      fuelType: 'hanging_twig',
      position: [x, floorY + 0.013, 0],
      rotation: axisToEulerXYZ(0, 0, 1),
      radiusM: 0.013,
      lengthM: 0.2,
      massKg: 0.08,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(14),
      coreMoisturePct: clampM(12),
      remainingMassFraction: 1,
    });
  }

  // Elevated tinder nest in the center
  items.push(
    {
      id: 'cabin_lalang_1',
      fuelType: 'dry_lalang',
      position: [0, floorY + 0.042, 0],
      rotation: axisToEulerXYZ(1, 0, 0),
      radiusM: 0.017,
      lengthM: 0.2,
      massKg: 0.045,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(11),
      coreMoisturePct: clampM(10),
      remainingMassFraction: 1,
    },
    {
      id: 'cabin_leaves_1',
      fuelType: 'dry_leaves',
      position: [0, floorY + 0.076, 0],
      rotation: axisToEulerXYZ(Math.cos(0.4), 0, Math.sin(0.4)),
      radiusM: 0.024,
      lengthM: 0.16,
      massKg: 0.03,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(13),
      coreMoisturePct: clampM(11),
      remainingMassFraction: 1,
    },
  );

  // Layer 2: two medium sticks along X
  for (const [id, z] of [['cabin_mid_1', -0.145], ['cabin_mid_2', 0.145]] as [string, number][]) {
    items.push({
      id,
      fuelType: 'damp_ground_stick',
      position: [0, floorY + 0.064 + 0.023, z],
      rotation: axisToEulerXYZ(1, 0, 0),
      radiusM: 0.023,
      lengthM: 0.42,
      massKg: 0.3,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(26),
      coreMoisturePct: clampM(17),
      remainingMassFraction: 1,
    });
  }

  // Layer 3: two kindling twigs along Z
  for (const [id, x] of [['cabin_collar_1', -0.115], ['cabin_collar_2', 0.115]] as [string, number][]) {
    items.push({
      id,
      fuelType: 'hanging_twig',
      position: [x, floorY + 0.064 + 0.046 + 0.015, 0],
      rotation: axisToEulerXYZ(0, 0, 1),
      radiusM: 0.015,
      lengthM: 0.38,
      massKg: 0.13,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(15),
      coreMoisturePct: clampM(12),
      remainingMassFraction: 1,
    });
  }

  // Layer 4: 3 roof kindling twigs spanning across the top right above the tinder
  for (const [id, z] of [
    ['cabin_roof_1', -0.055],
    ['cabin_roof_2', 0],
    ['cabin_roof_3', 0.055],
  ] as [string, number][]) {
    items.push({
      id,
      fuelType: 'hanging_twig',
      position: [0, floorY + 0.064 + 0.046 + 0.03 + 0.013, z],
      rotation: axisToEulerXYZ(1, 0, 0),
      radiusM: 0.013,
      lengthM: 0.32,
      massKg: 0.11,
      crossSection: 'whole',
      processingState: 'raw',
      shavingCurlCount: 0,
      compressionRatio: 0,
      barkMoisturePct: clampM(14),
      coreMoisturePct: clampM(12),
      remainingMassFraction: 1,
    });
  }

  return items;
}

export function createPresetFuels(
  layPreset: FireLayPresetId,
  weatherPreset: WeatherPresetId,
  seed = 1943,
): FuelItem[] {
  if (layPreset === 'ready_teepee') return createReadyTeepeeFuels(weatherPreset, seed);
  if (layPreset === 'log_cabin') return createLogCabinFuels(weatherPreset);
  return [];
}

/**
 * Creates a single new fuel item for 1-click `+ Add Fuel` spawning onto the cursor.
 */
export function createSingleFuelItem(
  fuelType: FuelType,
  weatherPreset: WeatherPresetId,
  position: Vec3Tuple,
  seed?: number,
): FuelItem {
  spawnCounter += 1;
  const spec = FUEL_CATALOG[fuelType];
  const rand = mulberry32(seed ?? 4100 + spawnCounter * 97);
  const signed = () => rand() * 2 - 1;
  const moistureOffset = WEATHER_MOISTURE_DELTA[weatherPreset];

  const lenScale = 1 + signed() * (spec.variance.lengthScale * 0.5);
  const radScale = 1 + signed() * (spec.variance.radiusScale * 0.5);
  const lengthM = Number((spec.lengthM * lenScale).toFixed(3));
  const radiusM = Number((spec.radiusM * radScale).toFixed(4));
  const massKg = Number((spec.massKg * lenScale * radScale * radScale).toFixed(4));
  const barkMoisturePct = Math.round(
    Math.min(88, Math.max(6, spec.barkMoisturePct + moistureOffset + signed() * spec.variance.moisturePct * 0.5)),
  );
  const coreMoisturePct = Math.round(
    Math.min(84, Math.max(6, spec.coreMoisturePct + moistureOffset * 0.4 + signed() * spec.variance.moisturePct * 0.3)),
  );

  return {
    id: `added_${fuelType}_${spawnCounter}`,
    fuelType,
    position: [position[0], position[1], position[2]],
    rotation: [0, 0, Math.PI / 2],
    radiusM,
    lengthM,
    massKg,
    crossSection: 'whole',
    processingState: 'raw',
    shavingCurlCount: 0,
    compressionRatio: 0,
    barkMoisturePct,
    coreMoisturePct,
    remainingMassFraction: 1,
  };
}

/**
 * Splits a fuel item transversely at `nodeIndex` into two shorter child items
 * inheriting live char/moisture and world transform.
 */
export function splitFuelTransverse(
  item: FuelItem,
  nodes: readonly ThermalNode[],
  nodeIndex: number,
  _cause: FractureCause,
  livePosition: Vec3Tuple,
  liveEulerRotation: Vec3Tuple,
): FuelItem[] {
  const count = Math.max(2, nodes.length);
  const clampedIdx = Math.max(1, Math.min(count - 1, nodeIndex));
  const fracA = Math.max(0.25, Math.min(0.75, clampedIdx / count));
  const fracB = 1 - fracA;

  const lenA = Math.max(0.08, item.lengthM * fracA);
  const lenB = Math.max(0.08, item.lengthM * fracB);

  // Offset halves slightly apart along the stick's world axis
  const firstPos = nodes[0]?.worldPosition ?? livePosition;
  const lastPos = nodes[nodes.length - 1]?.worldPosition ?? livePosition;
  const dx = lastPos[0] - firstPos[0];
  const dy = lastPos[1] - firstPos[1];
  const dz = lastPos[2] - firstPos[2];
  const dLen = Math.hypot(dx, dy, dz) || 1;
  const ax = dx / dLen;
  const ay = dy / dLen;
  const az = dz / dLen;

  const offA = -lenB * 0.5 - 0.01;
  const offB = lenA * 0.5 + 0.01;

  fractureCounter += 1;
  const baseA: FuelItem = {
    ...item,
    id: `${item.id}_a${fractureCounter}`,
    parentId: item.id,
    lengthM: Number(lenA.toFixed(3)),
    massKg: Number((item.massKg * fracA).toFixed(4)),
    position: [
      livePosition[0] + ax * offA,
      livePosition[1] + ay * offA + 0.008,
      livePosition[2] + az * offA,
    ],
    rotation: [...liveEulerRotation] as Vec3Tuple,
  };

  const baseB: FuelItem = {
    ...item,
    id: `${item.id}_b${fractureCounter}`,
    parentId: item.id,
    lengthM: Number(lenB.toFixed(3)),
    massKg: Number((item.massKg * fracB).toFixed(4)),
    position: [
      livePosition[0] + ax * offB,
      livePosition[1] + ay * offB + 0.008,
      livePosition[2] + az * offB,
    ],
    rotation: [...liveEulerRotation] as Vec3Tuple,
  };

  return [baseA, baseB];
}

/**
 * Non-reactive runtime container shared between `FirecraftScene`, `FuelBody`,
 * `GrabController`, `MatchstickRig`, `FireVfxSystem`, and the dev `ThermalInspector`.
 * Keeps 60 FPS hot-loop state completely out of React state.
 */
class SimulationRuntime {
  public engine: CombustionEngine;
  public ground: GroundGrid;
  public matchstick: MatchstickState;
  public airflowTool: AirflowToolState;
  public lastSnapshot: CombustionSnapshot | null = null;
  /** Non-reactive flag so OrbitControls can be locked without per-frame React renders */
  public pointerBusy = false;
  /** Currently held fuel ID (read by GrabController & FuelBody) */
  public heldFuelId: string | null = null;
  /** Newly spawned fuel ID waiting for its Rapier body to mount so GrabController auto-grabs it */
  public pendingGrabFuelId: string | null = null;

  constructor() {
    this.engine = new CombustionEngine({
      transformSource: (fuelId) => {
        const body = bodyRegistry.getBody(fuelId);
        if (!body) return undefined;
        try {
          const t = body.translation();
          const r = body.rotation();
          return {
            position: [t.x, t.y, t.z],
            quaternion: [r.x, r.y, r.z, r.w],
          };
        } catch {
          return undefined;
        }
      },
    });
    this.ground = createPitGroundGrid(0.55);
    this.matchstick = createDefaultMatchstick();
    this.airflowTool = createDefaultAirflow();
  }

  reset(soilMoisture = 0.55): void {
    this.engine.reset();
    this.ground = createPitGroundGrid(soilMoisture);
    this.matchstick = createDefaultMatchstick();
    this.airflowTool = createDefaultAirflow();
    this.lastSnapshot = null;
    this.pointerBusy = false;
    this.heldFuelId = null;
    this.pendingGrabFuelId = null;
  }

  syncFuels(items: readonly FuelItem[]): void {
    const keepIds = new Set(items.map((i) => i.id));
    for (const existingId of Array.from(this.engine['nodesByFuelId'].keys())) {
      if (!keepIds.has(existingId)) {
        this.engine.unregisterFuel(existingId);
      }
    }
    for (const item of items) {
      if (!this.engine.getNodes(item.id)) {
        this.engine.registerFuel(item);
      }
    }
  }
}

export const simRuntime = new SimulationRuntime();
