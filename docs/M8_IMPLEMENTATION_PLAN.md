# Milestone M8 Implementation Plan — Real Gera Elevation Topography & Line 3 `Lusan/Brüte` Peak-Hour Reinforcements

**Date:** 2026-12-18  
**Budget impact:** `€0.00` (zero paid services, zero new npm packages)  
**Target:** Transform Gera from a flat `y = 0` plane into authentic 3D valley-and-hills topography (White Elster valley vs. Bieblach-Ost and Lusan/Zeulsdorf climbs) using verified open elevation data, and add real GVB Line 3 `Lusan/Brüte` peak-hour reinforcement runs from already-captured local OSM relations.

---

## 1. Verified Data Sources

1. **Real Gera Elevation Grid (`[DS-005]`):**
   - **Primary target:** Official Open Elevation data covering the full Gera tile bounding box (`X ∈ [-5500, +6000] m`, `Z ∈ [-9000, +7000] m` in Local Gera Meters anchored at `EPSG:25832 E=716600, N=5641000`).
   - **Acquisition strategy:** Repeatable offline script `tools/fetchGeraElevation.mjs` downloading 9 untouched Zoom-12 **Mapzen / Tilezen Terrarium PNG elevation tiles** (`~24 m/px`, **AWS Open Data Registry — EU-DEM & SRTM mosaic**, `933.2 kB`) under `data/raw/elevation/2026-12-18/` with SHA-256 checksums logged in `DATA_SOURCES.md`.
   - **Offline build:** `tools/buildGeraElevationGrid.mjs` decodes the Terrarium PNGs using pure Node.js (`node:zlib`, zero npm dependencies), samples a `125 m × 125 m` regular grid (`93 × 129 = 11,997` points, dividing every `500 m` spatial tile into an exact `4 × 4` sub-grid), validates Gera elevations (`174.5 m–371.2 m NHN`, reference `198.6 m NHN` at origin), and writes compact decimeter offsets to `public/data/gera_elevation_m8.json` (`49.8 kB` raw).
2. **Real Line 3 `Lusan/Brüte` Peak-Hour Short-Turn Routes:**
   - Already present in untouched local extract `data/raw/osm/2026-12-18/gera_tram_network_overpass.json` (`[DS-003]`):
     - OSM relation `#10608303`: `Tram 3: Bieblach-Ost => Lusan/Brüte` (23 stops)
     - OSM relation `#10608302`: `Tram 3: Lusan/Brüte => Bieblach-Ost` (23 stops)
   - Rebuilt via `tools/buildGeraTramNetwork.mjs` into `public/data/gera_tracks_m5.json` (preserving all 6 existing route IDs and adding `line3_bieblach_bruete` and `line3_bruete_bieblach` with `peakOnly: true`).

---

## 2. Architecture & Runtime Modules

1. **Pure-TypeScript Elevation Sampler (`src/world/elevationGrid.ts` + `elevationGrid.test.ts`):**
   - Validates and wraps `GeraElevationDataset`.
   - `sampleElevationMetersNhn(x, z)`: bilinear interpolation in real meters above sea level (NHN).
   - `sampleLocalY(x, z)`: `elevationNhn - referenceElevationMeters`, placing Central Gera near `y ≈ 0 m`.
   - `sampleNormalAndGrade(x, z, headingRad)`: central-difference surface normal + directional slope grade (`rise / run` and `pitchRad`).
   - `createFlatElevationGrid()`: zero-elevation fallback helper for unit tests.
