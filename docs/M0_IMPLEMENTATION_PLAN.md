# Milestone M0 Implementation Plan — Repository & Browser Technical Foundation

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md`  
**Scope:** Milestone M0 only (Sections 9 & 12)

---

## 1. Objective

Establish a clean, reproducible, browser-native foundation for **Gera Tram Simulator** built on **Babylon.js + TypeScript (strict) + Vite + Vitest** targeting **WebGL 2** (with an optional WebGPU hook) and static web hosting, staying at **€0** additional cost and without inventing any Gera geographic or transit data.

---

## 2. Environment Inspection Findings (2026-12-18)

- **Node.js `v24.19.0`** and **npm `11.17.0`** — installed and ready.
- **Git `2.55.0.windows.2`** and **Git LFS `3.7.1`** — installed; repo active on `main`.
- **Blender `5.3.1`** — installed (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`) for future `.glb` authoring.
- **Target browsers installed:** Google Chrome `158`, Microsoft Edge `159`, Mozilla Firefox `162`.
- **QGIS:** Not currently installed (not needed until M2 geodata processing; can also use Node/TypeScript scripts or ask approval before installing QGIS later).
- **Disk space (`C:\`):** `18.4 GB` free — comfortable for the lightweight Node/Vite/Babylon.js stack (~200–400 MB), though still worth monitoring before downloading large GIS extracts in M2/M6.
- **Workspace location:** Currently inside OneDrive (`C:\Users\mathi\OneDrive\Documents\Tram Simulator`). While far lighter than Unity's `Library/`, `node_modules/` contains many small files that can slow OneDrive sync; moving/cloning outside OneDrive (e.g., `C:\Dev\gera-tram-simulator`) or excluding `node_modules/` is recommended.

---

## 3. Plan Breakdown

### Phase M0-A — Documentation, Architecture & Project Scaffold (Executing Now, No Package Installs)
1. **Repository Pivot & Documentation**
   - Update `README.md`, `PROJECT_STATUS.md`, `DATA_SOURCES.md`, `docs/M0_IMPLEMENTATION_PLAN.md`, `docs/adr/ADR-0001-core-architecture.md`, and `docs/CODING_AND_TEST_CONVENTIONS.md` to match the browser-only brief.
   - Remove obsolete Unity-only stub files created before the pivot (`docs/UNITY_SETUP_WINDOWS.md`, `unity/README.md`) while keeping the original user file `Gera_Tram_Simulator_Antigravity_Master_Brief.md` untouched.
2. **Directory Structure & Git Configuration**
   - Update `.gitignore` for `node_modules/`, `dist/`, `.vite/`, coverage outputs, Blender backups, secrets, and `data/raw/*`.
   - Update `.gitattributes` for LF/CRLF rules and Git LFS tracking of `.blend`, `.glb`, `.gltf`, textures, audio, and GIS binary packages.
   - Create clean directories with concise READMEs: `public/`, `assets_src/`, `data/raw/`, `data/processed/`, `tools/`.
3. **Minimal Vite + TypeScript + Babylon.js + Vitest Scaffold**
   - Add `package.json` with minimal, deliberate dependencies:
     - Runtime: `@babylonjs/core` (tree-shakeable ES modules, no bloated legacy bundles)
     - Dev: `typescript`, `vite`, `vitest`
   - Add strict `tsconfig.json`, `vite.config.ts` (relative `./` base path so builds work on both Cloudflare Pages and GitHub Pages subpaths), `vitest.config.ts`, and `index.html`.
   - Add minimal M0 runtime entry (`src/main.ts`, `src/style.css`) plus a pure-TypeScript engine configuration module (`src/core/engineConfig.ts`) and its Vitest smoke test (`src/core/engineConfig.test.ts`).
   - Do **not** build M1 camera controls, Gera geography, or tram simulation yet — keep M0 strictly focused on verifying the toolchain, WebGL 2 canvas bootstrap, strict TypeScript, unit tests, and static production build.

### Phase M0-B — Dependency Install & Build Verification (Requires User Approval)
1. Obtain explicit user approval to run `npm install` (downloads `@babylonjs/core`, `typescript`, `vite`, `vitest`).
2. Run and verify:
   - `npm run typecheck` (`tsc --noEmit`) — zero errors.
   - `npm test` (Vitest) — all M0 smoke tests pass.
   - `npm run build` (Vite) — clean static production bundle generated in `dist/` with measured bundle size.
3. Update `PROJECT_STATUS.md` and report full M0 verification before requesting approval to start **Milestone M1 (Empty browser game with isometric camera)**.

---

## 4. Assumptions, Dependencies & Risks

| Category | Item | Mitigation |
| --- | --- | --- |
| **Approval Gate** | `npm install` requires network access and installs local packages | Ask explicit user approval per Master Brief §12 Step 5 before running `npm install`. |
| **Operational Risk** | `node_modules/` inside OneDrive folder | Recommend moving repo outside OneDrive or pausing/excluding `node_modules/` from OneDrive sync. |
| **Bundle Size Risk** | `@babylonjs/core` is large if imported wholesale | Enforce deep/named ES module imports from `@babylonjs/core` and inspect Vite build chunk sizes starting in M0-B. |
| **Hardware Unknown** | Exact GPU/RAM unverified in sandbox | Keep WebGL 2 defaults conservative and add FPS/draw-call/memory instrumentation in M1. |
| **Data / Legal Risk** | Public static web redistribution of OSM / Thuringia / GVB data | Strictly enforce `DATA_SOURCES.md` verification before acquiring any M2/M3 dataset. |
