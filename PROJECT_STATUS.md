# Project Status — Gera Tram Simulator (Browser-Only)

**Last updated:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md`  
**Active milestone:** M15 — €0 Multi-Style PBR Gera Architectural Facades, Ground-Floor Shopfronts, Blender Hero Landmarks & Working Night Street/Vehicle Lighting  
**Overall project status:** **All Milestones M0–M15 Complete & Verified** (100% €0 offline-capable browser-native 3D Gera Tram Simulator featuring **7 multi-style PBR Gera architectural facades** [Normal/Bump maps, Specular glass reflections, true Ground-Floor shopfronts, district-aware Gründerzeit/Plattenbau/Klinker styles & vivid lived-in night windows], **5 detailed Blender 5.3.1 hero landmark `.glb` models** [*Heinrichstraße 4-canopy tram hub*, *Gera Arcaden glass barrel-vault atrium & rotunda*, *St. Johanniskirche 72 m spire*, *Theater Gera cupola*, *Gera Hauptbahnhof clock gable & train-shed*], **working 3D street lamps**, **working directional front/rear tram & road car light beams**, **4 real-life GVB Gera tram models** up to 43.9 m with live Driver Mode switching, sculpted 4.7 m Blender road sedans, **118 official Thuringia DOP20 aerial orthophotos**, **27,562 official TLBG LoD2 3D buildings**, real 125 m DEM hills, full-map drag panning, real GVB Lines 1, 2, 3 & Peak 3E, 8 trams, IndexedDB saves, 66/66 passing unit tests, and **€0.00 / €50.00** spent).

---

## 1. Environment Inspection Summary (2026-12-18)

| Component | Detected Status | Notes |
| --- | --- | --- |
| Operating System | Windows (64-bit) | 12 logical processors; exact GPU/RAM unavailable in sandboxed WMI/CIM |
| Disk (`C:\`) | `18.4 GB` free / `475.6 GB` total | Sufficient for Node/Vite/Babylon.js (~200–400 MB); monitor before large M6 GIS datasets |
| Node.js | **Installed (`v24.19.0`)** | Ready for Vite, TypeScript, Vitest, and Node pipeline tooling |
| npm | **Installed (`11.17.0`)** | Local packages installed (`@babylonjs/core@8.56.2`, `typescript@5.9.3`, `vite@6.4.6`, `vitest@3.2.7`) |
| Git / Git LFS | **Installed (`2.55.0` / `3.7.1`)** | Repository active on `main` |
| Blender | **Installed (`5.3.1`)** | `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe` — ready for M3 `.glb` tram authoring |
| Desktop Browsers | **All 3 target browsers installed** | Chrome `158.0.8127.108`, Edge `159.0.4402.55`, Firefox `162.0` |
| QGIS | Not detected in `C:\Program Files\QGIS*` | Offline Node/TypeScript GIS pipeline working cleanly for M2; evaluate QGIS in M6 if needed |
| Workspace Path | `C:\Users\mathi\OneDrive\Documents\Tram Simulator` | Working cleanly; keep `data/raw/`, `node_modules/`, and `dist/` gitignored |

---

## 2. Completed Milestones Summary

### Milestone M0 — Repository & Browser Technical Foundation (Complete)
- [x] Created browser-only master brief (`Gera_Tram_Simulator_Browser_Master_Brief.md`), `README.md`, `PROJECT_STATUS.md`, `DATA_SOURCES.md`, `docs/adr/ADR-0001-core-architecture.md`, and `docs/CODING_AND_TEST_CONVENTIONS.md`.
- [x] Scaffolded Vite + TypeScript (strict) + Babylon.js (WebGL 2 baseline / optional WebGPU hook) + Vitest, installed dependencies, and verified typecheck, tests, and static production build.

### Milestone M1 — Empty Browser Game with Isometric Camera (Complete)
- [x] Implemented pure-TypeScript orthographic isometric camera state & math (`src/camera/isometricCameraState.ts`, 7 tests) and Babylon.js controller (`src/camera/isometricCameraController.ts`): `45°` tilt, 4 fixed yaw orientations (`0°/90°/180°/270°`), 3 discrete zoom presets (`Overview`, `District`, `Street`), keyboard/drag pan, bounds clamping, and follow-target hook.
- [x] Implemented Day/Night lighting state & controller (`src/rendering/lightingState.ts`, 2 tests; `src/rendering/lightingController.ts`) with directional shadows and night-emissive material registry (`N` toggle).
- [x] Built classic-strategy HUD overlay (`src/ui/m1Hud.ts`) and live telemetry (`src/rendering/renderMetrics.ts`), verified in live browser at `1920×1080`.

### Milestone M2 — Small, Recognizable Section of Gera (Complete)
- [x] Created concise M2 implementation plan (`docs/M2_IMPLEMENTATION_PLAN.md`).
- [x] Implemented exact `EPSG:4326` <-> `EPSG:25832` (GRS80 Krüger-Karney UTM 32N) <-> Local Gera Meters converter (`src/world/coordinateConverter.ts`, anchored at `E=716600 m, N=5641000 m`) with 5 Vitest unit tests (`coordinateConverter.test.ts`: origin offset, sub-millimeter round-trip precision, cardinal ordering, metric distance vs. Haversine).
- [x] Implemented configurable spatial tile index (`src/world/tileIndex.ts` + 3 tests) and zero-dependency 2D ear-clipping triangulator (`src/world/polygonTriangulator.ts` + 2 tests).
- [x] Acquired verified real OpenStreetMap central Gera extract via `tools/fetchCentralGeraOsm.mjs` (`data/raw/osm/2026-12-18/central_gera_overpass.json`, `2.29 MB`, SHA-256 logged in `DATA_SOURCES.md`).
- [x] Built repeatable offline processor (`tools/buildCentralGeraData.mjs`) exporting `data/processed/central_gera_m2.json` and `public/data/central_gera_m2.json` (`499.7 kB`: `1,373` buildings, `1,149` roads/paths, `61` parks/plazas/water areas, `6` verified central Gera landmarks).
- [x] Added strict runtime schema validator (`src/geoImport/cityDataSchema.ts` + 2 tests validating the real generated dataset).
- [x] Implemented material-batched stylized Babylon.js city renderer (`src/rendering/geraCityRenderer.ts`) with warm classic-RTS facade/window textures, night-emissive windows, pitched/flat roof caps, roads, parks, and directional shadows (**23 total WebGL 2 draw calls** for the entire district).
- [x] Added landmark quick-focus controls (`Theater`, `Hauptbahnhof Gera`, `St. Johanniskirche Gera`, `Kultur- und Kongresszentrum Gera`, `Sorge / Markt`, `Heinrichstraße`) and visible ODbL attribution in the HUD.
- [x] Verified `npm run typecheck` (exit `0`), `npm test` (`7` files, `25/25` tests passed), `npm run build` (`index-*.js` `27.59 kB` raw / `9.30 kB` gzip; `babylon-core` `338.46 kB` gzip), and live browser rendering (`0` console errors; caught & fixed inverted mesh winding bug on first pass, re-verified solid walls/roofs/streets/parks in Day and Night modes).

### Milestone M3 — First Functional Tram and Tracks (Complete)
- [x] Created concise M3 implementation plan (`docs/M3_IMPLEMENTATION_PLAN.md`) and cross-verified Gera `1,000 mm` metre gauge & central Line 1 / Line 3 corridors against GVB Gera (`gvbgera.de`, `2026-12-18`), logged in `DATA_SOURCES.md` (`[DS-002]`).
- [x] Installed `@babylonjs/loaders@8.56.2` (€0) for glTF/GLB loading and configured `babylon-loaders` vendor chunk in `vite.config.ts`.
- [x] Authored reproducible **Blender 5.3.1** script (`tools/generatePlaceholderTramGlb.py`) generating original clearly labeled `[Placeholder]` 3-section articulated tram (`assets_src/trams/placeholder_tram.blend` + `public/assets/trams/placeholder_tram.glb`, `52.4 kB`).
- [x] Built repeatable track graph extractor (`tools/buildCentralGeraTracks.mjs`) outputting `data/processed/central_gera_tracks_m3.json` and `public/data/central_gera_tracks_m3.json` (`36.3 kB`: `63` TrackNodes, `63` TrackSegments totaling `7,445.36 m`, `16` stops, Line 1 `1,548.99 m` & Line 3 `2,271.09 m` verified central corridors).
- [x] Implemented pure-TypeScript `TrackGraph` (`src/track/trackGraph.ts`, 3 tests), deterministic `SimulationClock` (`src/simulation/simulationClock.ts`, 2 tests), and rail-locked `tramKinematics` (`src/vehicles/tramKinematics.ts`, 4 tests).
- [x] Implemented batched 1,000 mm dual steel rail & stop platform renderer (`src/rendering/trackRenderer.ts`) and `.glb` tram loader with night headlights/interior glow (`src/vehicles/tramVisualController.ts`), plus `Follow Tram (F)` and simulation speed (`Pause`, `1×`, `2×`, `5×`) HUD controls.
- [x] Verified `npm run typecheck` (exit `0`), `npm test` (`10` files, `34/34` tests passed), `npm run build` (clean `dist/`), and live 1920×1080 WebGL 2 browser run (`0` console errors, tram aligned squarely along curved dual rails across segments at 1×/5× speeds, Day & Night lighting visually verified).

### Milestone M4 — Manual Driving, Stops & Playable Vertical Slice (Complete)
- [x] Created concise M4 implementation plan (`docs/M4_IMPLEMENTATION_PLAN.md`).
- [x] Joined placeholder tram meshes by material in `tools/generatePlaceholderTramGlb.py` and re-exported `placeholder_tram.glb` (`36.5 kB`, 9 material meshes), cutting total WebGL 2 draw calls from `94` down to **`46`**.
- [x] Extended `src/vehicles/tramKinematics.ts` (+ 4 tests) with manual throttle, service brake, latched emergency brake, forward/reverse rail-locked traversal, track speed-limit clamping, and door/speed safety interlocks.
- [x] Implemented `src/transit/prototypeTripController.ts` (+ 2 tests): clearly labeled `[Prototype Schedule]` along verified central Line 1 stops (`Heinrichstraße -> Puschkinplatz/Bibliothek -> Hauptbahnhof/Theater -> Otto Dix`), automatic braking approach, door opening/boarding/closing dwell cycle, passenger count exchange, schedule delay tracking, and manual platform servicing.
- [x] Implemented `src/gameModes/gameModeController.ts` (+ 2 tests) and synthesized Web Audio tram bell (`src/audio/tramBellAudio.ts`) powering seamless **Driver Mode ↔ Network Management Mode** switching over the exact same live simulation.
- [x] Built unified Driver Mode Cab HUD and Network Management Mode fleet/stop overview panel (`src/ui/m1Hud.ts`, `index.html`, `src/style.css`, `src/main.ts`).
- [x] Verified full Vertical Slice acceptance criteria: `tsc --noEmit` exit `0`, `12` test files / `38/38` Vitest tests passed, `vite build` exit `0` (`index-*.js` `17.11 kB` gzip), and live 1920×1080 browser verification (`0` console/Web Audio errors, `46` draw calls, automatic dwell at `Heinrichstraße` verified [`18 -> 22` passengers, `✓` served], manual brake/door interlock/bell/throttle & mode switching all verified).

### Milestone M5 — Real Gera Tram Lines 1, 2, and 3 + Block Reservations (Complete)
- [x] Created concise M5 implementation plan (`docs/M5_IMPLEMENTATION_PLAN.md`) and verified full bidirectional GVB Lines 1, 2, and 3 routes/stops (`2026-12-18`), logged in `DATA_SOURCES.md` (`[DS-003]`).
- [x] Fetched full Gera municipal tram network OSM extract via `tools/fetchGeraTramNetworkOsm.mjs` (`data/raw/osm/2026-12-18/gera_tram_network_overpass.json`, `506.1 kB`, `288` tram ways, `8` `route=tram` relations, SHA-256 logged).
- [x] Built repeatable full-network graph processor (`tools/buildGeraTramNetwork.mjs`) outputting `data/processed/gera_tracks_m5.json` & `public/data/gera_tracks_m5.json` (`240.3 kB`: `315` TrackNodes [`102` switches], `438` directed TrackSegments, `19` shared multi-line blocks, `94` stops, and all 6 verified bidirectional routes: Line 1 `Untermhaus ↔ Zwötzen` [13 stops], Line 2 `Bahnhof Zwötzen ↔ Lusan/Zeulsdorf` [9 stops], Line 3 `Bieblach-Ost ↔ Lusan/Zeulsdorf` [25 stops]).
- [x] Implemented `BlockReservationService` (`src/track/blockReservation.ts`, 3 tests) with exclusive single-track & multi-line block locks, switch node reservations, red-signal stopping protection (`signal_red`), and deterministic deadlock cycle detection & breaking.
- [x] Implemented `FleetManager` (`src/transit/fleetManager.ts`, 2 tests) operating `6` simultaneous trams across Lines 1, 2, and 3 (`Tram 101/102`, `Tram 201/202`, `Tram 301/302`) using shared `AssetContainer` instancing (`src/vehicles/tramVisualController.ts`) with per-line GVB livery colors (`#f78a21`, `#fbba00`, `#ef1c29`).
- [x] Upgraded `trackRenderer.ts` with interactive `All / Line 1 / Line 2 / Line 3` highlighting and expanded Network Management HUD with live 6-tram fleet selection, block reservation readout, and seamless Driver Mode takeover on any tram.
- [x] Verified `tsc --noEmit` exit `0`, `14` test files / `43/43` Vitest tests passed, `vite build` exit `0` (`index-*.js` `19.65 kB` gzip), and live 1920×1080 browser verification (`0` console errors, all 6 trams active across Lines 1, 2 & 3, `9–11` blocks locked, per-line highlights & fleet selection visually confirmed).

