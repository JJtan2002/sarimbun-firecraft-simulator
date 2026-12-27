# Sarimbun Firecraft Simulator — System Architecture

> **Delivery Scope Legend:** **`[MVP]`** Phase 1 Playable Fire Triangle Greybox · **`[Phase 2]`** Wood Prep, Sandbox & Troop Pilot · **`[Phase 3]`** Sarimbun Photogrammetry & Audio Polish
>
> **Grounded Research Specs:** [01 Combustion Physics](./docs/research/01-combustion-physics.md) · [02 WebGL2 Fire VFX](./docs/research/02-webgl-fire-vfx.md) · [03 Physics & Interaction](./docs/research/03-physics-interaction.md) · [04 Scouting Pedagogy & Diegetic UX](./docs/research/04-scouting-pedagogy-ux.md)

## 1. Vision & Design Pillars
**Sarimbun Firecraft Simulator** is a desktop-first, browser-playable 3D tropical fire-starting simulator and homage to the backwoodsman cooking area at **Sarimbun Scout Camp** (70 Jalan Bahtera, Singapore).

- **Two-Stage Decoupled Flow:**
  1. **Sarimbun Lobby (`src/scenes/LobbyScene.tsx`) `[Phase 3]` (shell in `[MVP]`):** Atmospheric establishing view of the photo-mapped Sarimbun clearing while heavy photogrammetry `.glb` wood packs, 2K KTX2 PBR textures, HDRI, shader precompiles, and audio stems stream asynchronously via `AssetPreloader`.
  2. **Interactive Firecraft Stage (`src/scenes/FirecraftScene.tsx`) `[MVP]`:** Physical ground staging pile, chopping/splitting block, and accessible matchbox beside the dug pit. Continuous live manipulation—arranging, processing, poking, fanning, and feeding firewood as it catches slowly and burns over **1–2 simulated hours** down into glowing cooking coals.
- **No Premature Bundle Cap — Progressive Streaming + Quality Tiers:** Initial JS/WASM shell stays lean while KTX2/Draco photogrammetry assets stream during the Lobby. `Ultra` and `Balanced` presets scale shadow maps, ambient occlusion, bloom, and foliage instancing across RTX desktops and integrated laptops.
- **Assemble, Don't Generate:** Zero procedural bark or foliage geometry. All visuals are assembled from real CC0/photogrammetry `.glb` scans (Draco + KTX2) color-matched to local Sarimbun photos in `reference/sarimbun/` (strictly `.gitignore`d for PDPA/safeguarding).
- **100% Headless Simulation Core (`src/engine/`):** Every thermodynamic, airflow, fracture, and ember-bed invariant is pure TypeScript, runnable and unit-testable in Node via Vitest (`npm test`) without React or WebGL.

---

## 2. The Firecraft Model & Failure Modes

### A. Proper Fire Triangle & Calibrated Thermal Regimes `[MVP]`
Combustion is driven by **finite heat energy (Watts/Joules)** and a **two-layer energy budget** (`surfaceTempC` vs. `coreTempC`), grounded in cone-calorimeter wood-ignition studies and SIGGRAPH wood-combustion research ([01-combustion-physics.md](./docs/research/01-combustion-physics.md)):

- **Three Calibrated Thermal Regimes:**
  1. **`< 200°C` (Drying & Inert Off-Gassing):** Slow mass loss, mostly water vapor; non-flammable.
  2. **`200°C–280°C` (Endothermic Scorching Transition):** Surface visibly darkens/chars (`scorchFraction`), releasing non-flammable gases—**still cannot sustain flame**. Explains why dry leaves flash hot (~550°C, 15–25 s, low total Joules) and blacken a thick log's bark without igniting it.
  3. **`280°C–500°C` (Rapid Flaming Pyrolysis):** Flammable pyrolysis gases sustain piloted flame once mixed with oxygen (`~450°C+` for unpiloted ignition).
