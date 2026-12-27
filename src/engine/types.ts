export type FuelType =
  | 'dry_lalang'
  | 'dry_leaves'
  | 'fresh_green_leaves'
  | 'hanging_twig'
  | 'damp_ground_stick'
  | 'thick_branch';

export type AppStage = 'lobby' | 'firecraft';

export type GraphicsQuality = 'balanced' | 'ultra';

export type InteractionMode =
  | 'grab'
  | 'process'
  | 'matchstick'
  | 'airflow'
  | 'inspect'
  | 'orbit';

export type CrossSection = 'whole' | 'half' | 'quarter';

export type ProcessingState = 'raw' | 'crumbled' | 'feathered';

export type WeatherPresetId = 'humid_dusk' | 'post_rain' | 'dry_spell';

export type FractureCause = 'snap' | 'weight_overload' | 'burn_through';

export type Vec3Tuple = [number, number, number];

export type QuatTuple = [number, number, number, number];

/**
 * Static physical, structural, & thermodynamic specification for a tropical fuel species.
 * Supports natural per-instance foraging variance when populated in the staging area.
 */
export interface FuelSpec {
  id: FuelType;
  label: string;
  shortLabel: string;
  description: string;
  /** Baseline mass in kg for a canonical piece */
  massKg: number;
  /** Surface friction coefficient (0.0 - 1.0) */
  friction: number;
  /** Baseline outer bark / surface moisture percentage (0 - 100) */
  barkMoisturePct: number;
  /** Baseline inner heartwood moisture percentage (0 - 100) */
  coreMoisturePct: number;
  /** Natural variance half-ranges applied per spawned instance */
  variance: {
    moisturePct: number;
    lengthScale: number;
    radiusScale: number;
  };
  /** Canonical collider / proxy radius in meters */
  radiusM: number;
  /** Canonical total length in meters */
  lengthM: number;
  /** Higher heating value (HHV) in MJ/kg */
  calorificValueMJPerKg: number;
  /** Specific heat capacity of dry wood/fiber in J/(kg·K) */
  specificHeatJPerKgK: number;
  /** Surface-area-to-volume ratio (m^-1) governing flashiness vs. thermal inertia */
  surfaceAreaToVolume: number;
  /** Minimum incident heat flux (W/m^2) required to sustain pyrolysis */
  ignitionFluxThresholdWm2: number;
  /**
   * Maximum transverse contact load (Newtons) an intact piece can support before snapping.
   * Thin twigs fail quickly under heavy logs or slight burn-through.
   */
  maxLoadNewtons: number;
  /**
   * Char fraction (0..1) at which structural load-bearing integrity collapses.
   * Thin twigs collapse at low char (~0.30); thick logs hold until deep char (~0.80).
   */
  burnThroughCharThreshold: number;
  /**
   * Local airflow speed (m/s) above which an unstable young flame on this fuel blows out.
   */
  weakFlameBlowoutMs: number;
  /** Can this fuel be crumbled when dry? */
  canCrumble: boolean;
  /** Can this fuel be snapped by hand when dry? */
  canSnap: boolean;
  /** Can this fuel be split longitudinally with a parang/knife? */
  canSplit: boolean;
  /** Can this fuel be feather-sticked / shaved? */
  canShave: boolean;
  /** Earthy fallback color for proxy meshes before photogrammetry .glb loads */
  proxyColor: string;
  proxyRoughness: number;
  /** Snap Test / tactile feedback copy */
  dryFeedback: string;
  dampFeedback: string;
}

/**
 * Live fuel entity tracked across placement, Rapier physics, processing,
 * and the headless energy-budget combustion engine.
 */
