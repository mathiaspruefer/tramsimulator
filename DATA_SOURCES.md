# Data Sources & Licensing Registry — Gera Tram Simulator

This document tracks every external geographic, elevation, imagery, and public transport dataset considered or used in **Gera Tram Simulator** (hosted as a public static browser game).

> **Status as of M12 (2026-12-18):** Verified OpenStreetMap central Gera extract (`[DS-001]`), central corridor verification (`[DS-002]`), complete Gera 1,000 mm tram network & bidirectional Lines 1–3 + Peak Line 3 `Lusan/Brüte` (`[DS-003]`), official Gera municipal boundary + full urban Gera 500 m tile dataset (`[DS-004]`), real 3D Gera elevation topography (`[DS-005]`), official Thuringia TLBG LoD2 3D CityGML building models (`[DS-006]`), and **official Thuringia DOP20 Aerial Orthophotos (`[DS-007]`, 118 full-color `512×512` 2024–2025/2008 JPEG tiles across 23 color blocks, `© GDI-Th` CC BY 4.0)** are logged below.

---

## 1. Non-Negotiable Data Governance Rules

1. **No invented real-world data:** Do not fabricate Gera street layouts, building footprints, stop coordinates, line routes, or official GVB timetables. Any temporary test fixture must be explicitly marked as a placeholder in code, filenames, and documentation.
2. **Preserve raw sources separately:** Store untouched downloaded source files under `data/raw/<source_id>/<YYYY-MM-DD>/` (excluded from Git by default; record SHA-256 checksums and retrieval details here). Store derived, web-optimized static outputs under `data/processed/` (and published tile bundles under `public/data/`).
3. **Verify static web redistribution terms before use:** Because this game runs in a browser and serves static files via Cloudflare Pages or GitHub Pages, every shipped dataset must explicitly permit **public static web redistribution** (and modification into derived tile/mesh formats). Public visibility on a web map does **not** imply redistribution rights.
4. **Preserve license obligations:** Combining datasets (for example OpenStreetMap with official Thuringia geodata) does not remove share-alike, attribution, or redistribution terms. Keep datasets cleanly separated or verify compatibility, and surface all required attributions in the game's Credits/About panel as well as this file.
5. **Google Maps / Google 3D policy:**
   - Google Maps may only be used manually as a human visual reference for architectural and street-character research where permitted by Google's terms.
   - **Never** scrape Google Maps, extract Google 3D meshes, bypass access controls, or convert Google imagery into permanent game assets.
   - Do **not** depend on Google Photorealistic 3D Tiles (EEA billing restrictions effective 8 July 2025 + licensing prohibitions on asset extraction/storage).
6. **Budget compliance:** Prefer €0 open-licensed datasets. Any paid dataset or commercial asset requires explicit user approval and must stay within the **€50** total project budget ceiling.

---

## 2. Candidate Data Sources (Pending Verification)

### 2.1 OpenStreetMap (OSM)
- **Dataset name / Provider:** OpenStreetMap vector data (roads, footpaths, building footprints, land use, White Elster river/water, parks, rail/tram infrastructure) via OpenStreetMap contributors / regional extracts (e.g., Geofabrik Thuringia extract or Overpass API for the small M2 central Gera bounding box).
- **Planned usage:** M2 central Gera vertical slice streets & building footprints; M6 full-city base vectors where compatible; cross-reference for tram tracks.
- **Expected CRS:** WGS 84 (`EPSG:4326`), transformed offline to ETRS89 / UTM Zone 32N (`EPSG:25832`) and local Gera meters.
- **Expected License:** Open Database License (ODbL 1.0) — €0 license fee; requires visible attribution (`© OpenStreetMap contributors`) and careful evaluation of Produced Work vs. Derivative Database obligations for public static web hosting.
- **Verification Status:** `Acquired for M2 vertical slice` (see `[DS-001]` below; full-city M6 extract pending).
- **Verification Checklist:**
  - [x] Confirmed download date (`2026-12-18`), Overpass endpoint, SHA-256 checksum, and central Gera bounding box (`50.8755, 12.0710` to `50.8860, 12.0890`).
  - [x] Added ODbL attribution (`© OpenStreetMap contributors (ODbL 1.0)`) to in-game HUD, `public/data/central_gera_m2.json`, and `DATA_SOURCES.md`.
  - [x] Kept OSM-derived geometry in its own dedicated dataset (`central_gera_m2.json`), cleanly separated from any non-ODbL sources.
  - [x] Verified real positions of Heinrichstraße, Gera Hauptbahnhof, Theater Gera, St. Johanniskirche Gera, Kultur- und Kongresszentrum Gera, and Sorge/Markt inside the extracted dataset.

