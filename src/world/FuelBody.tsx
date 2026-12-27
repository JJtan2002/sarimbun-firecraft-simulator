import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundCuboidCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import {
  attachBurnMaterialHook,
  thermalAtlas,
  type BurnShaderUniforms,
} from '../assets/burnMaterial';
import { FUEL_CATALOG } from '../assets/fuelCatalog';
import { bodyRegistry } from '../engine/bodyRegistry';
import { getRapierPhysicsMassKg, simRuntime } from '../engine/simRuntime';
import type { FuelItem } from '../engine/types';

interface FuelBodyProps {
  item: FuelItem;
}

const WET_TINT = new THREE.Color('#3b2f26');

/**
 * Builds a thin, slightly cupped tropical leaf-blade geometry with clean 0..1 UVs
 * so the GPU radial burn-front shader eats jagged glowing holes from the exact
 * match/flame contact point.
 */
function createLeafBladeGeometry(widthM: number, lengthM: number): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(widthM, lengthM, 6, 10);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const uv = geom.attributes.uv as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i += 1) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    // Pointed tropical leaf silhouette along v (0 = stem, 1 = tip)
    const profile = Math.pow(Math.sin(v * Math.PI), 0.65);
    const x = pos.getX(i) * (0.12 + 0.88 * profile);
    const y = pos.getY(i);
    // Subtle natural leaf curl / midrib cup
    const dx = u - 0.5;
    const z = dx * dx * widthM * 0.55 + Math.sin(v * Math.PI) * 0.006;
    pos.setXYZ(i, x, y, z);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Physical + GPU-shaded thermal proxy for a single Sarimbun fuel piece:
 * - Uses faceted `RoundCuboidCollider` (`friction >= 0.92`) with clamped physics
 *   mass (`>= 0.15 kg`, ratio `<= 6:1`) while `CombustionEngine` uses true mass.
 * - Uses the shared `16 × 128` GPU thermal atlas shader (`burnMaterial.ts`) for
 *   localized underside scorching, alligator-char cracks, waist pinching on sticks,
 *   and 2D radial alpha-clip burn fronts on leaves (zero CPU vertex loops).
 */
export const FuelBody: React.FC<FuelBodyProps> = ({ item }) => {
  const bodyRef = useRef<RapierRigidBody>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const uniformsRef = useRef<BurnShaderUniforms | null>(null);

  const spec = FUEL_CATALOG[item.fuelType];
  const physicsMassKg = getRapierPhysicsMassKg(item);
  const border = item.radiusM * 0.2;
  const halfSide = item.radiusM * 0.75;
  const halfLen = Math.max(0.02, item.lengthM * 0.5 - border);
  const colliderFriction = Math.max(0.92, spec.friction);

  const isLeaf =
    item.fuelType === 'dry_leaves' || item.fuelType === 'fresh_green_leaves';
  const isLalang = item.fuelType === 'dry_lalang';

  const baseColor = useMemo(() => {
    const c = new THREE.Color(spec.proxyColor);
    const wetness = Math.max(0, Math.min(1, (item.barkMoisturePct - 18) / 55));
    if (wetness > 0 && item.fuelType !== 'fresh_green_leaves') {
      c.lerp(WET_TINT, wetness * 0.28);
    }
    return c;
  }, [spec.proxyColor, item.barkMoisturePct, item.fuelType]);

  const geometry = useMemo(() => {
    if (isLeaf) {
      return createLeafBladeGeometry(item.radiusM * 2.5, item.lengthM);
    }
    const heightSegments = isLalang ? 8 : 12;
    const radialSegments = 10;
    return new THREE.CylinderGeometry(
      item.radiusM * 0.92,
      item.radiusM * 1.04,
      item.lengthM,
      radialSegments,
      heightSegments,
      false,
    );
  }, [item.radiusM, item.lengthM, isLeaf, isLalang]);

  const material = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: spec.proxyRoughness,
      metalness: 0.02,
      side: isLeaf ? THREE.DoubleSide : THREE.FrontSide,
    });
  }, [baseColor, spec.proxyRoughness, isLeaf]);

  useEffect(() => {
    const rowIndex = thermalAtlas.allocateRow(item.id);
    const nodes = simRuntime.engine.getNodes(item.id);
    const nodeCount = nodes ? nodes.length : isLeaf ? 2 : 8;
    const halfY = item.lengthM * 0.5;

    uniformsRef.current = attachBurnMaterialHook(
      material,
      rowIndex,
      nodeCount,
      -halfY,
      halfY,
      isLeaf,
    );

    return () => {
      thermalAtlas.releaseRow(item.id);
      uniformsRef.current = null;
    };
  }, [item.id, item.lengthM, isLeaf, material]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useEffect(() => {
    const body = bodyRef.current;
    const mesh = meshRef.current;
    if (body) {
      bodyRegistry.registerBody(item.id, body);
    }
    if (mesh) {
      mesh.userData.fuelId = item.id;
      mesh.userData.fuelType = item.fuelType;
      bodyRegistry.registerFuelMesh(item.id, mesh);
      bodyRegistry.registerPlaceableSurface(mesh);
    }
    return () => {
      bodyRegistry.unregisterBody(item.id);
      bodyRegistry.unregisterFuelMesh(item.id);
      if (mesh) {
        bodyRegistry.unregisterPlaceableSurface(mesh);
      }
    };
  }, [item.id, item.fuelType]);

  // Lightweight uniform sync only (zero CPU vertex loops, zero object-wide fire glow)
  useFrame((state) => {
    const u = uniformsRef.current;
    if (!u) return;

    u.uEmberPulseTime.value = state.clock.elapsedTime;

    if (isLeaf) {
      const lb = simRuntime.engine.getLeafBurn(item.id);
      if (lb) {
        u.uLeafIgniteUV.value.set(lb.igniteU, lb.igniteV);
        u.uLeafBurnRadius.value = lb.burnRadius;
        u.uLeafScorchRadius.value = lb.scorchRadius;
        u.uLeafFrontGlow.value = lb.frontGlow;
      }
    } else {
      const hd = simRuntime.engine.getLocalHeatDirection(item.id);
      u.uHeatDirLocal.value.set(hd[0], hd[1], hd[2]);
    }

    // Subtle selection highlight ONLY when actively held by the player
    if (simRuntime.heldFuelId === item.id) {
      material.emissive.set('#6b5a3e');
      material.emissiveIntensity = 0.22;
    } else if (material.emissiveIntensity > 0.001) {
      material.emissiveIntensity = 0;
    }
  });

  return (
    <RigidBody
      ref={bodyRef}
      position={item.position}
      rotation={item.rotation}
      colliders={false}
      friction={colliderFriction}
      restitution={0.02}
      linearDamping={0.8}
      angularDamping={1.8}
      canSleep
    >
      <RoundCuboidCollider
        args={[halfSide, halfLen, halfSide, border]}
        mass={physicsMassKg}
        friction={colliderFriction}
        restitution={0.02}
      />
      <mesh ref={meshRef} geometry={geometry} material={material} castShadow receiveShadow />
    </RigidBody>
  );
};
