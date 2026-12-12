# Whisker Wings · Island Club integration brief

Use this revised brief when extending fadilp5x’s island project. The original design, research notes, and reusable prompts follow below as the history of the base edition.

* Build within the existing React, strict TypeScript, Three.js and Vite single-file project. Use the 3,400 × 3,400 island, landmark constants, original wheel positions, aerodynamic model, collision hash and chunk builder. In flight, Shift/Ctrl or X/Z control throttle, W/S control pitch, and A/D bank. E remains right rudder in the air and changes vehicles on dry ground. Keep the existing keyboard, mouse and standard gamepad paths working together.
* Make Free Flight the default. Players can collect golden fish and rings, switch the time of day, see the northern lights, pick a chart destination, and download a PNG postcard. Keep boat, fountain, village, animal and plane models from the original island. The original procedural waves reflect the sky gradient, the sun, and the moon.
* Keep Road Trip in game/car.ts and Sky Patrol in game/patrol.ts. Place three road stamps using the island road network. End a patrol after three one-minute waves or the loss of three shields. Store stamps and patrol bests separately from Claude’s achievement save.
* Route touch controls through game/touch.ts and game/input.ts. Each physical finger owns one control. Test holding the stick, boost and fire while adjusting throttle or launching a rocket. Verify cancellation, orientation changes and pausing release the held inputs.
* Keep the bundled ATC clips, original game audio and optional external media independent. Use the provider SDKs, a user playback gesture, the page’s actual origin and a strict-origin-when-cross-origin referrer. For radio captions, use the player clock. Keep Local Audio usable offline. Test external playback over localhost or HTTPS.
* Run npm run build to type-check and produce dist/index.html. Use the player controls in README.md and the checks in QA.md when changing this edition.

---

# 🐱✈️ WHISKER WINGS — MASTER BUILD PROMPT (v1.0)

> **Purpose of this file:** a single, copy-pasteable "source of truth" you can feed to **Claude Sonnet**, **ChatGPT**, or any coding agent to (re)build, extend or polish the game.
> It merges (1) the game design document, (2) the technical rules for a fast, beautiful low-poly Three.js game, (3) the vibe-coding workflow that Reddit / dev communities report works best, and (4) a library of reusable prompts.
>
> **Dev:** `fadilp5x` · GitHub: https://github.com/fadilp5x
> **Genre:** Cozy / peaceful free-roam flight sandbox · **Platform:** Browser (desktop) · **Stack:** React + Vite + Tailwind + Three.js (no engine, no external assets – everything procedural)

---

## 0. HOW TO USE THIS FILE (vibe-coding workflow)

What the community (r/ClaudeCode, r/ClaudeAI, r/aigamedev, r/ClaudeGameDev, Three.js performance guides) agrees on:

1. **Write the GDD first, then code.** Paste this file at the start of every new chat/session. Never rely on chat memory – *"we are what we file"*.
2. **Work in thin vertical slices.** One slice = *goal · files you may touch · one invariant · the check that proves it works*. Keep **one playable loop stable** and add features on top of it.
3. **Plan → review → implement → review.** Ask the model for a plan *before* it writes code ("no code yet, give me a plan + risks"). Read it, fix it, then say "implement slice 2 only".
4. **Be hyper-specific and give numbers** (speeds, stall speed, camera distance, colours as hex). "Make it feel good" is not a direction; "chase cam 16 m behind, 5 m up, FOV 62→78 with speed" is.
5. **Split the AI roles** (what people report works): *Claude = architect/programmer*, *ChatGPT/Codex = art direction, rubrics, asset/refinement ideas, live-testing notes*. Hand over a style guide + quality rubric (section 3 and 15) so "make it AAA" is replaced by measurable criteria.
6. **Mock-up before big changes.** Ask for "a tiny standalone prototype of the idea" or a mock-up first; it saves tokens and lets you compare options.
7. **Reset context at ~55 %.** Ask the model to write a **handoff note** (template in section 14), start a fresh chat, paste *this file + the handoff*. After ~3 features, open a new chat and make the model name the core loop and the test command before editing.
8. **Let the AI test what it built:** screenshots, console logs, `npm run build`, a scripted "autopilot" run. Paste logs/screenshots back when debugging.
9. **Tell it what NOT to do.** Claude is reductive and loves tech-debt: forbid new dependencies, forbid rewriting working systems, forbid editing files outside the slice.
10. **You make the architecture decisions, the model fills them in.** Keep the file map (section 9) as the contract.