### 2.2 Thuringia Official Geodata (Geoportal Thüringen / TLBG)
- **Dataset name / Provider:** Official Thuringia open geodata portals (candidate datasets: Gera municipal boundary / Verwaltungsgebiete, Digital Elevation Model DGM, 3D building data LoD1/LoD2, ALKIS footprints, digital orthophotos DOP as reference).
- **Planned usage:** Authoritative Gera municipal boundary (M6), terrain elevation, building heights/volumes if permitted, positional cross-check.
- **Expected CRS:** ETRS89 / UTM Zone 32N (`EPSG:25832`) — native match for project CRS.
- **Expected License:** German open government licenses (commonly `dl-de/by-2-0`) — **must be verified per dataset before download or web bundling**.
- **Verification Status:** `Pending verification` (not yet acquired).
- **Verification Checklist:**
  - [ ] Confirm exact current portal URLs and dataset IDs for Gera.
  - [ ] Confirm permission for modification and public static web hosting in a browser game.
  - [ ] Record exact required attribution wording (e.g., `© GDI-Th` / `TLBG` citation).
  - [ ] Record vertical datum (e.g., DHHN2016) if terrain elevation is used.

### 2.3 City of Gera Municipal Open Data / Planning Data
- **Dataset name / Provider:** Stadt Gera official municipal geodata / open data / planning publications (if available).
- **Planned usage:** Supplementary verification of districts, street names, landmarks, and public infrastructure.
- **Expected CRS:** Likely `EPSG:25832` (verify per dataset).
- **Expected License:** Unknown — verify per dataset.
- **Verification Status:** `Pending verification` (not yet acquired).

### 2.4 GVB Verkehrs- und Betriebsgesellschaft Gera mbH / VMT (Official Transit Info)
- **Dataset name / Provider:** Official GVB Gera / VMT publications for **tram lines 1, 2, and 3** (network maps, stop sequences, route variants, service patterns, timetables) and any official open GTFS / DELFI transit feed if available.
- **Planned usage:** Authoritative verification of current Gera tram lines 1, 2, and 3, stop names, platform sides, track corridors, and schedules (M3/M4 central Gera prototype, M5 full lines, M7 timetables).
- **Expected License:** Website PDFs/timetables are typically copyrighted reference material; check whether an openly licensed VMT/DELFI GTFS feed permits static web redistribution. If official timetables cannot be redistributed directly, build clearly labeled **prototype schedules** rather than misrepresenting them as official GVB timetables.
- **Verification Status:** `Full Lines 1, 2 & 3 verified (2026-12-18)` — official timetable redistribution license pending M7 (currently using clearly labeled prototype schedules).
- **Verification Checklist:**
  - [x] Verified Gera tram gauge (`1,000 mm` metre gauge) and central Gera Line 1 (`Untermhaus – Hauptbahnhof/Theater – Puschkinplatz/Bibliothek – Heinrichstraße – Zwötzen`) and Line 3 (`Bieblach-Ost – Friedrich-Engels-Straße – Leipziger Straße/Metropol – Sorge/Markt – Heinrichstraße – Lusan/Zeulsdorf`) stop alignments on `2026-12-18` against `gvbgera.de`.
  - [x] Verified complete end-to-end bidirectional stop sequences and termini for **Line 1** (`13` stops, `Untermhaus ↔ Zwötzen`), **Line 2** (`9` stops, `Bahnhof Zwötzen ↔ Lusan/Zeulsdorf`), and **Line 3** (`25` stops, `Bieblach-Ost ↔ Lusan/Zeulsdorf`) on `2026-12-18` against official GVB / OSM `route=tram` relations (`#4673902`, `#4673903`, `#4715493`, `#4715494`, `#4715526`, `#4715527`).
  - [ ] Verify redistribution license before shipping any official timetable data in static JSON files (otherwise retain clearly labeled prototype schedules).