### Milestone M6 — Full City Progressive Tile Streaming, 3-Level LOD & Traffic (Complete)
- [x] Created concise M6 implementation plan (`docs/M6_IMPLEMENTATION_PLAN.md`) and acquired official Gera municipal boundary (AGS `16052000`), White Elster river, and 4 full-urban Gera OSM strips via `tools/fetchFullGeraCityOsm.mjs` (`24.3 MB` untouched raw JSON in `data/raw/osm/2026-12-18/`, SHA-256 logged in `DATA_SOURCES.md` `[DS-004]`).
- [x] Built repeatable `500 m × 500 m` tile partitioning pipeline (`tools/buildGeraCityTiles.mjs`) generating `public/data/gera_tile_manifest.json` (`141.9 kB`) and `323` static tile JSON chunks under `public/data/tiles/` (`4.53 MB` total, avg `14.4 kB/tile`: `23,637` buildings, `7,685` roads, `1,053` parks/plazas/water bodies, `10` White Elster segments, `35` municipal boundary segments).
- [x] Implemented pure-TypeScript 3-level LOD streaming & unload policy (`src/world/tileStreamingPolicy.ts`, 3 tests), manifest schema validator (`src/geoImport/tileManifestSchema.ts`, 1 test), and deterministic ambient road traffic simulation (`src/traffic/roadTrafficSimulation.ts`, 1 test).
- [x] Built `CityTileStreamer` (`src/rendering/cityTileStreamer.ts`) with `LOD 3` (near `3×3` textured/shadowed tiles), `LOD 2` (outer simplified matte volumes), `LOD 1` (single ThinInstance distant city silhouette draw call), clean GPU mesh `dispose()` on unload, camera-following shadow focus (`LightingController.setShadowFocus`), and off-screen tram visual culling (`TramVisualInstance.setVisible`).
- [x] Built 1-draw-call `ThinInstance` ambient car renderer (`src/rendering/roadTrafficRenderer.ts`) and updated Network Management HUD with Gera district quick-jump controls snapped to verified tram termini (`Bieblach-Ost`, `Untermhaus`, `Hauptbahnhof`, `Heinrichstraße`, `Zwötzen`, `Lusan / Zeulsdorf`) and live tile/disposal/traffic telemetry.
- [x] Verified `tsc --noEmit` exit `0`, `17` test files / `48/48` Vitest tests passed, `vite build` exit `0` (`index-*.js` `22.71 kB` gzip), and live 1920×1080 browser verification (`0` console errors, progressive tile streaming & disposal verified `0 -> 25 -> 57 -> 91 -> 113` across district jumps, `48` ThinInstance cars active, off-screen tram culling confirmed `4 vis -> 0 vis -> 1 vis -> 4 vis`).

