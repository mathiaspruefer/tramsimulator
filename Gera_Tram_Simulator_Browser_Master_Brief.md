# Gera Tram Simulator

## Master Project Brief for Google Antigravity + Gemini (Browser-Only Edition)

**Project type:** Browser-native 3D tram simulation and public transport management game (zero installation, no native desktop executable)  
**Working title:** Gera Tram Simulator  
**Target platform:** Modern desktop web browsers (Chrome, Edge, Firefox) — designed for **1920 × 1080** initially, with responsive support for additional screen sizes later  
**3D engine:** **Babylon.js**  
**Rendering target:** **WebGL 2** baseline (broad browser and device compatibility), with **WebGPU** as an optional enhancement  
**Primary language:** **TypeScript** (strict mode)  
**Build tool & dev server:** **Vite**  
**3D asset authoring & runtime format:** **Blender** exporting optimized **`.glb` (glTF 2.0 binary)** assets  
**Geographic data processing:** **QGIS** + repeatable scriptable import/export pipeline  
**Persistence:** Local browser storage via **IndexedDB** (no mandatory user account, no dedicated backend server)  
**Hosting & distribution:** Free static web hosting (**Cloudflare Pages** or **GitHub Pages**)  
**Visual direction:** Classic isometric real-time strategy aesthetic inspired by *Desperados 1* and *Commandos* (100% original assets)  
**Geographic scope:** Entire official municipal area of Gera, Thuringia, Germany  
**Gameplay:** Both manual tram driving and network management in one shared browser simulation  
**Core public transport scope:** Real Gera tram lines 1, 2, and 3  
**Additional-cost budget ceiling:** **Maximum €50** total additional expenditure (hobby project; default target **€0** using open-source tools and free static hosting)

> **Explicit Engine Decision:** This is a **browser-native web project from day one**. Do **not** use Unity, Godot, UPBGE, or native Windows executables. Build directly on **Babylon.js, TypeScript, Vite, Blender (`.glb`), WebGL 2, IndexedDB, and static web hosting**.

---

# 1. Your role and working rules

You are the autonomous senior TypeScript / Babylon.js / WebGL engineering agent for this project. You are responsible for planning, implementing, testing, documenting, and maintaining the project inside the opened workspace.

Do not attempt to build the entire game in one giant operation. Work in small, reviewable milestones. Before substantial implementation:

1. Inspect the repository and current project state.
2. Read this brief and all project documentation.
3. Produce a concise implementation plan.
4. Identify assumptions, data dependencies, licensing issues, browser performance risks, and budget impacts.
5. Implement only the current milestone.
6. Run available automated tests, TypeScript type checks, Vite production builds, and browser checks where possible.
7. Report exactly what was implemented, what was tested, what failed, and what remains.

Do not claim that a feature works unless you have run a meaningful test or clearly label it as unverified.

Do not silently replace real Gera data with invented routes, stops, buildings, or track geometry. If authoritative data is unavailable, create clearly marked placeholders and document what must be verified.

Do not overwrite user files, install global system software, purchase services/assets, create paid cloud resources, or accept paid terms without explicit user approval. Stay strictly within the **€50 additional-cost budget ceiling** (aim for **€0** unless the user explicitly approves an expense). Ask before any destructive operation.

Use Git from the beginning. Make small, logical commits if Git access is available. Do not commit secrets, API keys, credentials, or private user data.

Prefer stable, maintainable solutions over clever abstractions. Avoid unnecessary npm dependencies that bloat browser bundle size.

---

# 2. Product vision

Create a complete, geographically grounded, zero-install 3D browser recreation of Gera in which any player can open a URL and:

- Explore the city from a classic isometric camera.
- Rotate the camera through four fixed orientations: `0°`, `90°`, `180°`, and `270°`.
- Switch between three discrete zoom levels.
- Switch between day and night lighting.
- Select and manually drive a tram.
- Operate doors and observe passenger boarding/alighting.
- Observe and manage multiple trams operating simultaneously across the network.
- View lines, routes, stops, timetables, delays, and service disruptions.
- Switch seamlessly between **Driver Mode** and **Network Management Mode** within the same live simulation.
- Save and resume progress locally in the browser without creating an account.

The city is the simulation environment, not merely a decorative backdrop.

The game should evoke the readability, atmosphere, and visual language of classic isometric strategy games such as *Desperados 1* and *Commandos*. Do **not** copy copyrighted assets, maps, characters, UI artwork, or textures. Create 100% original assets in Blender inspired by the broad visual characteristics: hand-authored/stylized textures, readable silhouettes, warm environmental colors, detailed but economical geometry, and a fixed orthographic isometric camera.

