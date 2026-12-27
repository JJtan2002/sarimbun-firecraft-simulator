import type { CrossSection, FuelType, ProcessingState, Vec3Tuple } from '../engine/types';

export type ColliderPrimitiveSpec =
  | {
      kind: 'capsule';
      halfHeightM: number;
      radiusM: number;
      offset?: Vec3Tuple;
      rotation?: Vec3Tuple;
    }
  | {
      kind: 'box';
      halfExtentsM: Vec3Tuple;
      offset?: Vec3Tuple;
      rotation?: Vec3Tuple;
    }
  | {
      kind: 'hull';
      /** Normalized hull generated from the visual mesh at load time */
      offset?: Vec3Tuple;
    };

/**
 * Normalization contract between a raw photogrammetry `.glb` scan and its
 * Rapier physics collider so scans align cleanly along the local Y-axis.
 */
export interface AssetVariantEntry {
  url: string;
  /** Scale multiplier to map raw scan units into exact meters */
  normalizeScale: Vec3Tuple;
  /** Euler offset (radians) to align scan's main axis to local +Y */
  normalizeRotation: Vec3Tuple;
  /** Translation offset (meters) to center the scan on its physics pivot */
  normalizeOffset: Vec3Tuple;
  /** Compound collider primitives preventing smooth-dowel rolling artifacts */
  colliders: ColliderPrimitiveSpec[];
}

export type FuelVariantKey = `${FuelType}:${CrossSection}:${ProcessingState}`;

/**
 * Registry mapping fuel states to compressed `.glb` variants in `public/models/`.
 * Entries are intentionally left empty/placeholder until CC0 scans are dropped in
 * and normalized from `raw_models/`.
 */
export const FUEL_ASSET_MANIFEST: Partial<Record<FuelVariantKey, AssetVariantEntry>> = {
  // Example contract:
  // 'thick_branch:half:raw': {
  //   url: '/models/thick_branch_half.glb',
  //   normalizeScale: [1, 1, 1],
  //   normalizeRotation: [0, 0, 0],
  //   normalizeOffset: [0, 0, 0],
  //   colliders: [{ kind: 'box', halfExtentsM: [0.022, 0.34, 0.036] }],
  // },
};

export function getFuelAssetEntry(
  fuelType: FuelType,
  crossSection: CrossSection = 'whole',
  processingState: ProcessingState = 'raw',
): AssetVariantEntry | undefined {
  return FUEL_ASSET_MANIFEST[`${fuelType}:${crossSection}:${processingState}`];
}
