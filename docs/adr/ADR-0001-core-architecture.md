# ADR-0001: Core Technical Architecture for Gera Tram Simulator

- **Status:** Accepted (Milestone M0 Foundation)
- **Date:** 2026-12-18
- **Decision Makers:** Project Lead / Lead Engineering Agent
- **Source Reference:** `Gera_Tram_Simulator_Antigravity_Master_Brief.md`

---

## Context

**Gera Tram Simulator** is a Windows 64-bit 3D tram driving and public transport management game covering the entire municipal area of Gera, Thuringia, Germany, featuring real tram lines 1, 2, and 3, an orthographic classic isometric strategy aesthetic, and seamless switching between **Driver Mode** and **Network Management Mode**.

We need a foundational architecture before writing gameplay or geodata code so that the M1 vertical slice scales cleanly to the full municipality (M2), full track network (M3), real lines (M4), fleet simulation (M5), visual production (M6), and polish (M7) without rewrites.

---

## Decision 1: Unity 6 LTS + Universal Render Pipeline (URP) + Orthographic Camera

### Decision
Use **Unity 6 LTS** (latest supported 6000.x LTS) with the **Universal Render Pipeline (URP)**, **C#**, **Unity Input System**, and **TextMeshPro**, rendering the world through a primary **orthographic 3D camera** tilted approximately 45° downward with four fixed yaw orientations (`0°`, `90°`, `180°`, `270°`) and three discrete zoom presets.

### Rationale
- **URP fit:** Our visual target is stylized, authored materials, readable silhouettes, warm palettes, and clear day/night lighting (streetlights, building windows, tram headlights) rather than photorealistic path tracing. URP provides predictable frame times on mainstream Windows PCs, strong shader graph/custom material support, GPU instancing, and straightforward multi-light day/night control.
- **True 3D + Orthographic camera:** True 3D geometry allows instant rotation across four 90° viewpoints and dynamic lighting/shadows while preserving the crisp, distortion-free readability of classic isometric strategy titles (*Desperados 1*, *Commandos*) using 100% original assets.
- **Portability & maintainability:** Local version-controlled JSON/GeoJSON/binary files plus Unity `ScriptableObject` definitions avoid introducing an unnecessary database server in early milestones.

### Consequences
- Camera orientation must remain strictly a presentation concern—world coordinates, track geometry, and vehicle logic must never depend on camera yaw.
- Shadow cascades and near/far clip planes must be tuned carefully for orthographic projection to prevent shadow acne and depth-precision clipping across zoom levels.

---

## Decision 2: Projected Coordinate System (`EPSG:25832`) to Local Unity Meters

### Decision
Standardize all source geodata ingestion on **ETRS89 / UTM Zone 32N (`EPSG:25832`)** (meters Easting/Northing, official standard for Thuringia/Gera), and transform coordinates to a **local Unity world space in meters** anchored at a single documented reference origin near central Gera:

- `Unity X = (Easting_25832 - OriginEasting_25832)` (East positive, meters)
- `Unity Z = (Northing_25832 - OriginNorthing_25832)` (North positive, meters)
- `Unity Y = (Elevation_Meters - OriginElevation_Meters)` (Up positive, meters; `0.0` baseline until terrain elevation is integrated)

Raw WGS 84 latitude/longitude (`EPSG:4326`) must **never** be mapped directly to Unity X/Z coordinates.

### Rationale
- UTM Zone 32N (`EPSG:25832`) is already the native CRS for official Thuringia (TLBG / Geoportal Thüringen) datasets and preserves metric distances and angles with negligible distortion across Gera's municipal footprint.
- Shifting by a fixed local origin near Gera keeps Unity `float` coordinates small (roughly within `±15,000 m`), avoiding single-precision floating-point jitter in rendering, physics, and spline evaluation.
- Keeping coordinate storage in `double` inside transformation/import utilities guarantees sub-millimeter round-trip accuracy.

### Consequences
- The exact `OriginEasting_25832`, `OriginNorthing_25832`, and `OriginElevation_Meters` constants must be chosen once from verified Gera reference coordinates at the start of M1, locked in configuration, and covered by automated unit tests (origin offset, Euclidean distance checks, and round-trip precision).

---

## Decision 3: Configurable Spatial Tile System & Streaming

