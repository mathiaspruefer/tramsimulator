# ADR-0001: Browser-Native Core Architecture for Gera Tram Simulator

- **Status:** Accepted (Milestone M0 — Browser-Only Pivot)
- **Date:** 2026-12-18
- **Decision Makers:** Project Lead / Lead Engineering Agent
- **Source Reference:** `Gera_Tram_Simulator_Browser_Master_Brief.md`
- **Supersedes:** Earlier Unity 6 LTS + URP desktop ADR draft (removed from active scope per user decision for a browser-only hobby project with a €50 ceiling)

---

## Context

**Gera Tram Simulator** is a zero-install, browser-only 3D tram driving and public transport network management game recreating the entire municipal area of Gera, Thuringia, Germany (lines 1, 2, and 3) in a classic isometric strategy aesthetic (*Desperados 1* / *Commandos* inspired, 100% original assets), built as a hobby project with a strict **€50 additional-cost budget ceiling**.

Players must be able to open a URL in Chrome, Edge, or Firefox and play immediately without installing desktop software, creating an account, or requiring a paid game backend.

---

## Decision 1: Browser-Native Stack (Babylon.js + TypeScript + Vite + Blender `.glb`)

### Decision
Build directly for the browser from day one using:
- **Babylon.js (`@babylonjs/core`)** for 3D rendering, orthographic camera, lighting, instancing, and glTF/GLB loading.
- **TypeScript (strict mode)** for all simulation, track graph, transit, vehicle, and UI logic.
- **Vite** for fast local development and tree-shaken static production builds (`dist/`).
- **Blender** exporting binary **`.glb` (glTF 2.0)** files for buildings, landmarks, trams, tracks, stops, and scenery.
- **HTML/CSS/TypeScript HUD overlay** layered cleanly over the `<canvas>` for crisp strategy-game text and panels at **1920 × 1080** initially (responsive scaling in M7).
- **WebGL 2** as the mandatory baseline rendering target, with **WebGPU** structured behind an optional initialization flag for progressive enhancement.

Explicitly excluded: **Unity**, **Godot**, **UPBGE**, and native desktop executables.

### Rationale
- Eliminates engine export wrappers, desktop installers, and C#/WebAssembly web-export limitations while keeping total toolchain cost at **€0**.
- Babylon.js provides mature first-class Blender-to-glTF/GLB support, orthographic cameras, thin instances/mesh instancing, LOD, and WebGL 2 + WebGPU backends.
- TypeScript allows pure, strongly typed simulation modules that execute headlessly in **Vitest** with zero browser or GPU overhead.
- Vite produces portable static bundles deployable for free on **Cloudflare Pages** or **GitHub Pages**.

### Consequences
- All rendering, memory, and bundle-size budgets must be engineered for browser constraints from M0 onward (strict tree-shaking, explicit GPU resource `dispose()`, compact `.glb` assets, and shared materials/atlases).

---

## Decision 2: Projected Coordinates (`EPSG:25832`) to Local Gera Meters

### Decision
Standardize geographic ingestion on **ETRS89 / UTM Zone 32N (`EPSG:25832`)** (meters Easting/Northing) and convert into a local world coordinate system anchored at a single verified reference origin near central Gera:
- `+X` = `(Easting_25832 - OriginEasting_25832)` (East positive, meters)
- `+Z` = `(Northing_25832 - OriginNorthing_25832)` (North positive, meters)
- `+Y` = `(Elevation_Meters - OriginElevation_Meters)` (Up positive, meters; `0` baseline until terrain elevation is integrated)

Raw WGS 84 latitude/longitude (`EPSG:4326`) must **never** be used directly as 3D X/Z coordinates.

### Rationale
- `EPSG:25832` is Thuringia's official metric CRS and avoids geographic distortion across Gera.
- Localizing around a Gera origin keeps WebGL 32-bit float vertex positions tightly bounded (roughly `±15,000 m`), eliminating shader/z-buffer jitter.
- Keeping coordinate math in IEEE-754 `number` (64-bit float in TypeScript) preserves sub-millimeter precision across round-trip conversions.

