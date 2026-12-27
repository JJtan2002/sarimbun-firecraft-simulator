import React from 'react';
import { useSimStore } from '../store/useSimStore';
import { FuelBody } from './FuelBody';
import { SARIMBUN_SITE_MANIFEST } from './sarimbunSiteManifest';

/**
 * Physical staging area beside the recessed rectangular dug pit:
 * - Renders the gathered Sarimbun fuels as live Rapier FuelBody instances.
 * - Renders the chopping block anchor and dry matchbox rest with a 3D matchbox.
 */
export const StagingZone: React.FC = () => {
  const placedFuels = useSimStore((s) => s.placedFuels);
  const resetEpoch = useSimStore((s) => s.resetEpoch);
  const remainingMatches = useSimStore((s) => s.matchstick.remainingMatchesInBox);
  const { matchboxRest } = SARIMBUN_SITE_MANIFEST.zones;

  return (
    <group name="sarimbun_staging_zone">
      {/* Dry matchbox rest + 3D matchbox with dark red striker strip */}
      <group position={[matchboxRest.center[0], 0, matchboxRest.center[2]]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}>
          <ringGeometry args={[matchboxRest.radiusM - 0.012, matchboxRest.radiusM, 24]} />
          <meshBasicMaterial color="#f6c177" transparent opacity={0.45} />
        </mesh>
        {/* Matchbox sleeve */}
        <mesh position={[0, 0.011, 0]} rotation={[0, -0.35, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.056, 0.018, 0.038]} />
          <meshStandardMaterial
            color={remainingMatches > 0 ? '#c89b54' : '#6d6255'}
            roughness={0.82}
          />
        </mesh>
        {/* Inner tray peeking slightly out */}
        <mesh position={[0.008, 0.011, -0.003]} rotation={[0, -0.35, 0]}>
          <boxGeometry args={[0.052, 0.015, 0.034]} />
          <meshStandardMaterial color="#e7d9bf" roughness={0.9} />
        </mesh>
        {/* Red phosphorus striker strip along the side */}
        <mesh position={[0.002, 0.011, 0.0195]} rotation={[0, -0.35, 0]}>
          <boxGeometry args={[0.052, 0.013, 0.002]} />
          <meshStandardMaterial color="#59221d" roughness={0.95} />
        </mesh>
      </group>

      {/* Live physical fuel pieces */}
      {placedFuels.map((item) => (
        <FuelBody key={`${resetEpoch}:${item.id}`} item={item} />
      ))}
    </group>
  );
};
