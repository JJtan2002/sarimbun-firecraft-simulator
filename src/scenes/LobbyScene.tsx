import React, { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

/**
 * Stage A — Sarimbun Lobby Scene (scaffold shell).
 * Hosts the establishing dusk clearing view while AssetPreloader streams
 * photogrammetry .glb wood packs, KTX2 PBR textures, HDRI, and audio stems
 * before entering the interactive Firecraft Stage.
 */
export const LobbyScene: React.FC = () => {
  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ position: [2.8, 1.8, 3.2], fov: 40, near: 0.05, far: 60 }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 0.95,
      }}
    >
      <color attach="background" args={['#1d262c']} />
      <fog attach="fog" args={['#1d262c', 6, 20]} />
      <hemisphereLight args={['#9db4c4', '#4a3525', 0.7]} />
      <directionalLight position={[4, 6, 3]} intensity={1.4} color="#ffd9b3" />

      <Suspense fallback={null}>
        <Environment preset="forest" environmentIntensity={0.5} />
      </Suspense>

      {/* Placeholder clearing horizon until Sarimbun photo-mapped backdrop loads */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[18, 18]} />
        <meshStandardMaterial color="#4f3526" roughness={0.95} />
      </mesh>

      <OrbitControls
        makeDefault
        enablePan={false}
        enableZoom={false}
        autoRotate
        autoRotateSpeed={0.35}
        maxPolarAngle={Math.PI / 2 - 0.12}
        minPolarAngle={Math.PI / 4}
      />
    </Canvas>
  );
};
