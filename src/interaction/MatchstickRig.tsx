import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { playMatchStrikeAudio } from '../audio/snapAudio';
import { bodyRegistry } from '../engine/bodyRegistry';
import { simRuntime } from '../engine/simRuntime';
import { useSimStore } from '../store/useSimStore';

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tmpPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.15);
const tmpHit = new THREE.Vector3();
const tmpTarget = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpOrigin = new THREE.Vector3();
const tmpUp = new THREE.Vector3(0, 1, 0);
const tmpQuat = new THREE.Quaternion();

/**
 * Single-hand ignition & airflow controller (`matchstick` and `airflow` modes):
 * - **Matchstick (`matchstick` mode)**: short drag (`>= 22 px`) strikes a match;
 *   tracks the terrain/pit floor directly (`+1.4 cm`) so the flame automatically
 *   tucks *underneath* the tinder nest; `Scroll` tilts the match (`-65°` tip-down
 *   hotter/faster vs `+65°` tip-up slower); **Right-click tap** snuffs it out;
 *   **Right-drag** orbits freely.
 * - **Blow / Fan (`airflow` mode)**: hold Left Mouse to blow into the dug pit;
 *   **Right-click tap** toggles Gentle (`1.4 m/s`) vs Hard Gust (`5.2 m/s`);
 *   `Scroll` fine-tunes speed; **Right-drag** orbits freely.
 */