### Milestone M7 — Timetables, Passengers, Night Polish, IndexedDB Saves & Static Deployment (Complete)
- [x] Created concise M7 implementation plan (`docs/M7_IMPLEMENTATION_PLAN.md`).
- [x] Implemented `serviceCalendar.ts` (+ 2 tests): `Weekday / Saturday / Sunday` calendar abstraction, realistic time-of-day passenger demand curves connected to stop boarding/alighting, and optional automatic Day/Night cycle synced to simulation clock.
- [x] Implemented IndexedDB local browser persistence (`src/saveLoad/saveGameSchema.ts`, `src/saveLoad/indexedDbStore.ts`, 2 schema tests + `fleetManager.test.ts` 6-tram round-trip save/restore verification) storing full simulation snapshots and user settings (`qualityPreset`, `audioEnabled`, `autoDayNight`) with zero account or backend.
- [x] Expanded Web Audio engine (`src/audio/tramBellAudio.ts`) with synthesized boarding door chimes + mute setting, and added `ThinInstance` stylized park trees (2 draw calls), `ThinInstance` night arterial streetlamp glow pools (1 draw call), and dynamic `High / Balanced` quality presets in `src/rendering/cityTileStreamer.ts`.
- [x] Built interactive **Timetable (`L`)** modal (service calendar selector + demand readout + live 6-tram schedule table) and **Settings / Save / Credits** modal (IndexedDB Save/Load/Delete, Quality/Audio/Auto-DayNight settings, complete ODbL 1.0 + GVB attribution) plus responsive CSS supporting `1920×1080`, `1440×900`, and `1280×720`.
- [x] Added ready-to-deploy static hosting config (`.github/workflows/deploy-pages.yml`) and guide (`docs/DEPLOYMENT_STATIC_HOSTING.md`) for free Cloudflare Pages & GitHub Pages deployment.
- [x] Verified final QA: `tsc --noEmit` exit `0`, `19` test files / `52/52` Vitest tests passed, `vite build` exit `0` (`index-*.js` `26.55 kB` gzip), and live browser QA (`0` console errors, park trees & Night Mode streetlamp pools visually confirmed, Timetable Weekday `1.65×` -> Sunday `0.44×` verified, real IndexedDB Save -> `page.reload()` -> Load restored exact clock & `balanced` quality setting, `1280×720` responsive check passed with `0` overlapping/clipped elements).

