import type { Vec3Tuple } from '../engine/types';

export type PitArchetype = 'dug_rectangular_pit';

export interface LandmarkAnchor {
  id: string;
  label: string;
  position: Vec3Tuple;
  rotationYRad: number;
  notes?: string;
}

export interface SiteZone {
  id: string;
  label: string;
  center: Vec3Tuple;
  radiusM: number;
}

/**
 * Metric blueprint (`1 unit = 1 m`, anchored to true compass North)
 * for the Sarimbun Scout Camp backwoodsman cooking clearing.
 *
 * Grounded in Singapore Scouting conventions and campsite photo reference:
 * - Square / rectangular recessed hole dug directly into tropical cow-grass turf
 *   (NOT a raised firepit or stone ring).
 * - Excavated crumbly reddish-orange laterite soil mounds piled along the pit rim
 *   for backfill/restoration after camp.
 * - Surrounding patchy tropical cow-grass transitioning into dense forest-edge leaf litter.
 */
export interface SarimbunSiteManifest {
  siteName: string;
  /** True compass latitude/longitude anchor (reference only) */
  coordinates: { lat: number; lng: number };
  /** Direction of prevailing coastal breeze in degrees */
  windCorridorDeg: number;
  pit: {
    archetype: PitArchetype;
    center: Vec3Tuple;
    /** Inner dug pit width along X in meters */
    widthM: number;
    /** Inner dug pit length along Z in meters */
    lengthM: number;
    /** Recessed pit depth below surrounding turf level (y = 0) in meters */
    depthM: number;
    /** Width of loose excavated laterite spoil rim around the dug edges */
    spoilRimWidthM: number;
    /** Approximate height of excavated laterite soil clods around the rim */
    spoilRimHeightM: number;
  };
  zones: {
    stagingPile: SiteZone;
    choppingBlock: SiteZone;
    matchboxRest: SiteZone;
  };
  /** Color palette sampled from Sarimbun campsite photo reference */
  palette: {
    cowGrassHex: string;
    lateriteSoilHex: string;
    dampPitBedHex: string;
    leafLitterHex: string;
    weatheredBarkHex: string;
  };
  /** Known physical scale anchors visible in campsite photos */
  scaleAnchors: string[];
  /** Surrounding treeline, paths, shelters, and horizon landmarks */
  landmarks: LandmarkAnchor[];
  /** Source photo filenames mapped */
  sourcePhotos: string[];
}

export const SARIMBUN_SITE_MANIFEST: SarimbunSiteManifest = {
  siteName: 'Sarimbun Scout Camp — Backwoodsman Cooking Clearing',
  coordinates: { lat: 1.43, lng: 103.69 },
  windCorridorDeg: 45,
  pit: {
    archetype: 'dug_rectangular_pit',
    center: [0, 0, 0],
    widthM: 1.05,
    lengthM: 0.9,
    depthM: 0.15,
    spoilRimWidthM: 0.18,
    spoilRimHeightM: 0.055,
  },
  zones: {
    stagingPile: {
      id: 'staging_pile',
      label: 'Gathered Fuel Pile',
      center: [1.34, 0, 0.22],
      radiusM: 0.48,
    },
    choppingBlock: {
      id: 'chopping_block',
      label: 'Splitting Block',
      center: [1.18, 0, -0.58],
      radiusM: 0.24,
    },
    matchboxRest: {
      id: 'matchbox_rest',
      label: 'Dry Matchbox Rest',
      center: [0.92, 0, 0.74],
      radiusM: 0.14,
    },
  },
  palette: {
    cowGrassHex: '#567536',
    lateriteSoilHex: '#844627',
    dampPitBedHex: '#422518',
    leafLitterHex: '#7b6954',
    weatheredBarkHex: '#6d655b',
  },
  scaleAnchors: [
    'Scout kneeling beside pit (~1.05 m x 0.90 m rectangular dug opening, ~0.15 m recessed depth)',
  ],
  landmarks: [
    {
      id: 'forest_edge_litter',
      label: 'Secondary Forest Leaf-Litter Edge',
      position: [-1.8, 0, -2.2],
      rotationYRad: 0.3,
      notes: 'Dense fallen dry leaves bordering the cow-grass clearing in upper background',
    },
  ],
  sourcePhotos: ['image_96759b.png'],
};