## 2.1 Visual principles

- True 3D environment rendered in Babylon.js, not a flat 2D pre-rendered background.
- Orthographic isometric camera with approximately `45°` downward tilt.
- Four fixed camera yaw rotations, each `90°` apart (`0°`, `90°`, `180°`, `270°`).
- Three discrete zoom presets: city overview, district view, street-level detail.
- Buildings, vehicles, tracks, vegetation, and street furniture are real 3D objects exported from Blender as `.glb` or procedurally generated into optimized Babylon.js meshes.
- Use stylized, authored materials and textures rather than attempting Google Earth photorealism.
- Ensure track geometry, switches, stops, and tram positions remain clearly readable at all three zoom levels.
- Provide a functional night mode with streetlights, building window illumination, and tram headlights/interior lights while keeping tracks and trams clearly visible.
- Keep UI crisp, clear, and unobtrusive in a classic strategy-game style, optimized for **1920 × 1080** initially and structured to become responsive across screen sizes later.

---

# 3. Technical decisions

## 3.1 Fixed browser-native requirements

Establish these decisions as fixed architectural constraints:

1. **Browser only:** Players open a URL in Chrome, Edge, or Firefox and start playing immediately — no installer, no desktop wrapper, no Unity, no Godot.
2. **No mandatory account:** The initial game runs completely without registration or login.
3. **No dedicated backend:** All city simulation, tram physics, timetables, and routing run locally in the player's browser.
4. **Local save games:** Persist save games and user settings locally in browser storage via **IndexedDB** (with versioned schemas and JSON export/import optional later).
5. **Static web hosting:** Deliver all application bundles, processed city tiles, and `.glb` assets as static files via free static hosting such as **Cloudflare Pages** or **GitHub Pages**.
6. **Rendering baseline:** Target **WebGL 2** as the mandatory baseline for broad browser/hardware compatibility, with **WebGPU** structured as an optional progressive enhancement behind engine initialization flags.
7. **Budget ceiling:** Keep total additional project costs at or below **€50** (prefer **€0** using Babylon.js, TypeScript, Vite, Blender, QGIS, OpenStreetMap, free official open geodata, and free static hosting).

Use **TypeScript (strict mode)** for all game and simulation logic, **Vite** for fast local development and static production builds, **HTML/CSS/TypeScript UI overlay** (or lightweight DOM components) for crisp classic strategy-game HUD panels over the Babylon.js canvas, and **Vitest** (or equivalent fast TypeScript test runner) for automated unit tests.

Do not introduce a runtime database server. Store city/network data in portable, version-controlled static JSON / GeoJSON / compact binary tile files fetched on demand by the browser.

## 3.2 Browser architecture overview

```text
Web Browser (Chrome, Edge, Firefox — WebGL 2 baseline, optional WebGPU)
├── Babylon.js        → 3D rendering, orthographic camera, lighting, instancing, animation
├── TypeScript        → Tram simulation, track graph, timetables, traffic, game modes
├── HTML/CSS UI       → Classic strategy HUD, driver controls, network overview, timetable panels
├── IndexedDB         → Local save games and user settings (no account / no backend)
└── Static Assets     → Blender .glb packages + tiled city/track JSON/binary files
                          served via Cloudflare Pages or GitHub Pages
```

## 3.3 Suggested modular codebase architecture

Keep systems cleanly separated by responsibility under `src/`:

- `world`: Geographic coordinate conversion, city spatial tile index, terrain, and progressive tile loading/unloading.
- `geoImport`: Offline/runtime loaders and schema validators for processed Gera geodata and tile manifests.
- `rendering`: Babylon.js scene setup, generated meshes, `.glb` asset caching, material pooling, instancing/thin instances, LOD, and day/night lighting.
- `camera`: Orthographic isometric camera controller (4 rotations, 3 zoom presets, pan, follow mode, city bounds).
- `track`: Directed track graph, segments, nodes, switches, signals, and block reservations.
- `transit`: Lines (1, 2, 3), route patterns, stops, trips, timetables, and service calendars.
- `vehicles`: Tram movement kinematics, vehicle specifications, doors, passenger counts, and operating modes.
- `traffic`: Optional road vehicles and pedestrian simulation (introduced in later milestones).
- `simulation`: Deterministic simulation clock, pause, time scales (`1×`, `2×`, `5×`, `10×`), and fixed-step updates.
- `gameModes`: Driver Mode and Network Management Mode state and transitions over the shared simulation.
- `ui`: HUD, route map, timetable views, vehicle/stop inspection panels, and settings.
- `audio`: Web Audio / Babylon.js tram sounds, warning bell, door sounds, city ambience, and UI feedback.
- `saveLoad`: IndexedDB persistence adapter, schema versioning, and settings storage.
- `tools`: Offline Node.js/TypeScript or Python/QGIS pipeline scripts, data validators, and in-browser debug overlays.

