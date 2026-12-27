import { FUEL_CATALOG } from '../assets/fuelCatalog';
import type { GroundGrid } from './groundGrid';
import type {
  AirflowToolState,
  DiegeticEvent,
  DiegeticEventKind,
  FractureCause,
  FuelItem,
  FuelSpec,
  FuelType,
  HeatSource,
  LeafBurnState,
  MatchstickState,
  QuatTuple,
  SimulationTickContext,
  ThermalNode,
  Vec3Tuple,
} from './types';

export interface PendingFracture {
  fuelId: string;
  nodeIndex: number;
  cause: Extract<FractureCause, 'weight_overload' | 'burn_through'>;
}

export interface CombustionSnapshot {
  nodesByFuelId: ReadonlyMap<string, ThermalNode[]>;
  activeHeatSources: readonly HeatSource[];
  /** Node indices flagged for weight-overload or burn-through collapse on this tick */
  pendingFractures: readonly PendingFracture[];
  /** Sensory failure/state cues driving audio-visual feedback & optional Debrief Lens */
  diegeticEvents: readonly DiegeticEvent[];
}

export interface BodyTransform {
  position: Vec3Tuple;
  quaternion: QuatTuple;
}

/**
 * Live transform provider (e.g. backed by `bodyRegistry` in the render layer).
 * Returning `undefined` (body not yet mounted after a fracture / spawn) makes the
 * engine fall back to the FuelItem's initial `position` / `rotation`.
 */
export type TransformSource = (fuelId: string) => BodyTransform | undefined;

// ───────────────────────────── Calibration constants ─────────────────────────────

const MAX_SUBSTEP_SEC = 0.05;
const MAX_SUBSTEPS = 600;
const MAX_REAL_DT_SEC = 0.1;

const LATENT_HEAT_J_PER_KG = 2.26e6;
const WATER_CP = 4180;
const K_DRY_WOOD = 0.12;
const SIGMA = 5.67e-8;
const EMISSIVITY = 0.9;
const H_CONV = 10;
const ABSORPTIVITY = 0.9;

const T_SCORCH_C = 200;
const T_PYROLYSIS_C = 280;
const T_SPONTANEOUS_C = 450;
const LOW_FLUX_GLOW_WM2 = 20000;

const WOOD_DENSITY = 500;
const SKIN_DEPTH_M = 0.00025;
const REGRESSION_M_PER_S = 0.7e-5;
const CHAR_YIELD = 0.2;
const CHAR_CONTRACTION = 0.8;
const PYROLYSIS_HEAT_J_PER_KG = 4e5;
const SCORCH_HEAT_J_PER_KG = 1e5;
const C_MIN = 0.25;
const C_R = 350;

const Q_BACK_FLAME = 28000;
const Q_BACK_SMOLDER = 16000;
const Q_BACK_EMBER = 7000;
const FLAME_HEAT_FRACTION = 0.5;
const SMOLDER_HEAT_FRACTION = 0.35;

const OXYGEN_SMOTHER_LEVEL = 0.28;
const OXYGEN_FLAME_LEVEL = 0.35;
const LOAD_EMA_TAU_SEC = 0.35;
const GRAVITY = 9.81;

const MATCH_BLOWOUT_MS = 2.6;
const MATCH_REACH_M = 0.14;
/** Buoyant hot-gas entrainment makes a match flame heat fine fuel better than its raw wattage. */
const MATCH_ENTRAINMENT_GAIN = 1.5;

const NODE_COUNT: Record<FuelType, number> = {
  dry_lalang: 3,
  dry_leaves: 2,
  fresh_green_leaves: 2,
  hanging_twig: 7,
  damp_ground_stick: 8,
  thick_branch: 9,
};

/** How solidly a fuel blocks upward plume heat (wet flat leaves & logs �?wispy lalang). */
const OCCLUSION_OPACITY: Record<FuelType, number> = {
  dry_lalang: 0.35,
  dry_leaves: 0.5,
  fresh_green_leaves: 0.85,
  hanging_twig: 0.65,
  damp_ground_stick: 0.9,
  thick_branch: 0.95,
};

interface NodeInternal {
  node: ThermalNode;
  fuel: FuelState;
  index: number;
  spec: FuelSpec;
  segLenM: number;
  radiusM: number;
  /** Projected (heat-receiving) area, m² */
  aProj: number;
  /** Convective / radiative loss area, m² */
  aLoss: number;
  /** Pyrolysing bulk area (A/V-derived), m² */
  aPyr: number;
  skinDry0: number;
  dry0: number;
  skinWater: number;
  coreWater: number;
  segA: Vec3Tuple;
  segB: Vec3Tuple;
  qExtW: number;
  qPilotW: number;
  glowProgress: number;
  coldTimer: number;
  flameAge: number;
  autoLoadN: number;
  externalLoadN: number;
  mdot: number;
  groundHeight: number;
}

interface FuelState {
  item: FuelItem;
  spec: FuelSpec;
  nodes: NodeInternal[];
  publicNodes: ThermalNode[];
  fractureFlagged: boolean;
  manual?: BodyTransform;
  /** Latest world center + quaternion for local-space projections */
  livePosition: Vec3Tuple;
  liveQuaternion: QuatTuple;
  /** Smoothed incoming heat direction in world space (for directional underside scorching) */
  heatDirWorld: Vec3Tuple;
  /** 2D radial burn-front state for leaf fuels */
  leafBurn: LeafBurnState | null;
}

interface Src {
  hs: HeatSource;
  node: NodeInternal | null;
  convFrac: number;
  radFrac: number;
}

interface Coupling {
  src: number;
  target: NodeInternal;
  /** Fractions of source power (already × transmission) */
  conv: number;
  rad: number;
  blocker: NodeInternal | null;
  /** Fractions deflected into / absorbed by the blocking node */
  blockedConv: number;
  blockedRad: number;
}

// ───────────────────────────── Vector helpers ─────────────────────────────

