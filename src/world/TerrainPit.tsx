import React, { useEffect, useRef } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import type * as THREE from 'three';
import { bodyRegistry } from '../engine/bodyRegistry';
import { SARIMBUN_SITE_MANIFEST } from './sarimbunSiteManifest';

const CLEARING_SPAN = 12;
const SLAB_THICKNESS = 0.5;

/**
 * Recessed square/rectangular dug dirt pit (Singapore Scouting convention —
 * NOT a raised firepit or stone ring).
 *
 * Uses 4 surrounding turf collider slabs + 1 recessed pit floor collider so
 * firewood can sit inside the hole or span across the dirt rim, ringed by
 * loose excavated reddish-orange laterite spoil mounds.
 */
export const TerrainPit: React.FC = () => {
  const terrainGroupRef = useRef<THREE.Group>(null);
  const { palette, pit } = SARIMBUN_SITE_MANIFEST;
  const halfW = pit.widthM / 2;
  const halfL = pit.lengthM / 2;
  const sideSpan = (CLEARING_SPAN - pit.widthM) / 2;
  const frontBackSpan = (CLEARING_SPAN - pit.lengthM) / 2;
  const slabY = -SLAB_THICKNESS / 2;

  useEffect(() => {
    const group = terrainGroupRef.current;
    if (!group) return;
    bodyRegistry.setTerrainRoot(group);
    bodyRegistry.registerPlaceableSurface(group);
    return () => {
      bodyRegistry.setTerrainRoot(null);
      bodyRegistry.unregisterPlaceableSurface(group);
    };
  }, []);

  return (
    <group ref={terrainGroupRef} name="sarimbun_dug_pit_terrain">
      {/* Recessed rectangular pit floor */}
      <RigidBody type="fixed" colliders={false} friction={0.95} restitution={0.02}>
        <CuboidCollider
          args={[halfW + 0.05, SLAB_THICKNESS / 2, halfL + 0.05]}
          position={[0, -pit.depthM - SLAB_THICKNESS / 2, 0]}
        />
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, -pit.depthM, 0]}
          receiveShadow
        >
          <planeGeometry args={[pit.widthM, pit.lengthM]} />
          <meshStandardMaterial color={palette.dampPitBedHex} roughness={0.98} />
        </mesh>
      </RigidBody>

      {/* Pit interior laterite dirt walls */}
      <mesh position={[0, -pit.depthM / 2, -halfL]} receiveShadow>
        <planeGeometry args={[pit.widthM, pit.depthM]} />
        <meshStandardMaterial color={palette.lateriteSoilHex} roughness={0.96} />
      </mesh>
      <mesh
        position={[0, -pit.depthM / 2, halfL]}
        rotation={[0, Math.PI, 0]}
        receiveShadow
      >
        <planeGeometry args={[pit.widthM, pit.depthM]} />
        <meshStandardMaterial color={palette.lateriteSoilHex} roughness={0.96} />
      </mesh>
      <mesh
        position={[-halfW, -pit.depthM / 2, 0]}
        rotation={[0, Math.PI / 2, 0]}
        receiveShadow
      >
        <planeGeometry args={[pit.lengthM, pit.depthM]} />
        <meshStandardMaterial color={palette.lateriteSoilHex} roughness={0.96} />
      </mesh>
      <mesh
        position={[halfW, -pit.depthM / 2, 0]}
        rotation={[0, -Math.PI / 2, 0]}
        receiveShadow
      >
        <planeGeometry args={[pit.lengthM, pit.depthM]} />
        <meshStandardMaterial color={palette.lateriteSoilHex} roughness={0.96} />
      </mesh>

      {/* 4 surrounding cow-grass turf slabs framing the rectangular hole */}
      <RigidBody type="fixed" colliders={false} friction={0.92} restitution={0.02}>
        {/* -X side */}
        <CuboidCollider
          args={[sideSpan / 2, SLAB_THICKNESS / 2, CLEARING_SPAN / 2]}
          position={[-(halfW + sideSpan / 2), slabY, 0]}
        />
        {/* +X side */}
        <CuboidCollider
          args={[sideSpan / 2, SLAB_THICKNESS / 2, CLEARING_SPAN / 2]}
          position={[halfW + sideSpan / 2, slabY, 0]}
        />
        {/* -Z strip between -X and +X */}
        <CuboidCollider
          args={[halfW, SLAB_THICKNESS / 2, frontBackSpan / 2]}
          position={[0, slabY, -(halfL + frontBackSpan / 2)]}
        />
        {/* +Z strip between -X and +X */}
        <CuboidCollider
          args={[halfW, SLAB_THICKNESS / 2, frontBackSpan / 2]}
          position={[0, slabY, halfL + frontBackSpan / 2]}
        />

        {/* Visual cow-grass clearing slabs */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[-(halfW + sideSpan / 2), 0, 0]}
          receiveShadow
        >
          <planeGeometry args={[sideSpan, CLEARING_SPAN]} />
          <meshStandardMaterial color={palette.cowGrassHex} roughness={0.94} />
        </mesh>
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[halfW + sideSpan / 2, 0, 0]}
          receiveShadow
        >
          <planeGeometry args={[sideSpan, CLEARING_SPAN]} />
          <meshStandardMaterial color={palette.cowGrassHex} roughness={0.94} />
        </mesh>
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, -(halfL + frontBackSpan / 2)]}
          receiveShadow
        >
          <planeGeometry args={[pit.widthM, frontBackSpan]} />
          <meshStandardMaterial color={palette.cowGrassHex} roughness={0.94} />
        </mesh>
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, halfL + frontBackSpan / 2]}
          receiveShadow
        >
          <planeGeometry args={[pit.widthM, frontBackSpan]} />
          <meshStandardMaterial color={palette.cowGrassHex} roughness={0.94} />
        </mesh>
      </RigidBody>

      {/* Low excavated reddish-orange laterite spoil mounds along the 4 edges */}
      {[
        { pos: [0, pit.spoilRimHeightM * 0.35, -(halfL + pit.spoilRimWidthM * 0.5)] as [number, number, number], size: [pit.widthM + pit.spoilRimWidthM, pit.spoilRimHeightM, pit.spoilRimWidthM] as [number, number, number] },
        { pos: [0, pit.spoilRimHeightM * 0.35, halfL + pit.spoilRimWidthM * 0.5] as [number, number, number], size: [pit.widthM + pit.spoilRimWidthM, pit.spoilRimHeightM, pit.spoilRimWidthM] as [number, number, number] },
        { pos: [-(halfW + pit.spoilRimWidthM * 0.5), pit.spoilRimHeightM * 0.35, 0] as [number, number, number], size: [pit.spoilRimWidthM, pit.spoilRimHeightM, pit.lengthM] as [number, number, number] },
        { pos: [halfW + pit.spoilRimWidthM * 0.5, pit.spoilRimHeightM * 0.35, 0] as [number, number, number], size: [pit.spoilRimWidthM, pit.spoilRimHeightM, pit.lengthM] as [number, number, number] },
      ].map((mound, idx) => (
        <mesh key={idx} position={mound.pos} castShadow receiveShadow>
          <boxGeometry args={mound.size} />
          <meshStandardMaterial color={palette.lateriteSoilHex} roughness={0.97} />
        </mesh>
      ))}
    </group>
  );
};
