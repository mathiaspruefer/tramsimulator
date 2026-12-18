# Project Status — Gera Tram Simulator (Browser-Only)

**Last updated:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md`  
**Active milestone:** M2 — Small, recognizable section of Gera  
**Overall M2 status:** Complete (Exact `EPSG:25832` coordinate converter, spatial tile index, polygon triangulator, verified real OSM central Gera extract with 1,373 buildings & 1,149 streets, batched stylized Babylon.js city renderer at 23 draw calls, ODbL attribution, 25/25 unit tests, Vite build, and live browser visual verification all passing; awaiting user approval to begin Milestone M3).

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

---

## 3. Roadmap Overview (Browser-Only Sequence)

| Milestone | Scope | Status |
| --- | --- | --- |
| **M0** | Repository & browser technical foundation (Vite + TypeScript + Babylon.js + Vitest) | **Complete** |
| **M1** | Empty browser game with orthographic isometric camera & day/night toggle | **Complete** |
| **M2** | Small, recognizable verified section of Gera + coordinate conversion & tile pipeline | **Complete (Awaiting M3 approval)** |
| **M3** | First functional tram (`.glb`) and verified central Gera track graph | Pending M3 approval |
| **M4** | Manual driving, doors, stops, automatic test trip & vertical slice verification | Pending |
| **M5** | Real Gera tram lines 1, 2, and 3 + block reservations & switches | Pending |
| **M6** | Full city progressive tile streaming, LOD, instancing, traffic & network management | Pending |
| **M7** | Timetables, passengers, night lighting, IndexedDB saves, responsive UI & static deploy | Pending |

---

## 4. Budget Ledger (€50 Maximum Ceiling)

| Date | Item | Cost (EUR) | Cumulative (EUR) |
| --- | --- | --- | --- |
| 2026-12-18 | M0–M2 open-source toolchain, OpenStreetMap ODbL data & repo setup | €0.00 | €0.00 / €50.00 |
