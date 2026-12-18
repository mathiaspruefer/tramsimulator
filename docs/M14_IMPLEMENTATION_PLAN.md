# Milestone M14 Implementation Plan — Real-Life Gera Tram Fleet Models (TINA 44m, NGT8G 28m, KTNF8 27m, KT4D Double 38m), Driver Mode Model Selector & Sculpted Road Cars

**Date:** 2026-12-18  
**Budget impact:** `€0.00` (100% original Blender 5.3.1 headless `.blend` + `.glb` assets inspired by real GVB Gera rolling stock)

---

## 1. Real GVB Gera Rolling Stock Catalog (Verified 2026-12-18)
All 4 models are authored as clean, editable `.blend` files under `assets_src/trams/` and compact `.glb` modules under `public/assets/trams/` using the local **Blender 5.3.1** installation:

| Model ID | Real-Life Gera Prototype | Total Length | Width | Articulation Layout | Capacity | Default Assignment |
| --- | --- | --- | --- | --- | --- | --- |
| `stadler_tina` | **Stadler TINA (`NGT12G`, 2026 flagship)** | **`43.9 m`** | `2.40 m` | **5 sections + 4 bellows** (`+17.6, +8.8, 0, -8.8, -17.6 m`) | `265` pax | Line 3 (`Tram 301`, `302`) |
| `ngt8g` | **Alstom / Bombardier `NGT8G`** | **`27.6 m`** | `2.40 m` | **3 sections + 2 bellows** (`+9.1, 0, -9.1 m`) | `170` pax | Line 1 (`Tram 101`, `102`) |
| `tatra_ktnf8` | **ČKD Tatra `KTNF8` (Low-Floor Insert)** | **`26.6 m`** | `2.20 m` | **3 sections + 2 bellows** (`+8.8, 0, -8.8 m`) | `155` pax | Line 2 (`Tram 201`, `202`) |
| `tatra_kt4d_double` | **ČKD Tatra `KT4DMC` Doppeltraktion** | **`38.0 m`** | `2.20 m` | **4 sections (2 coupled 19 m twins + 2 bellows + coupler)** | `210` pax | Peak Line 3E (`Tram 303E`, `304E`) |

Additionally, ambient road traffic vehicles are upgraded from plain boxes to a sculpted **`4.7 m` Blender European sedan** (`public/assets/vehicles/ambient_sedan.glb`) rendered with per-instance colors in a single `ThinInstance` draw call.

---

## 2. Runtime Architecture
1. **Generalized Multi-Section Articulation (`src/vehicles/tramCatalog.ts` & `src/vehicles/tramArticulation.ts`):**
   - Replaces the fixed 3-car struct with a data-driven `TramModelSpec` catalog (`sections: readonly TramSectionSpec[]` + `joints: readonly TramJointSpec[]`).
   - `sampleArticulatedTramPose(tram, graph, elevationGrid, modelSpec)` samples exact rail-locked 3D `(x, z, localY, headingRad, pitchRad)` for ANY number of articulated cars (3, 4, or 5) and joints (bellows or Scharfenberg coupler) smoothly bending around Gera curves and hills.
2. **Multi-Model Visual Pool & Live Hot-Swapping (`src/vehicles/tramVisualController.ts`):**
   - Loads each model's `.glb` modules once into shared `AssetContainer`s on demand/startup and supports live `setModel(modelId)` swapping on any tram instance with clean disposal of old section nodes and animated sliding doors across all sections.
3. **Driver Mode Model Selector (`index.html`, `src/ui/m1Hud.ts`, `src/transit/fleetManager.ts`, `src/main.ts`):**
   - Adds a **`Tram Model`** dropdown right inside the **Driver Mode** cab panel so the player can immediately switch between **Stadler TINA (43.9 m, 5-car)**, **NGT8G (27.6 m, 3-car)**, **Tatra KTNF8 (26.6 m, 3-car)**, and **Tatra KT4D Double (38.0 m, 4-car)** while driving, updating 3D geometry, articulation, passenger capacity, and acceleration/braking curves live!
