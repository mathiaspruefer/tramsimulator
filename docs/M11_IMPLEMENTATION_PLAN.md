# Milestone M11 Implementation Plan — Production 3-Section Bending Articulated Gera Tram & Animated Doors

**Date:** 2026-12-18  
**Budget impact:** `€0.00` (100% original Blender 5.3.1 headless `.glb` assets + pure-TypeScript multi-car rail kinematics)

## Deliverables
1. **Original Blender 5.3.1 Modular Articulated Tram (`tools/generateGeraArticulatedTramGlb.py`):**
   - `assets_src/trams/gera_articulated_tram.blend`
   - `public/assets/trams/gera_tram_end_car.glb` (`50.0 kB`): Cab module (`7.6 m`) with sloped windshield, LED headlights/taillights, amber glowing destination bar, bogie truck, GVB accent livery band, and animated right/left sliding doors.
   - `public/assets/trams/gera_tram_center_car.glb` (`41.0 kB`): Center module (`6.8 m`) with roof diamond pantograph, HVAC pods, bogie, and animated sliding doors.
   - `public/assets/trams/gera_tram_bellows.glb` (`6.4 kB`): Accordion rubber articulation joint (`1.55 m`).
2. **Multi-Car Rail Articulation Math (`src/vehicles/tramArticulation.ts` + `tramArticulation.test.ts`):**
   - Exact rail-locked 3D poses & terrain pitches across segment curves for Front Car (`+7.95 m`), Front Bellows (`+3.95 m`), Center Car (`0 m`), Rear Bellows (`-3.95 m`), and Rear Car (`-7.95 m`, rotated `180°`).
   - Smooth electric plug-sliding door progress (`stepDoorOpenProgress`).
3. **Instanced Multi-Section Visual Pool (`src/vehicles/tramVisualController.ts`):**
   - Shared Babylon `AssetContainer` instancing across all 8 Gera trams (`Lines 1, 2, 3 & Peak 3E`) with per-line GVB livery colors, roof-mounted line badges (`1`, `2`, `3`, `3E`), night-emissive lights/displays/windows, independent curve bending & slope hinging, and side-correct animated doors across all 3 cars.
