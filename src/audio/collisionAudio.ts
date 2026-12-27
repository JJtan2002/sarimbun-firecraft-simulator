import type { FuelType } from '../engine/types';

export interface CollisionAudioEvent {
  fuelA: FuelType;
  fuelB: FuelType | 'stone' | 'soil';
  impulseMagnitude: number;
}

/**
 * Placeholder hook for Rapier contact-force wood clacks and stone knocks.
 */
export function playCollisionClack(_event: CollisionAudioEvent): void {
  // TODO(stage-audio): Trigger velocity-scaled wood/stone impact Foley.
}
