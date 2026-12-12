# Whisker Wings

**[Play in your browser](https://whiskwings.vercel.app/) · [Watch the 60-second trailer](https://drive.google.com/file/d/1nVQmltekIivyGgTq2e83P0z37yIn5s_W/view?usp=drivesdk) · [Browse the gameplay clips](https://drive.google.com/drive/folders/1iDJfqh_zVnWoEAhBqJJDxLlUFSlDWp37)**

[![Watch The Five O’Clock Flight. Milo flies his yellow plane above the village beneath the northern lights.](media/trailer.jpg)](https://drive.google.com/file/d/1nVQmltekIivyGgTq2e83P0z37yIn5s_W/view?usp=drivesdk)

*At five, the whole village clocks out. Milo clocks in.*

I built Whisker Wings after a game-making class in my computer science program at the University of the People. I wanted a place to take a break during a long coding session. A few minutes, one song, and a little yellow plane felt about right.

— [Fadil · @fadilp5x](https://github.com/fadilp5x)

## Your first flight

Choose **Free Flight → Start airborne**. Open **FM**, put on a song, and follow the coast to the lighthouse. When the sun goes down, turn north toward the mountains. Press **K** to save a postcard of the aurora.

Starting on the runway? Hold **Shift** to build speed, then gently pull back with **S**. Release it once you’re climbing and let flight assist settle the plane.

| Mode | What to try |
| --- | --- |
| **Free Flight** | Skim the lake, fly through golden rings, collect fish, or follow the balloons over the village. Take as long as you like. |
| **Road Trip** | Land on dry ground and press **E** for Milo’s red roadster. Slow below 36 km/h at the signs for Village Plaza, Windmill Farm, and Lake Dock to collect all three stamps. |
| **Sky Patrol** | Take on three one-minute waves of clockwork aircraft and tanks. Each new wave restores one shield, up to three. Switch to Free Flight whenever you want a quiet sky again. |

The game saves road stamps, achievements, and your best patrol score in your browser.

## Controls

| Action | Keyboard and mouse |
| --- | --- |
| Nose down / up | W / S or ↑ / ↓ |
| Bank left / right | A / D or ← / → |
| Throttle up / down | Shift / Ctrl or X / Z |
| Rudder in flight | Q / E |
| Boost | Hold G |
| Swap plane and car on dry ground | E |
| Drive / reverse · steer · brake | W / S · A / D · Space |
| Drop a treat / meow | B / H |
| Sky Patrol fire / rocket | Hold J or left click / press N or right click |
| Set a waypoint | M, then select a landmark or place a pin |
| Change camera / time of day / flight assist | C / T / F |
| Save a PNG postcard / hide the HUD | K / U |
| Cycle game music / mute game audio | R / O |
| Pause | Esc or P |

**Phones and tablets** use a floating stick, a separate throttle rail, and thumb buttons. Tap the minimap for the flight chart. Tap Treat to feed an animal or hold it to meow. Set Touch Controls to Auto, On, or Off in the HUD, pause menu, or settings.

**Gamepad** players can steer with the left stick, adjust throttle with the triggers, boost with A, and swap vehicles with Back. In Sky Patrol, use RB and Y for fire and rockets.

## Play flow

**Play Now → choose a mode → choose options → launch.** Four modes: Free Flight, Road Trip, Sky Patrol (all peaceful or light) and **Black Dog War** (opt-in action). Each mode shows its goal and controls before you fly.

## Black Dog War (opt-in action mode)

Black Dog raiders attack Sunny Whisker Village at random; you defend it, bomb their estates and shoot down the ALPHA DOG. Five realms, a Hangar for plane upgrades, a Village Builder for defences, and a local leaderboard.

- **Radar scope** (bottom-left): enemies (red), estates (yellow), missiles, crates; spoken-style callouts such as "3 hostiles inbound — north-east, 1.4 km" with a ping.
- **Bomb-drop camera**: dropping a bomb from height cuts to a slow-motion chase of the bomb and a swing round the blast. Toggle in Settings.
- **Water reflections**: a real mirrored-camera pass makes the sea and lake reflect the village, fire and your plane (off on Low quality and on phones unless Quality is High).
- Free Flight, Road Trip and Sky Patrol stay peaceful; the original "no enemies" mood is unchanged outside this mode.
- Cloud save and online leaderboard are optional: build with `VITE_WAR_API=1` if you provide `/api/save` and `/api/scores`. Everything works offline from localStorage.

## Whisker FM

Open **FM → Tune** to load a YouTube, Spotify, or Twitch link, or pick an MP3, WAV, or OGG from your device. Press **Play** and switch between the mini TV and radio bar. Click the game canvas to return to flying.

- **Timed captions** support SRT, WebVTT, and JSON entries with `start`, `end`, and `text`. Times are in seconds.
- **Listen to Quran** opens the recitation preset. **Arabic + English ayahs** pairs Alafasy’s recitation with Arabic text and Muhammad Asad’s English translation via [Al Quran Cloud](https://alquran.cloud/).
- Online stations need a connection and a supported embed. Use localhost or HTTPS for online playback. Local audio works offline.

## Run locally

Use Node.js 22.12+ or 24 and a browser with WebGL 2.

```sh
git clone https://github.com/fadilp5x/whiskerwings.git
cd whiskerwings
npm ci
npm run dev
```

Open the address Vite prints. To try the game on a phone connected to the same Wi-Fi, run `npm run dev -- --host 0.0.0.0` and use the network address.

| Command | Purpose |
| --- | --- |
| `npm test` | Check flight and landing physics, patrol waves, touch input, and caption parsing. |
| `npm run build` | Type-check the game and bundle the app into `dist/index.html`. Publish the whole `dist/` folder to include icons and the social preview. |
| `npm run preview` | Serve the production build locally. |

For multi-touch browser tests, install Python Playwright and Chromium, start the dev server, then run `python qa/mobile.py`. Set `WW_URL` or `CHROMIUM_PATH` to override the defaults.

## Inside the game

The island is built with Three.js, React, TypeScript, and Vite. Start with [Game.ts](src/game/Game.ts) for the simulation loop, [flight.ts](src/game/flight.ts) for aerodynamics, and [world.ts](src/game/world.ts) for the sky, sea, and village. The [React interface](src/ui/) contains the flight chart, touch controls, and radio.

[Design notes and prompts](GAME_MASTER_PROMPT.md) · [Test results](QA.md) · [Fredoka font license](src/assets/Fredoka-OFL.txt)

## The Five O’Clock Flight

The trailer follows Milo from the evening coast to the lights of Sunny Whisker Village. It features in-game camera work, Hannah’s narration, and “On My Way”. The [Google Drive folder](https://drive.google.com/drive/folders/1iDJfqh_zVnWoEAhBqJJDxLlUFSlDWp37) contains the finished film and individual shots for editing.
