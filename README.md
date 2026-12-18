# Gera Tram Simulator

A Windows PC 3D tram simulation and public transport network management game recreating the municipal area of **Gera, Thuringia, Germany** in a classic isometric real-time strategy aesthetic (inspired by *Desperados 1* and *Commandos* using 100% original assets).

> **Current Milestone:** `M0 — Repository and technical foundation` (In Progress — blocked on Unity 6 LTS installation for Unity project creation and Windows development build). See [PROJECT_STATUS.md](PROJECT_STATUS.md) for current state.

---

## Core Technical Stack

- **Engine:** Unity 6 LTS (Universal Render Pipeline — URP)
- **Target Platform:** Windows 10/11 64-bit PC
- **Language:** C# (modular Unity Assembly Definitions)
- **Input:** Unity Input System (keyboard & mouse, configurable bindings)
- **UI Text:** TextMeshPro (built-in via `com.unity.ugui` in Unity 6)
- **Camera:** Orthographic isometric camera (~45° tilt, 4 fixed yaw orientations at 0°/90°/180°/270°, 3 discrete zoom presets)
- **Coordinate System:** ETRS89 / UTM Zone 32N (`EPSG:25832`) mapped to a local Unity origin in meters near Gera
- **3D Authoring:** Blender (original assets only)

---

## Repository Structure

```text
.
├── Gera_Tram_Simulator_Antigravity_Master_Brief.md   # Authoritative project master brief
├── README.md                                         # Project overview and quick start
├── PROJECT_STATUS.md                                 # Milestone progress, verified/unverified items, blockers
├── DATA_SOURCES.md                                   # Geodata & transit data provenance and licensing registry
├── .gitignore                                        # Unity, Windows, IDE, and raw-geodata ignore rules
├── .gitattributes                                    # Line endings, Unity YAML merge, and Git LFS rules
├── docs/
│   ├── M0_IMPLEMENTATION_PLAN.md                     # Milestone M0 plan, assumptions, and risk register
│   ├── UNITY_SETUP_WINDOWS.md                        # Step-by-step Unity 6 LTS + URP + Windows build setup
│   ├── CODING_AND_TEST_CONVENTIONS.md                # C#, Assembly Definitions, testing, and Git conventions
│   └── adr/
│       └── ADR-0001-core-architecture.md             # Core architecture decisions (URP, CRS, tiles, tracks, modes)
├── data/
│   ├── raw/                                          # Untouched downloaded source datasets (not committed by default)
│   └── processed/                                    # Normalized, clipped, documented project data exports
├── tools/                                            # Offline geodata import, conversion, and validation utilities
└── unity/                                            # Parent directory for the Unity 6 LTS URP project (GeraTramSimulator/)
```

---

## Planned Architecture Modules

Inside the Unity project (`unity/GeraTramSimulator/Assets/_Project/`), runtime and editor code will be separated into clear Assembly Definitions matching the master brief:

| Module | Responsibility |
| --- | --- |
| `World` | Projected-to-local coordinate transforms, city tile index, terrain, streaming |
| `GeoImport` | Import and validation of processed geographic datasets |
| `Rendering` | Generated meshes, stylized materials, LOD, day/night lighting |
| `Camera` | Isometric orthographic camera (4 rotations, 3 zoom presets, pan, follow) |
| `Track` | Directed track graph, segments, nodes, switches, signals, block reservations |
| `Transit` | Lines (Gera 1, 2, 3), route patterns, stops, trips, timetables |
| `Vehicles` | Distance-along-segment tram physics, vehicle configs, door & passenger states |
| `Traffic` | Optional road vehicles and pedestrians (later milestones) |
| `Simulation` | Deterministic simulation clock, pause, time scales (1x/2x/5x/10x) |
| `GameModes` | Unified Driver Mode and Network Management Mode controllers |
| `UI` | HUD, route map, timetable, vehicle panels, settings |
| `Audio` | Tram traction, bells, doors, city ambience, UI audio |
| `SaveLoad` | Save games and user configuration |
| `Tools` | Unity Editor utilities, importers, validators, debug visualizers |

---

## Getting Started (Current Setup)

1. Review [docs/UNITY_SETUP_WINDOWS.md](docs/UNITY_SETUP_WINDOWS.md) to install **Unity Hub** and **Unity 6 LTS** with Windows Build Support.
2. **Important OneDrive Notice:** Before generating the Unity project and its `Library/` cache, move or clone this repository outside of OneDrive (for example `C:\Dev\gera-tram-simulator`) and ensure at least 20–30 GB of free disk space on the target drive.
3. Follow [docs/M0_IMPLEMENTATION_PLAN.md](docs/M0_IMPLEMENTATION_PLAN.md) to complete the remaining Unity-dependent M0 tasks (URP project creation, assembly scaffolding, minimal orthographic test scene, and Windows development build).

---

## Governance & Data Integrity Rules

- **No invented geography:** Do not fabricate Gera streets, building footprints, stops, tram lines, or official timetables. Any temporary prototype data must be explicitly labeled as a placeholder.
- **License compliance:** Every external dataset or asset must be recorded in [DATA_SOURCES.md](DATA_SOURCES.md) before use. Do not scrape Google Maps or extract Google 3D meshes.
- **Original art only:** No copyrighted assets, textures, maps, or UI elements from *Desperados*, *Commandos*, or other games.
- **Milestone discipline:** Complete and verify each milestone (`M0` through `M7`) before starting the next.