export interface FuelItem {
  id: string;
  fuelType: FuelType;
  /** Initial spawn transform (live world transform is read from BodyRegistry) */
  position: Vec3Tuple;
  rotation: Vec3Tuple;
  /** Per-instance physical dimensions after foraging variance / splitting / fracturing */
  radiusM: number;
  lengthM: number;
  massKg: number;
  /** Geometry & wood-prep state */
  crossSection: CrossSection;
  processingState: ProcessingState;
  /** Number of attached high-A/V dry heartwood feather curls */
  shavingCurlCount: number;
  /**
   * Compression factor (0 = airy/fluffy, 1 = crushed flat under resting weight).
   * Directly reduces porosity & oxygenAccess on crumbled tinder nests.
   */
  compressionRatio: number;
  /** Dual moisture tracking: bark absorbs Sarimbun humidity; core stays drier */
  barkMoisturePct: number;
  coreMoisturePct: number;
  /** Remaining unburned structural mass fraction (1.0 = intact, 0.0 = ash) */
  remainingMassFraction: number;
  /** ID of parent item if created by snapping, weight overload, splitting, or burn-through */
  parentId?: string;
}

export type FuelInstance = FuelItem;

/**
 * Two-layer energy-budget node mapped along a FuelItem's longitudinal axis.
 * Separating surfaceTempC from coreTempC allows realistic failure modes:
 * - Dry leaves briefly blacken a log's surface (scorchFraction) without igniting it.
 * - A match on a wet leaf stalls at the 100°C boiling wall while waterMassKg > 0.
 */
export interface ThermalNode {
  id: string;
  fuelId: string;
  /** Normalized position along the stick axis (0.0 .. 1.0) */
  axisT: number;
  /** World position refreshed from BodyRegistry each combustion tick */
  worldPosition: Vec3Tuple;
  /** Outer surface temperature in °C */
  surfaceTempC: number;
  /** Inner core temperature in °C */
  coreTempC: number;
  /** Remaining bound + free water mass in kg (drives latent heat boiling wall) */
  waterMassKg: number;
  /** Live water evaporation rate (kg/s); drives dense white steam/smoke emitters */
  evaporationRateKgPerSec: number;
  /** Remaining dry pyrolyzable wood mass in kg */
  dryWoodMassKg: number;
  /** Accumulated char mass in kg */
  charMassKg: number;
  /** Visual blackening/scorch (0..1); advances in 200–280°C endothermic band even without ignition */
  scorchFraction: number;
  /** Structural char loss (0..1); degrades load capacity & triggers burn-through */
  charFraction: number;
  /** Inward-propagating char layer thickness H_c in meters (Pirk et al. 2017) */
  charThicknessM: number;
  /** Exponential char-layer insulation factor c(H_c) in [c_min, 1] slowing core heat transfer */
  charInsulationFactor: number;
  /** Active pyrolysis gas output rate (kg/s) */
  pyrolysisRate: number;
  /** Local airflow / oxygen availability (0..1); too low smothers flame */
  oxygenAccess: number;
  /** Local airflow speed hitting this node (m/s); too high blows out weak flames */
  localAirflowMs: number;
  /** Flame stability factor (0 = fragile/unstable, 1 = self-sustaining robust flame) */
  flameStability: number;
  /** Time-averaged sustained transverse contact load (Newtons, ~0.35s EMA) */
  sustainedLoadNewtons: number;
  /** Active combustion phase */
  state: 'ambient' | 'drying' | 'scorched' | 'smoldering' | 'flaming' | 'ember' | 'ash';
}

/**
 * Per-leaf 2D surface burn-front state driven by the headless engine and
 * rendered by the GPU alpha-clip burn-front shader (zero dense CPU grid).
 */
export interface LeafBurnState {
  /** Local UV (0..1, 0..1) where heat first contacted the leaf */
  igniteU: number;
  igniteV: number;
  /** True once a contact point has been locked */
  seeded: boolean;
  /** Advancing jagged burn-hole radius in UV space (0 .. 1.45) */
  burnRadius: number;
  /** Outer brown-black scorch halo radius (leads burnRadius) */
  scorchRadius: number;
  /** Active glowing ember-rim intensity (0..1) */
  frontGlow: number;
}

export type DiegeticEventKind =
  | 'boiling_steam'
  | 'surface_scorch_only'
  | 'oxygen_smother'
  | 'airflow_blowout'
  | 'twig_creak_warning'
  | 'fracture_snap';

/**
 * Audio-visual cue emitted by the headless engine so every failure mode has
 * an unmistakable sensory signature with zero arcade HUD meters.
 */
export interface DiegeticEvent {
  kind: DiegeticEventKind;
  fuelId: string;
  worldPosition: Vec3Tuple;
  intensity: number;
}

