# Milestone M9 Implementation Plan — Full-Map Drag Panning, Official TLBG LoD2 3D CityGML Buildings (incl. Gera Arcaden) & Optional Live Google Maps Satellite Layer

**Date:** 2026-12-18  
**Budget impact:** `€0.00` (offline TLBG LoD2 Open Data `© GDI-Th`, CC BY 4.0; optional live Google Maps Map Tiles API uses user-supplied local `.env.local` key with zero hardcoded secrets and graceful offline fallback).

---

## 1. Requirements Addressed (User Update 2026-12-18)
1. **Drag across the entire map:**
   - Enable standard **left-click drag** (plus right-click & middle-click drag) on the Babylon.js canvas with pointer capture and automatic `followTram` disengage on drag movement (`> 3 px`).
   - Expand `IsometricCameraConfig.bounds` from inner `trackDataset.bounds` (`[-2353..1851] × [-5095..3332]`) to the **full Gera municipal map bounds** (`tileManifest.bounds`: `X [-5500..+6000] × Z [-9000..+7000]`) so the player can pan/drag freely across all of Gera.
2. **Official Thuringia TLBG LoD2 3D Buildings (`external sources/LoD2_32_*_2_TH.zip`):**
   - Process all 9 official TLBG CityGML LoD2 ZIP archives (`E 714000–720000`, `N 5636000–5644000`, `ETRS89_UTM32 * DE_DHHN2016_NH`, `2026-02-19` freshness, `© GDI-Th` CC BY 4.0) via a repeatable pure-Node/PowerShell offline pipeline `tools/buildGeraLod2Tiles.mjs`.
   - Extract real 3D `<bldg:RoofSurface>` polygons (exact pitched gables, hipped roofs, multi-tier commercial roofs like **Gera Arcaden**, church spires, skylights) and `<bldg:WallSurface>` polygons, triangulating arbitrary 3D planar faces (supporting horizontal, vertical, and sloped roof planes cleanly!) into compact quantized per-500 m-tile LoD2 geometry files (`public/data/lod2/lod2_<tx>_<tz>.json`).
   - Automatically resolve building replacements: wherever a `500 m × 500 m` tile has official TLBG LoD2 3D buildings, render the **true 3D LoD2 roofs & walls** (with accurate `DHHN2016` height aligned onto the Gera terrain and `-2.2 m` foundation skirts) instead of flat OSM extrusions; retain OSM buildings seamlessly for outer tiles beyond the 9 LoD2 blocks, and filter out OSM `building=roof` / `amenity=shelter` overlaps along tram platforms (fixing Duale Hochschule platform clearance!).
   - Verify **Gera Arcaden** (`Heinrichstraße 30`, ~`E=716450..716700, N=5640450..5640700` -> `localX ≈ -150..+100, localZ ≈ -550..-300`) is present, richly modeled in true 3D LoD2, and selectable via a quick-focus landmark pin!
3. **Optional Live Google Maps Satellite Terrain Overlay (Runtime API, Zero Committed Secrets):**
   - Store the user-provided key ONLY in gitignored `.env.local` (`VITE_GOOGLE_MAPS_API_KEY`) and provide a runtime key + toggle (`Stylized Classic Terrain` vs `Google Maps Satellite (Live API)`) in **Settings / Save** (stored locally in IndexedDB).
   - Implement `src/rendering/googleMapsTileService.ts` using official **Google Maps Map Tiles API** (`POST /v1/createSession` -> `GET /v1/2dtiles/17/{x}/{y}`) to composite live satellite imagery onto each loaded `500 m × 500 m` LOD 3 terrain patch, surfacing required `© Google` attribution when active and falling back gracefully to classic stylized terrain with a clear status note if `Map Tiles API` is not yet enabled on the key's Google Cloud project.

---

## 2. Verification Criteria
- `npm run typecheck` exits `0`.
- `npm test` passes all existing 57 tests + new M9 tests (`lod2Geometry.test.ts`, `googleMapsTileService.test.ts`, `isometricCameraState.test.ts` full-map drag bounds).
- `npm run build` succeeds with zero secrets inside `dist/` (verify key string does not leak into Git; note `.env.local` is strictly for local dev/preview and excluded from Git).
- Live 1920×1080 WebGL 2 browser QA:
  - Left-click dragging smoothly pans across the entire Gera map (well beyond track bounds into outer districts) and breaks Follow Tram automatically.
  - **Gera Arcaden**, **Hauptbahnhof**, **Theater**, and **St. Johanniskirche** render with true 3D TLBG LoD2 pitched/multi-level roofs and walls, with zero console errors and crisp performance.
  - Settings modal shows Google Maps Satellite layer toggle, API key status (`Map Tiles API` diagnostic if 403 or live `© Google` active if enabled), and `© GDI-Th` TLBG LoD2 attribution in Credits.
