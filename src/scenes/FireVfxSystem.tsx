import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { thermalAtlas } from '../assets/burnMaterial';
import { updateFireAudio } from '../audio/fireAudio';
import {
  playBlowoutAudio,
  playSnapTestAudio,
  playSteamHissAudio,
  playWoodCreakAudio,
} from '../audio/snapAudio';
import { bodyRegistry } from '../engine/bodyRegistry';
import { simRuntime, splitFuelTransverse } from '../engine/simRuntime';
import { useSimStore } from '../store/useSimStore';

const MAX_FLAMES = 96;
const MAX_PUFFS = 80;

interface Puff {
  alive: boolean;
  age: number;
  maxAge: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
}

function createPuffPool(): Puff[] {
  return Array.from({ length: MAX_PUFFS }, () => ({
    alive: false,
    age: 0,
    maxAge: 1,
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    baseScale: 0.02,
  }));
}

const dummy = new THREE.Object3D();
const tmpDir = new THREE.Vector3();
const tmpUp = new THREE.Vector3(0, 1, 0);
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpColor = new THREE.Color();

/**
 * Drives the headless `CombustionEngine` at 60 FPS and renders Phase 1 diegetic
 * greybox cues using pooled `InstancedMesh`es (zero per-frame React `setState`):
 * - Rising orange-yellow flames & ember glows tilted along `plumeDirection`
 * - Thin bright-white steam puffs (`boiling_steam` at 100°C wall)
 * - Sluggish dark-grey smoke clouds (`oxygen_smother` & `smoldering`)
 * - Procedural Web Audio cues & automatic transverse fracture sync
 */