function sub3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot3(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function len3(a: Vec3Tuple): number {
  return Math.hypot(a[0], a[1], a[2]);
}
function norm3(a: Vec3Tuple): Vec3Tuple {
  const l = len3(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Three.js-compatible Euler `XYZ` -> quaternion `[x, y, z, w]`. */
export function eulerXYZToQuaternion(rot: Vec3Tuple): QuatTuple {
  const c1 = Math.cos(rot[0] / 2);
  const c2 = Math.cos(rot[1] / 2);
  const c3 = Math.cos(rot[2] / 2);
  const s1 = Math.sin(rot[0] / 2);
  const s2 = Math.sin(rot[1] / 2);
  const s3 = Math.sin(rot[2] / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

/** Rotates the stick's local +Y axis (capsule axis) by a quaternion. */
function axisFromQuaternion(q: QuatTuple): Vec3Tuple {
  const [x, y, z, w] = q;
  return [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
}

/** Rotates vector v by the inverse (conjugate) of unit quaternion q (world -> local). */
function worldToLocalVec(v: Vec3Tuple, q: QuatTuple): Vec3Tuple {
  const qx = -q[0];
  const qy = -q[1];
  const qz = -q[2];
  const qw = q[3];
  const ix = qw * v[0] + qy * v[2] - qz * v[1];
  const iy = qw * v[1] + qz * v[0] - qx * v[2];
  const iz = qw * v[2] + qx * v[1] - qy * v[0];
  const iw = -qx * v[0] - qy * v[1] - qz * v[2];
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}

function closestOnSegment(p: Vec3Tuple, a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  const ab = sub3(b, a);
  const denom = dot3(ab, ab);
  const t = denom > 1e-12 ? clamp(dot3(sub3(p, a), ab) / denom, 0, 1) : 0;
  return [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
}

/** Closest distance between segments p1-q1 and p2-q2, plus the parameter along the first. */
function segmentSegment(
  p1: Vec3Tuple,
  q1: Vec3Tuple,
  p2: Vec3Tuple,
  q2: Vec3Tuple,
): { dist: number; s: number } {
  const d1 = sub3(q1, p1);
  const d2 = sub3(q2, p2);
  const r = sub3(p1, p2);
  const a = dot3(d1, d1);
  const e = dot3(d2, d2);
  const f = dot3(d2, r);
  let s: number;
  let t: number;
  if (a <= 1e-12 && e <= 1e-12) {
    return { dist: len3(r), s: 0 };
  }
  if (a <= 1e-12) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = dot3(d1, r);
    if (e <= 1e-12) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = dot3(d1, d2);
      const denom = a * e - b * b;
      s = denom > 1e-12 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }
  const c1: Vec3Tuple = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s];
  const c2: Vec3Tuple = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
  return { dist: len3(sub3(c1, c2)), s };
}

function smoothstep01(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function blowoutThreshold(spec: FuelSpec, stability: number): number {
  return spec.weakFlameBlowoutMs * (0.4 + 0.6 * clamp(stability, 0, 1));
}

/**
 * Headless, semi-implicit sub-stepped Fire Triangle combustion engine.
 * Runs in plain Node (no React / Three / WebGL).
 *
 * Calibrated from `docs/research/01-combustion-physics.md`:
 * 1. Three thermal regimes: <200°C drying, 200�?80°C endothermic scorch, 280�?50°C pyrolysis.
 * 2. <20 kW/m² piloted ignition passes through localized glowing (`smoldering`) first.
 * 3. 100°C latent-heat wall (L_v = 2.26 MJ/kg) + moisture-boosted conductivity (up to ~1.9×).
 * 4. Pirk et al. char insulation c = c_min + (1 - c_min) * exp(-c_r * H_c).
 * 5. Vertical-first convective plumes with ray/segment occlusion; tilt only via wind / fanning.
 * 6. Dual-edged airflow (smother vs. blowout) + EMA-filtered structural twig collapse.
 *
 * Each ThermalNode is a two-layer lumped model: a thin heated skin (`surfaceTempC`, holds the
 * bark moisture) over a conductive core (`coreTempC`, holds the heartwood moisture).
 * Temperature updates are linear-implicit, so they are unconditionally stable.
 *
 * NOTE: `step()` mutates the passed `MatchstickState` in place (burn timer, `active`,
 * `extinguishedReason`) so the render layer can hold a single live object without
 * calling `setState` inside `useFrame`. Wind `directionDeg` is the heading the air flows toward.
 */
export class CombustionEngine {
  private readonly fuels = new Map<string, FuelState>();
  private readonly nodesByFuelId = new Map<string, ThermalNode[]>();
  private readonly activeHeatSources: HeatSource[] = [];
  private readonly pendingFractures: PendingFracture[] = [];
  private readonly diegeticEvents: DiegeticEvent[] = [];
  private readonly lastEmitSec = new Map<string, number>();

  private transformSource: TransformSource | null = null;
  private simTimeSec = 0;

  private sources: Src[] = [];
  private couplings: Coupling[] = [];
  private allNodes: NodeInternal[] = [];
  private ambientC = 28;
  private lastCouplingTimeSec = -Infinity;
  private lastCouplingSourceCount = -1;
  private lastCouplingNodeCount = -1;
  private lastCouplingMatchKey = '';

  constructor(options?: { transformSource?: TransformSource }) {
    this.transformSource = options?.transformSource ?? null;
  }

  setTransformSource(source: TransformSource | null): void {
    this.transformSource = source;
  }

  /** Manual transform override (headless tests / non-physics callers). */
  setTransform(fuelId: string, position: Vec3Tuple, rotationOrQuat: Vec3Tuple | QuatTuple): void {
    const state = this.fuels.get(fuelId);
    if (!state) return;
    const quaternion =
      rotationOrQuat.length === 4
        ? (rotationOrQuat as QuatTuple)
        : eulerXYZToQuaternion(rotationOrQuat as Vec3Tuple);
    state.manual = { position, quaternion };
  }

  /** Sets an external instantaneous transverse load (N) on one node (default: mid-span). */
  setContactLoad(fuelId: string, newtons: number, nodeIndex?: number): void {
    const state = this.fuels.get(fuelId);
    if (!state) return;
    for (const n of state.nodes) n.externalLoadN = 0;
    const idx = nodeIndex ?? Math.floor(state.nodes.length / 2);
    const target = state.nodes[clamp(idx, 0, state.nodes.length - 1)];
    if (target) target.externalLoadN = Math.max(0, newtons);
  }

  get timeSec(): number {
    return this.simTimeSec;
  }

  getNodes(fuelId: string): ThermalNode[] | undefined {
    return this.nodesByFuelId.get(fuelId);
  }

  /** Returns the 2D radial burn-front state for leaf fuels, or null for wood sticks. */
  getLeafBurn(fuelId: string): Readonly<LeafBurnState> | null {
    return this.fuels.get(fuelId)?.leafBurn ?? null;
  }

  /** Returns the smoothed incoming heat direction in the fuel's local space (for underside scorching). */
  getLocalHeatDirection(fuelId: string): Vec3Tuple {
    const f = this.fuels.get(fuelId);
    if (!f) return [0, 0, -1];
    return norm3(worldToLocalVec(f.heatDirWorld, f.liveQuaternion));
  }

  /** Segmented nodes: 7�? per wood stick, 2�? per tinder / leaf piece. */
  registerFuel(item: FuelItem): ThermalNode[] {
    const spec = FUEL_CATALOG[item.fuelType];
    const count = NODE_COUNT[item.fuelType];
    const segLen = item.lengthM / count;
    const radius = item.radiusM;
    const volume = Math.PI * radius * radius * item.lengthM;
    const aProj = 2 * radius * segLen;
    const aLoss = Math.PI * radius * segLen * 0.35;
    const aPyr = (spec.surfaceAreaToVolume * volume) / count;

    const nodeTotalMass = (item.massKg * item.remainingMassFraction) / count;
    const avgMoist = (item.barkMoisturePct * 0.4 + item.coreMoisturePct * 0.6) / 100;
    const nodeDry = nodeTotalMass / (1 + avgMoist);

    const isLeaf = item.fuelType === 'dry_leaves' || item.fuelType === 'fresh_green_leaves';
    const fuelState: FuelState = {
      item,
      spec,
      nodes: [],
      publicNodes: [],
      fractureFlagged: false,
      livePosition: [...item.position] as Vec3Tuple,
      liveQuaternion: eulerXYZToQuaternion(item.rotation),
      heatDirWorld: [0, -1, 0],
      leafBurn: isLeaf
        ? {
            igniteU: 0.5,
            igniteV: 0.5,
            seeded: false,
            burnRadius: 0,
            scorchRadius: 0,
            frontGlow: 0,
          }
        : null,
    };

    for (let i = 0; i < count; i += 1) {
      const skinDry0 = Math.min(nodeDry * 0.9, WOOD_DENSITY * aProj * SKIN_DEPTH_M);
      const coreDry = nodeDry - skinDry0;
      const skinWater = (skinDry0 * item.barkMoisturePct) / 100;
      const coreWater = (coreDry * item.coreMoisturePct) / 100;
      const node: ThermalNode = {
        id: `${item.id}#n${i}`,
        fuelId: item.id,
        axisT: (i + 0.5) / count,
        worldPosition: [...item.position] as Vec3Tuple,
        surfaceTempC: this.ambientC,
        coreTempC: this.ambientC,
        waterMassKg: skinWater + coreWater,
        evaporationRateKgPerSec: 0,
        dryWoodMassKg: nodeDry,
        charMassKg: 0,
        scorchFraction: 0,
        charFraction: 0,
        charThicknessM: 0,
        charInsulationFactor: 1,
        pyrolysisRate: 0,
        oxygenAccess: 1 - 0.8 * item.compressionRatio,
        localAirflowMs: 0,
        flameStability: 0,
        sustainedLoadNewtons: 0,
        state: 'ambient',
      };
      fuelState.nodes.push({
        node,
        fuel: fuelState,
        index: i,
        spec,
        segLenM: segLen,
        radiusM: radius,
        aProj,
        aLoss,
        aPyr,
        skinDry0,
        dry0: nodeDry,
        skinWater,
        coreWater,
        segA: [...item.position] as Vec3Tuple,
        segB: [...item.position] as Vec3Tuple,
        qExtW: 0,
        qPilotW: 0,
        glowProgress: 0,
        coldTimer: 0,
        flameAge: 0,
        autoLoadN: 0,
        externalLoadN: 0,
        mdot: 0,
        groundHeight: 1,
      });
      fuelState.publicNodes.push(node);
    }

    this.fuels.set(item.id, fuelState);
    this.nodesByFuelId.set(item.id, fuelState.publicNodes);
    this.rebuildNodeList();
    return fuelState.publicNodes;
  }

  unregisterFuel(fuelId: string): void {
    this.fuels.delete(fuelId);
    this.nodesByFuelId.delete(fuelId);
    this.rebuildNodeList();
  }

  private rebuildNodeList(): void {
    this.allNodes = [];
    for (const f of this.fuels.values()) this.allNodes.push(...f.nodes);
  }

  // ───────────────────────────────── Step ─────────────────────────────────

  /**
   * Advances the thermal simulation by `ctx.realDtSec * ctx.timeScale`
   * using fixed semi-implicit sub-steps (<= 0.05 s) for 60x stability.
   */
  step(
    ctx: SimulationTickContext,
    ground: GroundGrid,
    matchstick: MatchstickState,
    airflowTool: AirflowToolState,
  ): CombustionSnapshot {
    this.pendingFractures.length = 0;
    this.diegeticEvents.length = 0;
    this.activeHeatSources.length = 0;

    const realDt = clamp(ctx.realDtSec, 0, MAX_REAL_DT_SEC);
    const totalDt = realDt * Math.max(0, ctx.timeScale);
    this.ambientC = ctx.environment.ambientTempC;

    const matchLive = matchstick.active && matchstick.struck;
    if (totalDt <= 0 || (this.allNodes.length === 0 && !matchLive)) {
      return this.snapshot();
    }

    const nSub = clamp(Math.ceil(totalDt / MAX_SUBSTEP_SEC), 1, MAX_SUBSTEPS);
    const h = totalDt / nSub;

    this.refreshGeometry(ground);
    this.computeFields(ctx, ground, airflowTool);
    this.computeAutoLoads();
    this.checkMatchBlowout(ctx, ground, matchstick, airflowTool);
    this.buildSources(ctx, ground, matchstick, airflowTool);

    const matchKey =
      matchstick.active && matchstick.struck
        ? `${Math.round(matchstick.worldPosition[0] * 200)},${Math.round(matchstick.worldPosition[1] * 200)},${Math.round(matchstick.worldPosition[2] * 200)}`
        : '';
    const needCouplingRebuild =
      this.sources.length !== this.lastCouplingSourceCount ||
      this.allNodes.length !== this.lastCouplingNodeCount ||
      matchKey !== this.lastCouplingMatchKey ||
      this.simTimeSec - this.lastCouplingTimeSec >= 0.08;
    if (needCouplingRebuild) {
      this.buildCouplings();
      this.lastCouplingTimeSec = this.simTimeSec;
      this.lastCouplingSourceCount = this.sources.length;
      this.lastCouplingNodeCount = this.allNodes.length;
      this.lastCouplingMatchKey = matchKey;
    }

    for (let s = 0; s < nSub; s += 1) {
      this.substep(h, ground, matchstick, airflowTool);
    }

    this.simTimeSec += totalDt;
    this.finalize(ground, totalDt);
    return this.snapshot();
  }

  private snapshot(): CombustionSnapshot {
    return {
      nodesByFuelId: this.nodesByFuelId,
      activeHeatSources: this.activeHeatSources,
      pendingFractures: this.pendingFractures,
      diegeticEvents: this.diegeticEvents,
    };
  }

  reset(): void {
    this.fuels.clear();
    this.nodesByFuelId.clear();
    this.activeHeatSources.length = 0;
    this.pendingFractures.length = 0;
    this.diegeticEvents.length = 0;
    this.lastEmitSec.clear();
    this.allNodes = [];
    this.sources = [];
    this.couplings = [];
    this.simTimeSec = 0;
    this.lastCouplingTimeSec = -Infinity;
    this.lastCouplingSourceCount = -1;
    this.lastCouplingNodeCount = -1;
    this.lastCouplingMatchKey = '';
  }

  // ───────────────────────────── Geometry & fields ─────────────────────────────

  private refreshGeometry(ground: GroundGrid): void {
    for (const f of this.fuels.values()) {
      const live = this.transformSource?.(f.item.id) ?? f.manual;
      // Mount-safe: fall back to the FuelItem's initial transform while the body mounts.
      const position = live?.position ?? f.item.position;
      const quat = live?.quaternion ?? eulerXYZToQuaternion(f.item.rotation);
      f.livePosition = [position[0], position[1], position[2]];
      f.liveQuaternion = [quat[0], quat[1], quat[2], quat[3]];
      const axis = norm3(axisFromQuaternion(quat));
      const L = f.item.lengthM;
      for (const n of f.nodes) {
        const off = (n.node.axisT - 0.5) * L;
        const half = n.segLenM / 2;
        const c: Vec3Tuple = [
          position[0] + axis[0] * off,
          position[1] + axis[1] * off,
          position[2] + axis[2] * off,
        ];
        n.node.worldPosition = c;
        n.segA = [c[0] - axis[0] * half, c[1] - axis[1] * half, c[2] - axis[2] * half];
        n.segB = [c[0] + axis[0] * half, c[1] + axis[1] * half, c[2] + axis[2] * half];
        n.groundHeight = c[1] - ground.floorYAt(c[0], c[2]);
      }
    }
  }

  private windAt(ctx: SimulationTickContext, ground: GroundGrid, p: Vec3Tuple): Vec3Tuple {
    const w = ctx.environment.wind;
    const t = this.simTimeSec;
    const gust =
      1 +
      w.gustStrength *
        0.25 *
        (Math.sin((2 * Math.PI * t) / 5.3) + Math.sin((2 * Math.PI * t) / 2.3 + 1));
    let speed = Math.max(0, w.speedMs * gust);
    if (ground.isInsidePit(p[0], p[2]) && p[1] < 0) {
      speed *= clamp(1 + 8 * p[1], 0.2, 1);
    }
    const rad = (w.directionDeg * Math.PI) / 180;
    return [Math.sin(rad) * speed, 0, Math.cos(rad) * speed];
  }

  private toolAirflowAt(tool: AirflowToolState, p: Vec3Tuple): { speed: number; dir: Vec3Tuple } {
    if (!tool.active || tool.speedMs <= 0) return { speed: 0, dir: [0, 0, 0] };
    const dir = norm3(tool.direction);
    const rel = sub3(p, tool.originPosition);
    const a = dot3(rel, dir);
    if (a < 0.02 || a > 1.5) return { speed: 0, dir };
    const dist = len3(rel);
    const angle = Math.acos(clamp(a / Math.max(dist, 1e-6), -1, 1));
    const half = (tool.coneHalfAngleDeg * Math.PI) / 180;
    if (angle > half) return { speed: 0, dir };
    const falloff = 1 / (1 + (a / 0.5) * (a / 0.5));
    return { speed: tool.speedMs * falloff * (1 - 0.5 * (angle / half)), dir };
  }

  private computeFields(
    ctx: SimulationTickContext,
    ground: GroundGrid,
    tool: AirflowToolState,
  ): void {
    const nodes = this.allNodes;
    for (const n of nodes) {
      const p = n.node.worldPosition;
      const wind = this.windAt(ctx, ground, p);
      const toolFlow = this.toolAirflowAt(tool, p);
      n.node.localAirflowMs = Math.hypot(wind[0], wind[2]) + toolFlow.speed;
    }

    for (const n of nodes) {
      let o2 = 1 - 0.8 * n.fuel.item.compressionRatio;
      let packing = 0;
      let steam = 0;
      const p = n.node.worldPosition;
      for (const m of nodes) {
        if (m === n || m.fuel === n.fuel) continue;
        const q = m.node.worldPosition;
        const dx = p[0] - q[0];
        const dy = p[1] - q[1];
        const dz = p[2] - q[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 0.06 * 0.06) packing += 0.05;
        if (d2 < 0.08 * 0.08 && m.node.evaporationRateKgPerSec > 1e-6) {
          steam += m.node.evaporationRateKgPerSec * 4e4;
        }
      }
      o2 -= Math.min(0.35, packing) + Math.min(0.25, steam);
      o2 += 0.25 * clamp(n.node.localAirflowMs / 1.5, 0, 1);
      n.node.oxygenAccess = clamp(o2, 0.02, 1);
    }
  }

  private computeAutoLoads(): void {
    const nodes = this.allNodes;
    for (const n of nodes) n.autoLoadN = 0;
    for (const upper of nodes) {
      const mass =
        (upper.fuel.item.massKg * upper.fuel.item.remainingMassFraction) / upper.fuel.nodes.length;
      const pu = upper.node.worldPosition;
      for (const lower of nodes) {
        if (lower.fuel === upper.fuel) continue;
        const pl = lower.node.worldPosition;
        const dy = pu[1] - pl[1];
        const reach = upper.radiusM + lower.radiusM;
        if (dy <= 0 || dy > reach + 0.01) continue;
        if (Math.hypot(pu[0] - pl[0], pu[2] - pl[2]) > reach + 0.02) continue;
        lower.autoLoadN += mass * GRAVITY;
      }
    }
  }

  // ───────────────────────────── Sources & plumes ─────────────────────────────

  private plumeDirection(
    ctx: SimulationTickContext,
    ground: GroundGrid,
    tool: AirflowToolState,
    p: Vec3Tuple,
  ): Vec3Tuple {
    const wind = this.windAt(ctx, ground, p);
    const flow = this.toolAirflowAt(tool, p);
    const tx = wind[0] * 0.3 + flow.dir[0] * flow.speed * 0.35;
    const ty = flow.dir[1] * flow.speed * 0.35;
    const tz = wind[2] * 0.3 + flow.dir[2] * flow.speed * 0.35;
    const dir = norm3([tx, 1 + ty, tz]);
    if (dir[1] < 0.35) {
      // never lay a plume flatter than ~70° from vertical
      const hz = Math.hypot(dir[0], dir[2]) || 1;
      const k = 0.94 / hz;
      return norm3([dir[0] * k, 0.35, dir[2] * k]);
    }
    return dir;
  }

  private checkMatchBlowout(
    ctx: SimulationTickContext,
    ground: GroundGrid,
    match: MatchstickState,
    tool: AirflowToolState,
  ): void {
    if (!match.active || !match.struck) return;
    const wind = this.windAt(ctx, ground, match.worldPosition);
    const flow = this.toolAirflowAt(tool, match.worldPosition);
    const speed = Math.hypot(wind[0], wind[2]) + flow.speed;
    if (speed > MATCH_BLOWOUT_MS) {
      match.active = false;
      match.extinguishedReason = 'wind';
      this.emit('airflow_blowout', 'matchstick', match.worldPosition, clamp(speed / 5, 0.2, 1), 0.2);
    }
  }

  private buildSources(
    ctx: SimulationTickContext,
    ground: GroundGrid,
    match: MatchstickState,
    tool: AirflowToolState,
  ): void {
    this.sources = [];

    if (match.active && match.struck && match.remainingSeconds > 0) {
      const dir = this.plumeDirection(ctx, ground, tool, match.worldPosition);
      const hs: HeatSource = {
        id: 'matchstick',
        worldPosition: [...match.worldPosition] as Vec3Tuple,
        powerWatts: match.powerWatts,
        plumeDirection: dir,
        plumeHalfAngleDeg: 22,
        plumeReachM: MATCH_REACH_M,
        radiativeRadiusM: 0.05,
        blowoutAirflowMs: MATCH_BLOWOUT_MS,
        kind: 'match',
      };
      this.sources.push({
        hs,
        node: null,
        convFrac: 0.85 * MATCH_ENTRAINMENT_GAIN,
        radFrac: 0.1,
      });
    }

    for (const n of this.allNodes) {
      const st = n.node.state;
      if (st !== 'flaming' && st !== 'smoldering' && st !== 'ember') continue;
      const p = n.node.worldPosition;
      const dir = this.plumeDirection(ctx, ground, tool, p);
      const flaming = st === 'flaming';
      const hs: HeatSource = {
        id: `${flaming ? 'flame' : 'ember'}:${n.node.id}`,
        worldPosition: [p[0], p[1], p[2]],
        powerWatts: 0,
        plumeDirection: dir,
        plumeHalfAngleDeg: flaming ? 24 : 14,
        plumeReachM: flaming ? 0.15 + Math.min(0.2, n.radiusM * 3) : 0.06,
        radiativeRadiusM: flaming ? 0.35 : 0.12,
        blowoutAirflowMs: flaming ? blowoutThreshold(n.spec, n.node.flameStability) : Infinity,
        kind: flaming ? 'flame' : 'ember',
      };
      this.sources.push({
        hs,
        node: n,
        convFrac: flaming ? 0.55 : 0.2,
        radFrac: flaming ? 0.25 : 0.2,
      });
    }
    for (const s of this.sources) this.activeHeatSources.push(s.hs);
  }

  private buildCouplings(): void {
    this.couplings = [];
    const nodes = this.allNodes;

    this.sources.forEach((src, si) => {
      const hs = src.hs;
      const sp = hs.worldPosition;
      const d = hs.plumeDirection;
      const tanHalf = Math.tan((hs.plumeHalfAngleDeg * Math.PI) / 180);
      const baseR = hs.kind === 'match' ? 0.008 : 0.015;
      const maxRange = Math.max(hs.plumeReachM, hs.radiativeRadiusM);
      const local: Coupling[] = [];
      let convSum = 0;

      for (const target of nodes) {
        if (src.node === target) continue;
        // Fast squared-distance reject before closestOnSegment
        const tp = target.node.worldPosition;
        const pad = maxRange + target.segLenM * 0.5 + target.radiusM;
        const tdx = tp[0] - sp[0];
        const tdy = tp[1] - sp[1];
        const tdz = tp[2] - sp[2];
        if (tdx * tdx + tdy * tdy + tdz * tdz > pad * pad) continue;

        const cp = closestOnSegment(sp, target.segA, target.segB);
        const v = sub3(cp, sp);
        const distSq = dot3(v, v);
        if (distSq > maxRange * maxRange) continue;
        const dist = Math.sqrt(distSq);

        let convW = 0;
        const a = dot3(v, d);
        if (a >= 0 && a <= hs.plumeReachM) {
          const lateral = Math.sqrt(Math.max(0, distSq - a * a));
          const rho = baseR + a * tanHalf;
          const reachR = rho + 0.5 * target.radiusM;
          if (lateral <= reachR) {
            const lr = lateral / reachR;
            const radial = 1 - lr * lr * lr;
            const share = Math.min(1, target.aProj / (Math.PI * rho * rho));
            convW = Math.sqrt(1 - a / hs.plumeReachM) * radial * share;
          }
        }
        let radW = 0;
        if (dist <= hs.radiativeRadiusM) {
          const dd = Math.max(dist, 0.03);
          radW = Math.min(0.5, target.aProj / (4 * Math.PI * dd * dd));
        }
        if (convW <= 0 && radW <= 0) continue;

        // Precompute ray AABB bounds for fast occlusion culling
        const minX = (sp[0] < cp[0] ? sp[0] : cp[0]) - 0.008;
        const maxX = (sp[0] > cp[0] ? sp[0] : cp[0]) + 0.008;
        const minY = (sp[1] < cp[1] ? sp[1] : cp[1]) - 0.008;
        const maxY = (sp[1] > cp[1] ? sp[1] : cp[1]) + 0.008;
        const minZ = (sp[2] < cp[2] ? sp[2] : cp[2]) - 0.008;
        const maxZ = (sp[2] > cp[2] ? sp[2] : cp[2]) + 0.008;

        // Ray / segment occlusion by intervening wood & leaves.
        let trans = 1;
        let blocker: NodeInternal | null = null;
        let bestS = 2;
        for (const occ of nodes) {
          if (occ.fuel === target.fuel || (src.node && occ.fuel === src.node.fuel)) continue;
          const op = occ.node.worldPosition;
          const oPad = occ.segLenM * 0.5 + occ.radiusM;
          if (
            op[0] + oPad < minX ||
            op[0] - oPad > maxX ||
            op[1] + oPad < minY ||
            op[1] - oPad > maxY ||
            op[2] + oPad < minZ ||
            op[2] - oPad > maxZ
          ) {
            continue;
          }
          const opacity = OCCLUSION_OPACITY[occ.fuel.item.fuelType];
          const { dist: dd, s } = segmentSegment(sp, cp, occ.segA, occ.segB);
          if (s < 0.06 || s > 0.97) continue;
          const cover = clamp((occ.radiusM + 0.004 - dd) / (occ.radiusM * 0.5 + 0.004), 0, 1);
          if (cover <= 0) continue;
          if (s < bestS) {
            bestS = s;
            blocker = occ;
            trans = 1 - opacity * cover;
          }
        }

        local.push({
          src: si,
          target,
          conv: convW,
          rad: radW,
          blocker,
          blockedConv: trans,
          blockedRad: trans,
        });
        convSum += convW;
      }

      // Conserve plume energy: nodes sharing a plume split it instead of each taking all.
      const norm = convSum > 1 ? 1 / convSum : 1;
      for (const c of local) {
        const convRaw = c.conv * norm;
        const radRaw = c.rad;
        const trans = c.blockedConv;
        c.conv = convRaw * src.convFrac * trans;
        c.rad = radRaw * src.radFrac * trans;
        c.blockedConv = convRaw * src.convFrac * (1 - trans);
        c.blockedRad = radRaw * src.radFrac * (1 - trans);
        this.couplings.push(c);
      }
    });
  }

  // ───────────────────────────────── Substep ─────────────────────────────────

  private matchPowerNow(match: MatchstickState, flowSpeed: number): number {
    const tilt = (match.tiltDeg * Math.PI) / 180;
    const fade = match.remainingSeconds < 3 ? 0.5 + 0.5 * (match.remainingSeconds / 3) : 1;
    const enrich = 1 + 0.3 * clamp(flowSpeed / MATCH_BLOWOUT_MS, 0, 1);
    return match.powerWatts * (1 - 0.25 * Math.sin(tilt)) * fade * enrich;
  }

  private substep(
    h: number,
    ground: GroundGrid,
    match: MatchstickState,
    tool: AirflowToolState,
  ): void {
    // 1. Match timer + power (tip-down burns faster & hotter, tip-up slower).
    let matchPower = 0;
    if (match.active && match.struck) {
      const tilt = (match.tiltDeg * Math.PI) / 180;
      match.remainingSeconds -= h * (1 - 0.4 * Math.sin(tilt));
      if (match.remainingSeconds <= 0) {
        match.remainingSeconds = 0;
        match.active = false;
        match.extinguishedReason = 'burned_out';
      } else {
        const flow = this.toolAirflowAt(tool, match.worldPosition).speed;
        matchPower = this.matchPowerNow(match, flow);
      }
    }

    // 2. Source powers.
    for (const s of this.sources) {
      if (s.node === null) {
        s.hs.powerWatts = matchPower;
        continue;
      }
      const n = s.node;
      const hhv = n.spec.calorificValueMJPerKg * 1e6;
      const enrich = 1 + 0.3 * clamp(n.node.localAirflowMs / 2, 0, 1);
      if (n.node.state === 'flaming') {
        s.hs.powerWatts = n.mdot * hhv * FLAME_HEAT_FRACTION * enrich;
      } else if (n.node.state === 'smoldering') {
        s.hs.powerWatts = n.mdot * hhv * SMOLDER_HEAT_FRACTION * enrich;
      } else if (n.node.state === 'ember') {
        s.hs.powerWatts = 3 * Q_BACK_EMBER * n.aLoss * n.node.oxygenAccess;
      } else {
        s.hs.powerWatts = 0;
      }
    }

    // 3. External heat distribution (convective plume + radiation, occlusion-aware).
    for (const n of this.allNodes) {
      n.qExtW = 0;
      n.qPilotW = 0;
    }
    for (const c of this.couplings) {
      const hs = this.sources[c.src].hs;
      const P = hs.powerWatts;
      if (P <= 0) continue;
      const conv = P * c.conv * ABSORPTIVITY;
      const rad = P * c.rad * ABSORPTIVITY;
      const totalHit = conv + rad;
      c.target.qExtW += totalHit;
      c.target.qPilotW += conv;

      // Track incoming heat direction (for underside scorching) & leaf point-ignition UV
      if (totalHit > 1.5) {
        const tf = c.target.fuel;
        const toSrc = sub3(hs.worldPosition, c.target.node.worldPosition);
        const dLen = len3(toSrc);
        if (dLen > 1e-4) {
          const blend = Math.min(0.25, h * 3.0);
          tf.heatDirWorld = norm3([
            tf.heatDirWorld[0] * (1 - blend) + (toSrc[0] / dLen) * blend,
            tf.heatDirWorld[1] * (1 - blend) + (toSrc[1] / dLen) * blend,
            tf.heatDirWorld[2] * (1 - blend) + (toSrc[2] / dLen) * blend,
          ]);
        }
        if (tf.leafBurn && !tf.leafBurn.seeded) {
          const relWorld = sub3(hs.worldPosition, tf.livePosition);
          const relLocal = worldToLocalVec(relWorld, tf.liveQuaternion);
          const halfL = Math.max(0.02, tf.item.lengthM * 0.5);
          const halfW = Math.max(0.02, tf.item.radiusM * 1.15);
          tf.leafBurn.igniteU = clamp(0.5 + relLocal[0] / (2 * halfW), 0.12, 0.88);
          tf.leafBurn.igniteV = clamp(0.5 + relLocal[1] / (2 * halfL), 0.12, 0.88);
          tf.leafBurn.seeded = true;
        }
      }

      if (c.blocker) {
        c.blocker.qExtW += P * (c.blockedConv + c.blockedRad) * ABSORPTIVITY;
        c.blocker.qPilotW += P * c.blockedConv * ABSORPTIVITY;
      }
    }

    // 3b. 1D axial along-the-grain surface conduction & flame creep for wood sticks (O(N), ~0.02 ms)
    for (const f of this.fuels.values()) {
      if (f.leafBurn) continue;
      const fNodes = f.nodes;
      if (fNodes.length < 2) continue;
      // Conduct through the heated outer skin ring (not the cold deep core)
      const skinRingArea = 2 * Math.PI * f.item.radiusM * 0.002;
      const gAxial = (0.28 * skinRingArea) / Math.max(0.02, fNodes[0].segLenM);
      for (let i = 0; i < fNodes.length - 1; i += 1) {
        const a = fNodes[i];
        const b = fNodes[i + 1];
        const dT = a.node.surfaceTempC - b.node.surfaceTempC;
        const qCond = clamp(gAxial * dT * 4.0, -12, 12);
        a.qExtW -= qCond;
        b.qExtW += qCond;

        // Localized surface flame-front creep into immediate neighbor along the stick
        const aHot = a.node.state === 'flaming' || a.node.state === 'smoldering';
        const bHot = b.node.state === 'flaming' || b.node.state === 'smoldering';
        if (aHot && !bHot) {
          const creepW = (a.node.state === 'flaming' ? 14 : 5) * (0.5 + 0.5 * a.node.oxygenAccess);
          b.qExtW += creepW;
          if (a.node.state === 'flaming') b.qPilotW += creepW;
        } else if (bHot && !aHot) {
          const creepW = (b.node.state === 'flaming' ? 14 : 5) * (0.5 + 0.5 * b.node.oxygenAccess);
          a.qExtW += creepW;
          if (b.node.state === 'flaming') a.qPilotW += creepW;
        }
      }
    }

    // 4. Node thermal + combustion update.
    for (const n of this.allNodes) {
      this.updateNode(n, h, ground);
    }

    // 4b. Advance 2D radial burn-front state for leaves
    for (const f of this.fuels.values()) {
      const lb = f.leafBurn;
      if (!lb) continue;
      let maxSurfC = 0;
      let maxScorch = 0;
      let maxChar = 0;
      let flaming = false;
      let smoldering = false;
      let allAsh = true;
      let avgO2 = 0;
      for (const n of f.nodes) {
        if (n.node.surfaceTempC > maxSurfC) maxSurfC = n.node.surfaceTempC;
        if (n.node.scorchFraction > maxScorch) maxScorch = n.node.scorchFraction;
        if (n.node.charFraction > maxChar) maxChar = n.node.charFraction;
        if (n.node.state === 'flaming') flaming = true;
        if (n.node.state === 'smoldering' || n.node.state === 'ember') smoldering = true;
        if (n.node.state !== 'ash') allAsh = false;
        avgO2 += n.node.oxygenAccess;
      }
      avgO2 /= Math.max(1, f.nodes.length);

      if (maxSurfC >= T_SCORCH_C || maxScorch > 0.01) {
        if (!lb.seeded) lb.seeded = true;
        const targetScorchR = Math.max(lb.scorchRadius, 0.14 + maxScorch * 0.55);
        lb.scorchRadius = Math.min(1.5, lb.scorchRadius + (targetScorchR - lb.scorchRadius) * Math.min(1, h * 1.5));
      }
      if (flaming || smoldering) {
        if (!lb.seeded) lb.seeded = true;
        // Organic radial spread (~10–16 seconds across the leaf)
        const spreadSpeed = (flaming ? 0.11 : 0.035) * (0.4 + 0.6 * avgO2);
        lb.burnRadius = Math.min(1.48, Math.max(lb.burnRadius, 0.08) + spreadSpeed * h);
        lb.scorchRadius = Math.max(lb.scorchRadius, lb.burnRadius + 0.14);
        const targetGlow = flaming ? 1.0 : 0.65;
        lb.frontGlow += (targetGlow - lb.frontGlow) * Math.min(1, h * 6);
      } else if (allAsh || maxChar > 0.92) {
        lb.burnRadius = Math.min(1.48, lb.burnRadius + 0.25 * h);
        lb.frontGlow = Math.max(0, lb.frontGlow - h * 1.5);
      } else {
        lb.frontGlow = Math.max(0, lb.frontGlow - h * 2.5);
      }
    }

    // 5. Sustained-load EMA (~0.35 s).
    const alpha = 1 - Math.exp(-h / LOAD_EMA_TAU_SEC);
    for (const n of this.allNodes) {
      const target = n.autoLoadN + n.externalLoadN;
      n.node.sustainedLoadNewtons += (target - n.node.sustainedLoadNewtons) * alpha;
    }
  }

  private updateNode(n: NodeInternal, h: number, ground: GroundGrid): void {
    const node = n.node;
    const spec = n.spec;
    const Ta = this.ambientC;
    let Ts = node.surfaceTempC;
    const Tc = node.coreTempC;
    const o2 = node.oxygenAccess;
    const flow = node.localAirflowMs;
    const state = node.state;

    // Combustion terms for the current phase (explicit, lagged one substep).
    const sRamp = smoothstep01((Ts - T_PYROLYSIS_C) / (T_SPONTANEOUS_C - T_PYROLYSIS_C));
    const o2f = clamp(o2, 0.3, 1) * (1 + 0.25 * Math.min(flow, 2));
    const baseRate = WOOD_DENSITY * n.aPyr * REGRESSION_M_PER_S * node.charInsulationFactor * o2f;
    let mdot = 0;
    let qBack = 0;
    let charBurn = 0;
    if (state === 'flaming') {
      mdot = baseRate * (0.35 + 0.65 * sRamp);
      qBack = Q_BACK_FLAME * n.aLoss * o2 * (0.5 + 0.5 * node.flameStability);
    } else if (state === 'smoldering') {
      mdot = baseRate * 0.2 * (0.3 + 0.7 * sRamp);
      qBack = Q_BACK_SMOLDER * n.aLoss * o2 * (1 + 0.5 * Math.min(flow, 2));
    } else if (state === 'ember') {
      charBurn = WOOD_DENSITY * n.aPyr * REGRESSION_M_PER_S * 0.1 * o2f;
      qBack = Q_BACK_EMBER * n.aLoss * o2;
    }
    mdot = Math.min(mdot, node.dryWoodMassKg / h);
    n.mdot = mdot;
    node.pyrolysisRate = mdot;

    // Scorch (endothermic 200�?80°C transition; advances without any flame).
    let dScorch = 0;
    if (Ts > T_SCORCH_C && node.scorchFraction < 1) {
      dScorch = Math.min(1 - node.scorchFraction, 0.04 * clamp((Ts - T_SCORCH_C) / 80, 0, 3) * h);
      node.scorchFraction += dScorch;
    }
    const skinDry = Math.min(n.skinDry0, node.dryWoodMassKg);
    const coreDry = Math.max(0, node.dryWoodMassKg - skinDry);

    // Mass bookkeeping from pyrolysis / char oxidation + Pirk char-layer insulation.
    if (mdot > 0) {
      node.dryWoodMassKg = Math.max(0, node.dryWoodMassKg - mdot * h);
      node.charMassKg += CHAR_YIELD * mdot * h;
      node.charThicknessM += (CHAR_CONTRACTION * mdot * h) / (WOOD_DENSITY * n.aPyr);
      node.charFraction = clamp(1 - node.dryWoodMassKg / n.dry0, 0, 1);
      node.charInsulationFactor = C_MIN + (1 - C_MIN) * Math.exp(-C_R * node.charThicknessM);
    }
    if (charBurn > 0) {
      node.charMassKg = Math.max(0, node.charMassKg - charBurn * h);
    }

    // Heat capacities & conductance (moisture boosts conductivity up to ~1.9×).
    const charCap = node.charMassKg * 1000;
    const Cs = Math.max(0.4, skinDry * spec.specificHeatJPerKgK + n.skinWater * WATER_CP + charCap);
    const Cc = Math.max(1, coreDry * spec.specificHeatJPerKgK + n.coreWater * WATER_CP);
    const moistureRatio = clamp(
      (n.skinWater + n.coreWater) / Math.max(node.dryWoodMassKg, 1e-6),
      0,
      1,
    );
    const kEff = K_DRY_WOOD * (1 + 0.9 * moistureRatio);
    const depth = Math.max(n.radiusM / 2, SKIN_DEPTH_M);
    const Gsc = (kEff * n.aLoss) / depth;
    const coreCoupling = Gsc * node.charInsulationFactor;

    // Ground wicking loss for nodes resting on damp laterite.
    let Gg = 0;
    const Tg = 28;
    if (n.groundHeight < n.radiusM + 0.012) {
      const wp = node.worldPosition;
      const soil = ground.soilMoistureAt(wp[0], wp[2]);
      Gg = 15 * (0.5 + soil) * (n.radiusM * 2 * n.segLenM * 0.25);
    }

    const TsK = Ts + 273.15;
    const TaK = Ta + 273.15;
    const hRad = EMISSIVITY * SIGMA * (TsK + TaK) * (TsK * TsK + TaK * TaK);
    const Gloss = (H_CONV + hRad) * n.aLoss;

    // Skin: linear-implicit update (unconditionally stable).
    const qSink = PYROLYSIS_HEAT_J_PER_KG * mdot + (SCORCH_HEAT_J_PER_KG * skinDry * dScorch) / h;
    const qIn = n.qExtW + qBack - qSink;
    let newTs =
      (Ts + (h / Cs) * (qIn + Gloss * Ta + Gg * Tg + coreCoupling * Tc)) /
      (1 + (h / Cs) * (Gloss + Gg + coreCoupling));

    // 100°C latent-heat boiling wall on the skin's bark moisture.
    let evap = 0;
    if (n.skinWater > 0 && newTs > 100) {
      const excessJ = Cs * (newTs - 100);
      evap = Math.min(n.skinWater, excessJ / LATENT_HEAT_J_PER_KG);
      n.skinWater -= evap;
      const leftoverJ = Math.max(0, excessJ - evap * LATENT_HEAT_J_PER_KG);
      const CsNew = Math.max(
        0.4,
        skinDry * spec.specificHeatJPerKgK + n.skinWater * WATER_CP + charCap,
      );
      newTs = 100 + leftoverJ / CsNew;
    } else if (n.skinWater > 0 && newTs > 35) {
      // Slow sub-boiling drying.
      const rate = 0.004 * clamp((newTs - 35) / 65, 0, 1);
      const e = Math.min(n.skinWater, n.skinWater * rate * h);
      const cap = (Cs * Math.max(0, newTs - Ta)) / LATENT_HEAT_J_PER_KG;
      const take = Math.min(e, cap * 0.5);
      n.skinWater -= take;
      evap += take;
      newTs -= (take * LATENT_HEAT_J_PER_KG) / Cs;
    }
    Ts = clamp(newTs, Ta - 5, 1100);

    // Core: conduction through the char-insulated skin, with its own 100°C wall.
    let newTc = (Tc + (h / Cc) * coreCoupling * Ts) / (1 + (h / Cc) * coreCoupling);
    let coreEvap = 0;
    if (n.coreWater > 0 && newTc > 100) {
      const excessJ = Cc * (newTc - 100);
      coreEvap = Math.min(n.coreWater, excessJ / LATENT_HEAT_J_PER_KG);
      n.coreWater -= coreEvap;
      const leftover = Math.max(0, excessJ - coreEvap * LATENT_HEAT_J_PER_KG);
      const CcNew = Math.max(1, coreDry * spec.specificHeatJPerKgK + n.coreWater * WATER_CP);
      newTc = 100 + leftover / CcNew;
    }

    node.surfaceTempC = Ts;
    node.coreTempC = newTc;
    node.waterMassKg = n.skinWater + n.coreWater;
    const evapRate = (evap + coreEvap) / h;
    node.evaporationRateKgPerSec += (evapRate - node.evaporationRateKgPerSec) * Math.min(1, h * 4);

    this.updateState(n, h, ground);
  }

  private updateState(n: NodeInternal, h: number, ground: GroundGrid): void {
    const node = n.node;
    const spec = n.spec;
    const Ts = node.surfaceTempC;
    const flow = node.localAirflowMs;
    const o2 = node.oxygenAccess;
    const p = node.worldPosition;
    const fuelId = n.fuel.item.id;
    const depleted = node.dryWoodMassKg <= 0.06 * n.dry0;
    const flux = n.qExtW / Math.max(n.aProj, 1e-6);
    const pilot = n.qPilotW > 0.5;

    switch (node.state) {
      case 'ash':
        node.pyrolysisRate = 0;
        return;

      case 'ember': {
        node.pyrolysisRate = 0;
        node.flameStability = 0;
        if (node.charMassKg <= 0.02 * n.dry0) {
          node.state = 'ash';
          ground.depositEmber(p[0], p[2], n.dry0 * 0.04, Ts);
        } else if (Ts < 120 && n.qExtW < 1) {
          node.state = 'scorched';
        }
        return;
      }

      case 'flaming': {
        node.flameStability = Math.min(1, node.flameStability + h * 0.12);
        n.flameAge += h;
        const threshold = blowoutThreshold(spec, node.flameStability);
        if (depleted) {
          node.state = 'ember';
          node.pyrolysisRate = 0;
          node.flameStability = 0;
        } else if (o2 < OXYGEN_SMOTHER_LEVEL) {
          this.snuff(n, 'smother');
        } else if (flow > threshold) {
          this.snuff(n, 'blowout');
        } else if (Ts < 250) {
          this.snuff(n, 'cold');
        }
        return;
      }

      case 'smoldering': {
        if (depleted) {
          node.state = 'ember';
          node.pyrolysisRate = 0;
          return;
        }
        if (Ts < 240) n.coldTimer += h;
        else n.coldTimer = 0;
        if (o2 < 0.1) n.coldTimer += h * 2;
        if (n.coldTimer > 6) {
          node.state = 'scorched';
          node.pyrolysisRate = 0;
          n.glowProgress = 0;
          n.coldTimer = 0;
          return;
        }
        const calm = flow < blowoutThreshold(spec, 0.15);
        const gentle = calm ? Math.min(flow, 2) : 0;
        const rate =
          (0.008 + (pilot ? 0.35 : 0) + 0.3 * gentle) * clamp(o2 / OXYGEN_FLAME_LEVEL, 0, 1);
        n.glowProgress += rate * h;
        if (n.glowProgress >= 1 && o2 >= OXYGEN_FLAME_LEVEL && Ts >= 300 && calm) {
          node.state = 'flaming';
          node.flameStability = 0.15;
          n.flameAge = 0;
        } else if (n.glowProgress >= 1 && o2 < OXYGEN_FLAME_LEVEL) {
          this.emit('oxygen_smother', fuelId, p, clamp(1 - o2, 0.2, 1), 1);
        }
        return;
      }

      default:
        break;
    }

    // Pre-ignition states: ambient / drying / scorched.
    const fluxOk = flux >= 0.3 * spec.ignitionFluxThresholdWm2;
    const piloted = pilot && fluxOk && Ts >= T_PYROLYSIS_C;
    const spontaneous = Ts >= T_SPONTANEOUS_C;
    if (n.skinWater <= 0 && (piloted || spontaneous) && node.dryWoodMassKg > 0.06 * n.dry0) {
      // Below 20 kW/m² the fire starts as a localized glowing pocket first.
      if (flux >= LOW_FLUX_GLOW_WM2 && o2 >= OXYGEN_FLAME_LEVEL) {
        node.state = 'flaming';
        node.flameStability = 0.15;
        n.flameAge = 0;
      } else {
        node.state = 'smoldering';
        n.glowProgress = 0;
        n.coldTimer = 0;
      }
      return;
    }

    if (node.scorchFraction >= 0.05) {
      node.state = 'scorched';
    } else if (Ts > this.ambientC + 12 || node.evaporationRateKgPerSec > 1e-7) {
      node.state = 'drying';
    } else {
      node.state = 'ambient';
    }
  }

  private snuff(n: NodeInternal, why: 'smother' | 'blowout' | 'cold'): void {
    const node = n.node;
    const p = node.worldPosition;
    const fuelId = n.fuel.item.id;
    node.state = node.surfaceTempC >= T_PYROLYSIS_C ? 'smoldering' : 'scorched';
    node.flameStability = 0;
    node.pyrolysisRate = node.state === 'smoldering' ? node.pyrolysisRate * 0.2 : 0;
    n.glowProgress = 0;
    n.coldTimer = 0;
    if (why === 'smother') {
      this.emit('oxygen_smother', fuelId, p, clamp(1 - node.oxygenAccess, 0.2, 1), 0.5);
    } else if (why === 'blowout') {
      this.emit('airflow_blowout', fuelId, p, clamp(node.localAirflowMs / 5, 0.2, 1), 0.5);
    }
  }

  // ───────────────────────────── Per-step wrap-up ─────────────────────────────

  private finalize(ground: GroundGrid, totalDt: number): void {
    for (const n of this.allNodes) {
      const node = n.node;
      const p = node.worldPosition;
      const fuelId = n.fuel.item.id;

      if (node.evaporationRateKgPerSec > 1e-7 && node.surfaceTempC >= 60) {
        this.emit('boiling_steam', fuelId, p, clamp(node.evaporationRateKgPerSec * 2e5, 0.1, 1), 0.2);
      }
      if (
        node.scorchFraction > 0.02 &&
        node.surfaceTempC >= T_SCORCH_C &&
        node.surfaceTempC <= T_PYROLYSIS_C &&
        (node.state === 'scorched' || node.state === 'drying')
      ) {
        this.emit('surface_scorch_only', fuelId, p, node.scorchFraction, 0.5);
      }

      // Heat leaking into the ground beneath hot segments.
      if (node.surfaceTempC > 120 && n.groundHeight < n.radiusM + 0.012) {
        ground.addHeat(p[0], p[2], (node.surfaceTempC - 28) * 0.05 * totalDt);
      }
    }

    // Structural collapse: char-degraded capacity vs. EMA-filtered load.
    for (const f of this.fuels.values()) {
      if (f.fractureFlagged || !(f.spec.canSnap || f.spec.canSplit)) continue;
      for (const n of f.nodes) {
        const node = n.node;
        const burnThrough = f.spec.burnThroughCharThreshold;
        if (node.charFraction >= burnThrough) {
          this.flagFracture(f, n, 'burn_through');
          break;
        }
        const capacity = f.spec.maxLoadNewtons * Math.max(0, 1 - node.charFraction / burnThrough);
        const load = node.sustainedLoadNewtons;
        if (load > capacity) {
          this.flagFracture(f, n, 'weight_overload');
          break;
        }
        if (load > 0.7 * capacity && load > 0.3) {
          this.emit(
            'twig_creak_warning',
            f.item.id,
            node.worldPosition,
            clamp(load / capacity, 0.3, 1),
            1,
          );
        }
      }
    }

    ground.step(totalDt);
  }

  private flagFracture(
    f: FuelState,
    n: NodeInternal,
    cause: 'weight_overload' | 'burn_through',
  ): void {
    f.fractureFlagged = true;
    this.pendingFractures.push({ fuelId: f.item.id, nodeIndex: n.index, cause });
    this.emit('fracture_snap', f.item.id, n.node.worldPosition, 1, 0);
  }

  private emit(
    kind: DiegeticEventKind,
    fuelId: string,
    worldPosition: Vec3Tuple,
    intensity: number,
    minGapSec: number,
  ): void {
    const key = `${kind}:${fuelId}`;
    const last = this.lastEmitSec.get(key);
    if (last !== undefined && this.simTimeSec - last < minGapSec) return;
    this.lastEmitSec.set(key, this.simTimeSec);
    this.diegeticEvents.push({
      kind,
      fuelId,
      worldPosition: [worldPosition[0], worldPosition[1], worldPosition[2]],
      intensity,
    });
  }
}