/**
 * Directional convective + radiative heat emitter (matchstick, flame, or ember).
 * Heat and flames rise vertically by default (`+Y`) and only spread sideways
 * when tilted by wind or active fanning—which also intensifies combustion.
 */
export interface HeatSource {
  id: string;
  worldPosition: Vec3Tuple;
  /** Base thermal output in Watts (J/s) before wind/oxygen intensification */
  powerWatts: number;
  /** Normalized plume axis (vertical +Y in calm air; tilted downwind with wind/fanning) */
  plumeDirection: Vec3Tuple;
  /** Half-angle of the upward/downwind convective plume cone in degrees */
  plumeHalfAngleDeg: number;
  /** Reach of the convective flame/heat plume in meters */
  plumeReachM: number;
  /** Effective isotropic infrared radiative radius in meters (for mutual log heating) */
  radiativeRadiusM: number;
  /** Wind/airflow speed at which this flame blows out (m/s); Infinity for embers */
  blowoutAirflowMs: number;
  kind: 'match' | 'flame' | 'ember';
}

export interface MatchstickState {
  active: boolean;
  struck: boolean;
  worldPosition: Vec3Tuple;
  /**
   * Match pitch in degrees (-90 = tip pointed straight down, 0 = horizontal, +90 = tip straight up).
   * Tip-down feeds the wood splint faster (hotter flame, shorter burn time);
   * tip-up burns slower with weak downward heat transfer.
   */
  tiltDeg: number;
  /** Remaining burn duration in seconds (~15–20s baseline, modified by tiltDeg) */
  remainingSeconds: number;
  /** Thermal output in Watts (~50–80 W) */
  powerWatts: number;
  /** Remaining matches in current box (refillable with a fresh dry box for accessibility) */
  remainingMatchesInBox: number;
  /** Striker moisture (0..1); leaving the box on wet laterite causes striker misfires */
  boxMoisture: number;
  /** Extinguished early by wind gust, hard blowing, moisture, or burning to fingers */
  extinguishedReason: 'none' | 'burned_out' | 'wind' | 'moisture';
}

/**
 * Player breath / fanning airflow tool state.
 * Gentle steady airflow boosts oxygenAccess; excessive speed blows out weak flames.
 */
export interface AirflowToolState {
  active: boolean;
  originPosition: Vec3Tuple;
  direction: Vec3Tuple;
  /** Target airflow speed in m/s (0.5–2.0 gentle revive; >3.5 risks blowing out weak flames) */
  speedMs: number;
  coneHalfAngleDeg: number;
}

export interface GroundCell {
  ix: number;
  iz: number;
  material: 'laterite' | 'ash' | 'leaf_litter' | 'stone';
  /** Surface soil moisture ratio (0..1) governing ground-wicking losses */
  soilMoisture: number;
  ashDepthM: number;
  surfaceTempC: number;
}

/**
 * Persistent coal/ember cell supporting the 1–2 hour burn down into cooking coals.
 */
export interface EmberCell {
  ix: number;
  iz: number;
  carbonMassKg: number;
  temperatureC: number;
  /** Crust of pale grey ash throttling oxygen & upward radiation until poked/raked (0..1) */
  ashCrustFraction: number;
  /** Flared oxygen state when gently fanned/blown on or hit by wind */
  oxygenBoost: number;
}

export interface WindState {
  speedMs: number;
  /** Compass direction in degrees (0 = +Z, 90 = +X) */
  directionDeg: number;
  gustStrength: number;
}

export interface EnvironmentState {
  preset: WeatherPresetId;
  ambientTempC: number;
  relativeHumidityPct: number;
  soilMoistureBase: number;
  wind: WindState;
  /** Equatorial Sarimbun solar elevation angle in degrees */
  sunElevationDeg: number;
  /** Compass azimuth angle in degrees */
  sunAzimuthDeg: number;
}

export interface SimulationTickContext {
  /** Real frame delta in seconds (clamped) */
  realDtSec: number;
  /** Thermal time multiplier (1x real-time default; 5x/20x/60x fast-forward) */
  timeScale: number;
  environment: EnvironmentState;
}