- **Low-Flux Localized Glowing (`< 20 kW/m²`):** Under weak heat sources (matchstick or tiny tinder nest), nodes transition `drying -> scorched -> smoldering (localized glowing char oxidation) -> flaming`, producing a realistic slow, tense tropical start.
- **100°C Boiling Wall & Moisture Conductivity Boost:** Incoming Joules on wet fuel pin `surfaceTempC` at `100°C` while paying latent heat ($L_v \approx 2260\text{ kJ/kg}$), emitting white steam (`evaporationRateKgPerSec`). Wet wood also conducts heat **1.75×–2.1× faster** into its cold core, amplifying thermal-sink resistance against weak matches.
- **Char-Layer Insulation (Pirk et al.):** Inward char thickness $H_c$ (`charThicknessM`) attenuates core heating and mass-loss rate via $c = c_{\min} + (1 - c_{\min})e^{-c_r H_c}$ (`charInsulationFactor`), producing the natural burn-rate plateau needed for a 1–2 hour burn.
- **Dual-Edged Airflow (Oxygen Feed vs. Blowout vs. Smothering):**
  - *Too little (`oxygenAccess` low):* Tight flat leaves, compressed/crushed tinder nests, or deep ash crusts choke flames into thick grey-white smoke.
  - *Optimal:* Wind or gentle blowing/fanning intensifies combustion and revives smoldering tinder/coals.
  - *Too much:* Gusts or hard blowing exceed `blowoutAirflowMs` on matches and unstable young flames, extinguishing them via convective cooling.

### B. Directional Upward Heat & Wind-Tilted Spread `[MVP]`
- **Vertical-First Plume:** Convective heat and flames rise straight **upward** (`+Y`) in calm air. Lighting *above* or *beside* tinder wastes heat into the sky; Scouts must light **underneath on the windward edge**.
- **Wind-Driven Horizontal Spread:** Flames spread sideways only when tilted by wind or active fanning—simultaneously tilting the convective cone horizontally and intensifying heat output via oxygen enrichment.
- **Mutual Radiation:** Closely spaced logs radiate infrared heat *back onto each other* (sustaining a 1–2 hour burn), whereas a lone burning log on damp laterite soil loses heat and self-extinguishes.

### C. Structural Weakness, Weight Overload & Collapse `[MVP / Phase 2]`
- **Thin Twig Fragility:** `FuelSpec.maxLoadNewtons` degrades sharply with `charFraction` (`hanging_twig` fails at `6.5 N` or `~32%` char; `thick_branch` holds to `95 N` / `~82%` char).
- **Three Fracture Triggers (`FractureCause`):** `'snap'` (dry hand-snap), `'weight_overload'` (heavy wood on thin/weakened twigs via sustained EMA load), and `'burn_through'` (mid-log collapse / star-fire split). Detached pieces retain live thermal state and continue burning.
- **Collapse Smothering:** Fractures immediately recompute local packing density and `oxygenAccess` so heavy collapses onto a fragile young fire smother it, whereas collapses onto mature coals settle into stronger embers.

### D. Accessible Matchbox & Active Breath / Fanning `[MVP]`
- **Swipe-to-Strike Matchbox (`MatchstickState`):** Finite matches per box (~18), `boxMoisture` (wet soil causes striker misfires), and `tiltDeg` physics (tip-down burns hotter/faster; tip-up burns slower). Accessible **fresh dry matchbox refill** prevents frustrating dead-ends.
- **Breath / Fanning (`AirflowToolState`):** Gentle steady airflow boosts `oxygenAccess`; hard blasts exceed `blowoutAirflowMs` on fragile flames.

### E. Fuel Processing Pipeline (Zero Runtime CSG) `[Phase 2]`
- **Crumble Leaves:** Gated on `moisturePct < 22%` (wet leaves fold limply). Spikes $A/V$ and porosity (`leaf_flat.glb` $\to$ `leaf_crumbled.glb`).
- **Snap Twigs:** Transverse split on dry twigs (`moisturePct < 25%`) into 2 shorter `FuelItem`s.
- **Chop / Split Wood:** Longitudinal split (`whole` $\to$ `half` $\to$ `quarter`) halving thermal mass, stopping rolling via flat hulls, and exposing drier `coreMoisturePct` beneath wet `barkMoisturePct`.
- **Shave / Feather-Stick:** Attaches high-$A/V$ dry heartwood curls (`shavingCurlCount`) so a match can ignite damp-barked wood.
- **Burn-Through Middle:** Automatic transverse fracture through a depleted interior `ThermalNode`.

