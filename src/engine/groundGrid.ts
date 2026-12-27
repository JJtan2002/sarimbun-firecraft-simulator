import type { EmberCell, GroundCell } from './types';

export interface PitFootprint {
  centerX: number;
  centerZ: number;
  /** Inner dug pit width along X (m) */
  widthM: number;
  /** Inner dug pit length along Z (m) */
  lengthM: number;
  /** Recess depth below surrounding turf (m) */
  depthM: number;
}

export interface GroundGridConfig {
  /** World-space square span centered on the fire pit in meters */
  sizeM: number;
  /** Number of cells along each axis */
  resolution: number;
  /** Baseline Sarimbun laterite soil moisture (0..1) */
  initialSoilMoisture: number;
  /** Optional recessed dug-pit footprint (floor at y = -depthM, turf at y = 0) */
  pit?: PitFootprint;
}

const GROUND_AMBIENT_C = 28;

/**
 * Headless 2D grid tracking damp laterite soil properties, ash accumulation,
 * and persistent ember cells. Phase 1 scope: dug-pit floor height, soil-moisture
 * wicking lookup, and a minimal ash/ember deposit + cooling loop
 * (the full 2-hour EmberBed arc is Phase 2).
 */
export class GroundGrid {
  public readonly config: GroundGridConfig;
  private readonly cells: GroundCell[];
  private readonly embers: EmberCell[];

  constructor(config: GroundGridConfig) {
    this.config = config;
    const total = config.resolution * config.resolution;
    this.cells = new Array<GroundCell>(total);
    this.embers = new Array<EmberCell>(total);

    for (let iz = 0; iz < config.resolution; iz += 1) {
      for (let ix = 0; ix < config.resolution; ix += 1) {
        const idx = iz * config.resolution + ix;
        this.cells[idx] = {
          ix,
          iz,
          material: 'laterite',
          soilMoisture: config.initialSoilMoisture,
          ashDepthM: 0,
          surfaceTempC: GROUND_AMBIENT_C,
        };
        this.embers[idx] = {
          ix,
          iz,
          carbonMassKg: 0,
          temperatureC: GROUND_AMBIENT_C,
          ashCrustFraction: 0,
          oxygenBoost: 0,
        };
      }
    }
  }

  getCell(ix: number, iz: number): GroundCell | undefined {
    if (ix < 0 || iz < 0 || ix >= this.config.resolution || iz >= this.config.resolution) {
      return undefined;
    }
    return this.cells[iz * this.config.resolution + ix];
  }

  getEmberCell(ix: number, iz: number): EmberCell | undefined {
    if (ix < 0 || iz < 0 || ix >= this.config.resolution || iz >= this.config.resolution) {
      return undefined;
    }
    return this.embers[iz * this.config.resolution + ix];
  }

  /** Maps a world-space XZ coordinate into grid indices, or null if outside bounds. */
  worldToCellIndex(x: number, z: number): { ix: number; iz: number } | null {
    const half = this.config.sizeM / 2;
    const u = (x + half) / this.config.sizeM;
    const v = (z + half) / this.config.sizeM;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
    return {
      ix: Math.floor(u * this.config.resolution),
      iz: Math.floor(v * this.config.resolution),
    };
  }

  isInsidePit(x: number, z: number): boolean {
    const pit = this.config.pit;
    if (!pit) return false;
    return (
      Math.abs(x - pit.centerX) <= pit.widthM / 2 && Math.abs(z - pit.centerZ) <= pit.lengthM / 2
    );
  }

  /** Ground height: pit floor inside the dug hole, turf level (0) elsewhere. */
  floorYAt(x: number, z: number): number {
    const pit = this.config.pit;
    return pit && this.isInsidePit(x, z) ? -pit.depthM : 0;
  }

  /** Soil moisture (0..1) under a world XZ position; falls back to the base value off-grid. */
  soilMoistureAt(x: number, z: number): number {
    const idx = this.worldToCellIndex(x, z);
    if (!idx) return this.config.initialSoilMoisture;
    return this.getCell(idx.ix, idx.iz)?.soilMoisture ?? this.config.initialSoilMoisture;
  }

  /** Deposits burnt-out carbon (and its pale ash) from a spent wood segment. */
  depositEmber(worldX: number, worldZ: number, carbonMassKg: number, tempC: number): void {
    const idx = this.worldToCellIndex(worldX, worldZ);
    if (!idx) return;
    const ember = this.getEmberCell(idx.ix, idx.iz);
    const cell = this.getCell(idx.ix, idx.iz);
    if (!ember || !cell) return;

    const carbon = Math.max(0, carbonMassKg);
    ember.carbonMassKg += carbon;
    ember.temperatureC = Math.max(ember.temperatureC, tempC);
    ember.ashCrustFraction = Math.min(1, ember.ashCrustFraction + carbon * 2);
    cell.ashDepthM += carbon * 0.06;
    cell.material = 'ash';
    cell.surfaceTempC = Math.max(cell.surfaceTempC, tempC * 0.5);
  }

  /** Heat (J) delivered into the ground beneath a hot segment. */
  addHeat(worldX: number, worldZ: number, joules: number): void {
    const idx = this.worldToCellIndex(worldX, worldZ);
    if (!idx) return;
    const cell = this.getCell(idx.ix, idx.iz);
    if (!cell) return;
    cell.surfaceTempC = Math.min(600, cell.surfaceTempC + joules / 1200);
  }

  /** Advances ground cooling, soil-moisture evaporation, and ember radiative decay. */
  step(dtSec: number): void {
    if (dtSec <= 0) return;
    const cool = 1 - Math.exp(-dtSec / 90);
    const emberCool = 1 - Math.exp(-dtSec / 900);
    for (let i = 0; i < this.cells.length; i += 1) {
      const cell = this.cells[i];
      const ember = this.embers[i];
      if (cell.surfaceTempC > GROUND_AMBIENT_C + 0.01) {
        if (cell.surfaceTempC > 100) {
          cell.soilMoisture = Math.max(0, cell.soilMoisture - 0.00004 * dtSec);
        }
        cell.surfaceTempC += (GROUND_AMBIENT_C - cell.surfaceTempC) * cool;
      }
      if (ember.temperatureC > GROUND_AMBIENT_C + 0.01) {
        ember.temperatureC += (GROUND_AMBIENT_C - ember.temperatureC) * emberCool;
      }
      ember.oxygenBoost = Math.max(0, ember.oxygenBoost - dtSec * 0.2);
    }
  }
}