---

## 1. VISION & PILLARS

**Elevator pitch:** *You are a charcoal-grey cat in a sunny-yellow biplane, gliding over a living low-poly island village. No timers. No enemies. No fail state. Just wind, water fountains, rooftops, tiny cars, sheep, balloons, golden rings and lo-fi music.*

| Pillar | Meaning in practice |
|---|---|
| **Peaceful** | Crashes are soft *bonks* (bounce + "mrrow"), never death. No violence, no game-over. |
| **Tactile flight** | Excellent arcade-sim physics: lift, drag, stall, ground roll, bank-to-turn, turbulence – but forgiving (flight assist ON by default). |
| **A world that lives** | Cars, villagers, sheep, cows, deer, ducks, seagulls, balloons, sailboats, windmill, lighthouse, day/night. |
| **Cozy juice** | Particles, procedural lo-fi radio, a cat that reacts (ears, tail, blinks, scarf), screenshots, achievements. |
| **Zero-asset, instant load** | 100 % procedural geometry + WebAudio. One URL, no downloads. |

**Game mode now:** `FREE ROAM`. **Planned:** missions (mail delivery, photo safari, ring races, fish-delivery), seaplane docks, weather, seasons.

---

## 2. TARGET EXPERIENCE (acceptance summary)

* Open page → animated **loading screen** (paw + progress) → **opening cinematic** (`fadilp5x presents` → `WHISKER WINGS` title over a sunrise flyby) → **main menu** (PLAY NOW, Controls, Credits, Settings) with live 3D background.
* **PLAY NOW** → fade → the cat plane sits on the runway of the village airfield. Hold `Shift` → roll → pull `S` → lift off → free roam.
* 60 fps on a mid laptop, ≤ ~150 draw calls, ≤ ~350 k triangles.
* Everything is explained in-game: HUD hints, **Controls** screen (GTA-style), pause menu.

---

## 3. ART DIRECTION — "Soft Low-Poly Diorama"

* **Shapes:** chunky, faceted (flat shading), rounded silhouettes read at 100 m. No textures; **vertex colours** with ±5 % per-face jitter for hand-painted richness.
* **Palette (hex):**
  * Plane: sunshine yellow `#FFC91F`, accent red `#E8453C`, cream `#FFF4D6`, charcoal `#2B2D33`, glass `#AADCFF`
  * Cat: charcoal `#3B3F4A`, belly/muzzle `#8D939E`, eyes amber `#FFD23F`, scarf red, leather cap `#8B5A2B`
  * Land: meadow `#8FD14F → #5AA83C`, sand `#E7D8A0`, rock `#8A8F98`, snow `#F4F8FF`, water `#3BB8D8`, deep sea `#2A6F97`
  * Village: warm whites, terracotta roofs `#C9553D`, teal `#2E9CA6`, mustard `#E0A93B`, plum `#7C4A7C`
* **Lighting:** 1 directional "sun/moon" with a shadow map that **follows the plane**, 1 hemisphere light, **no other lights** (windows/lamps are emissive). Fog colour = horizon colour → depth + cheap distance culling.
* **Time of day:** morning · noon · sunset · night; sky-dome gradient shader, stars at night, windows + street lamps + runway lights + nav lights glow.
* **Quality rubric (score 1-5 each before a build is "done"):** silhouette readability · colour harmony · lighting mood · motion juice · UI clarity · consistency of poly density.

---

## 4. WORLD DESIGN (units = metres, +Y up, sea level y=0)