### 2.5 Visual Reference Only (Non-Extractable)
- **Sources:** Public map viewers and public photography inspected **manually by humans only** for architectural style, roof shapes, and street character.
- **Permitted usage:** Visual inspiration for authoring **100% original** stylized Blender `.glb` models and textures.
- **Prohibited usage:** Downloading map tiles, scraping imagery, extracting 3D meshes, or shipping third-party textures.

---

## 3. Acquired Datasets Log

### [DS-001] OpenStreetMap Central Gera Vector Extract (Milestone M2)
- **Provider:** OpenStreetMap contributors (via `https://overpass-api.de/api/interpreter`)
- **Retrieval Method:** Repeatable Overpass script `tools/fetchCentralGeraOsm.mjs` (`BBOX: S=50.8755, W=12.0710, N=50.8860, E=12.0890`)
- **Download Date & Version:** `2026-12-18` (live OSM snapshot at retrieval time)
- **Local Raw Path (gitignored):** `data/raw/osm/2026-12-18/central_gera_overpass.json` (`2,290,653` bytes, SHA-256: `93b06fede8b04ee618ae563b4d2111f733ad73e259b0644188d7beb3e89f8af0`)
- **Local Processed / Static Web Path:** `data/processed/central_gera_m2.json` -> `public/data/central_gera_m2.json` (`499.7 kB` compact JSON)
- **Source CRS -> Target CRS:** `EPSG:4326` (WGS 84) -> `EPSG:25832` (ETRS89 / UTM Zone 32N) -> Local Gera Meters anchored at `E=716600 m, N=5641000 m`
- **Coverage & Known Gaps:** Central Gera (`~1.4 km × ~1.3 km` around Heinrichstraße, Gera Hauptbahnhof, Theater Gera, St. Johanniskirche, Kultur- und Kongresszentrum, Sorge/Markt). `1,373` buildings (`20` exact OSM `height`, `830` derived from OSM `building:levels`, `523` documented fallback height estimates), `1,149` roads/paths, `61` parks/plazas/water polygons. Terrain elevation is flat (`y=0`) until official DGM integration in later milestones. Tram rail ways (`59` OSM ways present in raw file) are intentionally NOT encoded as gameplay tracks in M2 pending authoritative GVB verification in M3.
- **License:** Open Database License (ODbL 1.0) — `https://opendatacommons.org/licenses/odbl/1-0/`
- **Attribution Text:** `© OpenStreetMap contributors (ODbL 1.0)`
- **Permitted Use (Free / Hobby / Commercial Browser Game):** Yes, €0 license fee, subject to ODbL 1.0 attribution and share-alike obligations for derivative databases.
- **Public Static Web Redistribution & Modification Allowed:** Yes, under ODbL 1.0 with visible attribution and clear provenance.
- **Modifications Made:** Reprojected via `tools/buildCentralGeraData.mjs` from `EPSG:4326` to `EPSG:25832` and shifted to local Gera meter origin; normalized polygon rings to CCW; removed degenerate rings (`< 4 m²`); classified building/road/area styles; computed heights from `height` / `building:levels` or documented defaults; exported compact JSON.