### F. 1–2 Hour Burn Arc, Persistent `EmberBed` & Pedagogy `[Phase 2]`
- **Decoupled Clocks:** Rapier stays locked at fixed `60 Hz` (`numSolverIterations={10}`, `numAdditionalFrictionIterations={4}`), while `CombustionEngine` sub-steps at `realDtSec * timeScale` (`1×` default during ignition; `5× / 20× / 60×` fast-forward to coals).
- **EmberBed & Ash Choking (`src/engine/groundGrid.ts`):** Burned wood transfers carbon into a 2D `EmberCell` grid holding cooking heat for 60+ minutes; `ashCrustFraction` throttles oxygen/radiation until poked/raked.
- **Productive Failure & Debrief Lens ([04-scouting-pedagogy-ux.md](./docs/research/04-scouting-pedagogy-ux.md)):** Live pit stays 100% meter-free (`DiegeticEvent` sensory cues), paired with an **optional off-by-default "Why Did It Die?" Debrief Lens** (`showDebriefLens`) to prevent the Minimal HUD Paradox and support NIE Productive Failure consolidation across the 3-scenario Troop Pilot (*Dry Start* $\to$ *Post-Rain Sarimbun* $\to$ *Backwoodsman Coals*).

---

## 3. Photo-Driven Sarimbun Site Mapping (`src/world/`) `[MVP Pit -> Phase 3 Photogrammetry]`
- Private campsite reference photos live locally in `reference/sarimbun/` (`.gitignore`d).
- **Singapore Scouting Pit Convention (`dug_rectangular_pit`):** Recessed square/rectangular hole dug directly into patchy tropical cow-grass (~`0.65 m × 0.55 m`, ~`0.16 m` deep)—**not** a raised firepit or stone ring—rimmed by crumbly excavated terracotta-red laterite spoil clods (`#844627`) for post-camp turf restoration.
- `src/world/sarimbunSiteManifest.ts` captures the 1:1 metric clearing (`1 unit = 1 m`, anchored to true North): dug pit geometry, photo-sampled palette, forest-edge leaf litter, wind corridor, staging pile, chopping block, matchbox rest, and Lobby treeline framing.

---

## 4. Module Map
```text
docs/research/                  # Grounded expert research scaffolding (Rounds 01–04)
├── 01-combustion-physics.md
├── 02-webgl-fire-vfx.md
├── 03-physics-interaction.md
└── 04-scouting-pedagogy-ux.md
scripts/
├── sync-decoders.mjs           # Copies version-matched Draco & Basis WASM decoders
└── compress-models.mjs         # gltf-transform optimize (Draco + KTX2)
src/
├── scenes/
│   ├── LobbyScene.tsx          # Establishing Sarimbun clearing + background preloader
│   └── FirecraftScene.tsx      # Fixed 60 Hz Rapier (10 solver / 4 friction iters) + macro camera
├── engine/                     # 100% headless, Vitest-verified simulation core
│   ├── __tests__/contracts.test.ts
│   ├── types.ts                # Fire triangle, char insulation, load limits, DiegeticEvent
│   ├── bodyRegistry.ts         # Non-reactive RapierRigidBody & placeable-surface registries
│   ├── groundGrid.ts           # 2D laterite soil moisture, ash depth & persistent EmberBed
│   ├── environment.ts          # Sarimbun 1.43°N solar baseline & weather presets
│   ├── fuelProcessing.ts       # Transverse/longitudinal fractures, crumble & feather-sticking
│   └── combustion.ts           # Sub-stepped energy-budget combustion & directional plume engine
├── world/
│   ├── sarimbunSiteManifest.ts # Metric photo-mapped Sarimbun dug-pit clearing blueprint
│   ├── TerrainPit.tsx          # Recessed rectangular dug pit & laterite spoil mounds
│   └── StagingZone.tsx         # Physical fuel pile, chopping block & dry matchbox rest
├── assets/
│   ├── fuelCatalog.ts          # Tropical fuel specs, natural variance & structural load limits
│   ├── loaders.ts              # Singleton GLTFLoader with BOTH DRACOLoader & KTX2Loader
│   ├── assetManifest.ts        # Normalized .glb transforms & compound collider descriptors
│   ├── preloader.ts            # Async Lobby-to-Firecraft asset streaming
│   └── burnMaterial.ts         # Shared 16×128 thermal atlas & UV-agnostic PBR shader hook
├── interaction/
│   ├── GrabController.tsx      # Critically damped PD/velocity grab, temp CCD & two-point lean
│   └── MatchstickRig.tsx       # Swipe-to-strike, tilt physics, wind shielding & fresh-box refill
├── audio/
│   ├── soundscape.ts           # Sarimbun dusk cicadas & coastal canopy breeze
│   ├── collisionAudio.ts       # Rapier contact-force wood clacks
│   └── snapAudio.ts            # Procedural crisp snap vs. damp bend Foley
├── components/ui/              # Minimal Scout HUD, time-scale, quality tiers & dev PerfToggle
└── store/useSimStore.ts        # Transient UI, weather, matchbox, airflow & debrief lens state
```

