# Milestone M5 Implementation Plan — Real Gera Tram Lines 1, 2, and 3 + Block Reservations

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md` (Sections 5.1–5.6, 6.2, 9)  
**Scope:** Milestone M5 only (complete Gera 1,000 mm physical tram track network, verified bidirectional routes for Lines 1, 2, and 3, block reservations & switch conflict/deadlock handling, multi-tram simultaneous fleet operation & line highlighting; full municipal city buildings/tile streaming are Milestone M6).

---

## 1. Objective

Expand the track infrastructure and transit simulation from a single central Line 1 prototype corridor to the **complete real Gera tram network** featuring **Lines 1, 2, and 3** operating simultaneously across shared track corridors (such as Heinrichstraße, Zwötzen, and Lusan) with safe block reservations and fleet management.

---

## 2. Planned Deliverables

1. **Authoritative GVB Verification & Full Gera Tram OSM Extract (`tools/fetchGeraTramNetworkOsm.mjs`, `DATA_SOURCES.md`):**
   - Verify complete end-to-end stop sequences, termini, and line colors for GVB Gera Lines 1, 2, and 3 (`2026-12-18`).
   - Fetch all `railway=tram` ways, `route=tram` relations, and tram stop nodes across the entire Gera municipal bounding box into gitignored `data/raw/osm/2026-12-18/gera_tram_network_overpass.json` and log checksum + ODbL provenance (`[DS-003]`).
2. **Complete Gera Directed Track Graph & Bidirectional Lines 1, 2, 3 (`tools/buildGeraTramNetwork.mjs`):**
   - Splits all Gera `railway=tram` ways cleanly at switches/crossings into directed `TrackNode`s and `TrackSegment`s (`1,000 mm` metre gauge).
   - Extracts and validates bidirectional route patterns for **Line 1** (`Untermhaus ↔ Zwötzen`), **Line 2** (`Bahnhof Zwötzen ↔ Lusan/Zeulsdorf`), and **Line 3** (`Bieblach-Ost ↔ Lusan/Zeulsdorf`), recording shared track segments across lines.
   - Exports `data/processed/gera_tracks_m5.json` and `public/data/gera_tracks_m5.json`.
3. **Block Reservations, Switches & Deadlock Prevention (`src/track/blockReservation.ts` + tests):**
   - Exclusive track block reservation table (`reserveBlock`, `releaseBlock`, `canReserveBlock`, `getOccupant`).
   - Spatial junction/crossing conflict groups (two crossing or converging segments at the same switch/junction share a conflict zone so trams from different lines cannot collide at Heinrichstraße or other shared junctions).
   - Simple, documented deadlock-prevention policy: a tram checks ahead by its safe stopping distance + 1 upcoming block; if blocked, it smoothly brakes to a safe stop (`signalState = 'signal_red'`); a configurable deadlock timeout/priority rule resolves any symmetric stand-off deterministically.
4. **Multi-Tram Fleet Simulation (`src/transit/fleetManager.ts` + tests):**
   - Spawns and steps multiple simultaneous trams across **Lines 1, 2, and 3** (both directions) using clearly labeled `[Prototype Schedule]` trips over the shared live track graph and block reservation service.
   - Supports lightweight data-only simulation for distant trams while keeping all active trams selectable in Network Management Mode and drivable in Driver Mode.
5. **Rendering & Network Management UI Upgrades:**
   - Full-Gera 1,000 mm track renderer with interactive **Line 1 / Line 2 / Line 3 route highlighting** (`All`, `Line 1`, `Line 2`, `Line 3`) and colored signal indicators at switches/blocked trams.
   - Fleet list in Network Management Mode showing every active tram (line badge, mode `AUTO`/`MANUAL`, speed, next stop, signal state, delay), click-to-select & follow, and one-click switch to manual **Driver Mode** for any tram.
   - Expand camera bounds dynamically to encompass the full Gera tram network (`Untermhaus` / `Bieblach-Ost` in the north to `Zwötzen` / `Lusan/Zeulsdorf` in the south), keeping our detailed M2 central Gera 3D buildings rendered right in the city heart (full municipal building tiles follow in M6).
