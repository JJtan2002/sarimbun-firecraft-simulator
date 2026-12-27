import React, { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, OrbitControls } from '@react-three/drei';
import { Physics } from '@react-three/rapier';
import { Perf } from 'r3f-perf';
import * as THREE from 'three';
import { GrabController } from '../interaction/GrabController';
import { MatchstickRig } from '../interaction/MatchstickRig';
import { useSimStore } from '../store/useSimStore';
import { StagingZone } from '../world/StagingZone';
import { TerrainPit } from '../world/TerrainPit';
import { FireVfxSystem } from './FireVfxSystem';

/**
 * Stage B — Interactive Firecraft Scene (Phase 1 MVP).
 * Locks Rapier WASM to a fixed 60 Hz step (`timeStep={1 / 60}`) decoupled from
 * the thermal combustion engine's multi-timescale clock.
 */
export const FirecraftScene: React.FC = () => {
  const showPerf = useSimStore((s) => s.showPerf);
  const graphicsQuality = useSimStore((s) => s.graphicsQuality);
  const shadowMapSize = graphicsQuality === 'ultra' ? 2048 : 1024;

  return (
    <Canvas
      shadows
      dpr={graphicsQuality === 'ultra' ? [1, 2] : [1, 1.5]}
      camera={{ position: [0.22, 0.86, 1.38], fov: 44, near: 0.015, far: 40 }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 0.95,
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <color attach="background" args={['#242e35']} />
      <fog attach="fog" args={['#242e35', 5.5, 17]} />

      <hemisphereLight args={['#9db4c4', '#4a3525', 0.65]} />
      <directionalLight
        position={[3.2, 5.2, 2.4]}
        intensity={1.5}
        color="#ffe2c4"
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={0.5}
        shadow-camera-far={16}
        shadow-camera-left={-2.5}
        shadow-camera-right={2.5}
        shadow-camera-top={2.5}
        shadow-camera-bottom={-2.5}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
      />

      <Suspense fallback={null}>
        <Environment preset="forest" environmentIntensity={0.55} />
        <Physics
          gravity={[0, -9.81, 0]}
          timeStep={1 / 60}
          numSolverIterations={10}
          numAdditionalFrictionIterations={4}
        >
          <TerrainPit />
          <StagingZone />
          <GrabController />
        </Physics>
      </Suspense>

      <MatchstickRig />
      <FireVfxSystem />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={0.18}
        maxDistance={3.0}
        maxPolarAngle={Math.PI / 2 - 0.03}
        target={[0, -0.05, 0]}
      />

      {import.meta.env.DEV && showPerf ? <Perf position="top-left" /> : null}
    </Canvas>
  );
};