export const FireVfxSystem: React.FC = () => {
  const flameInstRef = useRef<THREE.InstancedMesh>(null);
  const steamInstRef = useRef<THREE.InstancedMesh>(null);
  const smokeInstRef = useRef<THREE.InstancedMesh>(null);
  const fireLightRef = useRef<THREE.PointLight>(null);

  const steamPool = useMemo(() => createPuffPool(), []);
  const smokePool = useMemo(() => createPuffPool(), []);
  const steamCursor = useRef(0);
  const smokeCursor = useRef(0);
  const prevMatchActive = useRef(false);
  const lastAudioSec = useRef<Record<string, number>>({});
  const atlasUploadAccum = useRef(0);

  const spawnPuff = (
    pool: Puff[],
    cursorRef: React.MutableRefObject<number>,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    baseScale: number,
    maxAge: number,
  ) => {
    const idx = cursorRef.current % MAX_PUFFS;
    cursorRef.current += 1;
    const p = pool[idx];
    p.alive = true;
    p.age = 0;
    p.maxAge = maxAge;
    p.x = x + (Math.random() - 0.5) * 0.02;
    p.y = y + 0.01;
    p.z = z + (Math.random() - 0.5) * 0.02;
    p.vx = vx + (Math.random() - 0.5) * 0.04;
    p.vy = vy;
    p.vz = vz + (Math.random() - 0.5) * 0.04;
    p.baseScale = baseScale;
  };

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    const elapsed = state.clock.elapsedTime;
    const store = useSimStore.getState();

    // 1. Step headless CombustionEngine
    const wasMatchActive = prevMatchActive.current;
    const snapshot = simRuntime.engine.step(
      {
        realDtSec: dt,
        timeScale: store.timeScale,
        environment: store.environment,
      },
      simRuntime.ground,
      simRuntime.matchstick,
      simRuntime.airflowTool,
    );
    simRuntime.lastSnapshot = snapshot;

    // Batched ~15 Hz upload into the shared 16×128 GPU thermal atlas (8 KB)
    atlasUploadAccum.current += dt;
    if (atlasUploadAccum.current >= 1 / 15) {
      atlasUploadAccum.current = 0;
      thermalAtlas.uploadFromNodes(snapshot.nodesByFuelId);
    }

    // Sync discrete matchstick extinguish events to UI store (never per-frame)
    const isMatchActive = simRuntime.matchstick.active;
    if (wasMatchActive && !isMatchActive) {
      store.syncMatchstickUI({
        active: false,
        remainingSeconds: simRuntime.matchstick.remainingSeconds,
        extinguishedReason: simRuntime.matchstick.extinguishedReason,
      });
    }
    prevMatchActive.current = isMatchActive;

    // 2. Dispatch throttled DiegeticEvents (audio + optional Debrief Lens)
    if (snapshot.diegeticEvents.length > 0) {
      store.recordDiegeticEvents(snapshot.diegeticEvents);
      for (const ev of snapshot.diegeticEvents) {
        const last = lastAudioSec.current[ev.kind] ?? -10;
        if (elapsed - last < 0.55) continue;
        lastAudioSec.current[ev.kind] = elapsed;

        if (ev.kind === 'boiling_steam') {
          playSteamHissAudio(ev.intensity);
        } else if (ev.kind === 'airflow_blowout') {
          playBlowoutAudio();
        } else if (ev.kind === 'twig_creak_warning') {
          playWoodCreakAudio();
        } else if (ev.kind === 'fracture_snap') {
          playSnapTestAudio(14);
        }
      }
    }

    // 3. Handle structural collapse / burn-through fractures
    if (snapshot.pendingFractures.length > 0) {
      for (const frac of snapshot.pendingFractures) {
        const parent = store.placedFuels.find((f) => f.id === frac.fuelId);
        const nodes = simRuntime.engine.getNodes(frac.fuelId);
        if (!parent || !nodes) continue;

        const body = bodyRegistry.getBody(frac.fuelId);
        let pos = parent.position;
        let rot = parent.rotation;
        if (body) {
          try {
            const t = body.translation();
            const r = body.rotation();
            pos = [t.x, t.y, t.z];
            tmpQuat.set(r.x, r.y, r.z, r.w);
            tmpEuler.setFromQuaternion(tmpQuat, 'XYZ');
            rot = [tmpEuler.x, tmpEuler.y, tmpEuler.z];
          } catch {
            // fallback to initial transform
          }
        }

        const children = splitFuelTransverse(parent, nodes, frac.nodeIndex, frac.cause, pos, rot);
        store.replaceFuelWithChildren(parent.id, children);
      }
    }

    // 4. Wind drift vector for steam/smoke puffs
    const windRad = (store.environment.wind.directionDeg * Math.PI) / 180;
    const windVx = Math.sin(windRad) * store.environment.wind.speedMs * 0.08;
    const windVz = Math.cos(windRad) * store.environment.wind.speedMs * 0.08;

    // 5. Update Flames & Embers InstancedMesh + Fire PointLight
    const flameMesh = flameInstRef.current;
    let flameCount = 0;
    let totalFireWatts = 0;
    let lightX = 0;
    let lightY = 0;
    let lightZ = 0;

    if (flameMesh) {
      for (const hs of snapshot.activeHeatSources) {
        if (hs.kind === 'match') continue;
        if (flameCount >= MAX_FLAMES) break;
        if (hs.powerWatts <= 1) continue;

        const isFlame = hs.kind === 'flame';
        const flicker = 0.85 + 0.28 * Math.sin(elapsed * 22 + flameCount * 1.9);
        const powerScale = Math.min(2.2, Math.pow(hs.powerWatts / 650, 0.36));
        const radius = (isFlame ? 0.022 : 0.014) * powerScale * (0.9 + 0.15 * flicker);
        const height = (isFlame ? 0.075 : 0.022) * powerScale * flicker;

        tmpDir.set(hs.plumeDirection[0], hs.plumeDirection[1], hs.plumeDirection[2]).normalize();
        tmpQuat.setFromUnitVectors(tmpUp, tmpDir);

        dummy.position.set(
          hs.worldPosition[0] + tmpDir.x * (height * 0.45),
          hs.worldPosition[1] + tmpDir.y * (height * 0.45),
          hs.worldPosition[2] + tmpDir.z * (height * 0.45),
        );
        dummy.quaternion.copy(tmpQuat);
        dummy.scale.set(radius, height, radius);
        dummy.updateMatrix();
        flameMesh.setMatrixAt(flameCount, dummy.matrix);

        tmpColor.set(isFlame ? '#ff9d2e' : '#ff4d14');
        flameMesh.setColorAt(flameCount, tmpColor);

        totalFireWatts += hs.powerWatts;
        lightX += hs.worldPosition[0] * hs.powerWatts;
        lightY += (hs.worldPosition[1] + 0.05) * hs.powerWatts;
        lightZ += hs.worldPosition[2] * hs.powerWatts;
        flameCount += 1;
      }

      // Hide unused flame instances
      for (let i = flameCount; i < MAX_FLAMES; i += 1) {
        dummy.position.set(0, -20, 0);
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        flameMesh.setMatrixAt(i, dummy.matrix);
      }
      flameMesh.instanceMatrix.needsUpdate = true;
      if (flameMesh.instanceColor) flameMesh.instanceColor.needsUpdate = true;
    }

    const fireLight = fireLightRef.current;
    if (fireLight) {
      if (totalFireWatts > 15) {
        fireLight.position.set(
          lightX / totalFireWatts,
          lightY / totalFireWatts,
          lightZ / totalFireWatts,
        );
        const flicker = 0.88 + 0.18 * Math.sin(elapsed * 19) * Math.cos(elapsed * 13);
        fireLight.intensity = Math.min(4.5, (totalFireWatts / 900) * 1.4) * flicker;
      } else {
        fireLight.intensity *= 0.85;
      }
    }

    // Update cozy procedural campfire audio (brown-noise roar + wood crackles)
    updateFireAudio(totalFireWatts, flameCount, dt);

    // 6. Spawn white steam & grey smother smoke puffs from live nodes
    for (const nodes of snapshot.nodesByFuelId.values()) {
      for (const n of nodes) {
        if (n.evaporationRateKgPerSec > 1.5e-7 && n.surfaceTempC >= 60 && Math.random() < 0.25) {
          spawnPuff(
            steamPool,
            steamCursor,
            n.worldPosition[0],
            n.worldPosition[1],
            n.worldPosition[2],
            windVx,
            0.18 + Math.random() * 0.06,
            windVz,
            0.016 + Math.min(0.02, n.evaporationRateKgPerSec * 1200),
            1.1,
          );
        }
        if (
          (n.state === 'smoldering' || (n.oxygenAccess < 0.32 && n.surfaceTempC > 180)) &&
          Math.random() < 0.22
        ) {
          spawnPuff(
            smokePool,
            smokeCursor,
            n.worldPosition[0],
            n.worldPosition[1],
            n.worldPosition[2],
            windVx * 0.7,
            0.11 + Math.random() * 0.04,
            windVz * 0.7,
            0.024,
            1.6,
          );
        }
      }
    }

    // Extra dense grey smoke bursts on oxygen_smother events
    for (const ev of snapshot.diegeticEvents) {
      if (ev.kind === 'oxygen_smother') {
        for (let k = 0; k < 3; k += 1) {
          spawnPuff(
            smokePool,
            smokeCursor,
            ev.worldPosition[0],
            ev.worldPosition[1],
            ev.worldPosition[2],
            windVx * 0.5,
            0.09 + Math.random() * 0.04,
            windVz * 0.5,
            0.032,
            1.9,
          );
        }
      }
    }

    // 7. Advance puff pools
    const updatePool = (pool: Puff[], inst: THREE.InstancedMesh | null) => {
      if (!inst) return;
      for (let i = 0; i < MAX_PUFFS; i += 1) {
        const p = pool[i];
        if (!p.alive) {
          dummy.position.set(0, -20, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          continue;
        }
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.alive = false;
          dummy.position.set(0, -20, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const life = p.age / p.maxAge;
        const s = p.baseScale * (0.7 + life * 1.9) * Math.sin(Math.min(1, (1 - life) * 2.2) * (Math.PI / 2));
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    };

    updatePool(steamPool, steamInstRef.current);
    updatePool(smokePool, smokeInstRef.current);
  });

  return (
    <group name="fire_vfx_system">
      {/* Dynamic fire glow light */}
      <pointLight
        ref={fireLightRef}
        position={[0, -0.05, 0]}
        color="#ff8c32"
        distance={2.6}
        decay={2}
        intensity={0}
      />

      {/* Pooled Flames & Embers */}
      <instancedMesh ref={flameInstRef} args={[undefined, undefined, MAX_FLAMES]} frustumCulled={false}>
        <coneGeometry args={[1, 1.4, 7]} />
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.86}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </instancedMesh>

      {/* Pooled White Boiling Steam */}
      <instancedMesh ref={steamInstRef} args={[undefined, undefined, MAX_PUFFS]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color="#eef5fb" transparent opacity={0.42} depthWrite={false} />
      </instancedMesh>

      {/* Pooled Grey Smother Smoke */}
      <instancedMesh ref={smokeInstRef} args={[undefined, undefined, MAX_PUFFS]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color="#5c6168" transparent opacity={0.5} depthWrite={false} />
      </instancedMesh>
    </group>
  );
};
