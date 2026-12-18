# Milestone M2 Implementation Plan — Small, Recognizable Section of Gera

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md` (Sections 3.4, 3.5, 4, 8, 9, 11)  
**Scope:** Milestone M2 only (coordinate system, verified central Gera OSM extract, repeatable offline processing pipeline, stylized 3D street/building/park rendering in the browser; authoritative GVB track graph & tram rolling stock are Milestone M3).

---

## 1. Objective

Replace the M1 placeholder block with a **geographically accurate, recognizable central Gera district** covering **Heinrichstraße**, **Gera Hauptbahnhof**, and **Theater Gera**, projected cleanly through `EPSG:25832` into local meters, rendered with a warm classic isometric strategy aesthetic and low WebGL 2 draw calls, and documented with complete ODbL data provenance.

---

## 2. Planned Deliverables

1. **Data Acquisition & Provenance (`tools/fetchCentralGeraOsm.mjs`, `DATA_SOURCES.md`):**
   - Fetch real OpenStreetMap vector data via Overpass API for central Gera (covering Heinrichstraße, Gera Hauptbahnhof, and Theater Gera).
   - Preserve untouched raw JSON in `data/raw/osm/2026-12-18/central_gera_overpass.json` (gitignored) and record date, bounding box, SHA-256 checksum, ODbL 1.0 license, and attribution in `DATA_SOURCES.md` and the in-game HUD.
2. **Coordinate System & Spatial Tile Index (`src/world/`):**
   - `src/world/coordinateConverter.ts` + `coordinateConverter.test.ts`: exact `EPSG:4326` <-> `EPSG:25832` (ETRS89 / UTM Zone 32N) <-> local Gera meter transforms, verified to sub-millimeter round-trip precision and metric distance accuracy.
   - `src/world/tileIndex.ts` + `tileIndex.test.ts`: configurable spatial tile indexing (`500 m × 500 m` tunable default) and bounds computation.
   - `src/world/polygonTriangulator.ts` + `polygonTriangulator.test.ts`: zero-dependency 2D ear-clipping polygon triangulator for arbitrary convex/concave building footprints and park polygons.
3. **Repeatable Offline Pipeline & Runtime Schema (`tools/buildCentralGeraData.mjs`, `src/geoImport/`):**
   - Reprojects raw OSM ways/nodes into `EPSG:25832` and local Gera meters, extracts buildings (with OSM `height` / `building:levels` or documented fallback), streets/footpaths, parks/plazas/water, and verified OSM landmark pins (`Gera Hauptbahnhof`, `Heinrichstraße`, `Theater`).
   - Writes normalized static JSON to `data/processed/central_gera_m2.json` and `public/data/central_gera_m2.json`.
   - `src/geoImport/cityDataSchema.ts` + `cityDataSchema.test.ts`: validates loaded city JSON structure and bounds cleanly at runtime.
4. **Batched Stylized Classic Isometric City Renderer (`src/rendering/geraCityRenderer.ts`):**
   - Builds merged Babylon.js meshes grouped by material category (arterial roads, local streets, pedestrian/plazas, parks, water, 4 warm classic European wall palettes, 3 pitched/flat roof palettes, and night-emissive window accents) to keep WebGL 2 draw calls low (< 40).
   - Preserves crisp readability in both Day and Night modes and expands camera bounds to cover the real central Gera district.
5. **Verification:**
   - `npm run typecheck`, `npm test`, `npm run build`, and live browser visual verification at `1920 × 1080` across Day/Night, all 4 rotations, and all 3 zoom levels.