**Decoupling rule:** Pure domain modules (`world` coordinate math & tile indexing, `track`, `transit`, `vehicles` kinematics, `simulation`) must have **zero** direct dependency on Babylon.js or the browser DOM so they can execute deterministically in fast headless unit tests.

## 3.4 Coordinate system

Use **ETRS89 / UTM zone 32N (`EPSG:25832`)** as the projected source coordinate reference system when source data supports it (transforming WGS 84 `EPSG:4326` inputs such as OpenStreetMap into `EPSG:25832` during offline processing).

Convert projected coordinates to a **local world origin close to Gera** in meters:
- `+X` = Easting offset from the Gera local origin (meters)
- `+Z` = Northing offset from the Gera local origin (meters)
- `+Y` = Elevation offset (meters, `0` baseline until terrain elevation is integrated)

Never use raw latitude/longitude values directly as 3D X/Z coordinates.

Verify and document Babylon.js coordinate handedness consistency with Blender glTF/GLB exports so meshes, roads, buildings, and tracks align cleanly without mirrored axes.

Create automated unit tests for coordinate conversion, origin offsets, metric distances, and round-trip precision.

## 3.5 City tiling, progressive loading, and levels of detail

A browser game cannot load every building, road, tram, and tree in Gera simultaneously. The entire official municipal area of Gera must be represented in the project's geographic index, while rendering and memory remain strictly bounded around the camera.

Use a **configurable spatial tile system**. Start with **`500 m × 500 m` tiles** as a tunable default, not a hard-coded assumption — test and adjust based on measured browser memory and draw-call budgets.

Implement:
- City-wide geographic tile manifest (lightweight JSON index loaded at startup).
- Tile metadata, geographic bounds, and versioned static asset URLs.
- **Progressive loading & unloading:** Fetch and instantiate nearby tiles on demand; dispose GPU buffers/meshes of distant unloaded tiles cleanly to prevent browser memory leaks.
- **Three levels of detail (LOD):**
  - **LOD 1 — Distant (City Overview):** Basic building silhouettes/volumes, simplified terrain, primary roads, parks, and readable tram lines.
  - **LOD 2 — Medium (District View):** Simplified recognizable buildings, roofs, trees, and active vehicles.
  - **LOD 3 — Close (Street-Level Detail):** Full facades, windows, doors, stops, street furniture, and local details.
- **Aggressive asset reuse:** Reuse modular Blender building kits, shared materials, texture atlases, and Babylon.js **instancing / thin instances** instead of generating thousands of unique materials and draw calls.
- Shared coordinate reference across all tile boundaries — **no artificial gameplay boundaries** between tiles. Tram routes and simulation operate seamlessly across tile edges.
- **Lightweight off-screen simulation:** Trams outside loaded visual tiles continue simulating in pure TypeScript data structures and bind/unbind Babylon.js visual meshes only when entering visible range.

## 3.6 Blender-to-Babylon.js `.glb` asset workflow

Use **Blender** to author buildings, landmarks, tram models, track elements, stops, trees, vehicles, and street furniture, exporting binary **`.glb`** files (glTF 2.0) containing geometry, materials, textures, and animations:

- Standardize scale at `1 Blender unit = 1 meter`, with clean origins and applied transforms.
- Use shared stylized texture atlases and power-of-two dimensions sized appropriately for web delivery.
- Validate exported `.glb` files in Babylon.js Sandbox or an automated asset validator script for polygon budgets, material count, missing textures, and file size.
- Evaluate standard glTF compression (e.g., Meshopt / Draco / KTX2 textures) once city tile asset sizes grow in later milestones.

---

# 4. Geographic reconstruction of Gera

The intended geographic scope is the **entire official municipal area of Gera**, not just the city center.

The city data pipeline is a foundational component. Build it cleanly before producing large quantities of hand-authored city content.

## 4.1 Candidate data sources