---

## 5. Architectural Guardrails & Pre-Mortem Mitigations
1. **Physics-vs-Thermal Mass Decoupling & Stacking Stability ([03-physics-interaction.md](./docs/research/03-physics-interaction.md)):** Never feed a `28:1` mass ratio (`0.03 kg` leaves under `0.85 kg` logs) into Rapier—clamp dynamic collider physics mass ratios to `<= 6:1` (e.g., `>= 0.15 kg` physics floor for tinder mounds) while keeping true `0.03–0.05 kg` thermodynamic mass inside `CombustionEngine`. Configure Rapier at fixed `1/60` (or `1/120` fallback) with `numSolverIterations={10}` and `numAdditionalFrictionIterations={4}`.
2. **Intent-Split Grab & Two-Point Lean:** Never teleport active RigidBodies through obstacles. Use **lifted, collision-aware placement** (with ghost overlap validation + Two-Point Lean + contact shadows) when placing sticks from the staging pile, and **critically damped PD/velocity dragging** (`linearDamping`/`angularDamping` `6.0`, mass-safe velocity clamp, temporary CCD, `> 0.35 m` snag auto-release) when poking, shifting, or roasting sticks over/inside the active fire.
3. **Sustained Load EMA, Fracture Kerf Gap & Mount-Safe Sync:** Filter contact forces through a ~0.35 s EMA (`sustainedLoadNewtons`) before triggering `weight_overload`, carve a 4–8 mm physical kerf gap between child colliders during `splitTransverse`, and ensure `CombustionEngine.step()` falls back cleanly to initial `FuelItem` transforms during the 1–2 frame React/Rapier mount window after a fracture.
4. **Occlusion-Aware Plumes, Motion-Vector Flipbooks & Soft Particles ([02-webgl-fire-vfx.md](./docs/research/02-webgl-fire-vfx.md)):** Check ray/segment occlusion along convective heat plumes so solid logs and flat wet leaves physically block, absorb, and deflect upward heat instead of ghosting through wood. Cluster flaming nodes (5–8 cm) into **12–24 pooled emitters** using **0.5-centered RG optical-flow motion-vector flipbooks (16–36 frames)**, Y-axis cylindrical billboarding, and `THREE.DepthTexture` on the main post-processing target (zero extra depth pass). Set `forceSinglePass: true` on double-sided instanced cow-grass/leaf cards.
5. **Shared `16 × 128` Thermal Atlas, `customProgramCacheKey()` & HDR Emissive Bloom:** Use one shared GPU `DataTexture` atlas (~10–15 Hz upload), deterministic `customProgramCacheKey()`, Lobby shader precompile, object-space local-Y `axisT` sampling (UV-agnostic), `uIsLeafAlphaClip` for burning single leaves, and HDR emissive (`> 1.0`) with ACES Filmic + thresholded selective Bloom.
6. **Semi-Implicit Sub-Stepping & Collapse Auto-Throttle:** Sub-step `CombustionEngine` at `<= 0.05 s` using semi-implicit relaxation for `60×` stability, auto-throttling `timeScale` to `1×–2×` briefly during structural collapses, grabs, or match strikes.
7. **Version-Matched Decoders, Seamless Sloped Pit & Dev-Only Calibration Tools:** Keep Draco/Basis decoders synced via `npm run sync:decoders`; upgrade `TerrainPit.tsx` to a single seamless static `TrimeshCollider` with ~65° sloped laterite walls; preserve the macro camera envelope (`near: 0.015`, `minDistance: 0.18 m`, `maxDistance: 2.4 m`), live-held sandbox combustion, and `fresh_green_leaves` steam billowing. Keep the player HUD 100% diegetic, while allowing simple per-node thermal color/emissive tinting on Phase 1 proxies and a **dev-only Thermal Inspector** (`import.meta.env.DEV`) for tuning `°C`, `W`, `O2`, and `waterMassKg`.