### Milestone M8 — Real 3D Gera Elevation Topography & Line 3 `Lusan/Brüte` Peak-Hour Reinforcements (Complete)
- [x] Created concise M8 implementation plan (`docs/M8_IMPLEMENTATION_PLAN.md`).
- [x] Downloaded 9 untouched Zoom-12 Mapzen / Tilezen Terrarium PNG elevation tiles (`933.2 kB`, AWS Open Data Registry — EU-DEM & SRTM mosaic) via `tools/fetchGeraElevation.mjs` and built a pure-Node `125 m` regular elevation grid (`tools/buildGeraElevationGrid.mjs` -> `public/data/gera_elevation_m8.json`, `49.8 kB`: `93 × 129 = 11,997` samples covering `174.5 m–371.2 m NHN`, origin `198.6 m NHN`), logged as `[DS-005]` in `DATA_SOURCES.md`.
- [x] Implemented exact barycentric `ElevationGrid` (`src/world/elevationGrid.ts` + 3 tests) matching the GPU terrain triangle split diagonal (`i00 -> i11`) for zero-gap draping and directional slope/pitch sampling.
- [x] Rebuilt `public/data/gera_tracks_m5.json` (`255.2 kB`) via `tools/buildGeraTramNetwork.mjs` integrating real GVB Line 3 peak-hour short-turn routes from local OSM relations `#10608303` (`Bieblach-Ost -> Lusan/Brüte`, 23 stops, `10.39 km`) and `#10608302` (`Lusan/Brüte -> Bieblach-Ost`, 23 stops, `10.40 km`).
- [x] Replaced the flat ground plane with a continuous contoured 3D Gera terrain mesh with smooth normals and hypsometric valley/upland tinting (`src/rendering/cityTileStreamer.ts`), draping all LOD 3/2/1 buildings (with `-2.2 m` hillside foundation skirts), roads, parks, White Elster river, municipal boundary, instanced park trees, night streetlamps, dual 1,000 mm rails, stop platforms (`src/rendering/trackRenderer.ts`), and pitched ambient cars (`src/rendering/roadTrafficRenderer.ts`).
- [x] Added terrain slope physics (`src/vehicles/tramKinematics.ts` + 1 test), pitched tram visuals (`src/vehicles/tramVisualController.ts`), terrain-tracking isometric camera & shadow focus (`src/camera/isometricCameraController.ts`, `src/rendering/lightingController.ts`), Weekday peak-hour service window logic (`src/transit/serviceCalendar.ts` + 1 test), and 8-tram fleet operation (`Tram 303E` & `Tram 304E` active during Weekday rush, cleanly standing down off-peak/weekends in `src/transit/fleetManager.ts`).
- [x] Surfaced live Elevation (`m NHN`), Track Grade (`%`), `Peak 3E` active/standby status, and AWS Open Data / Mapzen attribution in the HUD, Driver Cab, Timetable modal, and Credits modal.
- [x] Verified M8 QA: `tsc --noEmit` exit `0`, `20` test files / `57/57` Vitest tests passed, `vite build` exit `0` (`index-*.js` `30.11 kB` gzip), and live 1920×1080 WebGL 2 browser QA (`0` console/page/network errors across 50/50 requests; verified `8/8` Weekday peak trams & `Tram 303E` climbing `+2.9%` at `194.1 m NHN`, `Lusan / Zeulsdorf` hillside at `244.5 m NHN` with grounded buildings/rails, and Sunday off-peak stand-down to `6/8` active trams).

