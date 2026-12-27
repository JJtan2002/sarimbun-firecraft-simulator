# Expert Research 02: Real-Time WebGL2 Fire, Smoke & Char VFX

- **Expert Role:** Real-Time WebGL2 Fire, Smoke & Char VFX Engineer
- **Target Modules:** `src/assets/burnMaterial.ts`, `src/scenes/FirecraftScene.tsx`, `src/world/TerrainPit.tsx`, future `src/vfx/`
- **Status:** Grounded — Ready to inform Phase 1 diegetic steam/scorch cues and Phase 3 macro fire-gazing visuals

---

## 1. Motion-Vector Flipbook Blending (Smooth Macro Flames & Smoke)
Standard SubUV flipbooks visibly pop or stutter when viewed at **macro 0.18–0.30 m zoom** or played slowly during fragile ignition and lazy smoke drift.
- **Technique:** Pair each KTX2 flame/smoke flipbook atlas with a baked **0.5-centered RG optical-flow motion vector atlas** (generated via EmberGen, TFlow, or optical flow tools; see [EmberGen Flipbook & Motion-Vector Guide](https://docs.mint.gg/guides/embergen-realtime-volumetric-fire-smoke-vdb-export-and-flipbook-sheets-guide), [Real Time VFX — TFlow](https://realtimevfx.com/t/tflow-motion-vector-generator/18214)).
- **Shader math:** For frame blend factor $t \in [0, 1]$, warp Frame $N$ forward by $-v_N \cdot t \cdot s$ and Frame $N+1$ backward by $+v_{N+1} \cdot (1 - t) \cdot s$, then cross-fade. Even **14–36 frames** stay silky-smooth at very slow playback speeds, keeping KTX2 VRAM footprints small ([Real Time VFX — Motion Vectors](https://realtimevfx.com/t/motion-vectors-for-animated-textures-how-do-you-generate-them/575?page=2)).
- **Seamless loop baking tip:** When baking optical flow for a 32-frame loop, pad the sequence to 34 frames by appending clones of frames 1 and 2 before computing motion vectors, then trim the extra frames so the loop seam doesn't jump.

---

## 2. Soft Particles & Overdraw Control in WebGL2
At 20 cm macro distance inside the recessed dug pit, flat flame/smoke billboards slicing through cylindrical sticks create harsh Z-buffer intersection seams—while too many overlapping transparent quads destroy fill-rate on integrated GPUs.
- **Zero-Extra-Pass Depth Texture (`THREE.DepthTexture`):** WebGL2 supports `DepthTexture` natively. Rather than running a separate `MeshDepthMaterial` pre-pass just for soft particles, attach a `DepthTexture` directly to the main beauty/post-processing `WebGLRenderTarget` (which AO/Bloom already uses) and compare linearized scene depth vs. particle fragment depth in the shader (`smoothstep(0.0, fadeRange, sceneDepth - fragDepth)`), with `depthWrite: false` ([Three.js Forum — Soft Particles Performance](https://discourse.threejs.org/t/soft-particles-rendering-performance/27610), [Points Depth Artifacts](https://discourse.threejs.org/t/points-transparent-textures-depth-artifacts-soft-particles/5927)).
- **Spatial Emitter Clustering:** Merge nearby flaming `ThermalNode`s (5–8 cm radius) into **12–24 pooled flame/smoke emitters** rather than 1 emitter per node, using **Y-axis cylindrical billboarding** for flames so low pit-rim orbiting doesn't tilt flames backward.
- **Vegetation Card Optimization:** On instanced double-sided alpha-cutout Sarimbun cow-grass and leaf cards, set **`forceSinglePass: true`** on the material ([Three.js Material Docs](https://threejs.org/docs/#api/materials/Material.overdraw)) so Three.js does not double draw calls with a two-pass back/front transparency sort.

---

## 3. UV-Agnostic PBR Char/Ember Shader & Selective HDR Bloom
- **Single Compiled Program + Shared Atlas:** When extending `MeshStandardMaterial` via `onBeforeCompile`, define a deterministic **`customProgramCacheKey()`** ([Three.js Material Docs](https://threejs.org/docs/#api/materials/Material.overdraw)) and precompile during Lobby preload ([Three.js Guides](https://threejsresources.com/guides)) to eliminate first-frame shader hitching.
- **Shared `16 × 128` `DataTexture` + Object-Space Local Y:** Compute `axisT` in the vertex shader from normalized object-space local Y (`uLocalMinY..uLocalMaxY`) instead of mesh UVs so any normalized photogrammetry `.glb` works regardless of UV layout.
- **Blackbody Emissive + ACES Filmic Selective Bloom:** Drive ember crevices and flame cores with **HDR emissive values (> 1.0)** while keeping overcast daylight terrain below `1.0`. Combined with `THREE.ACESFilmicToneMapping` and thresholded Bloom (`luminanceThreshold >= 1.0`), glowing coals naturally desaturate toward incandescent yellow-white at their hottest core while leaving damp laterite soil and cow-grass crisp and un-bloomed ([Three.js Emissive Bloom](https://threejs.org/examples/webgpu_postprocessing_bloom_emissive.html)).
- **Future-Proofing Note (TSL / WebGPU):** Three.js's `WebGPURenderer` + `RenderPipeline` + TSL (with WebGL2 fallback) is the long-term successor to legacy `EffectComposer` ([Three.js Post-Processing Guide 2026](https://threejsroadmap.com/blog/the-complete-guide-to-threejs-post-processing-in-2026)). Keeping our thermal atlas uniform contract isolated in `src/assets/burnMaterial.ts` makes a later GLSL $\to$ TSL port clean without touching `src/engine/`.

---

## 4. Direct Scaffolding Mapping for Implementation

| VFX Finding | Target File & Implementation Hook | Performance / Quality Target |
| :--- | :--- | :--- |
| Optical-flow motion-vector flipbooks | Future `src/vfx/FlameSmokePool.tsx` — decode RG motion vectors from KTX2 flipbook atlas | Smooth slow-mo ignition & smoke drift with only 16–36 frames |
| Shared `DepthTexture` soft particles + `12–24` clustered emitters | `FirecraftScene.tsx` post-processing target + `FlameSmokePool.tsx` (`depthWrite: false`, cylindrical Y-billboard) | Zero hard Z-seams at `0.18 m` macro zoom; `60 FPS` on `Balanced` tier |
| `forceSinglePass: true` on grass/leaf cards | Future `src/world/CampsiteBackdrop.tsx` (`InstancedMesh` cow-grass & leaf litter) | Halves vegetation draw calls vs. default double-sided transparency |
| `customProgramCacheKey()` + shared `16×128` atlas + local-Y `axisT` | `src/assets/burnMaterial.ts` | 1 shader compile, 1 `DataTexture` upload (~10–15 Hz), UV-agnostic `.glb` support |
| HDR emissive (`> 1.0`) + thresholded Bloom + ACES | `src/assets/burnMaterial.ts` + post-processing pass | Incandescent coal glow without washing out overcast tropical daylight |
