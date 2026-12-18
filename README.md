# Gera Tram Simulator

A browser-native 3D tram simulation and public transport network management game recreating the municipal area of **Gera, Thuringia, Germany** in a classic isometric real-time strategy aesthetic (inspired by *Desperados 1* and *Commandos* using 100% original assets).

> **Authoritative Master Brief:** [Gera_Tram_Simulator_Browser_Master_Brief.md](Gera_Tram_Simulator_Browser_Master_Brief.md)  
> **Project Status:** **All Milestones M0–M7 Complete & Verified** — ready to play locally (`npm run dev`) or deploy as a free static site to Cloudflare Pages / GitHub Pages ([docs/DEPLOYMENT_STATIC_HOSTING.md](docs/DEPLOYMENT_STATIC_HOSTING.md)). See [PROJECT_STATUS.md](PROJECT_STATUS.md).

---

## Core Browser-Native Stack

- **Target Platform:** Modern desktop web browsers (Chrome, Edge, Firefox) — **1920 × 1080** initially, responsive later (no installer, no native desktop executable, no Unity, no Godot)
- **3D Engine:** **Babylon.js**
- **Rendering Baseline:** **WebGL 2** (with **WebGPU** as an optional progressive enhancement)
- **Language:** **TypeScript** (strict mode)
- **Build & Dev Server:** **Vite** (outputs static bundle to `dist/`)
- **Testing:** **Vitest** (headless unit tests for pure TypeScript domain logic)
- **3D Authoring & Runtime Format:** **Blender** exporting binary **`.glb` (glTF 2.0)** assets
- **Geographic Processing:** **QGIS** + scriptable pipeline (`EPSG:25832` -> local Gera meters)
- **Save Games & Settings:** Local browser storage via **IndexedDB** (no account, no dedicated backend)
- **Hosting:** Free static web hosting (**Cloudflare Pages** or **GitHub Pages**)
- **Budget Ceiling:** Maximum **€50** total additional expenditure (target **€0**)

---

## Repository Structure

```text
.
├── Gera_Tram_Simulator_Browser_Master_Brief.md       # Authoritative browser-only master brief
├── Gera_Tram_Simulator_Antigravity_Master_Brief.md   # Superseded original Unity brief (kept untouched for reference)
├── README.md                                         # Project overview and quick start
├── PROJECT_STATUS.md                                 # Milestone progress, verified/unverified items, blockers
├── DATA_SOURCES.md                                   # Geodata & transit data provenance and licensing registry
├── package.json                                      # Vite + TypeScript + Babylon.js + Vitest project manifest
├── tsconfig.json                                     # Strict TypeScript configuration
├── vite.config.ts                                    # Vite static web build configuration
├── vitest.config.ts                                  # Vitest unit test configuration
├── index.html                                        # Browser entry point
├── src/                                              # Modular TypeScript runtime source
│   ├── main.ts                                       # M0 minimal browser entry point
│   ├── style.css                                     # Minimal viewport & HUD styling
│   ├── core/                                         # M0 foundation types, engine config & smoke tests
│   └── ...                                           # Domain modules added per milestone (world, camera, track, transit, etc.)
├── public/                                           # Static web-served assets (compiled .glb, tile manifests)
├── assets_src/                                       # Original Blender .blend sources & raw textures (Git LFS)
├── data/
│   ├── raw/                                          # Untouched downloaded source datasets (gitignored)
│   └── processed/                                    # Normalized, clipped, documented project data exports
├── tools/                                            # Offline geodata import, conversion, and validation scripts
└── docs/
    ├── M0_IMPLEMENTATION_PLAN.md                     # Milestone M0 plan, assumptions, and risk register
    ├── CODING_AND_TEST_CONVENTIONS.md                # TypeScript, module boundaries, Blender .glb, test & Git rules
    └── adr/
        └── ADR-0001-core-architecture.md             # Browser-only architecture decision record
```

---

## Planned TypeScript Architecture (`src/`)

Runtime code is organized into decoupled modules matching the browser master brief (introduced incrementally per milestone):

| Module | Responsibility |
| --- | --- |
| `world` | `EPSG:25832` -> local meter coordinate conversion, spatial tile index, progressive loading |
| `geoImport` | Loaders and schema validators for processed Gera tile JSON/GeoJSON/binary files |
| `rendering` | Babylon.js engine/scene setup, `.glb` loading, instancing/thin instances, LOD, day/night |
| `camera` | Orthographic isometric camera (~45° tilt, 4 rotations, 3 zoom presets, pan, follow) |
| `track` | Directed track graph, segments, nodes, switches, signals, block reservations |
| `transit` | Real Gera tram lines 1, 2, 3, route patterns, stops, trips, timetables |
| `vehicles` | Distance-along-segment tram kinematics, doors, passengers, operating modes |
| `traffic` | Optional lightweight road vehicles and pedestrians (later milestones) |
| `simulation` | Deterministic simulation clock (`0x`, `1x`, `2x`, `5x`, `10x`) and fixed-step updates |
| `gameModes` | Shared live simulation controllers for Driver Mode and Network Management Mode |
| `ui` | Crisp HTML/CSS/TypeScript classic strategy HUD, driver controls, network overview |
| `audio` | Web Audio / Babylon.js tram sounds, bells, doors, city ambience |
| `saveLoad` | IndexedDB persistence adapter and settings storage |

---

## Local Development Commands (After `npm install`)

```powershell
npm install          # Install Vite, TypeScript, Babylon.js, and Vitest (ask approval first)
npm run dev          # Launch local Vite dev server for browser preview
npm run typecheck    # Run strict TypeScript check (tsc --noEmit)
npm test             # Run Vitest automated unit tests
npm run build        # Build static production bundle into dist/
npm run preview      # Preview production dist/ bundle locally
```

---

## Governance & Data Integrity Rules

- **No invented geography:** Never fabricate Gera streets, buildings, stops, tram lines, or official GVB timetables. Clearly label any temporary prototype fixtures as placeholders.
- **License compliance:** Record every external dataset in [DATA_SOURCES.md](DATA_SOURCES.md) before use. Never scrape Google Maps or extract Google 3D Tiles.
- **Original art only:** No copyrighted assets from *Desperados*, *Commandos*, or other games.
- **Budget discipline:** Stay strictly within the **€50** total additional-cost cap (target **€0**).
- **Milestone discipline:** Verify and report each milestone (`M0`–`M7`) before advancing.
