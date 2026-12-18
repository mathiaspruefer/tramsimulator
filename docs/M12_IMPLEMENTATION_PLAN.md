# Milestone M12 Implementation Plan — Overhead Tram Catenary Network & Hero Landmark Accents

**Date:** 2026-12-18  
**Budget impact:** `€0.00` (pure procedural TypeScript/Babylon.js batched geometry + ThinInstances + DynamicTexture signage)

---

## 1. Deliverables
1. **Pure-TypeScript Catenary Mast & Contact Wire Geometry (`src/rendering/catenaryGeometry.ts` + `catenaryGeometry.test.ts`):**
   - Computes exact contact wire elevation matching our M11 tram pantograph collector (`+5.08 m` above contoured terrain `localY`, touching `RAIL_HEAD_HEIGHT 0.30 m + panto_collector 4.78 m`).
   - Computes spatially deduplicated support mast & cantilever cross-arm placements (`computeCatenaryMastPlacements`) every `44 m` along all deduplicated physical track blocks in `TrackGraph`, offset `2.35 m` laterally outside the track centerline, skipping within `16 m` of existing masts or `11 m` of stop platforms so busy junctions (Heinrichstraße, Sorge/Markt) stay clean and uncluttered.
2. **Ultra-Lean 3-Draw-Call Catenary Renderer (`src/rendering/catenaryRenderer.ts`):**
   - **Draw 1:** Single batched overhead contact wire mesh (`gera_catenary_wire_batch`) draped along `ElevationGrid` at `+5.08 m` across the entire Gera `1,000 mm` network.
   - **Draw 2:** Single `ThinInstance` tapered dark-steel mast mesh (`gera_catenary_masts_instanced`, grounded `-0.5 m` into slopes).
   - **Draw 3:** Single `ThinInstance` horizontal cantilever cross-arm mesh (`gera_catenary_arms_instanced`) reaching from mast top to the overhead contact wire.
3. **Hero Landmark Architectural Accents & Illuminated Rooftop Signage (`src/rendering/heroLandmarksRenderer.ts`):**
   - Enhances Gera's 5 verified central landmarks directly atop their real TLBG LoD2 roofs (using exact verified coordinates & LoD2 roof heights):
     - **Gera Arcaden** (`-145.0, -461.0`): Illuminated architectural rooftop sign (`GERA ARCADEN`) + glass skylight accent lanterns.
     - **Hauptbahnhof Gera** (`-103.5, 355.2`): Classic German railway station rooftop sign (`Gera Hbf`) + warm night forecourt accent glow.
     - **Theater Gera** (`-362.3, 364.5`): Warm classical brass-framed rooftop marquee (`THEATER GERA`) + golden night illumination.
     - **St. Johanniskirche Gera** (`145.7, 119.4`): Gilded finial accent & warm tower spire night uplight.
     - **Kultur- und Kongresszentrum Gera** (`138.2, -232.2`): Crisp architectural roof sign (`KuK GERA`) + night glow.

---

## 2. Verification Criteria
- `npm run typecheck` exits `0`.
- `npm test` passes all existing 63 tests + new `catenaryGeometry.test.ts` tests (mast deduplication, platform clearance, exact `+5.08 m` pantograph wire contact height).
- `npm run build` exits `0` cleanly.
- Live `1920×1080` WebGL 2 browser QA confirming `0` errors, overhead catenary wires meeting tram pantographs cleanly at Zoom 3, neat support masts & arms along curved tracks, and crisp hero landmark signs & night illumination on *Gera Arcaden*, *Hauptbahnhof*, and *Theater Gera*.
