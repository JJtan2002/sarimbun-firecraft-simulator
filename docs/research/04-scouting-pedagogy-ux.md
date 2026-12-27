# Expert Research 04: Scouting Pedagogy & Diegetic UX

- **Expert Role:** Scouting Pedagogy & Diegetic UX Researcher
- **Target Modules:** `src/components/ui/HudOverlay.tsx`, `src/engine/types.ts` (`DiegeticEvent`), Troop Pilot Guide & Scenarios
- **Status:** Grounded — Ready to inform diegetic cue readability, optional debrief consolidation, and Troop pilot design

---

## 1. Productive Failure Pedagogy (Singapore-Originated Evidence Base)
Our decision to make fire-starting genuinely hard—letting Scouts try lighting a log with leaves, hold a match on a wet leaf, or smother a young flame—is backed directly by **Productive Failure (PF)** research pioneered in Singapore schools by Manu Kapur (NIE/NTU):

- **Proven transfer gains:** Meta-analyses (`Sinha & Kapur, 2021`) show that letting learners generate and test imperfect solutions *before* formal instruction significantly outperforms instruction-first teaching on **conceptual understanding and transfer** (`Cohen's d = 0.36`, rising up to `d = 0.58` with high design fidelity) without harming procedural fluency ([Productive Failure — ResearchGate](https://www.researchgate.net/publication/381913649_Productive_Failure), [BOLD Science — Productive Failure](https://boldscience.org/wp-content/uploads/2025/04/Productive-Failure.pdf)). Kapur's landmark 2012 classroom study was conducted directly with 14–15-year-old Singapore public school students ([NIE Repository](https://repository.nie.edu.sg/bitstreams/cef8ce1e-270c-4863-965a-17c4ee31269e/download))—the exact age range of Singapore Scouts.
- **Two critical design constraints for "Productive" (not frustrating) failure:**
  1. **Perceptual Contrasts:** Learners must be able to *perceptually evaluate* why one attempt failed and another made partial progress—even without numeric scores ([BOLD Science — Productive Failure](https://boldscience.org/wp-content/uploads/2025/04/Productive-Failure.pdf)).
  2. **Generation $\to$ Consolidation Loop:** Open sandbox failure alone isn't enough; learning locks in when failure is followed by **consolidation**—contrasting the failed attempt against the underlying Fire Triangle mechanism (either via a Patrol Leader debrief in the den or an optional post-extinction hint).

---

## 2. Avoiding the "Minimal HUD Paradox" in Diegetic UX
Purely diegetic (zero-meter) interfaces are deeply immersive, but UX postmortems warn of the **Minimal HUD Paradox** ([Ahmed Salama — The Minimal HUD Paradox](https://medium.com/@salamatizm/the-minimal-hud-paradox-how-dreams-of-diegetic-game-interfaces-often-lead-to-cluttered-nightmares-e9cf7fae9d73)):
- **Designer Confirmation Bias:** Because we know the physics engine, we assume a Sec 1 Scout instantly distinguishes thin white boiling steam from thick grey oxygen-smother smoke. Without early playtesting, unreadable diegetic cues cause late-stage panic and ugly HUD clutter ("Fix it in UI").
- **Progressive Disclosure Rule:** Keep the active fire pit **100% meter-free** (`DiegeticEvent` visual/audio cues only), while offering an **optional, toggleable "Debrief / Why Did It Die?" card** (off by default) that translates the last 1–2 `DiegeticEvent`s into plain Scout English *only* when requested or during guided Troop training.

### Diegetic Sensory Dictionary (Zero Arcade Meters)
| Engine Failure Mode (`DiegeticEventKind`) | Visual Cue in the Pit | Audio Cue (`src/audio/`) | Plain-English Debrief (Optional) |
| :--- | :--- | :--- | :--- |
| `boiling_steam` | Thin, steady white vapor rising off wet leaf/bark; zero orange glow | Soft wet sizzle / hiss | *"Water is boiling off at 100°C—match ran out of heat before drying the fuel."* |
| `surface_scorch_only` | Dark matte blackening patch on thick bark where leaf flames licked; no sustained glow | Brief crackle of dying leaves, then silence | *"Leaves burned too fast to heat the thick log—add thin twigs as a bridge."* |
| `oxygen_smother` | Sudden thick, sluggish grey-white smoke cloud as flames shrink | Muffled rush fading to dull smolder | *"Airflow choked—avoid packing flat leaves or crushing tinder under heavy wood."* |
| `airflow_blowout` | Sparks scatter downwind; tiny flame snaps off abruptly | Sharp breath/wind whoosh | *"Airflow too strong for a fragile flame—shield from gusts and blow gently."* |
| `twig_creak_warning` $\to$ `fracture_snap` | Thin support twig sags slightly, then breaks cleanly into two pieces | Subtle dry wood creak followed by crisp snap | *"Thin twigs lose strength quickly under heavy logs or slight burning."* |

---

## 3. Singapore Scouting Backwoodsman Training Alignment
Backwoodsman cooking at **Sarimbun Scout Camp** (from Troop campcraft sessions and Area Backwoodsman Competitions to Venture/progression meal requirements) requires Scouts to build and sustain open natural-fuel fires in humid tropical conditions ([Venture Scout Training Scheme Guide](https://www.scribd.com/document/14814449/Venture-Scout-Progress-Badge-Training-Scheme), [North Area Backwoodsman Competition](https://www.chsscouts.com/post/north-area-backwoodsman-competition), [SSA Annual Report](https://www.scout.sg/wp-content/uploads/2023/06/SSA-Annual-Report-2011.pdf)).

### Recommended 3-Scenario Troop Pilot Sequence (15–20 min Den Session)
1. **Scenario 1 — Dry Start (`Dry Spell`):** Build a fuel ladder in the dug rectangular pit and sustain flame for 3 minutes without crushing the tinder nest.
2. **Scenario 2 — Post-Rain Sarimbun (`Post-Rain`):** Use the Snap Test, crumble dry inner tinder, split/shave damp ground wood to expose dry heartwood, and nurse a slow smoky start without blowing it out.
3. **Scenario 3 — Backwoodsman Coals (`Humid Dusk`, `1×`–`60×`):** Maintain the fire and burn it down over 60–90 simulated minutes into a clean, raked glowing `EmberBed` ready for backwoodsman cooking.