### [DS-002] Central Gera 1,000 mm Tram Track Network & Verified Stops (Milestone M3)
- **Provider:** Geometry derived from OpenStreetMap contributors (`[DS-001]`, ODbL 1.0); track gauge (`1,000 mm`), line assignments (`Line 1`, `Line 3`), and central stop corridors cross-verified against official GVB Verkehrs- und Betriebsgesellschaft Gera mbH public network information (`gvbgera.de`).
- **Verification Date:** `2026-12-18`
- **Local Processed / Static Web Path:** `data/processed/central_gera_tracks_m3.json` -> `public/data/central_gera_tracks_m3.json` (`36.3 kB`)
- **Coverage & Known Gaps:** Central Gera prototype track network (`63` TrackNodes including `5` switches, `63` TrackSegments totaling `7,445.36 m`, `16` stop positions, and 2 contiguous prototype corridors: Line 1 `Heinrichstraße -> Puschkinplatz/Bibliothek -> Hauptbahnhof/Theater -> Otto Dix` [`1,548.99 m`] and Line 3 `Herderstraße/Stadtarchiv -> Friedrich-Engels-Straße -> Leipziger Straße/Metropol -> Sorge/Markt -> Heinrichstraße` [`2,271.09 m`]). Does not yet include outer termini or Line 2 (planned for M5).
- **License & Attribution:** Geometry under ODbL 1.0 (`© OpenStreetMap contributors (ODbL 1.0)`); no copyrighted GVB timetable PDFs or graphics are redistributed.
- **Modifications Made:** Extracted `59` OSM `railway=tram` ways via `tools/buildCentralGeraTracks.mjs`, split at shared nodes into directed `TrackSegment`s, bound stops to exact segment distances, and validated full graph connectivity.

### [DS-003] Full Gera 1,000 mm Tram Network & Bidirectional Lines 1, 2, 3 (Milestone M5)
- **Provider:** OpenStreetMap contributors (`https://overpass-api.de/api/interpreter`, ODbL 1.0); full Line 1, 2, and 3 routes, termini, and stop lists cross-verified against GVB Gera (`gvbgera.de`, `2026-12-18`).
- **Retrieval Method:** Repeatable Overpass script `tools/fetchGeraTramNetworkOsm.mjs` (`BBOX: S=50.830, W=12.020, N=50.920, E=12.140`, including `railway=tram`, tram stops, and `route=tram` relations).
- **Download Date & Version:** `2026-12-18`
- **Local Raw Path (gitignored):** `data/raw/osm/2026-12-18/gera_tram_network_overpass.json` (`506,148` bytes, SHA-256: `499a85357aceb674bf52b550893a3ddbff9e1f6568bd2167ea773b33f384830e`)
- **Local Processed / Static Web Path:** `data/processed/gera_tracks_m5.json` -> `public/data/gera_tracks_m5.json` (`240.3 kB`)
- **Coverage & Known Gaps:** Complete Gera municipal tram network (`315` TrackNodes including `102` switches, `438` directed TrackSegments, `19` shared multi-line blocks, `140` bound stop positions) covering all 8 bidirectional route patterns: Line 1 (`Untermhaus ↔ Zwötzen`, 13 stops, ~6.1 km each way, `#f78a21`), Line 2 (`Bahnhof Zwötzen ↔ Lusan/Zeulsdorf`, 9 stops, ~3.3 km each way, `#fbba00`), Line 3 (`Bieblach-Ost ↔ Lusan/Zeulsdorf`, 25 stops, ~11.4 km each way, `#ef1c29`), and Weekday Peak-Hour Line 3E short-turn reinforcements (`Bieblach-Ost ↔ Lusan/Brüte`, 23 stops, ~10.4 km each way, `#c41621`, OSM relations `#10608303` / `#10608302`, integrated in M8). Schedules remain clearly labeled `[Prototype Schedule]`.
- **License & Attribution:** Geometry under ODbL 1.0 (`© OpenStreetMap contributors (ODbL 1.0)`); no copyrighted GVB timetable PDFs or artwork redistributed.
- **Modifications Made:** Built via `tools/buildGeraTramNetwork.mjs`: split `288` tram ways at shared nodes, generated shared-block reverse edges on single-track sections, corrected reversed OSM member order on relation `#4715526`, bound stop nodes to exact segment distances, and validated full graph connectivity.