### Decision
Partition the municipal area of Gera into a deterministic spatial tile grid indexed from the shared local Unity coordinate origin, using **`500 m × 500 m` as the initial tunable default** (never hard-coded in consumers).

### Rationale
- Representing the entire municipality of Gera in project data while streaming/activating detailed meshes, vegetation, and street furniture only around the active camera keeps memory, draw calls, and build iteration times manageable.
- A shared city-wide coordinate reference ensures seamless alignment across tile edges with **zero artificial gameplay boundaries** between tiles.
- Combining tile activation with building/vegetation LODs and a simplified distant city layer keeps city-overview zoom readable without loading street-level detail everywhere.

### Consequences
- City geometry, roads, and landmarks are indexed by tile bounds, while **track graphs, transit routes, and tram simulation run continuously across the entire city** independent of tile load state.
- Off-screen or distant trams must execute in a lightweight data-only simulation state and bind/unbind visual `GameObject` representations dynamically as tiles/views enter range.

---

## Decision 4: Directed Track Graph Separated from Transit Services

### Decision
Model physical rail infrastructure separately from transit operations:
1. **Track Network (`Track`):** Directed graph of `TrackNode` (junctions, switches, endpoints) and `TrackSegment` (stable unique ID, start/end nodes, centerline spline/polyline geometry, length in meters, permitted directions, max speed, track count/type, block/reservation ID, optional stop/signal references).
2. **Transit Services (`Transit`):** `Line` (Gera 1, 2, 3), `RoutePattern` (ordered sequence of directed track segment references and stops), `Stop` (track reference + distance along segment + platform side), `Trip` (scheduled instance), and `Timetable` (planned times + service calendar).
3. **Vehicles (`Vehicles`):** Positioned primarily by `(CurrentSegmentId, DistanceAlongSegmentMeters, TravelDirection)` rather than free 3D world coordinates.

### Rationale
- Real tram lines share physical track corridors (e.g., central Gera junctions); separating infrastructure from services allows lines 1, 2, and 3 (and future route variants or diversions) to share tracks cleanly.
- Distance-along-segment positioning eliminates rail drift and guarantees deterministic stopping distances, switch traversal, and curve following.
- A block reservation system (`Track` reservations + explicit switch states + simple documented deadlock-prevention policy) provides safe collision prevention that scales incrementally without over-engineering full railway interlocking in early milestones.

### Consequences
- Rendering splines and vehicle world transforms are derived purely from the track graph + segment distance; the graph remains the single source of truth for connectivity and routing.
- Graph connectivity, switch validity, segment lengths, and reservation invariants can be tested headless in fast C# EditMode unit tests.

---

## Decision 5: Shared Deterministic Simulation Core for Both Game Modes

### Decision
Implement **Driver Mode** and **Network Management Mode** as distinct interaction/UI/camera layers operating on the **exact same live simulation state** (`Simulation`, `Track`, `Transit`, `Vehicles`).

### Rationale
- Players must switch seamlessly between manually driving a single tram and managing the full Gera fleet without reloading scenes or desynchronizing schedules.
- Running movement and scheduling on elapsed simulation time (`SimDeltaTime` scaled by `0x` pause, `1x`, `2x`, `5x`, `10x`) ensures frame-rate independence and consistent physics/stopping distances.
- Manual trams obey the same track connectivity, speed limits, door interlocks, and block reservations as AI-controlled trams, preventing divergent edge cases.

### Consequences
- Core simulation modules (`World` math, `Track`, `Transit`, `Vehicles` physics/state, `Simulation` clock) should minimize direct `MonoBehaviour` coupling so they can step deterministically in fixed ticks and run in headless unit tests.
- Switching a tram between Automatic and Manual modes must pass through explicit safety checks (e.g., valid mode transition state) handled by `GameModes`.

---

## Alternatives Considered & Deferred

- **External Database Server (PostgreSQL/PostGIS at runtime):** Deferred. Unnecessary runtime complexity for a single-player desktop game; offline GIS tools can export portable GeoJSON/binary files into `data/processed/`.
- **Google Photorealistic 3D Tiles:** Explicitly rejected per Master Brief §4.2 due to licensing/EEA restrictions, aesthetic mismatch with stylized classic isometric direction, and online dependency.
- **Full Rigid-Body Wheel/Rail Physics:** Rejected for tram movement in favor of track-graph distance-along-segment kinematics, which is deterministic, drift-free, and dramatically cheaper for simultaneous fleet simulation.
