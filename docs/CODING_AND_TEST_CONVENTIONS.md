# Coding, Architecture, Asset & Testing Conventions

These conventions govern all TypeScript source code, Babylon.js rendering modules, Blender `.glb` exports, automated tests, and Git commits in **Gera Tram Simulator**.

---

## 1. Source Folder Layout (`src/`)

Introduce module directories incrementally as each milestone requires them (avoid creating empty placeholder folders prematurely):

```text
src/
├── main.ts               # Browser entry point & lifecycle bootstrap
├── style.css             # Global viewport & HUD base styles
├── core/                 # Shared types, configuration, engine capability descriptors
├── world/                # EPSG:25832 -> local meter transforms, spatial tile index & streaming (M2/M6)
├── geoImport/            # Processed GeoJSON/tile JSON loaders & validators (M2+)
├── rendering/            # Babylon.js engine/scene, .glb loader, instancing, LOD, day/night (M1+)
├── camera/               # Orthographic isometric camera controller (M1+)
├── track/                # Directed track graph, switches, signals, block reservations (M3/M5)
├── transit/              # Lines 1/2/3, route patterns, stops, trips, timetables (M4/M5/M7)
├── vehicles/             # Distance-along-segment tram kinematics & operating modes (M3/M4)
├── traffic/              # Lightweight road vehicles & pedestrians (M6+)
├── simulation/           # Deterministic clock (0x/1x/2x/5x/10x) & fixed-step runner (M3+)
├── gameModes/            # Driver Mode & Network Management Mode controllers (M4/M6)
├── ui/                   # Crisp HTML/CSS/TS strategy-game HUD & panels (M1+)
├── audio/                # Web Audio / Babylon audio controller (M7)
└── saveLoad/             # IndexedDB persistence adapter & schema migrations (M7)
```

---

## 2. Module Boundary & Dependency Rules

Keep dependencies acyclic and separate pure simulation logic from rendering/DOM:

- **Pure domain modules** (`core`, `world` math/indexing, `track`, `transit`, `vehicles` kinematics, `simulation`) must have **zero imports** from `@babylonjs/*` or browser DOM globals (`window`, `document`, `HTMLCanvasElement`). This guarantees fast, deterministic headless unit testing in Vitest.
- **Rendering & camera modules** (`rendering`, `camera`, `audio`) read domain state and render visuals; they must never mutate track topology or timetable rules.
- **UI modules** (`ui`) dispatch explicit commands through `gameModes` / `simulation` rather than mutating domain entities directly.
- **Tree-shaking discipline:** Prefer explicit named/submodule imports from `@babylonjs/core` (e.g., `@babylonjs/core/Engines/engine`, `@babylonjs/core/scene`) as the app grows so Vite eliminates unused Babylon subsystems and keeps bundle size small.

---

## 3. TypeScript Coding Standards

- **Strict mode mandatory:** `strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `noFallthroughCasesInSwitch: true`, `noUncheckedIndexedAccess: true`.
- **Naming:**
  - `PascalCase` for types, interfaces, classes, enums, and type aliases (`TrackSegment`, `CameraOrientationDeg`).
  - `camelCase` for variables, functions, properties, and methods.
  - `UPPER_SNAKE_CASE` for immutable module-level constants (`DEFAULT_TILE_SIZE_METERS`).
  - Avoid `I` prefix on TypeScript interfaces unless disambiguating an interface from a concrete class of the same name.
- **Explicit units in identifiers:** Always include SI or clear units (`lengthMeters`, `maxSpeedMps`, `tiltDegrees`, `dwellTimeSeconds`, `simDeltaSeconds`).
- **Determinism:** Simulation step functions accept explicit `simDeltaSeconds: number` rather than reading `performance.now()` or `Date.now()` internally.
- **Resource cleanup:** Any Babylon.js `Mesh`, `Material`, `Texture`, `AssetContainer`, or DOM event listener created dynamically (especially per city tile) must have an explicit `dispose()` path verified against memory leaks.
- **No silent placeholders:** Mark any temporary stub, unverified coordinate, or prototype timetable clearly with `[Placeholder]` comments and record it in `PROJECT_STATUS.md`.

---

## 4. Blender-to-Babylon.js `.glb` Asset Standards

- Author source `.blend` files in `assets_src/` (tracked via Git LFS); export web-ready `.glb` files into `public/assets/`.
- Scale: `1 Blender unit = 1 meter`, transforms applied (`Ctrl+A` -> Rotation & Scale), logical origin at ground center (or rail center for tram/track assets).
- Keep polygon counts, material slots, and texture sizes tightly budgeted for WebGL 2 browser streaming; prefer shared texture atlases and modular building parts suitable for Babylon.js instancing/thin instances.
- Create 100% original stylized assets; never import copyrighted textures or models.

---

## 5. Automated Testing Conventions (Vitest)

- Colocate unit tests beside modules as `*.test.ts` (e.g., `src/core/engineConfig.test.ts`, `src/world/coordinateConverter.test.ts`).
- Test naming: `describe('<Unit>', () => { it('<behavior under condition>', () => { ... }); })`.
- Mandatory test coverage areas as milestones progress:
  - Coordinate conversion (`EPSG:25832` <-> local Gera meters, origin offsets, metric distances, round-trip precision).
  - Spatial tile indexing & bounds calculation.
  - Track graph connectivity, segment lengths, switch validity, block reservation conflict/deadlock rules.
  - Tram kinematics (acceleration, service/emergency braking, stopping distance, speed limits, stop dwell).
  - Timetable adherence, delay calculation, and IndexedDB save schema serialization.
- Never report a check as passing unless the command actually ran and succeeded.

---

## 6. Git & Commit Conventions

- Mainline branch: `main`.
- Small, logical, imperative commits prefixed by milestone:
  - Example: `m0: pivot repository foundation to browser-only Babylon.js + TypeScript stack`
  - Example: `m1: implement orthographic isometric camera with 4 rotations and 3 zoom presets`
- Never commit `node_modules/`, `dist/`, `.env*`, secrets, or bulk untouched raw GIS downloads in `data/raw/`.
