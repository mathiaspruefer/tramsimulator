# Project Status — Gera Tram Simulator (Browser-Only)

**Last updated:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md`  
**Active milestone:** M1 — Empty browser game with isometric camera  
**Overall M1 status:** Complete (Orthographic isometric camera, 4 fixed rotations, 3 discrete zoom presets, keyboard/mouse pan, Day/Night lighting toggle, placeholder 500 m tile grid, classic-strategy HUD, unit tests, Vite build, and live 1920×1080 WebGL 2 browser verification all passing; awaiting user approval to begin Milestone M2).

---

## 1. Environment Inspection Summary (2026-12-18)

| Component | Detected Status | Notes |
| --- | --- | --- |
| Operating System | Windows (64-bit) | 12 logical processors; exact GPU/RAM unavailable in sandboxed WMI/CIM |
| Disk (`C:\`) | `18.4 GB` free / `475.6 GB` total | Sufficient for Node/Vite/Babylon.js (~200–400 MB); monitor before large GIS datasets in M2/M6 |
| Node.js | **Installed (`v24.19.0`)** | Ready for Vite, TypeScript, Vitest, and Node pipeline tooling |
| npm | **Installed (`11.17.0`)** | Ready for local dev dependency installation upon approval |
| Git / Git LFS | **Installed (`2.55.0` / `3.7.1`)** | Repository initialized on `main` |
| Blender | **Installed (`5.3.1`)** | `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe` — ready for `.glb` asset authoring |
| Desktop Browsers | **All 3 target browsers installed** | Chrome `158.0.8127.108`, Edge `159.0.4402.55`, Firefox `162.0` |
| QGIS | Not detected in `C:\Program Files\QGIS*` | Not needed for M0/M1; evaluate in M2 when processing Gera geodata |
| Workspace Path | `C:\Users\mathi\OneDrive\Documents\Tram Simulator` | Note: `node_modules/` inside OneDrive can cause slow sync; consider moving repo outside OneDrive or excluding `node_modules/` |

---

## 2. Milestone M0 Checklist

### Completed
- [x] Created authoritative browser-only brief (`Gera_Tram_Simulator_Browser_Master_Brief.md`) without modifying the original Unity brief.
- [x] Inspected local machine: Node.js `v24.19.0`, npm `11.17.0`, Git `2.55.0`, Git LFS `3.7.1`, Blender `5.3.1`, Chrome, Edge, and Firefox.
- [x] Pivoted repository docs (`README.md`, `PROJECT_STATUS.md`, `DATA_SOURCES.md`, `docs/M0_IMPLEMENTATION_PLAN.md`, `docs/adr/ADR-0001-core-architecture.md`, `docs/CODING_AND_TEST_CONVENTIONS.md`) to the browser-only architecture.
- [x] Updated `.gitignore` and `.gitattributes` for Vite, Node/TypeScript, `dist/`, Blender `.blend`/`.glb` (Git LFS), and raw geodata separation.
- [x] Established clean directory layout (`src/`, `public/`, `assets_src/`, `data/raw/`, `data/processed/`, `tools/`, `docs/adr/`).
- [x] Scaffolded minimal **Vite + TypeScript (strict) + Babylon.js (WebGL 2 baseline / optional WebGPU hook) + Vitest** configuration, minimal M0 canvas bootstrap, and initial unit test.
- [x] Removed obsolete M0 Unity-only stub files (`docs/UNITY_SETUP_WINDOWS.md`, `unity/README.md`) created prior to pivot (history preserved in Git).
- [x] Installed local npm dependencies (`@babylonjs/core@8.56.2`, `typescript@5.9.3`, `vite@6.4.6`, `vitest@3.2.7`).
- [x] Verified `npm run typecheck` (`tsc --noEmit`) passes with exit code `0`.
- [x] Verified `npm test` (`vitest run`) passes (`1` test file, `4/4` tests passed in `754 ms`).
- [x] Verified `npm run build` (`tsc --noEmit && vite build`) produces clean static output in `dist/` in `4.42 s` (main bundle `931.11 kB` raw / `222.01 kB` gzip).

### Milestone M1 Completed & Verified
- [x] Created concise M1 implementation plan (`docs/M1_IMPLEMENTATION_PLAN.md`).
- [x] Implemented pure-TypeScript orthographic isometric camera state & math (`src/camera/isometricCameraState.ts`) with Vitest unit tests (`src/camera/isometricCameraState.test.ts`, 7 tests): `45°` tilt, 4 fixed yaw orientations (`0°/90°/180°/270°`), 3 discrete zoom presets (`Overview`, `District`, `Street`), screen-aligned pan basis, bounds clamping (`±250 m`), follow-target hook, and smooth exponential damping.
- [x] Implemented Babylon.js orthographic camera controller (`src/camera/isometricCameraController.ts`) supporting `WASD`/Arrows pan, right/middle/Shift+left drag pan, `Q`/`E` 90° rotation, `1`/`2`/`3` & mouse-wheel discrete zoom, and `R` reset.
- [x] Implemented Day/Night lighting state & controller (`src/rendering/lightingState.ts`, `src/rendering/lightingState.test.ts` [2 tests], `src/rendering/lightingController.ts`) with smooth transition, directional shadow map, ambient/fog blending, and night-emissive target registry (`N` toggle).
- [x] Implemented clearly labeled `[Placeholder]` `500 m × 500 m` single-tile reference grid & minimal central orientation/lighting fixture (`src/rendering/placeholderGround.ts` — no Gera geography yet).
- [x] Implemented classic-strategy HUD overlay (`src/ui/m1Hud.ts`, `index.html`, `src/style.css`) and live telemetry collector (`src/rendering/renderMetrics.ts`).
- [x] Split `@babylonjs/core` vendor chunk in `vite.config.ts` and removed `public/README.md` so `dist/` ships only clean web assets.
- [x] Verified `npm run typecheck` (`tsc --noEmit` exit `0`), `npm test` (`3` files, `13/13` tests passed), `npm run build` (`dist/assets/index-*.js` `20.97 kB` raw / `6.89 kB` gzip; `babylon-core` `1,487.30 kB` raw / `339.78 kB` gzip).
- [x] Verified live production bundle at `http://127.0.0.1:4173/` in browser at `1920×1080` (`WEBGL2 (GL 2)`, `12` draw calls, `225` vertices, `0` console errors): all 4 rotations, all 3 zoom presets, keyboard pan & reset, and Night Mode transition visually confirmed.

---

## 3. Roadmap Overview (Browser-Only Sequence)

| Milestone | Scope | Status |
| --- | --- | --- |
| **M0** | Repository & browser technical foundation (Vite + TypeScript + Babylon.js + Vitest) | **Complete** |
| **M1** | Empty browser game with orthographic isometric camera & day/night toggle | **Complete (Awaiting M2 approval)** |
| **M2** | Small, recognizable verified section of Gera + coordinate conversion & tile pipeline | Pending M2 approval |
| **M3** | First functional tram (`.glb`) and verified central Gera track graph | Pending |
| **M4** | Manual driving, doors, stops, automatic test trip & vertical slice verification | Pending |
| **M5** | Real Gera tram lines 1, 2, and 3 + block reservations & switches | Pending |
| **M6** | Full city progressive tile streaming, LOD, instancing, traffic & network management | Pending |
| **M7** | Timetables, passengers, night lighting, IndexedDB saves, responsive UI & static deploy | Pending |

---

## 4. Budget Ledger (€50 Maximum Ceiling)

| Date | Item | Cost (EUR) | Cumulative (EUR) |
| --- | --- | --- | --- |
| 2026-12-18 | M0 open-source toolchain & repo setup | €0.00 | €0.00 / €50.00 |
