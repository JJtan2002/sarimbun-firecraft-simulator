import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { FUEL_CATALOG, getCapsuleHalfHeight } from '../assets/fuelCatalog';
import { playSnapTestAudio } from '../audio/snapAudio';
import { bodyRegistry } from '../engine/bodyRegistry';
import { getRapierPhysicsMassKg, simRuntime } from '../engine/simRuntime';
import type { FuelType } from '../engine/types';
import { useSimStore } from '../store/useSimStore';

export interface GrabTargetState {
  activeFuelId: string | null;
  mode: 'carry' | 'lean_two_point' | 'poke';
}

export const GRAB_PHYSICS_CONFIG = {
  /** Temporary damping applied while held for critically damped stability */
  heldLinearDamping: 6.0,
  heldAngularDamping: 6.0,
  /** Auto-release threshold when a grabbed stick snags behind an obstacle (meters) */
  snagAutoReleaseDistanceM: 0.35,
  /** Enable temporary Continuous Collision Detection while held to stop tunneling */
  enableHeldCcd: true,
} as const;

const STICK_TYPES = new Set<FuelType>(['hanging_twig', 'damp_ground_stick', 'thick_branch']);
const LEAN_PITCH_RAD = (48 * Math.PI) / 180;
const SAFETY_RELEASE_DISTANCE_M = 1.8;

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tmpPos = new THREE.Vector3();
const tmpTarget = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpTargetQuat = new THREE.Quaternion();
const tmpDeltaQuat = new THREE.Quaternion();
const tmpAxis = new THREE.Vector3();
const tmpAxisDir = new THREE.Vector3();
const tmpUp = new THREE.Vector3(0, 1, 0);
const tmpPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const tmpHit = new THREE.Vector3();

/**
 * Single-hand (mouse-only) stick controller:
 * - **Left-click** any stick to start dragging; **Left-click** again to release/place.
 * - **Auto-Lean** inside the dug pit: sticks automatically lean `48°` toward the center.
 * - **Right-click tap** cycles posture (`Auto-Lean` → `Flat` → `Lean` → `Roast`).
 * - **Right-drag** (and empty-ground Left-drag when not holding) orbits smoothly.
 * - **Scroll** rotates yaw (or adjusts hover height while in `Roast` posture).
 * - **Snap Test (`inspect` mode)**: clicking any fuel plays dry/damp audio + toast.
 */
