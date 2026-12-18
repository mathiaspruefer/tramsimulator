# Data Sources & Licensing Registry — Gera Tram Simulator

This document tracks every external geographic, elevation, imagery, and public transport dataset considered or used in **Gera Tram Simulator** (hosted as a public static browser game).

> **Status as of M0 (2026-12-18):** No external datasets have been downloaded, imported, or encoded yet. All entries below are **candidate sources** awaiting license and accuracy verification before Milestone M2/M3 acquisition.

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
- **Verification Status:** `Pending verification` (not yet acquired).
- **Verification Checklist:**
  - [ ] Confirm download date, extract source, and bounding polygon.
  - [ ] Confirm ODbL attribution placement (in-game Credits/HUD footer, `README.md`, `DATA_SOURCES.md`).
  - [ ] Keep ODbL-derived geometry cleanly separated from incompatible datasets if any exist.
  - [ ] Verify positional completeness in central Gera (Heinrichstraße, Gera Hauptbahnhof, Theater).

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
- **Verification Status:** `Pending verification` (not yet acquired).
- **Verification Checklist:**
  - [ ] Verify active routes, termini, and stop lists for Gera tram lines 1, 2, and 3 with exact verification date.
  - [ ] Verify central Gera (Heinrichstraße, Gera Hauptbahnhof, Theater) track layout and line assignments before M3 encoding.
  - [ ] Verify redistribution license before shipping any timetable data in static JSON files.

### 2.5 Visual Reference Only (Non-Extractable)
- **Sources:** Public map viewers and public photography inspected **manually by humans only** for architectural style, roof shapes, and street character.
- **Permitted usage:** Visual inspiration for authoring **100% original** stylized Blender `.glb` models and textures.
- **Prohibited usage:** Downloading map tiles, scraping imagery, extracting 3D meshes, or shipping third-party textures.

---

## 3. Acquired Datasets Log

*No datasets have been acquired yet in Milestone M0.*

When acquiring any dataset in M2+, record it using this template:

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
