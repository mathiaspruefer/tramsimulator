# Milestone M1 Implementation Plan — Empty Browser Game with Isometric Camera

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md` (Sections 2.1, 7.1, 7.3, 9, 10)  
**Scope:** Milestone M1 only (no Gera geographic data, no tracks, no trams yet)

---

## 1. Objective

Turn the M0 foundation into an interactive, cleanly architected browser-native 3D sandbox with a reusable orthographic isometric camera, day/night lighting toggle, a clearly labeled `500 m × 500 m` single-tile reference ground grid, classic-strategy HUD controls + performance telemetry, comprehensive unit tests, and verified WebGL 2 browser rendering at `1920 × 1080`.

---

## 2. Planned Modules & Boundaries

### Pure Domain / Math Modules (Zero Babylon.js or DOM Dependencies — Tested in Vitest)
1. **`src/camera/isometricCameraState.ts`** (+ `isometricCameraState.test.ts`):
   - Fixed yaw orientations: `0°`, `90°`, `180°`, `270°` (`rotateClockwise`, `rotateCounterClockwise`, shortest-angle interpolation).
   - Three discrete zoom presets: `overview` (`160 m` half-height), `district` (`65 m`), `street` (`24 m`), plus step zoom in/out.
   - Configurable tilt (`45°` default) and deterministic camera eye-offset math from `(targetX, targetZ, yawDeg, tiltDeg, distanceMeters)`.
   - Screen-aligned horizontal pan vector computation (independent of world coordinates; guarantees `W`/`Up` always moves up on screen across all 4 rotations).
   - World bounds clamping (`±250 m` default for M1 single-tile reference plane) and optional follow-target position hook ready for M3/M4.
   - Smooth deterministic exponential damping (`stepCameraSmoothing(state, dtSeconds)`).
2. **`src/rendering/lightingState.ts`** (+ `lightingState.test.ts`):
   - `LightingMode` (`'day' | 'night'`), deterministic toggle, and interpolated lighting presets (sun/moon direction, intensity, ambient colors, clear color, emissive glow factor) ensuring high readability in Night mode.

### Babylon.js Rendering & Controller Modules
3. **`src/camera/isometricCameraController.ts`**:
   - Drives a Babylon.js orthographic `FreeCamera` from `IsometricCameraState`.
   - Handles keyboard (`WASD`/Arrows pan, `Q`/`E` 90° rotation, `Z`/`X` or `1`/`2`/`3` zoom presets, `R` reset) and mouse controls (right/middle-click drag pan scaled to current orthographic meters-per-pixel, mouse wheel discrete zoom steps).
   - Recalculates orthographic frustum cleanly on viewport resize (`1920 × 1080` target + dynamic resize).
4. **`src/rendering/lightingController.ts`**:
   - Manages directional sun/moon light, hemispheric ambient light, shadow generator, clearColor, fog, and registered night-emissive materials/light-pool markers.
5. **`src/rendering/placeholderGround.ts`**:
   - Builds a clearly labeled `[Placeholder]` `500 m × 500 m` reference tile ground (procedural canvas texture with 50 m major / 10 m minor metric grid and compass orientation markers) plus a minimal central scale/lighting verification marker (north arrow, 1 small placeholder reference block with night-emissive windows, and 1 placeholder lamp post) so all 4 rotations, 3 zoom presets, shadows, and day/night lighting are visually unmistakable.
6. **`src/rendering/renderMetrics.ts`**:
   - Collects live FPS, frame time (`ms`), active draw calls (`SceneInstrumentation`), active vertices/meshes, and active backend (`WebGL 2` / `WebGPU`).

### Classic-Strategy HUD Overlay
7. **`src/ui/m1Hud.ts`** + updated `index.html` & `src/style.css`:
   - Crisp HTML/CSS/TypeScript classic-strategy overlay (muted slate/warm parchment/brass palette, unobtrusive corner panels).
   - Displays & controls: compass yaw (`0°/90°/180°/270°`), zoom presets (`Overview` / `District` / `Street`), Day/Night toggle (`N`), camera reset (`R`), current world target `(X, Z)` in meters, and live performance telemetry.

---

## 3. Verification Plan

1. `npm run typecheck` (`tsc --noEmit`) — zero strict TypeScript errors.
2. `npm test` (`vitest run`) — full unit tests for `engineConfig`, `isometricCameraState`, and `lightingState`.
3. `npm run build` (`vite build`) — clean static `dist/` bundle with vendor chunk splitting for `@babylonjs/core`.
4. **Live browser verification:** Start Vite dev/preview server and inspect live WebGL 2 rendering in a real browser at `1920 × 1080` across all 4 rotations (`0°/90°/180°/270°`), all 3 zoom presets, panning, and Day/Night toggle, verifying zero console/WebGL errors.
