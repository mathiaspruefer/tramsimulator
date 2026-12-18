# Milestone M4 Implementation Plan — Manual Driving, Stops & Playable Vertical Slice

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md` (Sections 5.4–5.6, 6.1, 6.2, 8.2, 9)  
**Scope:** Milestone M4 only — completes the playable central Gera vertical slice (`Heinrichstraße -> Puschkinplatz/Bibliothek -> Hauptbahnhof/Theater -> Otto Dix`) with unified Driver Mode and Network Management Mode over the same live simulation.

---

## 1. Objective

Deliver a fully verified playable vertical slice proving the entire browser-native architecture on central Gera:
- Optimize the Blender placeholder tram `.glb` by joining parts per material to cut draw calls from ~94 down to ~35.
- Implement **Automatic Stop & Dwell Service** along the verified central Line 1 corridor using a clearly labeled **prototype schedule** (approach deceleration, stopping within tolerance, platform-side door opening, passenger count exchange, dwell timer, door closing, and departure).
- Implement **Manual Driver Mode** controls (throttle, service brake, emergency brake, direction toggle when stopped, door open/close with interlock, synthesized Web Audio tram bell, speed-limit enforcement).
- Implement **Network Management Mode** overview panel showing the active tram, verified route stop timeline, live schedule adherence/delay, and seamless mode switching (`Driver Mode` <-> `Network Management Mode`) without reloading or resetting simulation state.
- Pass all **Vertical Slice acceptance criteria** (typecheck, Vitest suites for track connectivity/movement/braking/doors/dwell, Vite build, and live browser verification of both manual driving and automatic stop dwell).

---

## 2. Planned Modules & Tests

1. **Blender `.glb` Optimization:**
   - Update `tools/generatePlaceholderTramGlb.py` to join mesh primitives sharing the same material (reducing 33 separate meshes to 9 clean material-grouped meshes) and regenerate `assets_src/trams/placeholder_tram.blend` and `public/assets/trams/placeholder_tram.glb`.
2. **Pure-TypeScript Simulation & Transit Core (Vitest Tested):**
   - Enhance `src/vehicles/tramKinematics.ts` + `tramKinematics.test.ts` to support both `'forward'` and `'backward'` rail-locked traversal, manual throttle/service-brake/emergency-brake commands, safe stopping distance, speed-limit clamping, and door/speed safety interlocks.
   - `src/transit/prototypeTripController.ts` + `prototypeTripController.test.ts`: clearly labeled `[Prototype Schedule]` trip along verified Line 1 stops (`Heinrichstraße -> Puschkinplatz/Bibliothek -> Hauptbahnhof/Theater -> Otto Dix`), computing cumulative route distances, next stop, distance-to-stop, schedule delay, automatic stop approach & dwell cycle, and manual stop boarding when stopped at a platform with doors open.
   - `src/gameModes/gameModeController.ts` + `gameModeController.test.ts`: shared state coordinator switching safely between `'network'` (automatic management) and `'driver'` (manual control), managing driver input commands (`throttle`, `serviceBrake`, `emergencyBrake`, `toggleDoors`, `toggleDirection`).
3. **Browser Audio & Classic-Strategy UI:**
   - `src/audio/tramBellAudio.ts`: lightweight synthesized Web Audio metallic tram warning bell (zero external audio files, unlocked cleanly on user interaction).
   - Updated `src/ui/m1Hud.ts` (expanded into unified Driver Mode + Network Management Mode HUD), `index.html`, `src/style.css`, and `src/main.ts`.

---

## 3. Vertical Slice Acceptance Verification

1. `npm run typecheck` (`tsc --noEmit`) — zero errors.
2. `npm test` (`vitest run`) — passing tests for coordinate conversion, tile index, polygon triangulation, city schema, track graph connectivity, simulation clock, manual braking/reversing/door interlock, automatic stop approach & dwell, and mode switching.
3. `npm run build` — clean static `dist/` bundle.
4. Live browser verification at `1920 × 1080` confirming:
   - Automatic trip approaches a verified stop, decelerates to `0.0 km/h`, opens doors, exchanges passengers, closes doors, and departs.
   - Switching to **Driver Mode** allows manual throttle, service brake, emergency brake, door open/close, bell trigger, and seamless return to **Network Management Mode** where the route stops and live tram status are displayed.