```
                          N (-Z)
              ⛰ Snowy mountains (z < -300)
   Lake 🦆 (560,-330) r≈120
 W (-X)   ✈ Airfield  ←—— Highway ——→  🏘 Village (0,0)  ——→ (+X) E
         runway x∈[-700,-300] z=0        r≈235 flat @ y=10
                                  🐑🐄 Pasture + windmill + barn (-60,520)
                          S (+Z)          🗼 Lighthouse islet (-1050,880)
```
* **Island** radius ≈1300 with wobbly coastline, procedural height-field (fbm noise), beaches, hills, forests (≈1500 trees), rocks.
* **Village:** central plaza + **tiered fountain**, town hall with clock tower, ring road r=170, cross streets, ~100 houses (4 styles), shops (bakery, fish market, café, flower shop, market stalls) with awnings, 2 pocket parks with fountains, benches, street lamps.
* **Airfield:** runway with markings and lights, hangar, control tower, windsock, parked red plane, cones, fuel truck.
* **Landmarks to discover:** giant waving **Lucky Cat statue** (hill east of town), lighthouse with rotating beam, windmill, silo + barn, sailboats, hot-air balloons, palm islet.
* **Soft boundary:** beyond r≈1500 the plane is gently steered home ("Heading back to the island…").

---

## 5. FLIGHT & GAMEPLAY SYSTEMS

### 5.1 Flight model (arcade-sim hybrid, fixed sub-steps)
* State: position, quaternion, world velocity, throttle 0-1, smoothed body rates.
* Forces (per unit mass): gravity 9.81 · thrust `7·throttle·(1−v/100)` · drag `0.0004·v²·(1+0.9·CL²)` (+air-brake) · lift `0.0061·v²·CL(α)` acting **perpendicular to the airflow**, `CL = 0.35 + 4.5·α` up to stall at α≈0.30 then drops.
* **Static pitch stability:** the nose weathervanes toward the airflow (trim α≈4°). With Flight Assist the trim α follows the speed (floor 44 m/s) plus a small climb bias and vertical-speed damping, so hands-off flight is calm and level; throttle = climb/descend.
* ⇒ stall ≈ 31 m/s (≈110 km/h), takeoff rotate ≈ 36-40 m/s, cruise ≈ 50 m/s, top ≈ 71 m/s (≈255 km/h).
* **Control authority** scales with airspeed. Pitch 1.0 rad/s, roll 2.2 rad/s, yaw 0.6 rad/s (smoothed).
* **Flight Assist (default ON, `F` toggles):** auto-level when no roll input, coordinated bank-to-turn, altitude-holding lift boost in banks, gentle stall protection. OFF = full pilot mode.
* **Sideslip damping + weathervane** so the plane never feels like ice.
* **Turbulence:** low-amplitude noise gusts, stronger near mountains.
* **Assist bank limit** (≈26° slow → 54° fast) so relaxed turns never stall the wing. On the ground `Ctrl` at zero throttle = reverse, and you can pivot-steer at standstill (never stuck behind a tree).
* **Ground handling:** 5 contact points (2 wheels, tail wheel, 2 wingtips), nose-up only above rotate speed, steering with A/D/Q/E, brakes on `Space`, surface friction (runway < grass < water-float).
* **Water:** the plane can skid and float on water (floatplane fun) with splash particles.
* **Collisions (peaceful):** building/tree cylinders → push-out + 30-40 % speed loss + camera shake + cat "mrrow" + toast. Hard ground hit → bounce, never death.

