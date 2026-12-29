<!-- Hero image (uncomment once ./docs/screenshots/hero-sunset.png is added):
<p align="center">
  <img src="./docs/screenshots/hero-sunset.png" alt="Ocean Train 3D — vintage train carriage gliding over a sunlit sea toward a distant lighthouse" width="100%" />
</p>
-->

<h1 align="center">Ocean Train 3D</h1>

<p align="center">
  A first-person train ride across a shallow sea, from sunset into starlight, rendered live in the browser with Three.js and WebGL2.
</p>

<p align="center">
  <a href="https://ahzhe9341.github.io/ocean-train-3d/">Live demo</a> &middot;
  <a href="#whats-inside">How it works</a> &middot;
  <a href="#controls">Controls</a> &middot;
  <a href="./README.zh-CN.md">中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Three.js-WebGL2-1a1f2e?style=flat-square" alt="Three.js WebGL2" />
  <img src="https://img.shields.io/badge/JavaScript-ESM%20%C2%B7%2015%20modules-1a1f2e?style=flat-square" alt="JavaScript ESM 15 modules" />
  <img src="https://img.shields.io/badge/Assets-100%25%20procedural-1a1f2e?style=flat-square" alt="100% procedural assets" />
  <img src="https://img.shields.io/badge/Audio-Web%20Audio%20HRTF-1a1f2e?style=flat-square" alt="Web Audio HRTF" />
  <img src="https://img.shields.io/badge/Live-GitHub%20Pages-8e522a?style=flat-square" alt="Live on GitHub Pages" />
</p>

---

You board the last car of a mahogany coastal train running over ankle-deep water. You can walk the aisle, sit on the emerald velvet benches, tap the warm teacup or open book beside the window, or step out onto the rear observation deck. Outside, utility poles throw passing shadows across the floor, a lighthouse beam sweeps across the carriage, and a wooden sea station slides past on the left where you can brake to a full stop.

The project consists of 15 plain JavaScript modules built on Three.js, WebGL2, and the Web Audio API, bundled with Vite. There is no game engine, no UI framework, and no external 3D models, texture files, or audio recordings. Every mesh, surface texture, shader pass, and sound is generated in the browser at startup.

## Scenes

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Sunset carriage</strong><br />
      Low warm light cuts through gold-trimmed linen curtains onto mahogany paneling, swaying tulip lamps, and a wall clock synced to your local time.
    </td>
    <td width="50%" valign="top">
      <strong>Moonlit observation deck</strong><br />
      Step through the rear doorway to lean over the iron railing and watch twin foam wakes, bioluminescent filaments, and submerged rails under a starfield.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Twilight rain</strong><br />
      Switching to sea rain thickens the cloud deck, covers the panoramic glass in refracting droplets, and brings fine rain streaks and window hiss outside.
    </td>
    <td width="50%" valign="top">
      <strong>The sea station</strong><br />
      Brake from 60 km/h to 0 km/h beside the timber platform to hear pneumatic brakes hiss, wind chimes ring, and a departure bell sound when you pull away.
    </td>
  </tr>
</table>

## What's inside

**Ocean, reflection, and seabed.** A distance-warped `600 × 600 m` surface combines 4-layer Gerstner vertex waves with 6-octave analytic ripples. Planar reflections mirrored across `y = 0` capture the front coupled carriage, warm lamps, utility poles, lighthouse beam, and wooden station while skipping volumetric sky clouds, falling back to a `128 × 128` environment cubemap updated one face per frame. A separate shallow-water refraction pass with depth texture reveals submerged ties, rails, and domain-warped caustics, while contact foam gathers around reef rocks, pilings, and poles.

**Procedural carriage and canvas PBR.** Mahogany grain, baked floor contact ambient occlusion, velvet weave, linen curtains, twin clock dials, and the enamel station sign are painted onto offscreen 2D canvases at boot. Static geometry is normalized and merged by material with `mergeGeometries`, while overhead straps, Tyndall light shafts, utility poles, and circling seagulls run on `InstancedMesh` to keep draw calls low.

**Glass refraction and single-pass film post.** Panoramic window glass samples an offscreen HDR scene grab to refract metric water droplets, skipped automatically when you face away from the cabin on the rear deck. ACESFilmic tone mapping, vignette, chromatic dispersion, and grain are merged into one screen pass, and Bokeh depth of field bypasses its render target copy whenever focus is idle.

**Live Web Audio HRTF soundscape.** Every sound is synthesized in real time through `AudioContext` and HRTF panners (falling back to `equalpower` under WebDriver): dual decorrelated ocean beds, speed-coupled rail-joint clacks, cabin timber creaks, window rain, sunset gulls, a distant lighthouse foghorn, station wind chimes, and a train whistle that draws responses from the lighthouse and station. An optional ambient piano generates phrases in D pentatonic at sunset, Bm9 at twilight, and sparse Am/Cmaj9 under moonlight.

**Minimal HUD and film postcards.** A title screen opens on a dedicated cover camera with pointer parallax and glides into the corridor over 1.35 seconds once you board. Inside, the bottom of the screen stays clear: two top-right controls fade down after 3.8 seconds of stillness, `Tab` opens the journey menu, a center reticle highlights the teacup, book, and door latch, and `K` saves the current WebGL frame as a bordered PNG postcard stamped with hour, weather, zone, and local time.

## Controls

