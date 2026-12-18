# Data Sources & Licensing Registry — Gera Tram Simulator

This document tracks every external geographic, elevation, imagery, and public transport dataset considered or used in **Gera Tram Simulator**.

> **Status as of M0 (2026-12-18):** No external datasets have been downloaded, imported, or encoded yet. All entries below are **candidate sources** awaiting verification before Milestone M1/M2 acquisition.

---

## 1. Non-Negotiable Data Governance Rules

1. **No invented real-world data:** Do not fabricate Gera street layouts, building footprints, stop coordinates, line routes, or official GVB timetables. Any temporary test fixture must be explicitly marked as a placeholder in code, filenames, and documentation.
2. **Preserve raw sources separately:** Store untouched downloaded source files under `data/raw/<source_id>/<YYYY-MM-DD>/` (excluded from Git by default; record checksums and download URLs here). Store derived, normalized outputs under `data/processed/`.
3. **Verify license before use:** Public visibility on a web map or portal does **not** grant permission to download, transform, or redistribute data in a game.
4. **Preserve license obligations:** Combining datasets (for example OpenStreetMap with municipal open data) does not remove share-alike, attribution, or redistribution terms. Document any derivative/collective-database implications explicitly.
5. **Google Maps / Google 3D policy:**
   - Google Maps may only be used manually as a visual reference for research where permitted by Google's terms.
   - **Never** scrape Google Maps, extract Google 3D meshes, bypass access controls, or convert Google imagery into permanent game assets.
   - Do **not** depend on Google Photorealistic 3D Tiles. Do not consider any Google Maps Platform integration without first verifying current EEA/Germany availability and exact game-use terms.

---

## 2. Candidate Data Sources (Pending Verification)

### 2.1 OpenStreetMap (OSM)
- **Dataset name / Provider:** OpenStreetMap vector data (roads, footpaths, building footprints, land use, water, railways/tram tracks, stop nodes) via OpenStreetMap contributors / regional extracts (e.g., Geofabrik Thuringia extract or Overpass API for small M1 bbox).
- **Planned usage:** M1 vertical slice street & building footprints; M2 full-city base vectors where compatible with official geodata; cross-reference for tram track geometry.
- **Expected CRS:** WGS 84 (`EPSG:4326`), to be transformed to ETRS89 / UTM Zone 32N (`EPSG:25832`) during pipeline ingestion.
- **Expected License:** Open Database License (ODbL 1.0) — requires attribution (`© OpenStreetMap contributors`) and careful review of Produced Work vs. Derivative Database obligations if bundled or modified.
- **Verification Status:** `Pending verification` (not yet acquired).
- **Verification Checklist:**
  - [ ] Confirm exact download date, extract source, and bounding polygon.
  - [ ] Document ODbL attribution placement (credits screen, `README.md`, `DATA_SOURCES.md`, build notices).
  - [ ] Confirm separation between ODbL-derived geometry and proprietary/other-licensed datasets to avoid license conflicts.
  - [ ] Verify completeness and positional accuracy in central Gera (Heinrichstraße, Gera Hauptbahnhof, Theater).

### 2.2 Thuringia Official Geodata (Geoportal Thüringen / TLBG — Landesamt für Bodenmanagement und Geoinformation)
- **Dataset name / Provider:** Official Thuringia open geodata portals (candidate datasets: municipal boundary / Verwaltungsgebiete, Digital Elevation Model DGM1/DGM, 3D building models LoD1/LoD2, ALKIS building footprints, digital orthophotos DOP as reference).
- **Planned usage:** Authoritative municipal boundary of Gera (M2), terrain elevation (M2), building heights/volumes if permitted (M1/M2), positional cross-check of streets and tracks.
- **Expected CRS:** ETRS89 / UTM Zone 32N (`EPSG:25832`) — aligns directly with project CRS.
- **Expected License:** Typically German open government licenses such as `dl-de/by-2-0` (Datenlizenz Deutschland – Namensnennung – Version 2.0) or portal-specific open data terms — **must be verified per dataset at download time**.
- **Verification Status:** `Pending verification` (not yet acquired).
- **Verification Checklist:**
  - [ ] Verify exact current portal URLs and dataset identifiers for Gera.
  - [ ] Verify exact license per dataset (commercial & non-commercial game use, modification, redistribution of derived 3D meshes).
  - [ ] Record exact required attribution wording (e.g., `© GDI-Th` / `TLBG` wording as specified by the license).
  - [ ] Verify vertical datum (e.g., DHHN2016) if terrain elevation is imported.

