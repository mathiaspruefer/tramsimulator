# Milestone M3 Implementation Plan — First Functional Tram and Tracks

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md` (Sections 3.6, 5.1, 5.2, 5.4, 9)  
**Scope:** Milestone M3 only (verified central Gera track graph, metre-gauge 3D track & stop rendering, original Blender placeholder tram `.glb`, deterministic simulation clock, rail-locked distance-along-segment movement; manual driving UI, door controls, and stop dwell automation are Milestone M4).

---

## 1. Objective

Build the physical rail infrastructure foundation and first working Blender `.glb` tram in central Gera:
- Authoritative verification of central Gera **1,000 mm metre-gauge** tram corridors and stops (GVB Line 1 via `Otto Dix` – `Hauptbahnhof/Theater` – `Puschkinplatz/Bibliothek` – `Heinrichstraße`, and GVB Line 3 via `Friedrich-Engels-Straße` – `Leipziger Straße/Metropol` – `Sorge/Markt` – `Heinrichstraße`).
- Pure-TypeScript directed track graph (`TrackNode`, `TrackSegment`, `TrackStop`), exact polyline arc-length pose sampling, and graph connectivity validation.
- Repeatable offline track extractor (`tools/buildCentralGeraTracks.mjs`) projecting the 59 real OSM `railway=tram` ways and stops from `data/raw/osm/2026-12-18/central_gera_overpass.json` into `data/processed/central_gera_tracks_m3.json` and `public/data/central_gera_tracks_m3.json`.
- Original stylized placeholder Gera articulated tram authored cleanly in **Blender 5.3.1** (`assets_src/trams/placeholder_tram.blend` -> `public/assets/trams/placeholder_tram.glb`, clearly labeled `[Placeholder]`), loaded in Babylon.js via `@babylonjs/loaders@8.56.2`.
- Crisp, zoom-readable 3D dual-rail metre-gauge track rendering + stop platform markers aligned over the M2 central Gera streets.
- Deterministic simulation clock (`0×`, `1×`, `2×`, `5×`, `10×`) and distance-along-segment tram kinematics keeping the tram strictly locked to the track centerline through real curves and junctions, with a `Follow Tram (F)` camera toggle.

---

## 2. Planned Modules & Files

1. **Dependencies:** `@babylonjs/loaders@8.56.2` (exact match for `@babylonjs/core@8.56.2`, €0).
2. **Blender Asset Pipeline:**
   - `tools/generatePlaceholderTramGlb.py` — reproducible Blender 5.3.1 script creating an original stylized 3-section articulated metre-gauge tram (~24 m × 2.2 m × 3.2 m, warm Gera-inspired cream/orange/charcoal classic livery, dark windows, night-emissive interior/headlights, pantograph) into `assets_src/trams/placeholder_tram.blend` and `public/assets/trams/placeholder_tram.glb`.
3. **Pure-TypeScript Domain Modules (Vitest tested):**
   - `src/track/trackGraph.ts` + `src/track/trackGraph.test.ts` — directed track graph schema, validator, arc-length polyline pose sampler (`x, z, headingRad`), and route-chain builder.
   - `src/simulation/simulationClock.ts` + `src/simulation/simulationClock.test.ts` — pause & configurable time scales (`0×, 1×, 2×, 5×, 10×`), elapsed simulation seconds, time-of-day formatter.
   - `src/vehicles/tramKinematics.ts` + `src/vehicles/tramKinematics.test.ts` — distance-along-segment movement, acceleration, service/emergency braking, safe stopping distance, segment-to-segment handoff along an ordered route without rail drift.
4. **Offline Track Extractor:**
   - `tools/buildCentralGeraTracks.mjs` -> `data/processed/central_gera_tracks_m3.json` + `public/data/central_gera_tracks_m3.json` (including verified Line 1 central prototype corridor route between `Otto Dix` / `Hauptbahnhof/Theater` and `Heinrichstraße`).
5. **Babylon.js Rendering & Integration:**
   - `src/rendering/trackRenderer.ts` — batched 1,000 mm dual steel rails, subtle trackbed groove contrast, and stop platform markers (low draw calls, readable at all 3 zooms and in Night Mode).
   - `src/vehicles/tramVisualController.ts` — loads `placeholder_tram.glb` via `@babylonjs/loaders/glTF`, aligns world transform to `(x, z, headingRad)`, binds night headlights/interior glow to `LightingController`.
   - Updated `src/ui/m1Hud.ts` & `src/main.ts` with `Follow Tram (F)` toggle and simulation speed (`Pause`, `1×`, `2×`, `5×`) controls.

---

## 3. Verification Plan

1. `npm run typecheck` — zero strict TypeScript errors.
2. `npm test` — unit tests for track graph connectivity & centerline sampling (against real extracted `central_gera_tracks_m3.json`), simulation clock, and tram kinematics/stopping distances.
3. `npm run build` — clean static `dist/` bundle including `dist/assets/trams/placeholder_tram.glb` and `dist/data/central_gera_tracks_m3.json`.
4. Live browser visual verification at `1920 × 1080` confirming tracks align cleanly over central Gera streets, the Blender `.glb` tram loads with 0 console errors, travels smoothly along the real curved track without drifting, and `Follow Tram (F)` tracks it cleanly in Day and Night modes.