export const MatchstickRig: React.FC = () => {
  const { camera, gl, controls } = useThree();
  const interactionMode = useSimStore((s) => s.interactionMode);

  const matchGroupRef = useRef<THREE.Group>(null);
  const flameMeshRef = useRef<THREE.Mesh>(null);
  const matchLightRef = useRef<THREE.PointLight>(null);
  const airflowConeRef = useRef<THREE.Mesh>(null);

  const dragRef = useRef<{
    swiping: boolean;
    startX: number;
    startY: number;
    hoverOffsetM: number;
    targetPos: THREE.Vector3;
    blowing: boolean;
    shiftDown: boolean;
    rightDown: { x: number; y: number; time: number } | null;
  }>({
    swiping: false,
    startX: 0,
    startY: 0,
    hoverOffsetM: 0.014,
    targetPos: new THREE.Vector3(0, -0.136, 0),
    blowing: false,
    shiftDown: false,
    rightDown: null,
  });

  const raycastPitPoint = (clientX: number, clientY: number): THREE.Vector3 | null => {
    const rect = gl.domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    // Raycast terrain root (pit floor / walls / turf), NOT fuel meshes, so the
    // lit match automatically tucks underneath the tinder nest on the pit floor.
    const terrainRoot = bodyRegistry.getTerrainRoot();
    if (terrainRoot) {
      const hits = raycaster.intersectObject(terrainRoot, true);
      if (hits.length > 0) {
        return hits[0].point.clone();
      }
    }
    if (raycaster.ray.intersectPlane(tmpPlane, tmpHit)) {
      return tmpHit.clone();
    }
    return null;
  };

  // Lock Left-Drag & Zoom while in matchstick or airflow mode so Right-Drag orbits cleanly
  useEffect(() => {
    const orbit = controls as unknown as OrbitControlsImpl | null;
    if (!orbit) return;
    const isToolMode = interactionMode === 'matchstick' || interactionMode === 'airflow';
    if (isToolMode) {
      orbit.enableZoom = false;
      orbit.mouseButtons.LEFT = -1 as unknown as THREE.MOUSE;
      orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    } else if (!simRuntime.heldFuelId) {
      orbit.enableZoom = true;
      orbit.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    }

    if (interactionMode !== 'airflow') {
      dragRef.current.blowing = false;
      simRuntime.airflowTool.active = false;
    }
  }, [interactionMode, controls]);

  useEffect(() => {
    const dom = gl.domElement;

    const strikeMatch = (clientX: number, clientY: number) => {
      const m = simRuntime.matchstick;
      if (m.remainingMatchesInBox <= 0) {
        useSimStore
          .getState()
          .triggerSnapToast('Matchbox empty — click Fresh Box', false, 0);
        return;
      }
      m.remainingMatchesInBox -= 1;
      m.active = true;
      m.struck = true;
      m.remainingSeconds = 18;
      m.powerWatts = 65;
      m.extinguishedReason = 'none';

      const hit = raycastPitPoint(clientX, clientY);
      if (hit) {
        dragRef.current.targetPos.set(hit.x, hit.y + dragRef.current.hoverOffsetM, hit.z);
        m.worldPosition = [
          dragRef.current.targetPos.x,
          dragRef.current.targetPos.y,
          dragRef.current.targetPos.z,
        ];
      }

      playMatchStrikeAudio();
      useSimStore.getState().syncMatchstickUI({
        active: true,
        struck: true,
        remainingSeconds: m.remainingSeconds,
        remainingMatchesInBox: m.remainingMatchesInBox,
        extinguishedReason: 'none',
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      const mode = useSimStore.getState().interactionMode;
      if (e.button === 2) {
        if (mode === 'matchstick' || mode === 'airflow') {
          dragRef.current.rightDown = { x: e.clientX, y: e.clientY, time: performance.now() };
        }
        return;
      }

      if (e.button !== 0) return;

      if (mode === 'matchstick') {
        const m = simRuntime.matchstick;
        if (!m.active) {
          dragRef.current.swiping = true;
          dragRef.current.startX = e.clientX;
          dragRef.current.startY = e.clientY;
        }
      } else if (mode === 'airflow') {
        dragRef.current.blowing = true;
        dragRef.current.shiftDown = e.shiftKey;
        const hit = raycastPitPoint(e.clientX, e.clientY);
        if (hit) dragRef.current.targetPos.copy(hit);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const mode = useSimStore.getState().interactionMode;
      const d = dragRef.current;

      if (mode === 'matchstick') {
        if (d.swiping && !simRuntime.matchstick.active) {
          const distPx = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
          if (distPx >= 22) {
            d.swiping = false;
            strikeMatch(e.clientX, e.clientY);
          }
          return;
        }
        const hit = raycastPitPoint(e.clientX, e.clientY);
        if (hit) {
          d.targetPos.set(hit.x, hit.y + d.hoverOffsetM, hit.z);
        }
      } else if (mode === 'airflow') {
        d.shiftDown = e.shiftKey;
        const hit = raycastPitPoint(e.clientX, e.clientY);
        if (hit) {
          d.targetPos.copy(hit);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 2 && dragRef.current.rightDown) {
        const rd = dragRef.current.rightDown;
        dragRef.current.rightDown = null;
        const movePx = Math.hypot(e.clientX - rd.x, e.clientY - rd.y);
        const elapsedMs = performance.now() - rd.time;
        if (movePx < 6 && elapsedMs < 300) {
          const mode = useSimStore.getState().interactionMode;
          if (mode === 'matchstick' && simRuntime.matchstick.active) {
            simRuntime.matchstick.active = false;
            simRuntime.matchstick.extinguishedReason = 'burned_out';
            useSimStore.getState().syncMatchstickUI({
              active: false,
              extinguishedReason: 'burned_out',
            });
          } else if (mode === 'airflow') {
            const current = useSimStore.getState().airflowSpeedMs;
            useSimStore.getState().setAirflowSpeedMs(current <= 2.4 ? 5.2 : 1.4);
          }
        }
        return;
      }

      if (e.button !== 0) return;
      dragRef.current.swiping = false;
      if (dragRef.current.blowing) {
        dragRef.current.blowing = false;
        simRuntime.airflowTool.active = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      const mode = useSimStore.getState().interactionMode;
      if (mode !== 'matchstick' && mode !== 'airflow') return;
      e.preventDefault();
      const dir = Math.sign(e.deltaY);

      if (mode === 'matchstick') {
        const nextTilt = Math.max(-65, Math.min(65, simRuntime.matchstick.tiltDeg - dir * 10));
        simRuntime.matchstick.tiltDeg = nextTilt;
        useSimStore.getState().syncMatchstickUI({ tiltDeg: nextTilt });
      } else if (mode === 'airflow') {
        const current = useSimStore.getState().airflowSpeedMs;
        useSimStore.getState().setAirflowSpeedMs(Number((current - dir * 0.4).toFixed(1)));
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') dragRef.current.shiftDown = true;
      if (e.key === 'Escape' && simRuntime.matchstick.active) {
        simRuntime.matchstick.active = false;
        simRuntime.matchstick.extinguishedReason = 'burned_out';
        useSimStore.getState().syncMatchstickUI({
          active: false,
          extinguishedReason: 'burned_out',
        });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') dragRef.current.shiftDown = false;
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl]);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    const t = state.clock.elapsedTime;
    const mode = useSimStore.getState().interactionMode;
    const m = simRuntime.matchstick;
    const d = dragRef.current;

    // 1. Update live matchstick world position & visuals
    const matchGroup = matchGroupRef.current;
    const flameMesh = flameMeshRef.current;
    const matchLight = matchLightRef.current;

    if (matchGroup) {
      if (m.active && m.struck) {
        matchGroup.visible = true;
        tmpPos.set(m.worldPosition[0], m.worldPosition[1], m.worldPosition[2]);
        tmpPos.lerp(d.targetPos, 1 - Math.exp(-18 * dt));
        m.worldPosition = [tmpPos.x, tmpPos.y, tmpPos.z];

        matchGroup.position.copy(tmpPos);
        const tiltRad = (m.tiltDeg * Math.PI) / 180;
        matchGroup.rotation.set(0, 0.4, tiltRad);

        if (flameMesh) {
          flameMesh.visible = true;
          const flicker = 0.88 + 0.24 * Math.sin(t * 28) * Math.cos(t * 17);
          const fade = m.remainingSeconds < 3 ? 0.4 + 0.6 * (m.remainingSeconds / 3) : 1;
          flameMesh.scale.set(0.011 * flicker * fade, 0.032 * flicker * fade, 0.011 * flicker * fade);
        }
        if (matchLight) {
          matchLight.intensity =
            (0.8 + 0.2 * Math.sin(t * 24)) *
            (m.remainingSeconds < 3 ? m.remainingSeconds / 3 : 1);
        }
      } else {
        matchGroup.visible = false;
        if (matchLight) matchLight.intensity = 0;
      }
    }

    // 2. Update live airflow tool stream & visuals
    const cone = airflowConeRef.current;
    if (mode === 'airflow' && d.blowing) {
      tmpTarget.copy(d.targetPos);
      tmpDir.subVectors(tmpTarget, camera.position).normalize();
      tmpOrigin.copy(tmpTarget).addScaledVector(tmpDir, -0.38);
      tmpOrigin.y = Math.max(tmpTarget.y + 0.08, tmpOrigin.y);
      tmpDir.subVectors(tmpTarget, tmpOrigin).normalize();

      const speed = d.shiftDown ? 5.2 : useSimStore.getState().airflowSpeedMs;
      simRuntime.airflowTool.active = true;
      simRuntime.airflowTool.originPosition = [tmpOrigin.x, tmpOrigin.y, tmpOrigin.z];
      simRuntime.airflowTool.direction = [tmpDir.x, tmpDir.y, tmpDir.z];
      simRuntime.airflowTool.speedMs = speed;
      simRuntime.airflowTool.coneHalfAngleDeg = speed > 3.2 ? 15 : 22;

      if (cone) {
        cone.visible = true;
        cone.position.copy(tmpOrigin).addScaledVector(tmpDir, 0.22);
        tmpQuat.setFromUnitVectors(tmpUp, tmpDir);
        cone.quaternion.copy(tmpQuat);
        const pulse = 0.92 + 0.12 * Math.sin(t * 18);
        cone.scale.set(pulse, 1, pulse);
        const mat = cone.material as THREE.MeshBasicMaterial;
        mat.color.set(speed > 3.2 ? '#ff8b7b' : '#9ad8ff');
        mat.opacity = speed > 3.2 ? 0.26 : 0.18;
      }
    } else {
      simRuntime.airflowTool.active = false;
      if (cone) cone.visible = false;
    }
  });

  return (
    <group name="matchstick_and_airflow_rig">
      {/* Lit matchstick visual anchored at tip (worldPosition) */}
      <group ref={matchGroupRef} visible={false}>
        <mesh position={[-0.028, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <boxGeometry args={[0.0028, 0.056, 0.0028]} />
          <meshStandardMaterial color="#d8b98a" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0, 0]}>
          <sphereGeometry args={[0.0032, 8, 8]} />
          <meshStandardMaterial color="#2a1614" emissive="#ff5a14" emissiveIntensity={1.2} />
        </mesh>
        <mesh ref={flameMeshRef} position={[0, 0.015, 0]}>
          <coneGeometry args={[1, 1.5, 8]} />
          <meshBasicMaterial color="#ffb338" transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <pointLight
          ref={matchLightRef}
          position={[0, 0.02, 0]}
          color="#ffaa44"
          distance={0.9}
          decay={2}
          intensity={0}
        />
      </group>

      {/* Diegetic airflow stream cone */}
      <mesh ref={airflowConeRef} visible={false} renderOrder={4}>
        <coneGeometry args={[0.14, 0.44, 16, 1, true]} />
        <meshBasicMaterial
          color="#9ad8ff"
          transparent
          opacity={0.18}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};