2. **3D Contoured Gera Terrain & Draped World (`src/rendering/cityTileStreamer.ts`):**
   - Replaces the flat `CreateGround` plane with a continuous contoured `VertexData` terrain mesh (`125 m` spacing across the full `11.5 km × 16.0 km` extent + subtle hypsometric vertex tinting between valley greens/ochres and upland slopes, plus smooth analytic normals and shadow reception).
   - Drapes municipal boundary ribbons, parks/plazas/water polygons, roads (auto-subdivided at `<= 30 m` spans so crests/valleys never clip), LOD 3 & LOD 2 buildings (with `-2.0 m` hillside foundation skirts so zero corners float on slopes), LOD 1 distant silhouettes, instanced park trees, and night streetlamp glow pools onto `elevationGrid.sampleLocalY(x, z)`.
3. **Draped 1,000 mm Tracks, Platforms & Ambient Traffic (`src/rendering/trackRenderer.ts`, `src/rendering/roadTrafficRenderer.ts`):**
   - Auto-subdivides trackbed, dual steel rails, and GVB line overlay ribbons (`<= 25 m`) and lifts each vertex to `sampleLocalY(x, z) + offset`.
   - Places stop platforms & signs at local terrain elevation with matching longitudinal pitch.
   - Positions `ThinInstance` ambient cars on `sampleLocalY(x, z) + 0.85` with longitudinal pitch along roads.
4. **Tram Slope Pitch, Grade Physics & Camera Elevation Tracking:**
   - `src/vehicles/tramKinematics.ts`: optional `gradeSine` input applying realistic gravitational slope acceleration (`-g * sin(pitch)`) bounded cleanly for autopilot & manual driving.
   - `src/vehicles/tramVisualController.ts`: computes front/rear bogie elevation (`±7 m` along heading) and applies `root.position.y` + `root.rotation.x` (nose-up climb / nose-down descent).
   - `src/camera/isometricCameraController.ts`: smoothly tracks `elevationGrid.sampleLocalY(targetX, targetZ)` so panning from Central Gera (`~195 m NHN`) up to Bieblach-Ost (`~265 m NHN`) or Lusan (`~255 m NHN`) keeps ground centered in frame.
5. **Line 3 `Lusan/Brüte` Peak-Hour Fleet & Service Calendar:**
   - `src/transit/serviceCalendar.ts`: adds `isPeakReinforcementWindow(timeOfDaySeconds, dayType)` (`true` during Weekday `06:30–09:00` and `14:30–18:15`).
   - `src/transit/fleetManager.ts`: adds `Tram 303E` (`Bieblach-Ost → Lusan/Brüte`) and `Tram 304E` (`Lusan/Brüte → Bieblach-Ost`) tagged `peakOnly: true`. Automatically active during Weekday peak windows (including `08:15` default start) and cleanly placed on `standby` off-peak / weekends (releasing blocks & hiding visuals), with optional player override when manually selected/driven.
   - `src/ui/m1Hud.ts`: adds real **Elevation (`m NHN`)** & **Track Grade (`%`)** readouts in Driver & Status HUD, shows `Peak 3E` badge & active/standby status in Fleet + Timetable modal, and adds Copernicus DEM / Open-Meteo attribution in Credits & HUD footer.

---

## 3. Verification Criteria
- `npm run typecheck` (`tsc --noEmit`) exits `0`.
- `npm test` (`vitest run`) passes all existing 52 tests + new M8 tests (`elevationGrid.test.ts`, `serviceCalendar.test.ts` peak window, `fleetManager.test.ts` 8-tram peak/off-peak activation & save/restore, `tramKinematics.test.ts` slope physics).
- `npm run build` produces clean static `dist/`.
- Live browser WebGL 2 verification at `1920×1080`:
  - `0` console/page/network errors.
  - Visible 3D valley-to-hill relief across White Elster / Central Gera vs. Bieblach-Ost & Lusan climbs, zero floating buildings or sunken rails.
  - Real `m NHN` elevation & `%` grade telemetry updating live as trams move.
  - Weekday `08:15` shows `8/8` active trams (including `Tram 303E` & `Tram 304E` on `Lusan/Brüte`); switching Timetable to Sunday cleanly stands down `303E`/`304E` to `6/8` active trams.