Investigate and document:
- **OpenStreetMap (OSM):** Roads, paths, building footprints, land use, water features (White Elster river), parks, and available rail/tram features.
- **Official Thuringia & municipal geoportals (e.g., Geoportal Thüringen / TLBG):** Municipal boundary, digital elevation models (DGM), building data, and orthophotos where licensing permits.
- **City of Gera municipal open data / planning data:** Where publicly available and license-compatible.
- **GVB (Verkehrs- und Betriebsgesellschaft Gera mbH) / VMT official information:** Authoritative tram lines 1, 2, and 3, stop lists, service patterns, and timetables (or official open GTFS feeds if available).
- **Other authoritative public sources:** Where necessary and legally reusable.

For each source, record in `DATA_SOURCES.md`:
- Dataset name and provider.
- Download date and version.
- Coordinate reference system.
- Coverage and known gaps.
- License and attribution obligations.
- Permitted use in a free/hobby/commercial browser game.
- Whether public static web redistribution and modification are allowed.

Do not assume that a publicly viewable map or web portal permits downloading, transforming, or hosting data on a public website.

## 4.2 Google Maps / Google 3D policy & optional runtime visual layer

- **Optional Runtime Google Maps Satellite Layer (User Requirement, 2026-12-18):** The player may optionally enable live **Google Maps Map Tiles API** (`satellite`) ground imagery at runtime via a locally provided API key (loaded from gitignored `.env.local` as `VITE_GOOGLE_MAPS_API_KEY` or entered in the in-game Settings modal and stored locally in IndexedDB).
- **Zero Secrets in Git:** Never commit an API key into source code, documentation, or static build artifacts. Warn the user to restrict any key by HTTP referrer and daily quota in Google Cloud Console to stay within the **€50** budget ceiling.
- **Strict ToS Compliance & Fallback:** Never scrape Google Maps, extract Google 3D meshes, bypass access controls, or save Google imagery into permanent static game assets. Always display required `© Google` attribution when the live layer is active, and fall back gracefully to the stylized open-data terrain when no key is configured or the Map Tiles API is disabled.
- **Official Thuringia LoD2 3D Buildings (User Requirement, 2026-12-18):** Incorporate the official free Thuringia TLBG LoD2 CityGML 3D building dataset (`ETRS89_UTM32 * DE_DHHN2016_NH`, `© GDI-Th`, CC BY 4.0) supplied in `external sources/` into the repeatable offline tile pipeline so complex landmarks (including **Gera Arcaden**, **Hauptbahnhof**, **Theater**, **St. Johanniskirche**, and authentic pitched/gable/hipped roofs across Gera) render with true 3D LoD2 geometry.

## 4.2.1 Camera navigation requirement (User Requirement, 2026-12-18)

- The user must be able to **drag smoothly across the entire municipal map of Gera** using standard left-click drag (as well as right-click / middle-click drag) and keyboard panning, clamped to the full municipal map bounds rather than only the inner tram track bounds.

## 4.3 Repeatable city generation pipeline

Build a repeatable offline pipeline (using QGIS and version-controlled scripts in `tools/`):

1. Acquire source datasets and preserve untouched original files in `data/raw/` (excluded from Git by default).
2. Validate source CRS and reproject to `EPSG:25832`, then convert to the local Gera meter coordinate system.
3. Clip and index data to the official Gera municipal boundary.
4. Clean and normalize geometry (self-intersections, duplicate nodes, road/building alignment).
5. Partition features into the configurable spatial tile grid (`500 m × 500 m` default).
6. Generate initial road surfaces, paths, parks, water bodies, and procedural building volumes/footprints from available attributes.
7. Export compact, web-ready static tile files (documented JSON / GeoJSON / binary format) and `.glb` meshes into `public/data/` (or build output).
8. Validate tile boundaries, coordinate alignment, byte sizes, and object/triangle counts automatically.

Do not hand-place thousands of buildings. Generate the broad city procedurally/modularly and reserve manual Blender modeling for distinctive Gera landmarks, key junctions, and authentic tram rolling stock.

The first generated city area should be intentionally simple. Geographic accuracy is more important than visual richness in early milestones.

---

# 5. Tram network and transit simulation

The real Gera tram network operates **lines 1, 2, and 3** (GVB). Reconstruct their current routes from official GVB publications and authoritative sources.

Do **not** rely on memory, search snippets, or invented stop lists. Timetables and route patterns can change; always record the date of verification in project documentation.

## 5.1 Separate infrastructure from services

Model these as distinct TypeScript domain concepts:

