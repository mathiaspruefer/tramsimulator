# Data Sources & Licensing Registry — Gera Tram Simulator

This document tracks every external geographic, elevation, imagery, and public transport dataset considered or used in **Gera Tram Simulator** (hosted as a public static browser game).

> **Status as of M5 (2026-12-18):** Verified OpenStreetMap central Gera extract (`[DS-001]`), central corridor verification (`[DS-002]`), and the **complete Gera 1,000 mm tram network & bidirectional Lines 1, 2, and 3** (`[DS-003]`, cross-verified against GVB Gera on `2026-12-18`) are logged below. Full Gera municipal buildings/boundary extract (M6) and official timetable redistribution checks (M7) remain pending.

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
- **Coverage & Known Gaps:** Complete Gera municipal tram network (`315` TrackNodes including `102` switches, `438` directed TrackSegments, `19` shared multi-line blocks, `94` bound stop positions) covering all 6 bidirectional route patterns: Line 1 (`Untermhaus ↔ Zwötzen`, 13 stops, ~6.1 km each way, `#f78a21`), Line 2 (`Bahnhof Zwötzen ↔ Lusan/Zeulsdorf`, 9 stops, ~3.3 km each way, `#fbba00`), and Line 3 (`Bieblach-Ost ↔ Lusan/Zeulsdorf`, 25 stops, ~11.4 km each way, `#ef1c29`). Short-turn Line 3 variant (`Lusan/Brüte`, OSM relations `#10608302`/`#10608303`) is preserved in the raw extract for optional future M7 scheduling. Schedules remain clearly labeled `[Prototype Schedule]`.
- **License & Attribution:** Geometry under ODbL 1.0 (`© OpenStreetMap contributors (ODbL 1.0)`); no copyrighted GVB timetable PDFs or artwork redistributed.
- **Modifications Made:** Built via `tools/buildGeraTramNetwork.mjs`: split `288` tram ways at shared nodes, generated shared-block reverse edges on single-track sections, corrected reversed OSM member order on relation `#4715526`, bound stop nodes to exact segment distances, and validated full graph connectivity.

When acquiring any additional dataset in M6+, record it using this template:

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
