import type {
  FractureCause,
  FuelItem,
  ThermalNode,
  Vec3Tuple,
} from './types';

export interface SplitResult {
  success: boolean;
  reason?: string;
  removedFuelId?: string;
  spawnedItems: FuelItem[];
  spawnedNodes: ThermalNode[];
}

export interface SurfaceModifierResult {
  success: boolean;
  reason?: string;
  updatedItem?: FuelItem;
}

/**
 * Headless contract for Scout wood-prep and fracture operations.
 * Uses two core split axes (transverse & longitudinal) plus two surface modifiers
 * (crumble & feather-stick) instead of runtime CSG boolean slicing.
 */
export interface FuelProcessor {
  /**
   * Transverse split into 2 shorter FuelItems along the stick axis.
   * Shared by both hand-snapping dry twigs and automatic mid-log burn-through.
   */
  splitTransverse(
    item: FuelItem,
    nodes: readonly ThermalNode[],
    nodeIndex: number,
    cause: FractureCause,
    livePosition: Vec3Tuple,
    liveRotation: Vec3Tuple,
  ): SplitResult;

  /**
   * Longitudinal split advancing crossSection: 'whole' -> 'half' -> 'quarter'.
   * Exposes drier heartwood (coreMoisturePct) on the new flat split face.
   */
  splitLongitudinal(
    item: FuelItem,
    livePosition: Vec3Tuple,
    liveRotation: Vec3Tuple,
  ): SplitResult;

  /**
   * Crumbles dry leaves/tinder to spike surface-area-to-volume ratio and porosity.
   * Fails on wet leaves (they fold/tear instead of crumbling).
   */
  crumbleFuel(item: FuelItem): SurfaceModifierResult;

  /**
   * Adds attached high-A/V dry heartwood feather-stick curls to a wood item.
   */
  shaveFuel(item: FuelItem, targetNodeIndex: number): SurfaceModifierResult;
}

/**
 * Placeholder implementation marking exact integration points for the Stage 3 build.
 */
export const fuelProcessorStub: FuelProcessor = {
  splitTransverse() {
    // TODO(stage-3): Retire parent body, split ThermalNode[] at nodeIndex, inherit velocity & char/moisture.
    return {
      success: false,
      reason: 'Fuel processing not yet implemented (scaffold stub).',
      spawnedItems: [],
      spawnedNodes: [],
    };
  },

  splitLongitudinal() {
    // TODO(stage-3): Advance crossSection ('whole' -> 'half' -> 'quarter') and expose coreMoisturePct.
    return {
      success: false,
      reason: 'Longitudinal splitting not yet implemented (scaffold stub).',
      spawnedItems: [],
      spawnedNodes: [],
    };
  },

  crumbleFuel() {
    // TODO(stage-3): Gate on moisturePct < 22%, switch processingState to 'crumbled', boost porosity/A:V.
    return {
      success: false,
      reason: 'Leaf crumbling not yet implemented (scaffold stub).',
    };
  },

  shaveFuel() {
    // TODO(stage-3): Increment shavingCurlCount and attach high-A/V dry curl sub-node.
    return {
      success: false,
      reason: 'Feather-stick shaving not yet implemented (scaffold stub).',
    };
  },
};