| Input | Action |
| :--- | :--- |
| `W` `A` `S` `D` / Arrows | Walk main carriage and rear deck (`Shift` moves faster; moving while seated stands up) |
| Mouse / Touch drag | Look around; click teacup, open book, or front door handle to interact |
| `Tab` | Open or close the journey menu (`Esc` closes menu or releases pointer lock) |
| `E` | Lean against a panoramic window or balcony railing |
| `C` | Sit on or rise from the emerald velvet bench |
| `1` / `2` / `3` | Jump to Sunset, Twilight, or Moonlit Starfield |
| `Space` | Pause or resume continuous time flow |
| `T` | Switch between Clear sky and Sea Rain |
| `Q` / `R` | Cycle train speed (`60 km/h` / `22 km/h` / `0 km/h` dock) |
| `L` | Dim cabin pendant lamps for stargazing |
| `F` | Sound the train whistle (nearby lighthouse and station respond) |
| `M` / `N` | Toggle spatial audio / generative ambient piano |
| `K` | Export the current view as a bordered film postcard (PNG) |
| `G` / `H` / `P` | Cycle quality tier / toggle pure photo mode / toggle telemetry overlay |

## Run it

```bash
git clone https://github.com/AhZhe9341/ocean-train-3d.git
cd ocean-train-3d
npm install
npm run dev
```

Run `npm run check` before building to execute the zero-dependency static gate (`scripts/check.mjs`), which checks V8 syntax across all 15 JS modules, relative ESM imports, NaN-safe GLSL `pow(max(...))` calls, shader uniform parity across 9 shaders, and HTML DOM ID references. `npm run build` outputs a static site to `dist/` with relative asset paths (`base: './'`) and a separate `vendor-three` chunk. Pushing to `main` runs both commands and deploys to GitHub Pages via `.github/workflows/deploy.yml`.

## Performance

At startup, the app inspects the WebGL renderer string and selects **Balanced** automatically on integrated GPUs (Intel Iris Xe, Intel UHD, software rasterizers) and **Ultra** on discrete GPUs. Pressing `G` switches tiers live without reloading; pressing `P` opens a 120-frame ring-buffer telemetry overlay (FPS, average frame time, p95 / Max frame time, draw calls, triangles, and reflection RT size).

| Quality tier | DPR cap | Render scale | Planar ref / refract | Shadow map | Cloud steps | Water grid | FXAA |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Ultra (`极致 Route A`) | `1.35` | `1.00×` | `0.52×` / `0.44×` | `2048 px` | `12` | `128 × 128` | On |
| Balanced (`平衡`) | `1.00` | `0.85×` | `0.42×` / `0.34×` | `1024 px` | `9` | `96 × 96` | On |
| Smooth (`流畅`) | `1.00` | `0.72×` | `0.34×` / `0.28×` | `1024 px` | `7` | `80 × 80` | Off |

> [TODO: Add measured hardware benchmarks from the `[P]` telemetry panel — e.g. GPU model, viewport resolution, steady FPS, p95 frame time (ms), draw calls, and triangle count.]

## Project layout

```text
ocean-train-3d/
├── index.html                           Entry markup, title screen, game menu, telemetry DOM
├── package.json                         Scripts (dev, check, build) and dependencies
├── vite.config.js                       Relative base path and vendor-three chunk split
├── .gitattributes                       LF line-ending enforcement across platforms
├── .github/workflows/deploy.yml         CI check, Vite build, and GitHub Pages deploy
├── scripts/
│   └── check.mjs                        Static check: V8 syntax, ESM, GLSL safety, uniforms, DOM IDs
└── src/
    ├── main.js                          Bootstrapping and Vite HMR disposal
    ├── style.css                        HUD layout, cinema subtitles, reduced-motion rules (zero blur)
    ├── config.js                        Time presets, speeds, quality tiers, landmark coordinates
    ├── app/
    │   └── OceanTrainApp.js             Main loop, render passes, culling, postcard export
    ├── shaders/
    │   ├── ocean.js                     Gerstner waves, planar reflection, wake foam, seabed caustics
    │   ├── sky.js                       Atmospheric scattering, 3D clouds, milky way, starfield
    │   ├── carriage.js                  Window droplet refraction, rain, Tyndall shafts, gulls, steam
    │   └── post.js                      Bokeh depth of field and merged ACESFilmic film pass
    ├── scene/
    │   ├── materials.js                 Geometry merging, procedural canvas PBR, GPU disposal helpers
    │   ├── CarriageInterior.js          Main carriage, rear deck, clocks, interactive props, front car
    │   └── SeaLandmarks.js              Utility poles, lighthouse reef, sea station, buoy, boat, gulls
    ├── render/
    │   └── CinematicPipeline.js         HDR grab refraction, lazy DoF bypass, merged tone mapping
    ├── controls/
    │   └── FirstPersonController.js     Cover camera glide, walking, window gaze, bench sitting
    ├── audio/
    │   └── SpatialAudioEngine.js        Web Audio HRTF ocean, rail clacks, whistle, rain, piano
    └── ui/
        └── HUDController.js             Auto-fading corner HUD, Tab menu, reticle, p95 ring buffer
```

## Credits & License

Inspired by coastal sea-train imagery and browser-native WebGL journeys such as [billpwchan/sakura-fantasy](https://github.com/billpwchan/sakura-fantasy).

Built on [Three.js](https://threejs.org/) (MIT) and [Vite](https://vite.dev/) (MIT). All 3D geometry, procedural canvas textures, GLSL shaders, and synthesized Web Audio instruments are authored directly in this repository with no third-party media assets.

License: [TODO: Confirm repository license — add a `LICENSE` file (e.g. MIT) if you plan to accept external reuse.]
