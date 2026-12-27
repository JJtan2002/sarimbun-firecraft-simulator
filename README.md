# Sarimbun Firecraft Simulator

A desktop-first, browser-playable 3D cozy fire-making simulator inspired by backwoodsman cooking at **Sarimbun Scout Camp** (Singapore, 1.43°N).

> **Status:** Working Prototype (`Phase 1` complete + focused cozy pivot & GPU burn-front shader). Runs at a locked **60 FPS** in desktop browsers with zero backend dependencies.

---

## What It Does

Instead of instant arcade flames, the simulator models real small-scale wood combustion inside a **recessed square/rectangular dug dirt pit** (Singapore Scouting convention — not a raised stone ring):

- **Two-Layer Combustion Physics (`src/engine/combustion.ts`):** Pure TypeScript, headless engine (runs in Node without DOM/WebGL) with semi-implicit fixed sub-stepping (`<= 0.05 s`, stable up to `60×` time-lapse):
  - **Three thermal regimes:** `<200°C` drying & inert off-gassing, `200–280°C` endothermic surface scorching (zero flame), and `280–450°C` rapid pyrolysis.
  - **`100°C` boiling wall:** Wet leaves and damp wood pin at `100°C` (`L_v = 2.26 MJ/kg`) and emit white steam until water evaporates.
  - **Char-layer insulation (Pirk et al. 2017):** Growing char insulates virgin core wood so fires burn down realistically instead of flashing out.
  - **Occlusion-aware directional plumes:** Heat rises along `+Y` in calm air, tilts with wind/fanning, and is physically blocked/absorbed by intervening sticks and wet leaves.
  - **Dual-edged airflow:** Gentle blowing revives smoldering embers; packing leaves flat smothers (`oxygen_smother`); hard gusts snuff fragile flames (`airflow_blowout`).
  - **Structural breakdown:** Thin twigs creak and fracture (`weight_overload` / `burn_through`) under EMA-filtered load as char degrades strength.
- **Point-Ignition & Organic GPU Burn Fronts (`src/assets/burnMaterial.ts`):**
  - Shared `16 × 128` RGBA `DataTexture` thermal atlas (`8 KB`, batched `~15 Hz` upload) driving one shared `MeshStandardMaterial` `onBeforeCompile` shader.
  - **Sticks & logs:** Localized underside scorching, grain-perturbed alligator-char ember cracks strictly on hot nodes, pale ash, and radial waist pinching before snapping.
  - **Leaves:** Cupped pointed tropical leaf blades that seed a 2D `(u, v)` contact point and burn outward with a dark scorch halo, glowing jagged ember rim, and alpha-clipped burn hole.
- **Stable Firelighting Presets (`src/engine/simRuntime.ts`):**
  - **Teepee:** Self-supporting 6-stick chiral pinwheel cone over hearth rails and elevated tinder nest (faceted `RoundCuboidCollider`s in Rapier WASM).
  - **Log Cabin:** Criss-cross stack of heavy base logs, medium sticks, collar twigs, and roof kindling.
  - **Empty Pit:** Start from scratch and add any fuel piece with one click.
- **Cozy Procedural Audio (`src/audio/fireAudio.ts`, `src/audio/snapAudio.ts`):**
  - Synthesized Web Audio flame roar (filtered brown noise scaled by wattage) and organic wood crackles, plus Snap Test, match strike, steam hiss, wood creak, and blowout Foley. Zero external audio assets.
- **Diegetic Feedback + Optional Debrief:**
  - Zero arcade meters over the pit. An optional off-by-default **Why did it die?** debrief lens translates failure cues (`boiling_steam`, `surface_scorch_only`, `oxygen_smother`, `airflow_blowout`, `twig_creak_warning`, `fracture_snap`) into plain Scout English.
  - Dev-only **Perf** (`r3f-perf`) and **Thermal Inspector** (`import.meta.env.DEV`).

---

## Single-Hand Mouse Controls