### [DS-004] Official Gera Municipal Boundary & Full Urban Gera 500 m Spatial Tiles (Milestone M6)
- **Provider:** OpenStreetMap contributors (`https://overpass-api.de/api/interpreter` & `https://overpass.kumi.systems/api/interpreter`, ODbL 1.0)
- **Retrieval Method:** Repeatable Overpass script `tools/fetchFullGeraCityOsm.mjs` (official municipal boundary `de:amtlicher_gemeindeschluessel=16052000` + White Elster river/water + 4 urban latitude strips covering `S=50.830, W=12.038` to `N=50.916, E=12.126`).
- **Download Date & Version:** `2026-12-18`
- **Local Raw Paths (gitignored, under `data/raw/osm/2026-12-18/`):**
  - `gera_boundary_and_water.json` (`518,374` bytes, SHA-256: `c5d29e8a8267d133539d08a8aa45895cd4c5237b8634a6f5da8f79751b60d818`)
  - `gera_urban_strip1_south_lusan_zwoetzen.json` (`5,197,619` bytes, SHA-256: `d95146b230f4a5e6c8038ca80413f3d28150507a4dda14b9163f31eea36040bd`)
  - `gera_urban_strip2_mid_south_debschwitz.json` (`5,977,343` bytes, SHA-256: `31eb20cc8732945dc5074996feeba90c25445576bfca30f95e12394bc04a360d`)
  - `gera_urban_strip3_central_untermhaus.json` (`8,356,958` bytes, SHA-256: `144594079121ef22abed8876bb6b9b2132b98f22607b10b7b9b5ff7391ea06cd`)
  - `gera_urban_strip4_north_bieblach_tinz.json` (`4,256,754` bytes, SHA-256: `b6b0e4dba643c1c716026b74a8f8c8331ec552c8833aace91e7a278577c920bd`)
- **Local Processed / Static Web Paths:** `public/data/gera_tile_manifest.json` (`141.9 kB`) + `323` `500 m × 500 m` static tiles under `public/data/tiles/tile_<tx>_<tz>.json` (`4.53 MB` total, avg `14.4 kB/tile`), summary in `data/processed/gera_tile_manifest_m6.json`.
- **Source CRS -> Target CRS:** `EPSG:4326` -> `EPSG:25832` -> Local Gera Meters (`E=716600 m, N=5641000 m`).
- **Coverage & Known Gaps:** Full Gera municipal boundary (`35` outer boundary segments), `23,637` buildings, `7,685` roads/paths, `1,053` parks/plazas/water bodies, `10` White Elster river segments covering all urban tram districts (`Bieblach-Ost`, `Tinz`, `Untermhaus`, `Zentrum`, `Debschwitz`, `Pforten`, `Zwötzen`, `Lusan`, `Zeulsdorf`). Outer rural farmsteads beyond the urban bounding box are represented by the municipal boundary outline; terrain elevation remains flat (`y=0`).
- **License & Attribution:** Open Database License (ODbL 1.0) — `© OpenStreetMap contributors (ODbL 1.0)` displayed continuously in-game.

