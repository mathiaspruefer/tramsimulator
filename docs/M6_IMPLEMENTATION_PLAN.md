# Milestone M6 Implementation Plan — Full City Tile Streaming, 3-Level LOD, Traffic & Network Management

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md` (Sections 3.5, 4.3, 6.2, 9, 10)  
**Scope:** Milestone M6 only (official Gera municipal boundary, full-city OSM street/building/park/White Elster import partitioned into `500 m × 500 m` static tiles, progressive streaming with clean GPU `dispose()`, 3-level LOD, off-screen tram visual culling, instanced ambient road traffic, and full-city Network Management district navigation; IndexedDB saves, final Blender landmarks/trams, and responsive deployment polish are Milestone M7).

---

## 1. Objective

Scale the browser-native city from the M2 central Gera slice (`1,373` buildings) to the **full Gera municipal footprint** (from **Bieblach-Ost** and **Untermhaus** across the **White Elster river** and city center down to **Zwötzen** and **Lusan/Zeulsdorf**) while keeping browser VRAM, draw calls, and startup payload tightly bounded via progressive **`500 m × 500 m`** tile streaming, **3-level LOD**, and **Babylon.js ThinInstance** ambient traffic.

---

## 2. Planned Deliverables

1. **Full Gera Municipal Boundary & Urban OSM Acquisition (`tools/fetchFullGeraCityOsm.mjs`, `DATA_SOURCES.md`):**
   - Fetch the official Gera municipal boundary (`de:amtlicher_gemeindeschluessel=16052000`) plus complete urban Gera buildings, streets, parks, landuse, and White Elster river geometry in clean Overpass strips into gitignored `data/raw/osm/2026-12-18/` and log SHA-256 checksums & ODbL 1.0 provenance (`[DS-004]`).
2. **Spatial Tile Partitioning Pipeline (`tools/buildGeraCityTiles.mjs`):**
   - Reprojects all features via `EPSG:4326 -> EPSG:25832 -> Local Gera Meters` (`E=716600, N=5641000`).
   - Partitions features into deterministic `500 m × 500 m` static tile JSON files under `public/data/tiles/tile_<tx>_<tz>.json` and builds a compact `public/data/gera_tile_manifest.json` (including the official Gera municipal boundary polyline and coarse `LOD 1` distant silhouette blocks per tile).
3. **Pure-TypeScript Streaming Policy & Ambient Traffic Sim (Vitest Tested):**
   - `src/world/tileStreamingPolicy.ts` + `tileStreamingPolicy.test.ts`: deterministic 3-level LOD assignment (`LOD 3` close `3×3` tiles, `LOD 2` medium outer ring, `LOD 1` distant silhouettes, clean `unload` list beyond unload radius) with hysteresis to prevent thrashing on tile edges.
   - `src/traffic/roadTrafficSimulation.ts` + `roadTrafficSimulation.test.ts`: lightweight deterministic road vehicle agent simulation along arterial/local road polylines in currently loaded `LOD 3` tiles.
4. **Babylon.js Progressive Tile Streamer, 3-Level LOD & ThinInstance Traffic:**
   - `src/rendering/cityTileStreamer.ts`: loads `gera_tile_manifest.json`, renders the static `LOD 1` distant city silhouette layer + municipal boundary outline once, fetches nearby `tile_<tx>_<tz>.json` files progressively, renders `LOD 3` (textured facades/night windows/shadows) and `LOD 2` (simplified shadow-free volumes), and disposes unloaded tile GPU buffers/meshes cleanly.
   - `src/rendering/roadTrafficRenderer.ts`: renders up to `60` animated stylized cars in **1 WebGL draw call** using Babylon.js `ThinInstance` matrices and per-instance colors.
   - Off-screen visual culling on `TramVisualInstance` (`setVisible(boolean)`) while all 6 trams continue simulating seamlessly city-wide.
5. **Expanded Network Management UI:**
   - Gera district quick-jump buttons (`Bieblach-Ost`, `Untermhaus`, `Hauptbahnhof`, `Heinrichstraße`, `Zwötzen`, `Lusan/Zeulsdorf`).
   - Live tile streaming & traffic telemetry readout (`Tiles: X LOD3 / Y LOD2 • Cars: N • Draws: D`).