### Consequences
- The exact local Gera origin constants will be locked from verified central Gera coordinates at the start of M2 and verified with Vitest round-trip and distance tests.
- Coordinate handedness between `EPSG:25832` (+X East, +Z North), Babylon.js scene coordinate space, and Blender glTF/GLB exports must be explicitly verified and tested in M2/M3 so buildings and tracks are never mirrored.

---

## Decision 3: Progressive Spatial Tile Streaming, 3-Level LOD & Instancing

### Decision
Partition Gera's municipal footprint into a configurable spatial tile grid (**`500 m × 500 m` starting default**, tunable via configuration) indexed by a lightweight static JSON tile manifest.

### Rationale
- A browser tab cannot hold every building, street, and tree across Gera in GPU memory simultaneously.
- Progressive fetching of nearby tile assets combined with clean `dispose()` of distant tiles bounds both VRAM and JS heap usage while preserving zero gameplay boundaries across tiles.
- Combining 3 detail levels (distant silhouettes, medium buildings, close detail) with Babylon.js thin instances/instancing and reused Blender modular kits keeps WebGL 2 draw calls low at 1920 × 1080.

### Consequences
- Off-screen trams continue running in pure TypeScript simulation state across the entire city and bind/unbind Babylon.js meshes only when inside loaded visual tiles.

---

## Decision 4: Directed Track Graph Separated from Transit Services

### Decision
Model physical rail infrastructure separately from public transport operations:
1. **`track` (Infrastructure):** Directed graph of `TrackNode` and `TrackSegment` (stable ID, start/end nodes, centerline polyline/spline in meters, length, permitted directions, max speed, track type, block/reservation ID, stop/signal references).
2. **`transit` (Services):** `Line` (Gera 1, 2, 3), `RoutePattern`, `Stop`, `Trip`, `Timetable`, and `ServiceCalendar`.
3. **`vehicles` (Rolling Stock):** Positioned by `(segmentId, distanceAlongSegmentMeters, direction)` with deterministic elapsed-time kinematics (`m/s`, `m/s²`), safe stopping distances, door states, and passenger counts.

### Rationale
- Lines 1, 2, and 3 share physical rail corridors in central Gera; separating infrastructure from services prevents duplicated tracks and simplifies switch/block conflict handling.
- Distance-along-segment positioning prevents trams from drifting off rails regardless of browser frame rate.

---

## Decision 5: Shared In-Browser Simulation, IndexedDB Persistence & Static Hosting

### Decision
- Run **Driver Mode** and **Network Management Mode** against the **same live TypeScript simulation engine** stepped by a deterministic simulation clock (`0×`, `1×`, `2×`, `5×`, `10×`).
- Store save games and user settings locally in **IndexedDB** (versioned schema, zero backend, no mandatory account).
- Deliver the entire application and processed city tiles as static files hosted on free static web hosting (**Cloudflare Pages** or **GitHub Pages**).

### Rationale
- Guarantees seamless mode switching without page reloads or state divergence.
- Keeps recurring hosting and operational costs at **€0**, respecting the strict **€50** hobby budget ceiling.

---

## Alternatives Considered & Rejected

- **Unity 6 LTS / Windows Standalone:** Rejected after user pivot to browser-only zero-install delivery and €0–€50 hobby constraints.
- **Godot 4 Web Export:** Rejected due to WebGL 2 compatibility limitations and lack of C# web export support, plus heavier WASM startup payloads compared to native Babylon.js + TypeScript.
- **Three.js:** Viable, but requires assembling more engine-level architecture (camera rigs, scene management, glTF animations, lighting/instancing workflows) manually compared to Babylon.js.
- **Google Photorealistic 3D Tiles:** Rejected due to EEA availability restrictions (effective 8 July 2025), ToS prohibitions on asset extraction/storage, paid metering risks, and mismatch with the stylized classic isometric aesthetic.
