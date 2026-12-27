# Expert Research 03: 3D Physics & Tactile Mouse Interaction

- **Expert Role:** 3D Physics & Tactile Interaction Designer
- **Target Modules:** `src/interaction/GrabController.tsx`, `src/interaction/MatchstickRig.tsx`, `src/scenes/FirecraftScene.tsx`, `src/engine/bodyRegistry.ts`
- **Status:** Grounded — Ready to inform Phase 1 `GrabController` & Rapier stacking tuning

---

## 1. Physics-Driven Dragging Without Explosions (Velocity / PD Controller)
Directly overwriting a RigidBody's transform (`setTranslation` / `MovePosition`) teleports the body, bypasses collision response, and lets players push sticks through the dug pit floor or launch stacked logs into orbit ([Rapier Rigid-Body Docs](https://rapier.rs/docs/user_guides/python/rigid_bodies/), [Half-Life 2 Style Physics Pickup](https://discussions.unity.com/t/grab-and-throw-objects-style-half-life2/1707603)).

- **Critically Damped Velocity / PD Grab:** Rapier provides a dedicated PD/PID velocity-correction pattern ([Rapier PID Controller Docs](https://rapier.rs/docs/user_guides/c/pid_controller)), matching the classic Half-Life 2 / Source Engine grab feel:
  - While grabbed: disable gravity on the held stick, temporarily raise `linearDamping` and `angularDamping` to `4–8` (eliminates spring oscillation/jitter), and drive linear + angular velocity toward the target pose each physics step.
  - **Mass-Safe Velocity Clamp:** Cap maximum linear velocity/force proportionally to the held stick's mass so dragging a light 0.15 kg twig cannot violently catapult a 0.85 kg base log ([Godot HL2/Amnesia Physics Discussion](https://forum.godotengine.org/t/hl2-amnesia-style-physics-object-manipulation/133886)).
  - **Auto-Release on Snag:** If the physical stick falls more than ~0.35 m behind the cursor target (wedged under a heavy log or against the pit wall), smoothly release it rather than stretching forces to infinity.
  - **Temporary CCD While Held:** Enable Continuous Collision Detection (`ccd = true`) only on the currently held stick so fast mouse flicks never tunnel a 1.4 cm twig through the pit floor or walls ([Running a Physics Engine in Wasm](https://www.webassembly-wasm.com/production-wasm-workloads-and-deployment/graphics-games-and-simulation/running-a-physics-engine-in-wasm/)).

---

## 2. Rapier Stacking Stability for Slender Wood Piles
Slender cylinders (`1.4–4.4 cm` radius) stacked in a recessed pit are a classic worst case for rigid-body solvers because physics engines are tuned around `~1 m` scales ([Running a Physics Engine in Wasm](https://www.webassembly-wasm.com/production-wasm-workloads-and-deployment/graphics-games-and-simulation/running-a-physics-engine-in-wasm/)).

- **Increase Velocity & Friction Iterations:** Dimforge's own KEVA wood-plank tower benchmark demonstrated that **4 velocity iterations causes stacked wood structures to collapse**, whereas raising velocity iterations (e.g., `8–12` plus `numAdditionalFrictionIterations = 4`) stabilizes tall wooden stacks ([Dimforge — Announcing Rapier](https://dimforge.com/blog/2020/08/25/announcing-the-rapier-physics-engine/), [Running a Physics Engine in Wasm](https://www.webassembly-wasm.com/production-wasm-workloads-and-deployment/graphics-games-and-simulation/running-a-physics-engine-in-wasm/)).
- **Fixed Timestep (`1/60` or `1/120`):** Never use `timeStep="vary"` for stacked wood. If slender twigs still sink or jitter at `1/60`, stepping Rapier at `1/120` is more effective than cranking solver iterations past the knee of the cost curve.
- **Sleep Hygiene:** Track sleeping vs. awake body counts in dev profiling—if settled sticks never sleep, the entire pit slowly creeps and burns CPU. Only wake bodies on player grab, nearby fracture/collapse, or significant mass loss.

---

## 3. Solving the 2D-Monitor Depth Perception Gap
Controlled 3D object-manipulation studies show that losing stereoscopic depth cues on a flat 2D monitor reduces placement throughput by **~35%** and slows both approach and carry-to-hole positioning ([MDPI — Bimanual Virtual Object Manipulation](https://www.mdpi.com/2076-3417/16/23/11678)).

To make mouse-based fire building feel effortless without arcade UI clutter:
1. **Diegetic Ground Contact Shadow / Drop-Height Cue:** Ensure the directional shadow map (plus a subtle dark contact-occlusion halo directly under the held stick) gives instant vertical height feedback over the dug pit floor and lower logs.
2. **Dual Placement Ergonomics:**
   - **Carry & Roast Mode:** Velocity-damped carry following a surface-hugging raycast (`Scroll` = yaw, `Shift + Scroll` = pitch `0°–65°`, `Alt + Scroll` = lift height for holding a log over flames).
   - **Two-Point Lean Mode (Teepee Assist):** Click once to anchor the stick's lower butt end on the pit floor/rim, move cursor to lean the top tip against an existing stick or apex, click to release—eliminating 2D depth guesswork when leaning teepees.
3. **Zero Camera Fighting:** Lock `OrbitControls` zoom and left-drag whenever a stick or match is held (`Right-Drag` always orbits cleanly so you can inspect alignment from the side mid-carry).
4. **Tactile Match Strike:** Borrow `aproperfire.com`'s hold-and-swipe striker gesture across the dry matchbox, then drive the lit matchstick on a smooth velocity-damped cursor anchor with `Scroll` controlling match tilt (`tip-down` hotter/faster vs. `tip-up` slower).

---

## 4. Direct Scaffolding Mapping for Implementation

| Physics / UX Finding | Target File & Implementation Hook | Acceptance Check |
| :--- | :--- | :--- |
| Critically damped PD/velocity grab + mass-safe clamp + temp CCD | `src/interaction/GrabController.tsx` | Dragging a `0.15 kg` twig against a `0.85 kg` log pushes gently without catapulting or tunneling through the dug pit floor |
| `8–12` velocity iterations + `4` friction iterations + fixed `1/60` (or `1/120`) | `src/scenes/FirecraftScene.tsx` `<Physics>` solver config | 6-stick teepee and 4-layer log cabin settle cleanly and enter Rapier sleep state within ~2 seconds |
| Auto-release on snag (`>0.35 m` lag) | `src/interaction/GrabController.tsx` | Pulling a stick wedged beneath heavy logs releases cleanly instead of exploding the stack |
| Two-point lean + contact shadow + `Right-Drag` mid-carry orbit | `src/interaction/GrabController.tsx` + `FirecraftScene.tsx` | User can build a 6-stick teepee inside the recessed rectangular pit on a 2D monitor in under 30 seconds |