- **Track network:** Physical rails, connections, switches, signals, and exclusive blocks.
- **Line:** Public-facing service identifier (`1`, `2`, `3`, line color, display metadata).
- **Route pattern:** Ordered sequence of directed track segment references and stops in one direction (supporting route variants where applicable).
- **Trip:** A scheduled instance of a route pattern.
- **Timetable:** Planned departure/arrival times and service calendars.
- **Vehicle:** A tram assigned to a trip or controlled manually.

Multiple lines must share the same physical track segments (for example through central Gera corridors such as Heinrichstraße) without duplicating track geometry.

## 5.2 Track graph

Represent the track network as a **directed graph** in TypeScript.

- A **TrackNode** represents a connection, junction, switch, or endpoint.
- A **TrackSegment** connects two nodes and stores geometry and operational properties:
  - Stable unique `id`.
  - `startNodeId` and `endNodeId`.
  - Centerline geometry (sampled polyline or spline control points in local meters).
  - `lengthMeters`.
  - Permitted traversal directions.
  - `maxSpeedMetersPerSecond`.
  - Track type (single, double, loop, depot, crossing).
  - Connected outgoing/incoming segment references.
  - Optional `blockId` / reservation group ID.
  - Optional stop, signal, or speed-restriction references.

Use the sampled centerline/spline for 3D track mesh generation and vehicle world transforms, while keeping the graph as the single source of truth for connectivity and routing.

## 5.3 Switches, signals, and collision prevention

Implement a clean block/route reservation system before introducing multi-tram traffic:

- A tram reserves the next exclusive track block before entering it.
- A conflicting tram cannot reserve the same block in an incompatible direction or crossing path.
- Switches have explicit states and permitted movements.
- Signals reflect reservation and route state visually and logically.
- Trams brake and stop safely before an unavailable block or red signal.
- Deadlocks are detected or prevented using a simple, documented policy.

Build a robust, extensible foundation rather than full railway interlocking complexity in early milestones.

## 5.4 Tram movement

Use **distance along the active track segment** (`distanceAlongSegmentMeters`) as the primary movement state variable so trams never drift off the rails.

Each vehicle tracks:
- Current speed, target speed, acceleration, service braking, emergency braking, and maximum speed (all in SI units `m/s`, `m/s²`).
- Current `segmentId`, `distanceAlongSegmentMeters`, and `direction`.
- Current route pattern, active trip, and next stop.
- Door state (`closed`, `opening`, `open`, `closing`, active side).
- Passenger count and vehicle capacity.
- Operating mode (`manual`, `automatic`, `stopped`, `disabled`).

Movement must run on elapsed simulation time (`simDeltaSeconds`) with deterministic physics-like kinematics, independent of browser rendering frame rate (`requestAnimationFrame` jitter). Implement safe stopping distance calculations and enforce speed limits. Keep tram specs configurable per vehicle type.

## 5.5 Stops and passenger handling

Each stop stores:
- Stable `id` and official `name`.
- Geographic position (`EPSG:25832` + local meters).
- Track segment reference and `distanceAlongSegmentMeters`.
- Platform geometry and boarding side (`left`, `right`, `both`).
- Served route patterns.
- Dwell-time configuration.

At a stop, automatic mode should:
1. Approach at a safe speed.
2. Stop within configurable positional tolerance.
3. Open doors on the correct platform side.
4. Simulate passenger boarding/alighting exchange.
5. Close doors.
6. Depart according to the timetable and signal clearance.

Start with simple passenger counts and dwell-time rules; detailed animated pedestrians are later work.

## 5.6 Timetable and simulation clock

Implement a deterministic browser simulation clock supporting:
- Pause (`0×`) and configurable speed multipliers (`1×`, `2×`, `5×`, `10×`).
- Time-of-day display (synchronized with day/night lighting).
- Trip dispatch, completion, schedule adherence, and delay calculation.
- Service calendar abstraction (weekdays, weekends, holidays/exceptions).

Use verified official GVB timetables only where licensing permits public static web redistribution; otherwise create clearly labeled **prototype schedules** and document them explicitly.

---

# 6. Game modes

Both game modes operate on the **exact same live in-browser simulation state**. Switching modes must never reload the page or reset active vehicles.

## 6.1 Driver Mode

The player selects a tram and takes manual control.

Minimum controls (keyboard + clickable HUD controls, configurable bindings):
- Accelerate.
- Service brake.
- Emergency brake.
- Direction selection (forward / reverse where safe).
- Door open / close.
- Bell / warning signal.
- Camera follow selected tram.
- Return to Network Management Mode.

