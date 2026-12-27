import { describe, expect, it } from 'vitest';
import { FUEL_CATALOG } from '../../assets/fuelCatalog';
import { SARIMBUN_SITE_MANIFEST } from '../../world/sarimbunSiteManifest';
import { CombustionEngine } from '../combustion';
import { getEnvironmentPreset } from '../environment';
import { GroundGrid } from '../groundGrid';
import { createPresetFuels } from '../simRuntime';
import type {
  AirflowToolState,
  DiegeticEventKind,
  EnvironmentState,
  FuelItem,
  FuelType,
  MatchstickState,
  ThermalNode,
  Vec3Tuple,
} from '../types';

const DT = 1 / 60;
/** Euler XYZ that lays a Y-axis capsule along world +X. */
const ALONG_X: Vec3Tuple = [0, 0, -Math.PI / 2];

function calmEnv(windSpeed = 0, directionDeg = 90): EnvironmentState {
  const env = getEnvironmentPreset('dry_spell');
  env.wind = { speedMs: windSpeed, directionDeg, gustStrength: 0 };
  return env;
}

function makeGround(): GroundGrid {
  return new GroundGrid({ sizeM: 3, resolution: 32, initialSoilMoisture: 0.3 });
}

function makeItem(
  id: string,
  fuelType: FuelType,
  position: Vec3Tuple,
  rotation: Vec3Tuple = ALONG_X,
  overrides: Partial<FuelItem> = {},
): FuelItem {
  const spec = FUEL_CATALOG[fuelType];
  return {
    id,
    fuelType,
    position,
    rotation,
    radiusM: spec.radiusM,
    lengthM: spec.lengthM,
    massKg: spec.massKg,
    crossSection: 'whole',
    processingState: 'raw',
    shavingCurlCount: 0,
    compressionRatio: 0,
    barkMoisturePct: spec.barkMoisturePct,
    coreMoisturePct: spec.coreMoisturePct,
    remainingMassFraction: 1,
    ...overrides,
  };
}

function makeMatch(position: Vec3Tuple, overrides: Partial<MatchstickState> = {}): MatchstickState {
  return {
    active: true,
    struck: true,
    worldPosition: position,
    tiltDeg: 0,
    remainingSeconds: 18,
    powerWatts: 65,
    remainingMatchesInBox: 17,
    boxMoisture: 0,
    extinguishedReason: 'none',
    ...overrides,
  };
}

function offMatch(): MatchstickState {
  return makeMatch([0, 5, 0], { active: false, struck: false });
}

function makeAirflow(overrides: Partial<AirflowToolState> = {}): AirflowToolState {
  return {
    active: false,
    originPosition: [0, 0.2, 0.5],
    direction: [0, 0, -1],
    speedMs: 1,
    coneHalfAngleDeg: 20,
    ...overrides,
  };
}

interface Rig {
  engine: CombustionEngine;
  ground: GroundGrid;
  env: EnvironmentState;
  match: MatchstickState;
  airflow: AirflowToolState;
  events: Map<DiegeticEventKind, number>;
  timeScale: number;
  tick: () => void;
  run: (seconds: number, each?: () => void) => void;
}

function makeRig(env: EnvironmentState = calmEnv()): Rig {
  const rig: Rig = {
    engine: new CombustionEngine(),
    ground: makeGround(),
    env,
    match: offMatch(),
    airflow: makeAirflow(),
    events: new Map(),
    timeScale: 1,
    tick() {
      const snap = rig.engine.step(
        { realDtSec: DT, timeScale: rig.timeScale, environment: rig.env },
        rig.ground,
        rig.match,
        rig.airflow,
      );
      for (const e of snap.diegeticEvents) {
        rig.events.set(e.kind, (rig.events.get(e.kind) ?? 0) + 1);
      }
    },
    run(seconds, each) {
      const steps = Math.round((seconds * 60) / rig.timeScale);
      for (let i = 0; i < steps; i += 1) {
        rig.tick();
        each?.();
      }
    },
  };
  return rig;
}

function maxOf(nodes: ThermalNode[], pick: (n: ThermalNode) => number): number {
  return Math.max(...nodes.map(pick));
}

