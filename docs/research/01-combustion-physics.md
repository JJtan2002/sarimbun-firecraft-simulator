# Expert Research 01: Combustion Physics & Real-Time Burning Solids

- **Expert Role:** Combustion Physics & Real-Time Burning Solids Researcher
- **Target Modules:** `src/engine/combustion.ts`, `src/engine/types.ts`, `src/engine/groundGrid.ts`, `src/assets/fuelCatalog.ts`
- **Status:** Grounded — Ready to inform Phase 1 `CombustionEngine` implementation & Vitest unit tests

---

## 1. Experimental Fire-Science Findings (Small-Scale Wood Ignition)

### A. Three Distinct Thermal Regimes (Not a Single "Ignition Temp")
Cone-calorimeter wood degradation studies (samples at 5%–44% moisture under 20–70 kW/m² uniform heat flux) establish three distinct stages ([IAFSS — Thermal Degradation and Ignition of Wood by Thermal Radiation](https://publications.iafss.org/publications/aofst/7/90/view/aofst_7-90.pdf)):
1. **Ambient to ~200°C (Drying & Inert Off-Gassing):** Weight loss is slow; evolved gases are mostly water vapor and non-flammable volatiles.
2. **200°C–280°C (Endothermic Scorching Transition):** Hemicellulose/lignin transition; releases $\text{CO}_2$, water vapor, and acetic acid. Surface visibly darkens/chars, **still cannot sustain a flame**.
3. **280°C–500°C (Rapid Flaming Pyrolysis):** Rapid generation of flammable pyrolysis gases. Piloted ignition occurs once fuel gas and oxygen mix within flammability limits; unpiloted spontaneous ignition requires ~450°C+.

### B. Low-Flux Localized Glowing Precedes Flaming
Integral-model cone-calorimeter experiments on piloted wood ignition ([Predicting the Piloted Ignition of Wood in the Cone Calorimeter](https://www.researchgate.net/publication/222668178_Predicting_the_piloted_ignition_of_wood_in_the_cone_calorimeter_using_an_integral_model_-_Effect_of_species_grain_orientation_and_heat_flux)) show:
- Critical radiant heat flux for piloted ignition is typically **~10–20 kW/m²** depending on species, grain orientation, and moisture.
- **Below ~20 kW/m²**, ignition shifts mechanism: **localized glowing char oxidation** appears on the surface *before* flaming ignition, and early flames stay confined to that glowing pocket before gradually spreading across the exposed wood.
- **Moisture boosts thermal conductivity:** At 100% moisture content, wood thermal conductivity is roughly **1.75×–2.1× higher** than at 10% moisture (measured in European oak and spruce), meaning wet wood pulls surface heat into its cold core much faster *on top of* paying the latent heat of vaporization ($L_v \approx 2260\text{ kJ/kg}$) at 100°C.

### C. Char-Layer Insulation & the 1–2 Hour Burn Plateau
Wood combustion exhibits a pronounced **mass-loss-rate plateau** because the growing outer **char layer insulates the virgin wood underneath**, slowing heat penetration into the core until char shrinkage and cracking open paths for radiant heat ([IAFSS](https://publications.iafss.org/publications/aofst/7/90/view/aofst_7-90.pdf)). Without char insulation, simulated logs burn up far too quickly instead of sustaining a 1–2 hour burn down into coals.

---

## 2. Real-Time Burning Solids in Computer Graphics

| Reference | Core Mechanism | What We Adopt | What We Avoid |
| :--- | :--- | :--- | :--- |
| **[Pirk et al., SIGGRAPH 2017 — Interactive Wood Combustion for Botanical Tree Models](https://storage.googleapis.com/pirk.io/papers/Pirk.etal-2017-WoodCombustion.pdf)** | Inward-propagating pyrolysis front shrinking virgin wood mass $M(t)$ into char thickness $H_c$ with char contraction factor $\kappa \in [0.5, 1.0]$; exponential char insulation $c = c_{\min} + (1 - c_{\min})e^{-c_r H_c}$; combustion-weakened branch breaking where detached pieces continue burning. | Inward char thickness $H_c$ and exponential char-insulation curve $c(H_c)$ inside `ThermalNode`; detached fractured halves retaining live heat/burning state. | Coupling to a **3D volumetric grid fluid solver** (fast in C++/CUDA workstations, but tanks WebGL browsers—as seen in `aproperfire.com` dropping to `10 FPS` at `35%` resolution on a `36×48×24` voxel grid). |
| **[FlameForge (2024) — Combustion of Generalized Wooden Structures](https://www.researchgate.net/publication/387351108_FlameForge_Combustion_of_Generalized_Wooden_Structures)** | Quantitatively validates volumetric char-layer insulation against real sub-surface wood combustion measurements. | Reinforces modeling explicit surface-to-core thermal resistance through the growing char layer. | Heavy adaptive volumetric sub-surface grids in WebGL. |
| **[Hädrich et al., SCA 2020 — Interactive Wood Fracture](https://computationalsciences.org/publications/haedrich-2020-wood-fracture/haedrich-2020-wood-fracture.pdf)** | Anisotropic wood fibers via Cosserat rods + Position-Based Dynamics in C++/Houdini. | Respects wood anisotropy conceptually (splitting lengthwise along grain exposes dry heartwood; transverse breaks occur across fibers). | Runtime Cosserat rod / PBD fiber meshes (too heavy for browser WASM; use segmented Rapier rigid-body fracture + pre-authored `.glb` split variants). |

---

## 3. Direct Scaffolding Mapping for `src/engine/` Implementation

| Paper Finding | Exact Engine Hook / Formula | Unit Test Assertion (`Vitest`) |
| :--- | :--- | :--- |
| 3 thermal regimes (`<200°C`, `200–280°C`, `280–450°C`) | In `combustion.ts`: advance `scorchFraction` starting at `200°C` (endothermic, non-flaming); begin flammable `pyrolysisRate` only above `280°C` (piloted) or `450°C` (spontaneous). | Burning `dry_leaves` beside `thick_branch` raises `surfaceTempC` into `210–275°C` (`scorchFraction > 0`), while `pyrolysisRate` stays `0` and the log never catches. |
| Low-flux localized glowing (`<20 kW/m²`) | Require nodes under weak heat flux (`match` or tiny tinder) to step `drying -> scorched -> smoldering (localized glow) -> flaming`, preventing instant Hollywood ignition. | Matchstick held under dry crumbled lalang enters `smoldering` before transitioning to `flaming`. |
| Moisture conductivity boost (`1.75×–2.1×`) + 100°C boiling wall | Scale surface-to-core conductance $k_{\text{eff}} = k_{\text{dry}} \cdot (1 + 0.9 \cdot \text{moistureRatio})$ and clamp `surfaceTempC <= 100°C` while `waterMassKg > 0` ($L_v = 2.26\text{ MJ/kg}$). | A 65 W matchstick for 18 s on a wet leaf (`>45%` moisture) emits `boiling_steam` and extinguishes before `waterMassKg` hits `0`. |
| Pirk et al. char-layer insulation $c = c_{\min} + (1 - c_{\min})e^{-c_r H_c}$ | Attenuate inward core heating and pyrolysis mass-loss rate by $c(\text{charFraction})$ on each `ThermalNode`. | Established `thick_branch` stack burns steadily for 60–120 simulated minutes (via `60×` sub-stepped time-lapse) into `EmberBed` without flashing out early or producing `NaN`. |