### Milestone M9 — Full-Map Drag Panning, Official TLBG LoD2 3D Buildings (incl. Gera Arcaden) & Optional Live Google Maps Satellite Layer (Complete)
- [x] Updated `Gera_Tram_Simulator_Browser_Master_Brief.md` with the 3 new user requirements (full-map dragging, official TLBG LoD2 3D data, optional runtime Google Maps API with zero committed secrets) and authored `docs/M9_IMPLEMENTATION_PLAN.md`.
- [x] Enabled full-map **left-click, right-click, and middle-click drag panning** (`src/camera/isometricCameraController.ts`) with pointer capture, automatic `Follow Tram` disengagement on drag/keyboard pan, and expanded camera bounds to full municipal Gera (`X [-5500..+6000] × Z [-9000..+7000]`).
- [x] Built repeatable pure-Node TLBG CityGML LoD2 pipeline (`tools/buildGeraLod2Tiles.mjs`) processing all 9 official ZIP archives in `external sources/` (`27,562` 3D buildings, `235,577` wall faces, `59,951` pitched/gable/hipped/flat roofs, `662,470` triangles across `143` static `500 m` tiles under `public/data/lod2/`), capturing **Gera Arcaden** (`Heinrichstraße 30`, `-145 m, -461 m`, tile `-1_-1`), Hauptbahnhof, Theater, and St. Johanniskirche; logged as `[DS-006]` in `DATA_SOURCES.md`.
- [x] Implemented `src/geoImport/lod2TileSchema.ts` (+ 2 tests) and upgraded `src/rendering/cityTileStreamer.ts` to stream and render authentic 3D LoD2 walls & pitched roofs at both LOD 3 (textured + night windows + shadows) and LOD 2 (2 draw calls).
- [x] Implemented `src/rendering/googleMapsTileService.ts` (+ 2 tests) supporting optional runtime Google Maps Map Tiles API (`satellite`, `© Google`) via gitignored `.env.local` or local IndexedDB Settings override, with draped `4×4` terrain patches and graceful fallback when `Map Tiles API` is disabled on the key.
- [x] Verified M9 QA: `tsc --noEmit` exit `0`, `22` test files / `61/61` Vitest tests passed, `vite build` exit `0` (`index-*.js` `34.24 kB` gzip), and live 1920×1080 WebGL 2 browser QA (`0` console/page errors, `25/25` `/data/lod2/*.json` HTTP 200, `30 LoD2-3D` streamed tiles, **Gera Arcaden** complex & authentic pitched/gabled/hipped LoD2 roofs visually confirmed, plain left-click drag smoothly disengaging `Follow (F)` and panning across the map without snap-back, Settings showing Google Maps key status & `© GDI-Th` Credits).

### Milestone M10 — Official Thuringia DOP20 Aerial Orthophoto Ground Layer (Complete)
- [x] Authored `docs/M10_IMPLEMENTATION_PLAN.md` and logged `[DS-007]` in `DATA_SOURCES.md`.
- [x] Built repeatable headless Blender 5.3.1 + NumPy slicer (`tools/buildGeraOrthoTiles.py`) processing all 6 `external sources/Mehrfachdownload_*.zip` archives (23 unique full-color `2024–2025` RGBI + `2008` RGB DOP20 blocks; excluding 1988/1997 grayscale `pan` tiles) with NIR-safe channel decoding (`alpha_mode='CHANNEL_PACKED'`) and `5×5` anti-aliased downsampling into **`118` georeferenced `512 × 512` JPEG tiles** (`public/data/ortho/`, `10.63 MB` total, avg `92.2 kB/tile`, covering Central Gera, Gera Arcaden, Untermhaus, Bieblach-Ost, Tinz, Pforten, Zwötzen & Lusan).
- [x] Upgraded `src/rendering/cityTileStreamer.ts` to drape official DOP20 JPEGs directly onto `4×4` contoured DEM terrain patches at both LOD 3 and LOD 2, suppressing redundant flat OSM ground/road fills on ortho-covered tiles while preserving 3D TLBG LoD2 buildings, 1,000 mm dual steel rails, stop platforms, park trees, ambient traffic, and 8 live trams.
- [x] Added **Ground Surface Imagery** selector in Settings (`Official TLBG DOP20 Aerial` / `Stylized Classic RTS Terrain` / `Google Maps Satellite Live API`) persisted in IndexedDB, plus `© GDI-Th` DOP20 attribution.
- [x] Verified M10 QA: `tsc --noEmit` exit `0`, `22` test files / `61/61` Vitest tests passed, `vite build` exit `0` (`index-*.js` `34.82 kB` gzip), and live 1920×1080 WebGL 2 browser QA (`0` console/page/network errors across 50/50 requests, `23–26 DOP20` tiles streamed live, sub-meter visual alignment confirmed across Heinrichstraße tram tracks, Gera Arcaden, pitched LoD2 roofs, courtyards, and streets with zero seams or flips; live `ortho -> stylized -> ortho` Settings switching verified).