describe('Sprint 1A — CombustionEngine fire triangle', () => {
  it('registers segmented ThermalNodes (7–9 per stick, 1–3 for tinder/leaves)', () => {
    const rig = makeRig();
    const counts: Record<FuelType, [number, number]> = {
      hanging_twig: [7, 9],
      damp_ground_stick: [7, 9],
      thick_branch: [7, 9],
      dry_lalang: [1, 3],
      dry_leaves: [1, 3],
      fresh_green_leaves: [1, 3],
    };
    (Object.keys(counts) as FuelType[]).forEach((type, i) => {
      const nodes = rig.engine.registerFuel(makeItem(`f${i}`, type, [i * 0.2, 0.05, 0]));
      expect(nodes.length).toBeGreaterThanOrEqual(counts[type][0]);
      expect(nodes.length).toBeLessThanOrEqual(counts[type][1]);
    });
  });

  it('Test 1: burning dry leaves scorch a seasoned log into 200–280°C without igniting it', () => {
    const rig = makeRig();
    const leaves = rig.engine.registerFuel(
      makeItem('leaves', 'dry_leaves', [0, 0.035, 0], ALONG_X, {
        massKg: 0.03,
      }),
    );
    const log = rig.engine.registerFuel(
      makeItem('log', 'thick_branch', [0, 0.044, 0.07], ALONG_X, {
        barkMoisturePct: 12,
        coreMoisturePct: 10,
      }),
    );
    rig.match = makeMatch([-0.045, 0.0, 0], { tiltDeg: -30 });

    let maxLogSurface = 0;
    let leavesFlamed = false;
    rig.run(60, () => {
      maxLogSurface = Math.max(maxLogSurface, maxOf(log, (n) => n.surfaceTempC));
      if (leaves.some((n) => n.state === 'flaming')) leavesFlamed = true;
      expect(maxOf(log, (n) => n.pyrolysisRate)).toBe(0);
      expect(log.every((n) => n.state !== 'flaming' && n.state !== 'smoldering')).toBe(true);
    });

    expect(leavesFlamed).toBe(true);
    expect(maxLogSurface).toBeGreaterThanOrEqual(200);
    expect(maxLogSurface).toBeLessThanOrEqual(280);
    expect(maxOf(log, (n) => n.scorchFraction)).toBeGreaterThan(0);
  });

  it('Test 2: a 65 W match on a wet leaf pins at 100°C, steams, and burns out without ignition', () => {
    const rig = makeRig();
    const wet = rig.engine.registerFuel(
      makeItem('wet', 'dry_leaves', [0, 0.035, 0], ALONG_X, {
        barkMoisturePct: 55,
        coreMoisturePct: 55,
      }),
    );
    rig.match = makeMatch([-0.045, 0.0, 0], { tiltDeg: 0, remainingSeconds: 18 });

    let peak = 0;
    let pinned = 0;
    rig.run(20, () => {
      const hot = wet.reduce((a, b) => (a.surfaceTempC > b.surfaceTempC ? a : b));
      peak = Math.max(peak, hot.surfaceTempC);
      if (Math.abs(hot.surfaceTempC - 100) < 1.5) pinned += 1;
      expect(wet.every((n) => n.state !== 'flaming' && n.state !== 'smoldering')).toBe(true);
    });

    expect(rig.match.active).toBe(false);
    expect(rig.match.extinguishedReason).toBe('burned_out');
    expect(peak).toBeLessThanOrEqual(101);
    expect(peak).toBeGreaterThan(95);
    expect(pinned).toBeGreaterThan(60);
    expect(rig.events.get('boiling_steam') ?? 0).toBeGreaterThan(0);
    expect(wet.every((n) => n.waterMassKg > 0)).toBe(true);
    expect(maxOf(wet, (n) => n.pyrolysisRate)).toBe(0);
  });

  it('Test 3: match held above lalang fails; underneath it goes drying -> smoldering -> flaming', () => {
    // Above: the plume rises away from the tinder.
    const above = makeRig();
    const aboveNodes = above.engine.registerFuel(makeItem('lalang', 'dry_lalang', [0, 0.02, 0]));
    above.match = makeMatch([0, 0.12, 0], { tiltDeg: -20 });
    above.run(18);
    expect(aboveNodes.every((n) => n.state !== 'smoldering' && n.state !== 'flaming')).toBe(true);
    expect(maxOf(aboveNodes, (n) => n.surfaceTempC)).toBeLessThan(80);

    // Underneath on the windward side (wind blows toward +X, so the match sits at -X).
    const under = makeRig(calmEnv(0.8, 90));
    const nodes = under.engine.registerFuel(makeItem('lalang', 'dry_lalang', [0, 0.02, 0]));
    under.match = makeMatch([-0.03, -0.015, 0], { tiltDeg: -20 });
    const seen: string[] = [];
    under.run(18, () => {
      for (const n of nodes) {
        if (seen[seen.length - 1] !== n.state && n.state !== 'ambient') seen.push(n.state);
      }
    });
    const iDrying = seen.indexOf('drying');
    const iSmolder = seen.indexOf('smoldering');
    const iFlame = seen.indexOf('flaming');
    expect(iDrying).toBeGreaterThanOrEqual(0);
    expect(iSmolder).toBeGreaterThan(iDrying);
    expect(iFlame).toBeGreaterThan(iSmolder);
  });

  /** Ignites lalang with a match until at least one node is smoldering, then pulls the match away. */
  function smolderingLalang(): { rig: Rig; nodes: ThermalNode[] } {
    const rig = makeRig();
    const nodes = rig.engine.registerFuel(makeItem('lalang', 'dry_lalang', [0, 0.02, 0]));
    rig.match = makeMatch([-0.03, -0.015, 0], { tiltDeg: -20 });
    for (let i = 0; i < 60 * 20; i += 1) {
      rig.tick();
      if (nodes.some((n) => n.state === 'smoldering')) break;
    }
    expect(nodes.some((n) => n.state === 'smoldering')).toBe(true);
    rig.match.active = false;
    return { rig, nodes };
  }

  it('Test 4a: gentle airflow revives smoldering tinder (no airflow does not)', () => {
    const calm = smolderingLalang();
    calm.rig.run(4);
    expect(calm.nodes.some((n) => n.state === 'flaming')).toBe(false);

    const fanned = smolderingLalang();
    fanned.rig.airflow = makeAirflow({
      active: true,
      originPosition: [0, 0.02, 0.3],
      direction: [0, 0, -1],
      speedMs: 1.0,
    });
    fanned.rig.run(6);
    expect(fanned.nodes.some((n) => n.state === 'flaming')).toBe(true);
    expect(fanned.rig.events.get('airflow_blowout') ?? 0).toBe(0);
  });

  it('Test 4b: hard airflow snuffs a fragile flame and emits airflow_blowout', () => {
    const { rig, nodes } = smolderingLalang();
    rig.airflow = makeAirflow({
      active: true,
      originPosition: [0, 0.02, 0.3],
      direction: [0, 0, -1],
      speedMs: 1.0,
    });
    for (let i = 0; i < 60 * 10 && !nodes.some((n) => n.state === 'flaming'); i += 1) rig.tick();
    expect(nodes.some((n) => n.state === 'flaming')).toBe(true);

    rig.airflow = makeAirflow({
      active: true,
      originPosition: [0, 0.02, 0.3],
      direction: [0, 0, -1],
      speedMs: 6,
    });
    rig.run(1);
    expect(nodes.some((n) => n.state === 'flaming')).toBe(false);
    expect(rig.events.get('airflow_blowout') ?? 0).toBeGreaterThan(0);
  });

  it('Test 5: a solid obstruction above a flame blocks and absorbs upward heat', () => {
    const heatAbove = (withBlocker: boolean) => {
      const rig = makeRig();
      const target = rig.engine.registerFuel(makeItem('target', 'dry_lalang', [0, 0.095, 0]));
      let blocker: ThermalNode[] = [];
      if (withBlocker) {
        blocker = rig.engine.registerFuel(
          makeItem('blocker', 'damp_ground_stick', [0, 0.05, 0], ALONG_X, {
            barkMoisturePct: 10,
            coreMoisturePct: 10,
          }),
        );
      }
      rig.match = makeMatch([0, 0.0, 0], { remainingSeconds: 40 });
      rig.run(4);
      return {
        target: maxOf(target, (n) => n.surfaceTempC),
        blocker: blocker.length ? maxOf(blocker, (n) => n.surfaceTempC) : 0,
      };
    };

    const open = heatAbove(false);
    const blocked = heatAbove(true);
    expect(open.target).toBeGreaterThan(60);
    expect(blocked.target - 28).toBeLessThan((open.target - 28) * 0.5);
    expect(blocked.blocker).toBeGreaterThan(30);
  });

  it('smothers flames in crushed, oxygen-starved tinder (oxygen_smother)', () => {
    const rig = makeRig();
    const nodes = rig.engine.registerFuel(
      makeItem('crushed', 'dry_lalang', [0, 0.02, 0], ALONG_X, { compressionRatio: 0.98 }),
    );
    rig.match = makeMatch([-0.03, -0.015, 0], { tiltDeg: -20, remainingSeconds: 40 });
    rig.run(30);
    expect(nodes.every((n) => n.state !== 'flaming')).toBe(true);
    expect(rig.events.get('oxygen_smother') ?? 0).toBeGreaterThan(0);
  });

  it('Test 6: heavy sustained load (> 6.5 N) fractures a hanging twig; 60× time-lapse stays finite', () => {
    const rig = makeRig();
    rig.engine.registerFuel(makeItem('twig', 'hanging_twig', [0, 0.3, 0]));
    rig.run(0.5);
    expect(rig.engine.getNodes('twig')!.every((n) => n.sustainedLoadNewtons === 0)).toBe(true);

    rig.engine.setContactLoad('twig', 7.2);
    const pending: string[] = [];
    let creaked = false;
    for (let i = 0; i < 60 * 3; i += 1) {
      const snap = rig.engine.step(
        { realDtSec: DT, timeScale: 1, environment: rig.env },
        rig.ground,
        rig.match,
        rig.airflow,
      );
      if (snap.diegeticEvents.some((e) => e.kind === 'twig_creak_warning')) creaked = true;
      for (const f of snap.pendingFractures) pending.push(`${f.fuelId}:${f.cause}`);
    }
    expect(creaked).toBe(true);
    expect(pending).toEqual(['twig:weight_overload']);

    // 60× time-lapse of a burning mixed pile: finite and bounded.
    const lapse = makeRig(calmEnv(1.2));
    lapse.engine.registerFuel(makeItem('lalang', 'dry_lalang', [0, 0.02, 0]));
    lapse.engine.registerFuel(makeItem('twig', 'hanging_twig', [0, 0.04, 0.03]));
    lapse.engine.registerFuel(makeItem('log', 'thick_branch', [0, 0.044, 0.12]));
    lapse.engine.registerFuel(makeItem('wet', 'fresh_green_leaves', [0.1, 0.04, 0]));
    lapse.match = makeMatch([-0.03, -0.015, 0], { tiltDeg: -20 });
    lapse.timeScale = 60;
    for (let i = 0; i < 60 * 30; i += 1) {
      lapse.tick();
      if (i % 120 === 0) {
        for (const id of ['lalang', 'twig', 'log', 'wet']) {
          for (const n of lapse.engine.getNodes(id)!) {
            for (const v of [
              n.surfaceTempC,
              n.coreTempC,
              n.waterMassKg,
              n.dryWoodMassKg,
              n.charMassKg,
              n.scorchFraction,
              n.charInsulationFactor,
              n.pyrolysisRate,
              n.sustainedLoadNewtons,
            ]) {
              expect(Number.isFinite(v)).toBe(true);
            }
            expect(n.surfaceTempC).toBeLessThanOrEqual(1100);
            expect(n.surfaceTempC).toBeGreaterThanOrEqual(0);
          }
        }
      }
    }
  });

  it('falls back to the FuelItem initial transform while a fractured body is still mounting', () => {
    const engine = new CombustionEngine({ transformSource: () => undefined });
    const nodes = engine.registerFuel(makeItem('child', 'hanging_twig', [0.4, 0.2, -0.1]));
    engine.step(
      { realDtSec: DT, timeScale: 1, environment: calmEnv() },
      makeGround(),
      offMatch(),
      makeAirflow(),
    );
    // Capsule axis laid along +X through the initial position.
    expect(nodes[0].worldPosition[1]).toBeCloseTo(0.2, 3);
    expect(nodes[nodes.length - 1].worldPosition[0]).toBeGreaterThan(0.4);
  });

  it('ignites the Ready Teepee Lay tinder and kindling twigs from a match in the hearth channel', () => {
    const { pit } = SARIMBUN_SITE_MANIFEST;
    const env = getEnvironmentPreset('humid_dusk');
    const engine = new CombustionEngine();
    const ground = new GroundGrid({
      sizeM: 3.6,
      resolution: 40,
      initialSoilMoisture: env.soilMoistureBase,
      pit: {
        centerX: pit.center[0],
        centerZ: pit.center[2],
        widthM: pit.widthM,
        lengthM: pit.lengthM,
        depthM: pit.depthM,
      },
    });
    const fuels = createPresetFuels('ready_teepee', 'humid_dusk');
    for (const item of fuels) {
      engine.registerFuel(item);
    }

    const match = makeMatch([0, -pit.depthM + 0.014, 0], {
      tiltDeg: -20,
      remainingSeconds: 18,
      powerWatts: 65,
    });
    const airflow = makeAirflow();

    let lalangFlamed = false;
    let leavesFlamed = false;
    const flamedTwigs = new Set<string>();

    for (let i = 0; i < 60 * 35; i += 1) {
      engine.step({ realDtSec: DT, timeScale: 1, environment: env }, ground, match, airflow);
      for (const id of ['teepee_lalang_1', 'teepee_lalang_2']) {
        if (engine.getNodes(id)?.some((n) => n.state === 'flaming')) lalangFlamed = true;
      }
      if (engine.getNodes('teepee_leaves_1')?.some((n) => n.state === 'flaming')) {
        leavesFlamed = true;
      }
      for (let k = 1; k <= 6; k += 1) {
        const id = `teepee_twig_${k}`;
        if (engine.getNodes(id)?.some((n) => n.state === 'flaming')) flamedTwigs.add(id);
      }
      if (lalangFlamed && leavesFlamed && flamedTwigs.size >= 2) break;
    }

    expect(lalangFlamed).toBe(true);
    expect(leavesFlamed).toBe(true);
    expect(flamedTwigs.size).toBeGreaterThanOrEqual(2);
  }, 15000);

  it('ignites the Log Cabin lay upward from tinder into roof kindling twigs', () => {
    const { pit } = SARIMBUN_SITE_MANIFEST;
    const env = getEnvironmentPreset('humid_dusk');
    const engine = new CombustionEngine();
    const ground = new GroundGrid({
      sizeM: 3.6,
      resolution: 40,
      initialSoilMoisture: env.soilMoistureBase,
      pit: {
        centerX: pit.center[0],
        centerZ: pit.center[2],
        widthM: pit.widthM,
        lengthM: pit.lengthM,
        depthM: pit.depthM,
      },
    });
    for (const item of createPresetFuels('log_cabin', 'humid_dusk')) {
      engine.registerFuel(item);
    }

    const match = makeMatch([0, -pit.depthM + 0.014, 0], {
      tiltDeg: -20,
      remainingSeconds: 18,
      powerWatts: 65,
    });
    const airflow = makeAirflow();

    let lalangFlamed = false;
    let leavesFlamed = false;
    const flamedRoof = new Set<string>();

    for (let i = 0; i < 60 * 30; i += 1) {
      engine.step({ realDtSec: DT, timeScale: 1, environment: env }, ground, match, airflow);
      if (engine.getNodes('cabin_lalang_1')?.some((n) => n.state === 'flaming')) lalangFlamed = true;
      if (engine.getNodes('cabin_leaves_1')?.some((n) => n.state === 'flaming')) leavesFlamed = true;
      for (const id of ['cabin_roof_1', 'cabin_roof_2', 'cabin_roof_3']) {
        if (engine.getNodes(id)?.some((n) => n.state === 'flaming')) flamedRoof.add(id);
      }
      if (lalangFlamed && leavesFlamed && flamedRoof.size >= 2) break;
    }

    expect(lalangFlamed).toBe(true);
    expect(leavesFlamed).toBe(true);
    expect(flamedRoof.size).toBeGreaterThanOrEqual(2);
  }, 15000);

  it('ignites a stick locally at one end and spreads heat axially along the grain', () => {
    const rig = makeRig();
    const nodes = rig.engine.registerFuel(
      makeItem('twig', 'hanging_twig', [0, 0.03, 0], ALONG_X, {
        barkMoisturePct: 12,
        coreMoisturePct: 10,
      }),
    );
    // Hold match directly under node[0] (left end at x ≈ -0.205)
    const endX = -FUEL_CATALOG.hanging_twig.lengthM * 0.42;
    rig.match = makeMatch([endX, 0.0, 0], { tiltDeg: -20, remainingSeconds: 30 });
    rig.run(14);

    // Heating is strictly localized near the lit tip, not uniform across the whole stick
    expect(nodes[0].surfaceTempC).toBeGreaterThan(nodes[nodes.length - 1].surfaceTempC + 100);
    // Neighbor node[1] conducts heat axially from node[0] well above ambient
    expect(nodes[1].surfaceTempC).toBeGreaterThan(nodes[nodes.length - 1].surfaceTempC + 25);
  });

  it('seeds a 2D point-ignition UV on a dry leaf and grows scorch/burn radii outward', () => {
    const rig = makeRig();
    rig.engine.registerFuel(makeItem('leaf', 'dry_leaves', [0, 0.035, 0], ALONG_X));
    rig.match = makeMatch([-0.045, 0.0, 0], { tiltDeg: -30, remainingSeconds: 25 });

    const before = rig.engine.getLeafBurn('leaf');
    expect(before).not.toBeNull();
    expect(before!.seeded).toBe(false);
    expect(before!.burnRadius).toBe(0);

    rig.run(22);

    const after = rig.engine.getLeafBurn('leaf')!;
    expect(after.seeded).toBe(true);
    expect(after.scorchRadius).toBeGreaterThan(0.2);
    expect(after.burnRadius).toBeGreaterThan(0.15);
    expect(after.burnRadius).toBeLessThan(1.49);
  });
});