export const GrabController: React.FC = () => {
  const { camera, gl, controls } = useThree();
  const { world, rapier } = useRapier();

  const shadowMeshRef = useRef<THREE.Mesh>(null);
  const anchorRingRef = useRef<THREE.Mesh>(null);

  const stateRef = useRef<{
    fuelId: string | null;
    yawRad: number;
    yawOffsetRad: number;
    roastHeightM: number;
    groundPos: THREE.Vector3;
    grabTimestamp: number;
    rightDown: { x: number; y: number; time: number } | null;
    lastPointer: { x: number; y: number } | null;
  }>({
    fuelId: null,
    yawRad: 0,
    yawOffsetRad: 0,
    roastHeightM: 0.15,
    groundPos: new THREE.Vector3(),
    grabTimestamp: 0,
    rightDown: null,
    lastPointer: null,
  });

  const setOrbitForHold = (holding: boolean) => {
    const orbit = controls as unknown as OrbitControlsImpl | null;
    if (!orbit) return;
    if (holding) {
      orbit.enableZoom = false;
      orbit.mouseButtons.LEFT = -1 as unknown as THREE.MOUSE;
      orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    } else {
      orbit.enableZoom = true;
      orbit.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    }
  };

  const releaseGrab = () => {
    const st = stateRef.current;
    const fuelId = st.fuelId;
    if (fuelId) {
      const body = bodyRegistry.getBody(fuelId);
      if (body) {
        try {
          body.setGravityScale(1, true);
          body.setLinearDamping(0.8);
          body.setAngularDamping(1.8);
          body.enableCcd(false);
          const lv = body.linvel();
          body.setLinvel({ x: lv.x * 0.2, y: Math.min(0, lv.y * 0.2), z: lv.z * 0.2 }, true);
          body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        } catch {
          // body may already have been unmounted on reset/delete
        }
      }
    }
    st.fuelId = null;
    simRuntime.heldFuelId = null;
    simRuntime.pointerBusy = false;
    setOrbitForHold(false);
    useSimStore.getState().setGrabStatus({
      heldFuelId: null,
      heldLabel: null,
      posture: 'auto',
    });
  };

  const raycastTerrainPoint = (clientX: number, clientY: number): THREE.Vector3 | null => {
    const rect = gl.domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    const terrainRoot = bodyRegistry.getTerrainRoot();
    if (terrainRoot) {
      const hits = raycaster.intersectObject(terrainRoot, true);
      if (hits.length > 0) {
        return hits[0].point.clone();
      }
    }
    tmpPlane.constant = 0;
    if (raycaster.ray.intersectPlane(tmpPlane, tmpHit)) {
      return tmpHit.clone();
    }
    return null;
  };

  const raycastFuelId = (clientX: number, clientY: number): string | null => {
    const rect = gl.domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    const meshes = bodyRegistry.getAllFuelMeshes();
    const hits = raycaster.intersectObjects(meshes, false);
    if (hits.length > 0) {
      const id = hits[0].object.userData?.fuelId;
      if (typeof id === 'string') return id;
    }
    return null;
  };

  const beginGrab = (fuelId: string) => {
    const body = bodyRegistry.getBody(fuelId);
    const item = useSimStore.getState().placedFuels.find((f) => f.id === fuelId);
    if (!body || !item) return;

    const spec = FUEL_CATALOG[item.fuelType];
    const t = body.translation();
    const r = body.rotation();
    tmpQuat.set(r.x, r.y, r.z, r.w);
    tmpAxisDir.set(0, 1, 0).applyQuaternion(tmpQuat);

    body.setGravityScale(0, true);
    body.setLinearDamping(GRAB_PHYSICS_CONFIG.heldLinearDamping);
    body.setAngularDamping(GRAB_PHYSICS_CONFIG.heldAngularDamping);
    if (GRAB_PHYSICS_CONFIG.enableHeldCcd) {
      body.enableCcd(true);
    }
    body.wakeUp();

    const st = stateRef.current;
    st.fuelId = fuelId;
    st.yawRad = Math.hypot(tmpAxisDir.x, tmpAxisDir.z) > 0.05
      ? Math.atan2(tmpAxisDir.z, tmpAxisDir.x)
      : 0;
    st.yawOffsetRad = 0;
    st.roastHeightM = 0.15;
    st.grabTimestamp = performance.now();

    const cursorHit = st.lastPointer
      ? raycastTerrainPoint(st.lastPointer.x, st.lastPointer.y)
      : null;
    if (cursorHit) {
      st.groundPos.copy(cursorHit);
    } else {
      st.groundPos.set(t.x, simRuntime.ground.floorYAt(t.x, t.z), t.z);
    }

    simRuntime.heldFuelId = fuelId;
    simRuntime.pointerBusy = true;
    setOrbitForHold(true);
    useSimStore.getState().setGrabStatus({
      heldFuelId: fuelId,
      heldLabel: spec.label,
      posture: 'auto',
    });
  };

  useEffect(() => {
    const dom = gl.domElement;

    const onPointerDown = (e: PointerEvent) => {
      const st = stateRef.current;
      st.lastPointer = { x: e.clientX, y: e.clientY };

      if (e.button === 2) {
        st.rightDown = { x: e.clientX, y: e.clientY, time: performance.now() };
        return;
      }

      if (e.button !== 0) return;
      const mode = useSimStore.getState().interactionMode;
      if (mode !== 'grab' && mode !== 'inspect') return;

      if (mode === 'inspect') {
        const hitId = raycastFuelId(e.clientX, e.clientY);
        if (!hitId) return;
        const item = useSimStore.getState().placedFuels.find((f) => f.id === hitId);
        if (!item) return;
        const spec = FUEL_CATALOG[item.fuelType];
        const isDry = playSnapTestAudio(item.barkMoisturePct);
        useSimStore
          .getState()
          .triggerSnapToast(
            isDry ? spec.dryFeedback : spec.dampFeedback,
            isDry,
            Math.round(item.barkMoisturePct),
          );
        return;
      }

      // Single-hand click-to-grab / click-to-release
      if (st.fuelId) {
        if (performance.now() - st.grabTimestamp > 140) {
          releaseGrab();
        }
        return;
      }

      const hitId = raycastFuelId(e.clientX, e.clientY);
      if (hitId) {
        beginGrab(hitId);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const st = stateRef.current;
      if (e.button === 2 && st.rightDown) {
        const movePx = Math.hypot(e.clientX - st.rightDown.x, e.clientY - st.rightDown.y);
        const elapsedMs = performance.now() - st.rightDown.time;
        st.rightDown = null;
        if (st.fuelId && movePx < 6 && elapsedMs < 300) {
          useSimStore.getState().cycleGrabPosture();
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const st = stateRef.current;
      st.lastPointer = { x: e.clientX, y: e.clientY };
      if (!st.fuelId) return;

      const hit = raycastTerrainPoint(e.clientX, e.clientY);
      if (hit) {
        st.groundPos.copy(hit);
      }
    };

    const onWheel = (e: WheelEvent) => {
      const st = stateRef.current;
      if (!st.fuelId) return;
      e.preventDefault();
      const dir = Math.sign(e.deltaY);
      const posture = useSimStore.getState().grabStatus.posture;

      if (posture === 'roast') {
        st.roastHeightM = Math.max(0.04, Math.min(0.34, st.roastHeightM - dir * 0.025));
      } else if (posture === 'auto') {
        st.yawOffsetRad += dir * ((15 * Math.PI) / 180);
        st.yawRad += dir * ((15 * Math.PI) / 180);
      } else {
        st.yawRad += dir * ((15 * Math.PI) / 180);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const st = stateRef.current;
      if (!st.fuelId) return;
      if (e.key === 'Escape' || e.key === ' ') {
        releaseGrab();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const idToRemove = st.fuelId;
        releaseGrab();
        useSimStore.getState().removeFuelItem(idToRemove);
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl, controls]);

  // Keep OrbitControls aligned when switching modes or when held item is cleared externally
  const interactionMode = useSimStore((s) => s.interactionMode);
  useEffect(() => {
    if (interactionMode !== 'grab' && stateRef.current.fuelId) {
      releaseGrab();
    } else if (interactionMode === 'grab' || interactionMode === 'inspect' || interactionMode === 'orbit') {
      if (!stateRef.current.fuelId) {
        setOrbitForHold(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactionMode]);

  useFrame(() => {
    const st = stateRef.current;
    const shadow = shadowMeshRef.current;
    const anchorRing = anchorRingRef.current;

    // Auto-grab newly spawned fuel once its Rapier body finishes mounting
    if (simRuntime.pendingGrabFuelId && !st.fuelId) {
      const pendingId = simRuntime.pendingGrabFuelId;
      if (bodyRegistry.getBody(pendingId)) {
        simRuntime.pendingGrabFuelId = null;
        beginGrab(pendingId);
      }
    }

    if (!st.fuelId) {
      if (shadow) shadow.visible = false;
      if (anchorRing) anchorRing.visible = false;
      return;
    }

    const store = useSimStore.getState();
    const body = bodyRegistry.getBody(st.fuelId);
    const item = store.placedFuels.find((f) => f.id === st.fuelId);
    if (!body || !item) {
      releaseGrab();
      return;
    }

    const gx = st.groundPos.x;
    const gz = st.groundPos.z;
    const floorY = simRuntime.ground.floorYAt(gx, gz);
    const insidePit = simRuntime.ground.isInsidePit(gx, gz);
    const isStick = STICK_TYPES.has(item.fuelType);
    const posture = store.grabStatus.posture;

    // Determine effective pitch & horizontal axis direction
    let pitchRad = 0;
    let hx = Math.cos(st.yawRad);
    let hz = Math.sin(st.yawRad);
    let isAutoLeaning = false;

    if (posture === 'auto') {
      const rFromCenter = Math.hypot(gx, gz);
      if (insidePit && isStick && rFromCenter > 0.04) {
        isAutoLeaning = true;
        pitchRad = LEAN_PITCH_RAD;
        const inX = -gx / rFromCenter;
        const inZ = -gz / rFromCenter;
        const cosO = Math.cos(st.yawOffsetRad);
        const sinO = Math.sin(st.yawOffsetRad);
        hx = inX * cosO - inZ * sinO;
        hz = inX * sinO + inZ * cosO;
      }
    } else if (posture === 'lean') {
      pitchRad = LEAN_PITCH_RAD;
    }

    const cosP = Math.cos(pitchRad);
    tmpAxisDir.set(cosP * hx, Math.sin(pitchRad), cosP * hz).normalize();
    tmpTargetQuat.setFromUnitVectors(tmpUp, tmpAxisDir);

    // Base target height above pit floor / turf
    const baseY =
      posture === 'roast'
        ? floorY + st.roastHeightM
        : floorY + item.lengthM * 0.5 * Math.sin(pitchRad) + item.radiusM + 0.018;

    tmpTarget.set(gx, baseY, gz);

    // Collision-aware overlap lift so placed/rearranged sticks settle gently on top
    if (posture !== 'roast') {
      const halfH = getCapsuleHalfHeight(item.radiusM, item.lengthM);
      const probeShape = new rapier.Capsule(halfH, item.radiusM * 0.92);
      const stepLift = Math.max(0.018, item.radiusM * 0.75);
      let lifts = 0;
      while (lifts < 6) {
        const hit = world.intersectionWithShape(
          { x: tmpTarget.x, y: tmpTarget.y, z: tmpTarget.z },
          { x: tmpTargetQuat.x, y: tmpTargetQuat.y, z: tmpTargetQuat.z, w: tmpTargetQuat.w },
          probeShape,
          undefined,
          undefined,
          undefined,
          body,
        );
        if (!hit) break;
        tmpTarget.y += stepLift;
        lifts += 1;
      }
    }

    // Critically damped PD/velocity-driven motion (never teleports through obstacles)
    const t = body.translation();
    const r = body.rotation();
    tmpPos.set(t.x, t.y, t.z);
    tmpQuat.set(r.x, r.y, r.z, r.w);

    const err = tmpTarget.clone().sub(tmpPos);
    const dist = err.length();

    if (dist > SAFETY_RELEASE_DISTANCE_M) {
      releaseGrab();
      return;
    }

    const mass = getRapierPhysicsMassKg(item);
    const maxSpeed = Math.min(5.5, 2.6 + mass * 3.0);
    const vel = err.multiplyScalar(16);
    if (vel.length() > maxSpeed) {
      vel.setLength(maxSpeed);
    }
    body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);

    // Angular PD velocity toward target orientation
    tmpDeltaQuat.copy(tmpTargetQuat).multiply(tmpQuat.clone().invert());
    if (tmpDeltaQuat.w < 0) {
      tmpDeltaQuat.set(-tmpDeltaQuat.x, -tmpDeltaQuat.y, -tmpDeltaQuat.z, -tmpDeltaQuat.w);
    }
    const sinHalf = Math.hypot(tmpDeltaQuat.x, tmpDeltaQuat.y, tmpDeltaQuat.z);
    if (sinHalf > 1e-4) {
      const angle = 2 * Math.atan2(sinHalf, tmpDeltaQuat.w);
      tmpAxis.set(tmpDeltaQuat.x / sinHalf, tmpDeltaQuat.y / sinHalf, tmpDeltaQuat.z / sinHalf);
      const angSpeed = Math.min(10, angle * 12);
      body.setAngvel(
        { x: tmpAxis.x * angSpeed, y: tmpAxis.y * angSpeed, z: tmpAxis.z * angSpeed },
        true,
      );
    } else {
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }

    // Diegetic ground contact shadow halo directly under the held stick
    if (shadow) {
      const heightAbove = Math.max(0, tmpPos.y - floorY);
      shadow.visible = true;
      shadow.position.set(tmpPos.x, floorY + 0.004, tmpPos.z);
      shadow.rotation.set(-Math.PI / 2, 0, Math.atan2(hz, hx));
      const scale = Math.max(0.55, 1.15 - heightAbove * 1.0);
      shadow.scale.set(
        Math.max(0.06, item.lengthM * 0.55 * Math.max(0.65, cosP)) * scale,
        Math.max(0.03, item.radiusM * 2.4) * scale,
        1,
      );
    }

    // Subtle ground indicator ring when leaning inside the pit
    if (anchorRing) {
      if (isAutoLeaning || posture === 'lean') {
        anchorRing.visible = true;
        anchorRing.position.set(gx, floorY + 0.006, gz);
      } else {
        anchorRing.visible = false;
      }
    }
  });

  return (
    <group name="grab_controller_helpers">
      {/* Subtle contact shadow / drop-height cue */}
      <mesh ref={shadowMeshRef} visible={false} renderOrder={2}>
        <circleGeometry args={[1, 20]} />
        <meshBasicMaterial color="#0b0806" transparent opacity={0.34} depthWrite={false} />
      </mesh>
      {/* Subtle lean footprint ring */}
      <mesh ref={anchorRingRef} visible={false} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
        <ringGeometry args={[0.022, 0.032, 24]} />
        <meshBasicMaterial color="#f6c177" transparent opacity={0.78} depthWrite={false} />
      </mesh>
    </group>
  );
};