### Milestone M11 — Production 3-Section Bending Articulated Gera Tram & Animated Doors (Complete)
- [x] Authored `docs/M11_IMPLEMENTATION_PLAN.md` and reproducible headless Blender 5.3.1 generator (`tools/generateGeraArticulatedTramGlb.py`) exporting `assets_src/trams/gera_articulated_tram.blend` and 3 modular `.glb` files (`public/assets/trams/gera_tram_end_car.glb` `50.0 kB`, `gera_tram_center_car.glb` `41.0 kB`, `gera_tram_bellows.glb` `6.4 kB`) with sloped panoramic windshields, diamond pantograph, glowing destination bars, bogies, and named sliding door leaf nodes.
- [x] Implemented pure-TypeScript multi-car rail articulation kinematics (`src/vehicles/tramArticulation.ts` + 2 tests) sampling independent rail-locked 3D poses & terrain pitches across segment junctions for Front Car (`+7.95 m`), Front Bellows (`+3.95 m`), Center Car (`0 m`), Rear Bellows (`-3.95 m`), and Rear Car (`-7.95 m`), plus smooth electric plug-sliding door animation (`stepDoorOpenProgress`).
- [x] Upgraded `src/vehicles/tramVisualController.ts` to instantiate all 8 Gera trams from 3 shared `AssetContainer`s with per-line GVB livery accent colors, crisp roof-mounted line badges (`1`, `2`, `3`, `3E`), night-emissive headlights/taillights/displays/windows, independent curve bending & slope hinging, and side-correct animated doors across all 3 cars.
- [x] Verified M11 QA: `tsc --noEmit` exit `0`, `23` test files / `63/63` Vitest tests passed, `vite build` exit `0` (`index-*.js` `36.33 kB` gzip), and live 1920×1080 WebGL 2 browser QA (`0` console/page/network errors; all 3 `.glb` modules HTTP `200`; Street Detail close-up on the Heinrichstraße triangle curve visually confirmed seamless 3-section bending around a sharp junction, pleated bellows, diamond roof pantograph, orange `"1"` roof badge, visibly slid-open right-side doors across all 3 cars in Driver Mode, and Night Mode glowing lights/windows/display).