HUD displays: current speed (`km/h`), speed limit / target speed, current line and trip, next stop and distance to stop, upcoming signal/switch state, door state, and timetable delay.

Manual trams must still obey track connectivity, speed restrictions, door interlocks, and block reservations.

## 6.2 Network Management Mode

The player observes and manages all active tram services across Gera.

Minimum functions:
- Select any active tram in 3D view or from the fleet list.
- Display all active trams and their current status.
- Highlight a selected line (`1`, `2`, `3`) and its route on the city view / mini-map.
- Show next stop, timetable adherence, delays, and stopped/blocked vehicles.
- Switch a selected tram between automatic and manual operation where safe.
- Open stop or line/route information panels.
- Pause and adjust simulation speed.

Do not implement an economy system or campaign/missions in the early milestones.

---

# 7. Camera, graphics, lighting, and audio

## 7.1 Isometric camera controller (Babylon.js)

Implement one reusable orthographic camera controller:
- **Orthographic projection** (`Camera.ORTHOGRAPHIC_CAMERA`).
- Approximately **`45°` downward tilt**.
- **Four fixed yaw orientations:** `0°`, `90°`, `180°`, and `270°`.
- **Three configurable discrete zoom presets:** city overview, district view, street-level detail.
- Smooth, deterministic keyboard and mouse panning + optional edge-scroll / drag-pan.
- Optional **follow-selected-tram** mode.
- Bounds clamping based on loaded city extents.
- Correct orthographic frustum recalculation on viewport resize (targeting `1920 × 1080` initially, responsive later).

Camera rotation is strictly visual and must never alter world coordinates, track topology, or tram routing logic.

## 7.2 Visual style

Create an original classic isometric strategy aesthetic:
- Readable silhouettes at all three zoom presets.
- Stylized, geographically grounded European/Thuringian buildings.
- Hand-authored or carefully styled textures with warm, slightly muted palettes.
- Strong visual contrast between asphalt roads, sidewalks, tram rails, greenery, and water.
- Recognizable custom Blender landmarks in central Gera combined with economical, instanced modular background buildings.
- High tram legibility and route clarity.

Do not use copyrighted *Desperados* or *Commandos* assets.

## 7.3 Day/night lighting (WebGL 2 friendly)

Create a time-of-day lighting controller designed for smooth WebGL 2 browser performance:
- Directional sun/moon light with controlled shadow frustum around the orthographic view.
- Hemispheric ambient light and subtle sky/fog/clear-color transitions.
- Emissive building window textures/materials toggled or modulated at dusk/night.
- Streetlights implemented efficiently (emissive fixtures, light pools/decals, or selective pooled point lights so WebGL 2 shader light limits are never exceeded).
- Tram headlights and warm interior glow.

Night mode must remain atmospheric yet clearly readable so tracks, stops, and trams remain easy to follow.

## 7.4 Audio

Use the Web Audio API / Babylon.js Audio Engine (respecting browser autoplay policies — initialize/unlock audio cleanly on first user interaction) for tram traction hum, bell, doors, ambient city sound, and subtle UI clicks in later milestones.

---

# 8. First playable vertical slice (Central Gera prototype)

Before expanding to the entire municipality of Gera, prove the complete browser architecture on a verified central Gera test area.

## 8.1 Proposed initial test area

Central Gera around:
- **Heinrichstraße** (central tram interchange)
- **Gera Hauptbahnhof**
- **Theater** and immediately surrounding streets

Treat this as a proposed test area. Verify actual track alignments, stops, and line assignments from authoritative GVB sources before encoding them.

## 8.2 Vertical slice acceptance criteria (Completed across M1–M4)

The vertical slice is accepted only when:
- `npm run build` produces a clean static Vite production bundle with zero TypeScript errors.
- The game loads and runs cleanly at `1920 × 1080` in Chrome, Edge, and Firefox using WebGL 2.
- Prototype city geometry aligns accurately with its verified source geographic coordinates.
- The orthographic camera rotates smoothly through all four orientations (`0°`, `90°`, `180°`, `270°`) and all three zoom presets.
- Day/night toggle visibly updates scene lighting while keeping rails and trams readable.
- At least one tram follows the verified track graph without drifting off the rails.
- Manual acceleration, service/emergency braking, and door controls work cleanly.
- One automatic test trip travels between at least two verified stops and performs a proper dwell.
- A minimal network overview displays the tram and its route.
- Automated Vitest suites pass for coordinate conversion, track graph connectivity, movement kinematics, and stopping behavior (or any failures are explicitly documented).