### 2.3 City of Gera Municipal Open Data / Planning Data
- **Dataset name / Provider:** Stadt Gera official municipal geodata / open data / urban planning publications (if available).
- **Planned usage:** Supplementary verification of municipal districts, street names, landmarks, and public infrastructure.
- **Expected CRS:** Likely `EPSG:25832` (to verify per file).
- **Expected License:** Unknown — must verify per dataset.
- **Verification Status:** `Pending verification` (not yet acquired).

### 2.4 GVB Verkehrs- und Betriebsgesellschaft Gera mbH (Official Transit Info)
- **Dataset name / Provider:** Official GVB Gera publications / VMT (Verkehrsverbund Mittelthüringen) transit information for **tram lines 1, 2, and 3** (network maps, stop lists, route variants, service patterns, and timetables) and any official GTFS / DELFI open transit feed if available.
- **Planned usage:** Authoritative verification of current tram lines 1, 2, and 3, stop names, platform sides, route patterns, and schedules (M1 prototype corridor, M3 infrastructure, M4 full lines).
- **Expected CRS:** N/A (tabular/schematic) or `EPSG:4326` for GTFS stop coordinates (verify against physical track geometry).
- **Expected License:** Official website PDFs/timetables are typically copyrighted reference material; check whether official VMT/DELFI GTFS open data exists under a redistributable open license (e.g., CC BY / dl-de-by). If official timetables cannot be redistributed directly, create clearly labeled **prototype schedules** rather than misrepresenting them as official GVB timetables.
- **Verification Status:** `Pending verification` (not yet acquired).
- **Verification Checklist:**
  - [ ] Verify current active routes and stop sequences for Gera tram lines 1, 2, and 3 with verification date.
  - [ ] Check central Gera (Heinrichstraße, Gera Hauptbahnhof, Theater) track alignments and line assignments for M1.
  - [ ] Check licensing of any GTFS or timetable feed before embedding schedule data in the repository.

### 2.5 Visual Reference Only (Non-Extractable)
- **Sources:** Public map viewers (e.g., Google Maps, Street View, official map viewers, public photography) used **strictly for human visual inspection** of architectural style, roof shapes, and street character.
- **Permitted usage:** Reference only for authoring **100% original** stylized 3D models and textures in Blender.
- **Prohibited usage:** Downloading tiles, scraping imagery, extracting 3D geometry, or shipping third-party textures.

---

## 3. Acquired Datasets Log

*No datasets have been acquired yet in Milestone M0.*

When acquiring any dataset in M1+, add an entry using this template:

```markdown
### [DS-001] <Dataset Name>
- **Provider:** <Organization>
- **Source URL / Retrieval Method:** <URL or API query>
- **Download Date & Version:** <YYYY-MM-DD / version>
- **Local Raw Path:** `data/raw/<folder>/<file>` (SHA-256: `<hash>`)
- **Local Processed Path:** `data/processed/<folder>/<file>`
- **Source CRS -> Target CRS:** `<EPSG:XXXX>` -> `EPSG:25832` -> Local Unity Meters
- **Coverage & Known Gaps:** <Description>
- **License:** <Exact license name + URL>
- **Attribution Text:** `<Exact required text>`
- **Permitted Use (Commercial / Non-Commercial Game):** <Verified Yes/No + details>
- **Redistribution & Modification Allowed:** <Verified Yes/No + conditions>
- **Modifications Made:** <Clipping, simplification, coordinate shift, mesh extrusion, etc.>
```
