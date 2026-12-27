import { describe, expect, it } from 'vitest';
import { FUEL_CATALOG, FUEL_ORDER, getCapsuleHalfHeight } from '../../assets/fuelCatalog';
import { SARIMBUN_SITE_MANIFEST } from '../../world/sarimbunSiteManifest';
import { CombustionEngine } from '../combustion';
import { getEnvironmentPreset, SARIMBUN_LATITUDE_DEG } from '../environment';
import { GroundGrid } from '../groundGrid';
import type { AirflowToolState, MatchstickState } from '../types';

describe('Sarimbun Firecraft — Headless Architecture Contracts', () => {
  it('enforces tropical fuel thermodynamic & structural hierarchy', () => {
    const leaves = FUEL_CATALOG.dry_leaves;
    const greenLeaves = FUEL_CATALOG.fresh_green_leaves;
    const twig = FUEL_CATALOG.hanging_twig;
    const dampStick = FUEL_CATALOG.damp_ground_stick;
    const branch = FUEL_CATALOG.thick_branch;

    // Every fuel in FUEL_ORDER exists in FUEL_CATALOG
    for (const id of FUEL_ORDER) {
      expect(FUEL_CATALOG[id]).toBeDefined();
      expect(getCapsuleHalfHeight(FUEL_CATALOG[id].radiusM, FUEL_CATALOG[id].lengthM)).toBeGreaterThan(0);
    }

    // Dry leaves have much higher A/V than thick branches (flash hot, low thermal mass)
    expect(leaves.surfaceAreaToVolume).toBeGreaterThan(branch.surfaceAreaToVolume * 4);

    // Fresh green leaves carry high moisture (>70%) to drive the 100°C boiling wall & white smoke
    expect(greenLeaves.barkMoisturePct).toBeGreaterThan(70);

    // Thin twigs fail under much lower weight and char fraction than structural branches
    expect(twig.maxLoadNewtons).toBeLessThan(branch.maxLoadNewtons * 0.2);
    expect(twig.burnThroughCharThreshold).toBeLessThan(branch.burnThroughCharThreshold);

    // Damp tropical wood keeps a drier inner heartwood core than outer bark (rewards splitting/shaving)
    expect(dampStick.coreMoisturePct).toBeLessThan(dampStick.barkMoisturePct);
    expect(branch.coreMoisturePct).toBeLessThan(branch.barkMoisturePct);
  });

  it('anchors the site manifest to Singapore Scouting dug rectangular pit conventions', () => {
    expect(SARIMBUN_SITE_MANIFEST.pit.archetype).toBe('dug_rectangular_pit');
    expect(SARIMBUN_SITE_MANIFEST.pit.widthM).toBeGreaterThan(0.4);
    expect(SARIMBUN_SITE_MANIFEST.pit.lengthM).toBeGreaterThan(0.4);
    expect(SARIMBUN_SITE_MANIFEST.pit.depthM).toBeGreaterThan(0.1);
    expect(SARIMBUN_LATITUDE_DEG).toBeCloseTo(1.43, 2);
  });

  it('steps CombustionEngine and GroundGrid cleanly in pure Node without WebGL/DOM', () => {
    const engine = new CombustionEngine();
    const ground = new GroundGrid({
      sizeM: 1.6,
      resolution: 32,
      initialSoilMoisture: 0.6,
    });

    const centerIdx = ground.worldToCellIndex(0, 0);
    expect(centerIdx).not.toBeNull();
    expect(ground.getCell(centerIdx!.ix, centerIdx!.iz)?.material).toBe('laterite');
    expect(ground.worldToCellIndex(10, 10)).toBeNull();

    const env = getEnvironmentPreset('humid_dusk');
    const matchstick: MatchstickState = {
      active: false,
      struck: false,
      worldPosition: [0, 0, 0],
      tiltDeg: -20,
      remainingSeconds: 18,
      powerWatts: 65,
      remainingMatchesInBox: 18,
      boxMoisture: 0,
      extinguishedReason: 'none',
    };
    const airflow: AirflowToolState = {
      active: false,
      originPosition: [0, 0.2, 0.5],
      direction: [0, -0.3, -1],
      speedMs: 1.2,
      coneHalfAngleDeg: 18,
    };

    const snapshot = engine.step(
      { realDtSec: 1 / 60, timeScale: 1, environment: env },
      ground,
      matchstick,
      airflow,
    );

    expect(snapshot.nodesByFuelId.size).toBe(0);
    expect(snapshot.pendingFractures).toHaveLength(0);
    expect(snapshot.diegeticEvents).toHaveLength(0);
  });
});