Do not claim the complete city of Gera or all three real lines are finished at the vertical-slice stage.

---

# 9. Development roadmap

Follow this browser-native milestone sequence strictly. Complete, verify, and report each milestone before advancing.

### M0 — Repository & browser technical foundation
- Inspect local machine (Node.js, npm, Git, Blender, installed browsers).
- Initialize Git repository, `README.md`, `PROJECT_STATUS.md`, `DATA_SOURCES.md`, coding/test conventions, and browser-architecture ADR.
- Scaffold the **Vite + TypeScript + Babylon.js (WebGL 2)** application and **Vitest** test setup.
- Verify clean TypeScript compilation, unit test execution, and static production build (`dist/`).

### M1 — Empty browser game with isometric camera
- Implement the Babylon.js WebGL 2 canvas (with optional WebGPU detection hook) targeting `1920 × 1080`.
- Implement the orthographic isometric camera (`~45°` tilt, `0°/90°/180°/270°` rotations, 3 discrete zoom presets, keyboard/mouse pan, bounds).
- Add placeholder reference ground grid, basic directional/hemispheric lighting, and minimal day/night lighting toggle.
- Add minimal HUD overlay showing camera orientation, zoom level, and FPS/draw-call debug readout.

### M2 — Small, recognizable section of Gera
- Implement and unit-test the `EPSG:25832` -> local Gera meter coordinate converter.
- Verify licenses and acquire a small real dataset for central Gera (Heinrichstraße / Hauptbahnhof / Theater) and log it in `DATA_SOURCES.md`.
- Build the initial repeatable QGIS/script import pipeline exporting web-ready tile JSON / `.glb` assets.
- Render geographically aligned streets, footprints, and stylized basic 3D building volumes in the browser.

### M3 — First functional tram and tracks
- Verify central Gera track geometry and stops against authoritative GVB sources.
- Implement the directed track graph (`TrackNode`, `TrackSegment`, centerline sampling) and track rendering.
- Import a clearly labeled placeholder tram `.glb` (authored in Blender) and bind it to distance-along-segment positioning.
- Add automated tests for track graph connectivity, length accuracy, and rail-locked movement.

### M4 — Manual driving, stops, and vertical slice completion
- Implement manual tram controls (accelerate, service brake, emergency brake, direction, doors, bell) and Driver Mode HUD.
- Implement verified stops, door side rules, dwell behavior, and one automatic test trip between at least two verified stops.
- Add minimal Network Management overview showing the tram and route.
- Verify full vertical slice acceptance criteria in Chrome/Edge/Firefox.

### M5 — Real tram lines 1, 2, and 3
- Verify and reconstruct complete physical track infrastructure (junctions, switches, loops, depot connections, signals, blocks).
- Verify and encode real Gera **lines 1, 2, and 3** (both directions and route variants where applicable).
- Implement block reservations, switch states, collision prevention, and deadlock handling with automated tests.
- Validate shared track corridors across all three lines.

### M6 — Full city, traffic, and network management
- Acquire and process the official Gera municipal boundary and full city street/building/land-use/river datasets.
- Implement progressive spatial tile streaming (`500 m × 500 m` tunable default), 3-level LOD, and Babylon.js instancing/thin instances with memory disposal verification.
- Expand Network Management Mode (multi-tram fleet view, line highlighting, delay tracking, auto/manual switching, stop/route panels).
- Introduce lightweight road traffic and optional ambient pedestrians where performance budgets allow.

### M7 — Timetables, passengers, day/night, visual polish, and static deployment
- Finalize authentic Blender tram models, distinctive Gera landmarks, stylized building kits/materials, vegetation, and Web Audio soundscape.
- Complete timetables (verified open data or clearly labeled prototype schedules), passenger demand/exchange, and full day/night lighting polish.
- Implement **IndexedDB** save/load and settings persistence.
- Add responsive screen-size support beyond `1920 × 1080`, profile WebGL 2 performance & optional WebGPU path, run cross-browser QA, and deploy static bundle to **Cloudflare Pages** or **GitHub Pages**.

---

# 10. Browser performance, memory, and quality requirements

Target smooth, playable frame rates (target 60 FPS, minimum playable 30+ FPS) at **1920 × 1080** on a typical modern desktop browser using **WebGL 2** without requiring a high-end discrete GPU.