### Milestone M12 — Overhead Tram Catenary Network & Hero Landmark Accents (Complete)
- [x] Authored `docs/M12_IMPLEMENTATION_PLAN.md` and verified exact LoD2 roof heights & coordinates for Gera's 5 central hero landmarks (`Gera Arcaden`, `Hauptbahnhof Gera`, `Theater Gera`, `St. Johanniskirche Gera`, `Kultur- und Kongresszentrum Gera`).
- [x] Implemented pure-TypeScript catenary mast deduplication & contact-wire elevation (`src/rendering/catenaryGeometry.ts` + 2 tests, `+5.08 m` matching M11 tram pantograph collector, `12 m` stop-platform clearance) and 3-draw-call renderer (`src/rendering/catenaryRenderer.ts`: 1 batched contact wire + 1 ThinInstance steel mast mesh + 1 ThinInstance cantilever cross-arm mesh across all of Gera).
- [x] Implemented `src/rendering/heroLandmarksRenderer.ts` mounting architectural brass-framed rooftop signs (`GERA ARCADEN`, `GERA HBF`, `THEATER GERA`, `ST. JOHANNISKIRCHE`, `KuK GERA`), Gera Arcaden glass skylight lanterns, St. Johanniskirche gilded spire finial, and warm night-emissive illumination directly atop the official TLBG LoD2 buildings.
- [x] Verified M12 QA: `tsc --noEmit` exit `0`, `24` test files / `65/65` Vitest tests passed, `vite build` exit `0` (`index-*.js` `38.50 kB` gzip), and live 1920×1080 WebGL 2 browser QA (`0` console/page/network errors across 50/50 requests; confirmed overhead catenary wire touching Tram 101's diamond pantograph with neat masts & cantilever arms at Zoom 3, crisp `GERA ARCADEN` + skylight lanterns and `GERA HBF` signs in Daylight & Night Mode).

### Milestone M13 — High-Res Category-Specific Architectural Facades & Flicker-Free Static Shadows (Complete)
- [x] Created bespoke `512 × 512` trilinear + 8× anisotropic architectural texture pack (`src/rendering/facadeTextureAtlas.ts`): distinct Day + Night window facades for `residential` (German Kreuzstock casement windows, stone sills, floor cornices), `commercial` (curtain-wall glass ribbons & limestone piers), `landmark` (dressed ashlar masonry & arched windows), `civic` (modular panels), and `auxiliary` (windowless stucco/plinth), plus tiled `terracotta`, `slate`, and gravel `flat` roof textures.
- [x] Corrected LoD2 & OSM facade UV scaling (`13.6 m × 12.8 m` = 4 bays × 4 stories) for crisp human-scale window proportions with zero moiré.
- [x] Replaced the flickering dynamic `ShadowGenerator` (`src/rendering/lightingController.ts`) with flicker-free baked static directional sun/shade + lower-wall ambient occlusion vertex colors (`src/geoImport/lod2TileSchema.ts`), static projected drop shadows on non-ortho tiles (`src/rendering/cityTileStreamer.ts`), and soft static contact shadows underneath each articulated tram section (`src/vehicles/tramVisualController.ts`), cutting draw calls from `~401` down to **`49–102`** and trimming `babylon-core` by `105 kB`.
- [x] Verified M13 QA: `24` test files / `65/65` Vitest tests passed, `tsc --noEmit && vite build` exit `0`, and live `1920×1080` WebGL 2 browser QA at `http://127.0.0.1:5173/` (`0` console/page/network errors, `49` draw calls at Gera Arcaden, crisp architectural facades & roofs, and zero shadow flickering across drags).

### Milestone M14 — Authentic Long Gera Tram Fleet (4 Real Models), Driver Mode Switcher & Sculpted Blender Road Sedans (Complete)
- [x] Authored `docs/M14_IMPLEMENTATION_PLAN.md` and headless **Blender 5.3.1** fleet generator (`tools/generateGeraFleetModelsGlb.py`) exporting editable `assets_src/trams/gera_fleet_models_m14.blend` plus 10 compact `.glb` modules:
  - **Stadler TINA (`NGT12G`, `43.9 m`, 5-section + 4 bellows, 2.40 m wide, capacity `265`):** `gera_tina_end.glb`, `gera_tina_mid.glb`, `gera_tina_panto.glb`
  - **Alstom / Bombardier `NGT8G` (`27.6 m`, 3-section + 2 bellows, 2.40 m wide, capacity `170`):** `gera_ngt8g_end.glb`, `gera_ngt8g_center.glb`
  - **ČKD Tatra `KTNF8` (`26.6 m`, 3-section retro ends + low-floor center C-section, 2.20 m wide, capacity `155`) & `KT4DMC Doppeltraktion` (`38.0 m`, 4-section coupled twin cars + Scharfenberg coupler, dual pantographs, capacity `210`):** `gera_tatra_end.glb`, `gera_tatra_rear.glb`, `gera_tatra_lowmid.glb`, `gera_coupler.glb`
  - **Sculpted `4.7 m` European Road Sedan (`public/assets/vehicles/ambient_sedan.glb`, `22.2 kB`)** with baked `(0, 0, 0)` sub-mesh origins for GPU `ThinInstance` rendering.
- [x] Created `src/vehicles/tramCatalog.ts` with verified Gera model specs/module offsets and generalized `src/vehicles/tramArticulation.ts` (+ `tramArticulation.test.ts`) to bend any N-module tram (up to 9 modules for the 43.9 m Stadler TINA) smoothly across rail curves and hills.
- [x] Upgraded `src/vehicles/tramVisualController.ts` with live `setModel(modelId)` hot-swapping, roof line badges, animated doors across all cars, and contact shadows; assigned an authentic default GVB fleet mix in `src/transit/fleetManager.ts` and added the live **Tram Model** dropdown (`#sel-drv-tram-model`) to Driver Mode (`index.html`, `src/ui/m1Hud.ts`, `src/main.ts`).
- [x] Upgraded `src/rendering/roadTrafficRenderer.ts` to render all 48 moving street cars via `ambient_sedan.glb` GPU `ThinInstances` with per-car paint colors, positive-determinant orientation, glowing night headlights/taillights, and terrain slope pitching.
- [x] Verified M14 QA: `24` test files / `66/66` Vitest tests passed, `tsc --noEmit && vite build` exit `0`, and live `1920×1080` WebGL 2 browser QA at `http://127.0.0.1:5173/` (`0` console/page/network errors, all 11 `.glb` assets HTTP 200, live Driver Mode swaps verified across `Stadler TINA 43.9 m /265`, `KT4D×2 38.0 m /210`, `KTNF8 26.6 m /155`, and `NGT8G 27.6 m /170`; caught & fixed `ambient_sedan.glb` sub-mesh origin & ThinInstance winding bug on pass 1 and visually verified solid grounded multi-color sedans at `42–84` draw calls on pass 2).

### Milestone M15 — €0 Multi-Style PBR Gera Architectural Facades, Blender Hero Landmarks & Working Night Lighting (Complete)
- [x] Removed paid Google Photorealistic 3D Tiles integration completely (zero external Google API requests, strictly **€0.00** runtime & offline-capable).
- [x] Upgraded `src/rendering/facadeTextureAtlas.ts` to **7 authentic PBR Gera architectural styles** (`gruenderzeit_ochre`, `gruenderzeit_terracotta`, `plattenbau_wbs70` with recessed balconies, `commercial_modern`, `brick_industrial` Klinker brickwork, `landmark_heritage` ashlar sandstone, and `auxiliary`), each with Albedo, tangent-space **Normal/Bump Map**, **Specular glass reflection map**, dedicated **Ground-Floor (`Erdgeschoss`) shopfronts/awnings/stone plinths**, and high-contrast **lived-in Night Emissive windows** (`useEmissiveAsIllumination = true` for vivid golden/amber/cream/cool room lighting), plus bumped tiled/slated/gravel roofs.
- [x] Upgraded `src/geoImport/lod2TileSchema.ts` (`selectGeraFacadeStyle`, `expandLod2WallsByGeraStyle`) and `src/rendering/cityTileStreamer.ts` with district-aware Gera style assignment (Lusan/Bieblach-Ost Plattenbau, Zentrum Gründerzeit, Zwötzen Klinker brick), ground-floor-aligned UVs across hillsides, and subtle per-building stucco hue variation.
- [x] Authored headless **Blender 5.3.1** hero landmark generator (`tools/generateGeraHeroLandmarksGlb.py` -> editable `assets_src/landmarks/gera_hero_landmarks_m15.blend` + 5 `.glb` models mounted in `src/rendering/heroLandmarksRenderer.ts`): `gera_heinrichstrasse_canopies.glb` (4 oval tram hub canopies aligned at `+44°` NE–SW), `gera_arcaden_hero.glb` (curved blue-glass barrel-vault atrium, circular rotunda, green roof terraces & red storefront arches), `gera_johanniskirche_hero.glb` (Neo-Gothic belfry & 72 m copper-green spire), `gera_theater_hero.glb` (copper-green mansard cupola & foyer), and `gera_hbf_hero.glb` (clock gable & arched glass train-sheds).
- [x] Added GPU-instanced **working 3D street lamps** (`src/rendering/streetLampRenderer.ts`: steel poles, arms, glowing lantern heads, overhead halos, ground pools, `14.5 m` canopy clearance) and **working directional front headlight beams & rear red taillight halos** on all 8 trams (`tramVisualController.ts`, auto-swapping on reverse) and all 48 moving sedans (`roadTrafficRenderer.ts`).
- [x] Verified M15 QA: `24` test files / `66/66` Vitest tests passed, `tsc --noEmit && vite build` exit `0`, and live `1920×1080` WebGL 2 Day & Night browser QA (`0` console/page/network errors, `0` `tile.googleapis.com` calls, all 5 hero landmark `.glb`s HTTP `200`, `23–26 FPS`, `54–167` draws; caught & fixed `+44°` Heinrichstraße/Arcaden alignment and `useEmissiveAsIllumination = true` night-window radiance, re-verified crisp lived-in night facades, aligned canopies & atrium, working street lamps, and lit trams/sedans).

---

## 3. Roadmap Overview (Browser-Only Sequence)

| Milestone | Scope | Status |
| --- | --- | --- |
| **M0** | Repository & browser technical foundation (Vite + TypeScript + Babylon.js + Vitest) | **Complete** |
| **M1** | Empty browser game with orthographic isometric camera & day/night toggle | **Complete** |
| **M2** | Small, recognizable verified section of Gera + coordinate conversion & tile pipeline | **Complete** |
| **M3** | First functional tram (`.glb`) and verified central Gera track graph | **Complete** |
| **M4** | Manual driving, doors, stops, automatic test trip & vertical slice verification | **Complete** |
| **M5** | Real Gera tram lines 1, 2, and 3 + block reservations & switches | **Complete** |
| **M6** | Full city progressive tile streaming, LOD, instancing, traffic & network management | **Complete** |
| **M7** | Timetables, passengers, night lighting, IndexedDB saves, responsive UI & static deploy | **Complete** |
| **M8** | Real 3D Gera elevation topography (DEM) & Line 3 `Lusan/Brüte` peak-hour reinforcements | **Complete** |
| **M9** | Full-map drag panning, official TLBG LoD2 3D buildings (incl. Gera Arcaden) & live Google Maps layer | **Complete** |
| **M10** | Official Thuringia DOP20 aerial orthophoto ground layer (`2024–2025` full-color 512×512 tiles) | **Complete** |
| **M11** | Production 3-section bending articulated Gera tram, animated doors & roof line badges | **Complete** |
| **M12** | Overhead tram catenary wires/masts (3 draw calls) & hero landmark rooftop signage/accents | **Complete** |
| **M13** | 512×512 category-specific architectural facades, tiled roofs & flicker-free static shadows | **Complete** |
| **M14** | 4 real-life Gera tram models (up to 43.9 m), Driver Mode model switcher & Blender road sedans | **Complete** |
| **M15** | €0 multi-style PBR Gera facades, ground-floor shopfronts, 5 Blender hero landmarks & working night lights | **Complete** |

---

## 4. Budget Ledger (€50 Maximum Ceiling)

| Date | Item | Cost (EUR) | Cumulative (EUR) |
| --- | --- | --- | --- |
| 2026-12-18 | Complete M0–M15 browser-native stack (Babylon.js, TypeScript, Vite, Blender, Web Audio, IndexedDB, OSM ODbL, Terrarium DEM, TLBG LoD2 & DOP20 CC BY 4.0) | €0.00 | €0.00 / €50.00 |