| Mode | Action |
| :--- | :--- |
| **Arrange** | **Left-click** a stick to pick up, **Left-click** again to place. Sticks **auto-lean `48°` inward** inside the pit. **Right-click tap** cycles posture (`Auto-Lean` → `Flat` → `Lean` → `Roast`). **Scroll** rotates yaw (or adjusts hover height in `Roast`). **Right-drag** orbits anytime. Use **`+ Fuel`** buttons to add pieces or **`✕ Remove Piece`** while holding one. |
| **Match** | **Short left-drag** strikes a match that hugs `1.4 cm` above the pit floor (automatically tucking under the tinder nest). **Scroll** tilts the match (tip-down burns hotter/faster). **Right-click tap** snuffs it. |
| **Blow / Fan** | **Hold left mouse** to blow into the pit. **Right-click tap** (or buttons) toggles **Gentle** vs. **Hard Gust**. **Scroll** fine-tunes speed. |
| **Snap Test** | Click any fuel piece to hear dry crisp snap vs. damp dull bend. |

Top bar controls include **Weather** (set in Lobby: `Humid Dusk`, `Post-Rain`, `Dry Spell`), **Time Scale** (`1× / 5× / 20× / 60×`), **Preset Switcher** (`Teepee / Log Cabin / Empty`), **Audio: ON/OFF**, and **Why did it die?**.

---

## Verified Performance Snapshot
Measured in-browser via `Perf: ON` (`r3f-perf`):
- **Roaring Teepee (`15,608 W`, 64 active nodes):** `59–60 FPS`, `CPU ~2.1 ms`, `GPU ~2.3 ms`, `43 draw calls`, `9,790 triangles`.
- **Single burning leaf (radial alpha-clip front):** `61 FPS`, `CPU ~0.53 ms`, `GPU ~2.3 ms`.
- **Log Cabin settled:** `60 FPS`, `CPU ~1.2 ms`, `GPU ~0.49 ms`.

---

## Quick Start

```bash
npm install
npm run sync:decoders   # Copies version-matched Draco & Basis (KTX2) WASM decoders
npm test                # Runs 17 headless Vitest tests in Node (zero DOM/WebGL)
npm run dev             # Starts local Vite dev server
npm run build           # Strict TypeScript check + production bundle
```

---

## Project Structure

```text
src/
  engine/          Pure TypeScript headless simulation (zero React/Three imports)
    combustion.ts    Two-layer thermal model, axial conduction, plumes, leaf fronts
    groundGrid.ts    Dug-pit height, soil moisture, ash/ember deposit & cooling
    simRuntime.ts    Preset generators (Teepee, Log Cabin), physics mass floor
    bodyRegistry.ts  Non-reactive Rapier/Three.js lookup registry
    __tests__/       Vitest contracts + fire-triangle & ignition test suite
  assets/
    burnMaterial.ts  Shared 16x128 GPU thermal atlas & onBeforeCompile burn shader
    fuelCatalog.ts   Tropical Sarimbun fuel specifications & variance
  audio/
    fireAudio.ts     Procedural campfire roar & crackle synthesizer
    snapAudio.ts     Snap Test, match strike, steam hiss, blowout, wood creak
  world/
    sarimbunSiteManifest.ts  Dug rectangular pit dimensions & palette
    TerrainPit.tsx   Recessed pit colliders & spoil rim
    FuelBody.tsx     RoundCuboidCollider wood + cupped tropical leaf blades
    StagingZone.tsx  Matchbox rest & live FuelBody container
  interaction/
    GrabController.tsx   Single-hand click-to-grab, auto-lean, posture cycling
    MatchstickRig.tsx    Drag-to-strike match & airflow stream cone
  scenes/
    FirecraftScene.tsx   R3F Canvas, lighting, Rapier 60 Hz world
    FireVfxSystem.tsx    Instanced flames/steam/smoke, atlas upload, audio sync
  components/ui/
    HudOverlay.tsx       Diegetic-first HUD, presets, +Fuel, Debrief Lens
    ThermalInspector.tsx Dev-only live telemetry panel (import.meta.env.DEV)
    PerfToggle.tsx       Dev-only r3f-perf toggle
docs/research/     Grounded combustion, WebGL VFX, physics & pedagogy notes
```

For deeper design rationale and original architectural invariants, see [ARCHITECTURE.md](./ARCHITECTURE.md) and `docs/research/`.

---

## Privacy & Licensing
- **100% client-side static app** — zero accounts, analytics, cookies, or PII.
- **Private reference photos** in `reference/sarimbun/` and heavy raw scans in `raw_models/` are `.gitignore`d and never committed or bundled.