Measure and track from M1 onward:
- Frame rate (FPS) and CPU/GPU frame time.
- WebGL draw calls and active triangle/vertex count.
- JavaScript heap usage and GPU texture/buffer memory (including leak checks across repeated tile load/unload cycles).
- Initial page download size (gzipped JS/CSS + startup manifest) and per-tile `.glb`/JSON transfer size.
- Tile load/parse latency (no visible frame freezes when panning).
- Number of simultaneously simulated trams.

Browser optimization techniques to apply progressively (do not over-optimize before establishing a baseline on the first tile):
- Spatial tile streaming with clean `dispose()` of unloaded meshes, geometries, and unused textures.
- Three-level LOD for buildings and vegetation.
- Babylon.js thin instances / mesh instancing and static tile mesh merging.
- Shared materials and texture atlases to keep draw calls low.
- Compact static asset formats and optional mesh/texture compression.
- Object pooling for dynamic entities and lightweight data-only simulation for off-screen trams.
- Optional Web Worker offloading only if profiling proves heavy tile parsing or simulation causes main-thread stutters.

---

# 11. Budget, data, and licensing requirements

## 11.1 Hobby project budget ceiling (€50 maximum)

Total additional cash expenditure for the entire project must **not exceed €50** (excluding the user's existing PC and existing Gemini Pro / Antigravity plan).

Default expected costs:
- **Babylon.js, TypeScript, Vite, Vitest:** €0 (open source)
- **Blender:** €0 (open source)
- **QGIS:** €0 (open source)
- **Git / GitHub:** €0
- **OpenStreetMap & open official geodata:** €0 license fee (attribution/license obligations still apply)
- **Static hosting (Cloudflare Pages / GitHub Pages):** €0 on free tiers (respect bandwidth/file-size limits)

Never recommend or adopt paid APIs, metered map tile services, paid backend servers, or commercial asset packs without explicit user approval and clear proof the purchase fits inside the €50 total ceiling.

## 11.2 Data provenance and licensing (`DATA_SOURCES.md`)

Because this is a real-world city recreation hosted as a static web application, maintain a strict `DATA_SOURCES.md` file.

For every imported dataset or external asset, document:
- Source and provider.
- Exact license and URL.
- Required attribution text (also surfaced in the game's Credits/About UI).
- Date obtained and version/checksum.
- Modifications performed.
- Static web redistribution restrictions.

For OpenStreetMap-derived data, comply with applicable ODbL attribution and share-alike rules. Do not assume combining datasets removes license obligations. Verify official Thuringia/Gera geodata terms for public browser-game hosting before bundling derived data. Never extract or host Google Maps or Google 3D Tiles assets.

---

# 12. First task to execute now

Start with **Milestone M0 only**.

1. Inspect the local machine, workspace, and installed tools (`node`, `npm`, `git`, `blender`, browsers). Do not install global software without asking.
2. Produce a concise M0 implementation plan.
3. Establish the clean browser-native repository structure and Git configuration (`.gitignore`, `.gitattributes` with Git LFS for `.blend`/`.glb`/textures).
4. Create or update `README.md`, `PROJECT_STATUS.md`, `DATA_SOURCES.md`, coding/test conventions, and an Architecture Decision Record documenting the browser-only stack (Babylon.js, TypeScript, Vite, WebGL 2 baseline / optional WebGPU, `EPSG:25832` -> local meters, 500 m progressive tile streaming, directed track graph, IndexedDB persistence, static hosting, and €50 budget cap).
5. Ask for user approval before running `npm install` (or creating packages), then scaffold the minimal **Vite + TypeScript + Babylon.js + Vitest** project.
6. Verify TypeScript strict type checking (`tsc --noEmit`), a passing Vitest smoke test, and a clean static production build (`npm run build` -> `dist/`).
7. Report exact results and ask for approval before moving to **Milestone M1 (Empty browser game with isometric camera)**.

Do not start generating the city of Gera yet. Do not invent tram routes or stop positions. Do not create placeholder gameplay features outside M0. The purpose of M0 is to establish a clean, reproducible browser-game foundation.

---

# 13. Required response format after each milestone

At the end of each milestone, report:

- **Completed:** Exact files, systems, and features created.
- **Verified:** Tests, builds, and browser/manual checks actually performed.
- **Not verified:** Features that exist but have not been tested.
- **Blocked:** Missing software, data, access, or user decisions.
- **Risks:** Browser performance, memory, bundle size, licensing, or architecture concerns.
- **Next milestone:** Proposed next tasks.
- **User action required:** Only concrete actions the user must perform.

Be honest about incomplete work. Never describe a mock-up as a functioning simulation or a small test area as the complete city.

# End of master brief