### [DS-005] Gera 3D Elevation Topography Grid (Milestone M8)
- **Provider:** Mapzen / Tilezen Terrain Tiles hosted on AWS Open Data Registry (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/{x}/{y}.png`) — European mosaic compiled from EU-DEM & SRTM.
- **Retrieval Method:** Repeatable offline script `tools/fetchGeraElevation.mjs` downloading 9 Zoom-12 Terrarium PNG tiles (`x=2184..2186, y=1372..1374`, `~24 m/px` native resolution) covering the full Gera bounding box (`X ∈ [-5500, +6000] m`, `Z ∈ [-9000, +7000] m`).
- **Download Date & Version:** `2026-12-18`
- **Local Raw Path (gitignored):** `data/raw/elevation/2026-12-18/terrarium_z12_manifest.json` + 9 untouched PNG tiles (`933.2 kB` total, manifest SHA-256: `e87382a92bca6e7423c2bc3e5356247e5ad97847b718620c2b08d608138aee76`)
- **Local Processed / Static Web Paths:** `data/processed/gera_elevation_m8.json` -> `public/data/gera_elevation_m8.json` (`49.8 kB` compact JSON, `93 × 129 = 11,997` samples at `125 m` grid spacing = exact `4 × 4` sub-grid per `500 m` city tile).
- **Source CRS -> Target CRS:** Web Mercator (`EPSG:3857`) -> WGS 84 (`EPSG:4326`) -> `EPSG:25832` -> Local Gera Meters (`E=716600 m, N=5641000 m`, reference origin elevation `198.6 m NHN` -> `localY = 0.0 m`).
- **Verified Relief Spot-Checks:** White Elster valley at Untermhaus `189.6 m NHN` (`-9.0 m`), Central Gera `198.6 m NHN` (`0.0 m`), Zwötzen `205.7 m NHN` (`+7.1 m`), Bieblach-Ost `218.2 m NHN` (`+19.6 m`), Lusan/Brüte `233.3 m NHN` (`+34.7 m`), Lusan/Zeulsdorf `239.2 m NHN` (`+40.6 m`); full Gera municipal range `174.5 m`–`371.2 m NHN`.
- **License & Attribution:** AWS Open Data Registry (free to use, modify, and redistribute statically for €0 with attribution: `Elevation: Mapzen / Tilezen Terrain Tiles (AWS Open Data Registry — EU-DEM & SRTM)`, surfaced in HUD footer & Credits modal).
- **Modifications Made:** Decoded Terrarium RGB PNGs via pure Node.js (`tools/buildGeraElevationGrid.mjs`, zero external dependencies), bilinearly sampled onto Gera's `125 m` `EPSG:25832` local meter grid, and quantized to decimeter offsets relative to `198.6 m NHN`.

### [DS-006] Official Thuringia TLBG LoD2 3D CityGML Building Models — Gera (Milestone M9)
- **Provider:** Thüringer Landesamt für Bodenmanagement und Geoinformation (TLBG) / Geoportal Thüringen (GDI-Th).
- **Source Files (local gitignored `external sources/`):** 9 official `2 km × 2 km` CityGML LoD2 archives (`LoD2_32_714_5636_2_TH.zip` through `LoD2_32_718_5642_2_TH.zip`, `36.4 MB` compressed; delivery/freshness `2026-02-19`, per-archive SHA-256 checksums recorded in `data/processed/gera_lod2_summary_m9.json`).
- **Source CRS -> Target CRS:** Native `ETRS89_UTM32 * DE_DHHN2016_NH` (`EPSG:25832` Easting/Northing + `DHHN2016` height) -> shifted directly to `GERA_LOCAL_ORIGIN (E=716600 m, N=5641000 m)` with ground heights aligned flush to Gera's M8 contoured terrain mesh and `-2.2 m` hillside foundation skirts.
- **Local Processed / Static Web Paths:** `143` static `500 m × 500 m` LoD2 geometry tiles under `public/data/lod2/lod2_<tx>_<tz>.json` (`24.73 MB` total, avg `177.1 kB/tile`, linked via `lod2Url` in `public/data/gera_tile_manifest.json`), summary in `data/processed/gera_lod2_summary_m9.json`.
- **Coverage & Highlights:** `27,562` authentic 3D LoD2 buildings (`235,577` wall faces, `59,951` pitched/gable/hipped/flat roof faces, `662,470` triangles) covering Central Gera (**Gera Arcaden**, Hauptbahnhof, Theater Gera, St. Johanniskirche, Markt), Untermhaus, Debschwitz, Zwötzen, Lusan, Zeulsdorf, Tinz, and Bieblach-Ost. Outer rural tiles beyond the 9 LoD2 blocks seamlessly retain OSM buildings (`[DS-004]`).
- **License & Attribution:** Creative Commons Attribution 4.0 International (**CC BY 4.0**) — required attribution `© GDI-Th / TLBG Thüringen (CC BY 4.0)` displayed continuously in the HUD and Credits modal.
- **Modifications Made:** Parsed CityGML XML directly from ZIP streams via `tools/buildGeraLod2Tiles.mjs` (zero external dependencies), classified ALKIS `<bldg:function>` and `<bldg:roofType>` codes into wall/roof materials, triangulated arbitrary 3D planar roof & wall faces, quantized coordinates to decimeters relative to tile origins, and partitioned into Gera's `500 m` streaming grid.

### [DS-007] Official Thuringia TLBG DOP20 Aerial Orthophotos — Gera (Milestone M10)
- **Provider:** Thüringer Landesamt für Bodenmanagement und Geoinformation (TLBG) / Geoportal Thüringen (GDI-Th).
- **Source Files (local gitignored `external sources/`):** 6 multi-download archives (`Mehrfachdownload_cEtgeK_KIzY1y.zip`, `Mehrfachdownload_Lc86Sb_EwTLU7.zip`, `Mehrfachdownload_oxoqpy_X0Bcfz.zip`, `Mehrfachdownload_Q8Kp3Q_LGPe3X.zip`, `Mehrfachdownload_f92nLF_JUKzFk.zip`, `Mehrfachdownload_73jUzd_O23QgH.zip`, `3.44 GB` total) containing 23 unique full-color blocks (`22 × 1 km²` 2024–2025 `dop20rgbi` + `1 × 4 km²` 2008 `dop20rgb`, `0.20 m/px`, `EPSG:25832`; older 1988/1997 grayscale `dop20pan` tiles intentionally excluded for visual consistency).
- **Local Processed / Static Web Paths:** `118` georeferenced `512 × 512` RGB JPEG tiles under `public/data/ortho/ortho_<tx>_<tz>.jpg` (`10.63 MB` total, avg `92.2 kB/tile`, linked via `orthoUrl` in `public/data/gera_tile_manifest.json`), summary in `data/processed/gera_ortho_summary_m10.json`.
- **License & Attribution:** Creative Commons Attribution 4.0 International (**CC BY 4.0**) — required attribution `© GDI-Th, Freistaat Thüringen (CC BY 4.0)` displayed in the HUD and Credits modal.
- **Modifications Made:** Decoded via headless Blender 5.3.1 + NumPy (`tools/buildGeraOrthoTiles.py`) using `alpha_mode='CHANNEL_PACKED'` (preventing NIR band-4 premultiplication), anti-aliased `5×5` block-downsampled, re-tiled cleanly onto Gera's `500 m × 500 m` `EPSG:25832` grid anchored at `(716600, 5641000)`, and compressed to web-ready `512 × 512` sRGB JPEGs.
- **Modifications Made:** Deduplicated ways across strips via `tools/buildGeraCityTiles.mjs`, reprojected to local Gera meters, partitioned into `500 m × 500 m` tiles, generated coarse `LOD 1` silhouette blocks, and snapped district navigation pins to verified tram termini.

When acquiring any additional dataset in M7+, record it using this template:

```markdown
### [DS-001] <Dataset Name>
- **Provider:** <Organization>
- **Source URL / Retrieval Method:** <URL or API query>
- **Download Date & Version:** <YYYY-MM-DD / version>
- **Local Raw Path:** `data/raw/<folder>/<file>` (SHA-256: `<hash>`)
- **Local Processed / Static Web Path:** `data/processed/<folder>/<file>` -> `public/data/<file>`
- **Source CRS -> Target CRS:** `<EPSG:XXXX>` -> `EPSG:25832` -> Local Gera Meters
- **Coverage & Known Gaps:** <Description>
- **License:** <Exact license name + URL>
- **Attribution Text:** `<Exact required text>`
- **Permitted Use (Free / Hobby / Commercial Browser Game):** <Verified Yes/No + details>
- **Public Static Web Redistribution & Modification Allowed:** <Verified Yes/No + conditions>
- **Modifications Made:** <Clipping, simplification, coordinate shift, tiling, mesh generation>
```
