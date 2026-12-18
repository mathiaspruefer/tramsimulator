# Project Status — Gera Tram Simulator (Browser-Only)

**Last updated:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md`  
**Active milestone:** M0 — Repository & browser technical foundation  
**Overall M0 status:** Complete (TypeScript strict check, Vitest unit tests, and Vite static production build verified; awaiting user approval to begin Milestone M1).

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

### Not Verified Yet (Planned for M1 Browser Smoke Check)
- [ ] Live visual WebGL 2 canvas render inspection in Chrome, Edge, and Firefox (M0 build compiles cleanly; interactive browser visual check will be performed together with the M1 isometric camera).

---

## 3. Roadmap Overview (Browser-Only Sequence)

| Milestone | Scope | Status |
| --- | --- | --- |
| **M0** | Repository & browser technical foundation (Vite + TypeScript + Babylon.js + Vitest) | **Complete (Awaiting M1 approval)** |
| **M1** | Empty browser game with orthographic isometric camera & day/night toggle | Pending M0 completion & approval |
| **M2** | Small, recognizable verified section of Gera + coordinate conversion & tile pipeline | Pending |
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