### 5.2 Camera
`C` cycles: **Chase** (16 m back, 5 up) · **Far chase** · **Cat-POV** (over the cat's shoulder) · **Cinematic orbit**. Smoothed rotation (slerp), speed-based FOV 62→78°, bank-follow roll, ground clamp, shake on bumps, **mouse-drag free look**, wheel zoom, `V` look back.

### 5.3 Free-roam activities (all optional)
* 🟡 **24 golden rings** (+50) with burst particles, tracked on HUD.
* 🐟 **~40 floating fish treats** (+10).
* 🛬 **Smooth landing** on the runway (+100) – "Purr-fect landing!".
* 💦 **Fountain skim**, 🔁 **loop**, 🌀 **barrel roll**, 🌊 **sea skim**, 🏔 **summit**, 🎈 **balloon hello**, 🌙 **night flight**, 😺 **chatty kitty** (meow ×10), 📸 **photographer** → **15 achievements** persisted in `localStorage`.
* 📸 Photo mode: `U` hides HUD, `K` saves a PNG.

### 5.4 Life simulation
Cars follow splines (loops + ping-pong, slow at corners, honk when you buzz them), villagers wander the plaza, quadrupeds (sheep, cows, pigs, deer, dogs) wander with leg animation + distance-based update, ducks paddle on the lake, seagull flocks orbit, balloons drift, sailboats cruise, windmill/lighthouse/lucky-cat paw animate.

---

## 6. CONTROLS (GTA-style flight, relaxed)

| Action | Keys |
|---|---|
| Throttle up / down | `Shift` / `Ctrl`  (alt: `X` / `Z` – because `Ctrl+W` can close a browser tab) |
| Pitch nose down / up | `W` / `S`  or `↑` / `↓`  (`I` inverts) |
| Bank left / right (steer on ground) | `A` / `D`  or `←` / `→` |
| Rudder left / right | `Q` / `E` |
| Air-brake / wheel brake | `Space` |
| Meow (the horn!) | `H` |
| Camera mode · look back · free look · zoom | `C` · `V` (hold) · mouse drag · mouse wheel |
| Lights | `L` |
| Flight assist on/off | `F` |
| Radio station next · mute | `R` · `M` |
| Time of day | `T` |
| Map size | `Tab` |
| Hide HUD · Photo | `U` · `K` |
| Return to airfield | `Y` |
| Pause | `Esc` / `P` |

---

## 7. AUDIO DESIGN (100 % WebAudio, zero files)

* **Engine:** 2 detuned saw/square oscillators → low-pass, amplitude "putt" LFO tied to RPM (throttle + speed), prop-wash noise.
* **Wind:** band-passed noise, volume ∝ speed, pitch ∝ speed.
* **Ambience:** birds near ground, fountain/water noise near fountains and the sea.
* **SFX:** meow (formant sweep), ring chime arpeggio, fish pop, achievement jingle, UI click, soft bump thud, splash, tyre chirp, car horn.
* **Radio (generative lo-fi, `R`):** *Sunny Meadow* (major pentatonic, 78 bpm) · *Cloud Nine* (jazzy 7th chords + soft beat) · *Night Purr* (minor, slow, dreamy) · *Off*. Chord pads + pluck melody + feedback delay + generated reverb.
* Master / music / sfx volume sliders in Settings.

---

## 8. UI / UX FLOW

1. **Loading** – animated paw prints, progress bar, tips; ends with "Press any key" (needed to unlock audio).
2. **Opening cinematic** (skippable) – black → `fadilp5x presents` → sunrise flyby → title reveal.
3. **Main menu** – PLAY NOW (runway), "Start airborne", Controls, Settings, Credits, "Missions – coming soon".
4. **HUD** – speed (km/h), altitude, throttle bar, compass heading, minimap, treat points, rings, fish, time-of-day/radio chip, toasts, contextual hints.
5. **Pause** – resume, controls, settings, return to menu.
6. **Credits** – "Created by fadilp5x · github.com/fadilp5x · built with Three.js, React, Tailwind and a lot of vibes".

---

## 9. TECH ARCHITECTURE (file map = contract)

```
src/
  App.tsx                 React shell: phases, overlays, HUD, menus
  game/
    Game.ts               main loop, modes, camera, pickups, achievements, minimap
    flight.ts             flight physics + ground handling + collisions
    planeModel.ts         yellow biplane + charcoal cat (procedural, animated)
    world.ts              terrain, sea, sky, village, airfield, vegetation, landmarks
    life.ts               cars, people, animals, birds, boats, balloons
    particles.ts          GPU-point particle system (exhaust, splash, fountain, confetti)
    audio.ts              engine/wind/ambience/sfx/radio (WebAudio)
    input.ts              keyboard + mouse, edge-triggered presses
    geo.ts                GeoBuilder: merge primitives → 1 vertex-coloured mesh
    noise.ts              hash / value-noise / fbm / math helpers
    terrain.ts            heightAt(), surfaceAt(), layout constants (shared by everything)
```
Rules: **Game.ts owns the loop. World/Life expose `update(dt, ctx)`. No module imports Game. `terrain.ts` is the single source of truth for the map.**

---

## 10. PERFORMANCE RULES (from Three.js perf guides)

* Target 60 fps; test slow hardware early. Measure draw calls (`renderer.info`).
* **Merge static geometry** (village, trees by 500 m chunks → frustum culling still works), **InstancedMesh** for repeated dynamic things, **share** geometries/materials.
* Cheapest material that works: `MeshLambertMaterial` + vertex colours. No per-frame vertex updates except the small water patch.
* Only 1 shadow-casting light; shadow frustum follows the plane; never add/remove lights at runtime.
* Cap pixel ratio at 2 (1.25 on "Low"). Tight near/far (1 → 4000). Fog hides the far plane.
* Fixed physics sub-steps, `dt` clamped, update far-away NPCs less often.
* `dispose()` everything on teardown.

---

## 11. ROADMAP

* **v0.1 (this draft):** everything in sections 1-10 playable.
* **v0.2 – Missions:** mail delivery to rooftops, photo safari (animals checklist), fish-delivery to the café, timed-less ring races.
* **v0.3 – Weather & seasons:** rain, fog, autumn/snow palettes, rainbows.
* **v0.4 – Customisation:** plane paint, cat hats/scarves, trails, unlockable via treat points.
* **v0.5 – Seaplane docks, passengers (kittens on board), co-pilot dog.**
* **v1.0:** save system, gamepad + touch controls, localisation, itch.io / Steam packaging.

---

## 12. REUSABLE PROMPT LIBRARY (copy-paste)

**P0 — Session starter**
> You are a senior web-game engineer. Read GAME_MASTER_PROMPT.md fully. Name the core loop, the file map and the test command (`npm run build`). Do NOT write code yet – give me a 5-bullet plan for slice <N> with acceptance criteria and risks.

**P1 — Implement one slice**
> Implement ONLY slice "<name>". Files you may touch: <list>. Invariant: <e.g. 60 fps, no new deps, no behaviour change in flight.ts>. Done when: <check>. Finish by running `npm run build` and reporting changed files.

**P2 — Flight feel tuning**
> Act as a flight-model tuner. Current constants are in flight.ts. Problem: "<describe>". Propose 3 numeric tweaks with expected effect on stall speed / turn radius / climb rate, apply the best one, and keep top speed within 65-80 m/s.

**P3 — Art pass (use with ChatGPT/Codex for ideas, Claude to apply)**
> Using the palette in section 3, upgrade <asset> in planeModel.ts / world.ts. Keep ≤ <N> triangles, flat shading, vertex colours only. Add one memorable silhouette feature. Show before/after description.

**P4 — Audio pass**
> Improve <sound> in audio.ts using only WebAudio nodes. Describe the oscillator/filter/envelope recipe, avoid clipping (master gain ≤ 0.8), add a volume param.

**P5 — Performance audit**
> Audit with `renderer.info`: report draw calls, triangles, geometries. Propose merges/instancing without changing visuals. Apply the safest one.

**P6 — Bug-fix**
> Bug: <steps>. Expected: <x>. Actual: <y>. Console: <paste>. Find the root cause first, explain it in 2 lines, then make the smallest fix.

**P7 — New mission pack**
> Design 5 relaxing missions for free-roam (no fail state, no timers). For each: goal, how it's tracked in Game.ts, HUD element, reward, 1 delightful surprise. Then implement mission 1 as a slice.

**P8 — Juice pass**
> Add 5 tiny delights that cost < 1 ms/frame (e.g. butterflies near flowers, cat yawns on idle, ripples under low flight, birds scatter, kites).

**P9 — Live-QA**
> Play the build via a scripted autopilot for 60 s, take screenshots at takeoff, cruise, over the village, over the sea, at night; list visual or physics issues ranked by severity.

---

## 13. QA CHECKLIST

- [ ] Loads < 3 s on a laptop, progress bar moves, no console errors.
- [ ] Audio unlocks on first key/click; mute works; no clipping.
- [ ] Takeoff possible in < 300 m of runway; stall is recoverable; Assist OFF still flyable.
- [ ] Landing on runway gives the achievement; landing on grass/water doesn't hurt.
- [ ] Buildings/trees bonk softly; no tunnelling at 70 m/s.
- [ ] Camera never goes underground; look-back works; no jitter.
- [ ] Minimap matches the world; Tab enlarges it.
- [ ] Night: windows, lamps, runway lights, nav lights glow.
- [ ] Pause freezes physics, audio ducks; resume is seamless.
- [ ] `npm run build` passes.

---

## 14. HANDOFF NOTE TEMPLATE (end of every session)
```
## Handoff — <date>
Changed: <files + 1-line each>
Still broken: <list>
Next test to run: <command / manual step>
Invariants to keep: <list>
Open ideas: <list>
```

---

## 15. RESOURCE LIST (verified / widely recommended)

* Three.js performance guide for agents – https://better-design.com/principles/three-js/three-js-performance
* Optimizing Three.js draw calls, instancing & batching – https://bersus.io/insights/creative-dev/threejs-optimizing-instancing-and-batching/
* Shipping 3D browser games without an engine (Three.js) – https://dev.to/aguier/shipping-3d-browser-games-without-a-game-engine-threejs-30-kb-and-zero-dependencies-29af
* Three.js game-dev tutorial (loops, fixed timestep, cameras, LOD) – https://www.abratabia.com/threejs/
* Low-poly plane budgets (1.8k-4.5k tris playable, 7-12k hero) – https://lowpoly3d.com/en/models/low-poly-plane
* Reddit: *How I made an entire game in one day with a prompt system* (r/ClaudeGameDev) and the matching prompt repo https://github.com/Glitch-Gaming-Platform/AI-Prompts-For-Game-Development
* Reddit: *Tips for using Claude Code as a one-man game vibe-coder* (r/ClaudeCode) – roadmap + slices docs, acceptance criteria, handoffs at ~55 % context
* Reddit: *3 things I learned building a game with Claude Code* (r/aigamedev) – GDD first, mock-ups before big edits, one md per change
* Free CC0 art when you outgrow procedural meshes: kenney.nl · quaternius.com · poly.pizza · opengameart.org
* Audio: ZzFX / jsfxr (retro SFX), freesound.org (CC0 filter), Tone.js (if you want a richer synth)
* Physics upgrade path: Rapier (WASM) or cannon-es – only if you need rigid-body objects; the plane stays custom.
* Blender → GLB (Draco) pipeline when you replace procedural models.

---

## 16. DEFINITION OF DONE (v0.1)
Loading → cinematic → menu → free-roam works end-to-end, all 15 achievements reachable, 24 rings + fish placed, day/night works, all keys in section 6 work, `npm run build` succeeds, and a first-time player can take off within 60 seconds without reading anything but the on-screen hints.

---

## Addendum: Black Dog War (opt-in)

The "No enemies. No fail state." pillar still defines Free Flight, Road Trip and the default menu mood. **Black Dog War** is an explicit, opt-in action mode chosen from Play Now → mode select. It adds raiders, estates to destroy, a radar scope, a bomb-drop cinematic camera and a lose state. Keep it visually consistent (low-poly, warm palette, cat/dog cartoon tone, no gore) and never let it leak into the peaceful modes.
