# Milestone M10 Implementation Plan — Official Thuringia DOP20 Aerial Orthophoto Ground Layer

**Date:** 2026-12-18  
**Budget impact:** `€0.00` (official free Thuringia Geoportal `DOP20` aerial orthophotos in `external sources/`, `© GDI-Th, Freistaat Thüringen`, CC BY 4.0)

---

## 1. Source Dataset (`[DS-007]`)
- **Input:** 4 multi-download archives in `external sources/Mehrfachdownload_*.zip` containing **16 unique full-color DOP20 blocks** (`15 × 1 km²` 2024–2025 `dop20rgbi` + `1 × 4 km²` 2008 `dop20rgb` = `19 km²` covering Central Gera, Gera Arcaden, Hauptbahnhof, Theater, Untermhaus, Debschwitz, Zwötzen, Lusan, Pforten, Tinz, and Bieblach).
- **Filtering & Priority:** Prefer newest full-color imagery (`2025 RGBI > 2024 RGBI > 2008 RGB`); exclude older 1988/1997 grayscale `dop20pan` archives for visual consistency.
- **Native CRS:** `EPSG:25832` (`0.20 m/px`, exact match to `GERA_LOCAL_ORIGIN E=716600, N=5641000`).

---

## 2. Offline Pipeline & Runtime Architecture
1. **Repeatable Slicer (`tools/buildGeraOrthoTiles.py`, run via Blender 5.3.1 headless + NumPy):**
   - Streams each unique color `.tif` + `.tfw` from its nested ZIP into a temp scratch file, loads with `alpha_mode = 'CHANNEL_PACKED'` (preventing NIR band-4 premultiplication!), and composites exact `500 m × 500 m` Gera tiles aligned 1:1 with `public/data/gera_tile_manifest.json`.
   - Box-averages (`~5×5` anti-aliased downsampling) to crisp `512 × 512` RGB JPEGs (`quality=84`, ~`40–60 kB` per tile) under `public/data/ortho/ortho_<tx>_<tz>.jpg` (only emitting tiles with `>= 15%` real aerial coverage; uncovered edge pixels blended softly to Gera's terrain base tone `#928b78` for seamless horizon transitions).
   - Links `orthoUrl` on each matching `TileManifestEntry` in `public/data/gera_tile_manifest.json` and logs SHA-256 + tile counts in `data/processed/gera_ortho_summary_m10.json`.
2. **Runtime Rendering (`src/rendering/cityTileStreamer.ts`):**
   - Loads `meta.orthoUrl` (`Texture`, 1 draw call per tile on an exact `4×4` contoured `125 m` DEM sub-grid at `yOffset = +0.045 m`, `receiveShadows = true`) for both LOD 3 and LOD 2 tiles when `groundImageryMode === 'ortho'` (default!).
   - On tiles covered by official DOP20 aerial photography, suppresses redundant flat procedural OSM grass/plaza/road polygons so real 2025 aerial streets, crosswalks, courtyards, gardens, White Elster riverbanks, and Gera Arcaden plazas shine cleanly beneath our **27,562 3D TLBG LoD2 buildings**, **1,000 mm steel tram tracks**, **stop platforms**, **park trees**, **ambient cars**, and **8 live trams**!
   - Preserves clean switching in Settings between **`Official TLBG DOP20 Aerial (Recommended)`**, **`Stylized Classic RTS Terrain`**, and **`Google Maps Live API (Optional)`**, with full `© GDI-Th` attribution in HUD & Credits.
