# Milestone M0 Implementation Plan — Repository & Technical Foundation

**Date:** 2026-12-18  
**Scope:** Milestone M0 only (per `Gera_Tram_Simulator_Antigravity_Master_Brief.md`, Sections 9 & 12)

---

## 1. Objective

Establish a clean, reproducible, version-controlled technical foundation for **Gera Tram Simulator** using Unity 6 LTS (URP) targeting Windows 10/11 64-bit PC, without inventing geographic data, tram routes, or premature gameplay features.

---

## 2. Environment Findings Driving This Plan

Inspection of the local machine on 2026-12-18 revealed:
- **Git `2.55.0`** and **Git LFS `3.7.1`** are installed; workspace is not yet a Git repository.
- **Visual Studio 2022 Community**, **VS Code**, **Blender `5.3.1`**, and **Node.js `v24.19.0`** are installed.
- **Unity Hub and Unity 6 LTS are NOT installed.**
- **Free disk space on `C:\` is 18.4 GB** (475.6 GB total) — tight for installing Unity 6 LTS + Windows Build Support + URP package cache.
- **Current workspace is inside OneDrive** (`C:\Users\mathi\OneDrive\Documents\Tram Simulator`) — unsuitable for Unity's `Library/`, `Temp/`, and frequent asset metadata writes once the Unity project is created.

Per Section 12, Step 5 of the Master Brief:
> *"Create the Unity URP project if the required editor is available; otherwise provide exact installation/setup instructions and prepare only non-destructive repository files."*

Therefore, Milestone M0 is split into **Phase M0-A (Executable Now, Non-Destructive)** and **Phase M0-B (After User Installs Unity 6 LTS & Approves Project Location)**.

---

## 3. Plan Breakdown

### Phase M0-A — Repository, Architecture & Setup Foundation (Executing Now)
1. **Documentation & Governance**
   - Create `README.md` with project vision, stack, repository layout, and onboarding steps.
   - Create `PROJECT_STATUS.md` tracking environment findings, completed/blocked items, and roadmap status.
   - Create `DATA_SOURCES.md` defining candidate sources (OSM, Thuringia Geoportal/TLBG, Gera municipal data, GVB/VMT transit data), Google Maps/3D restrictions, and dataset logging template.
2. **Architecture & Engineering Standards**
   - Write `docs/adr/ADR-0001-core-architecture.md` documenting core technical decisions:
     - Unity 6 LTS + Universal Render Pipeline (URP) + Orthographic Isometric Camera
     - Projected CRS (`EPSG:25832`) to local Unity meter coordinates
     - Configurable spatial tile streaming (500 m × 500 m default)
     - Directed track graph separated from transit services + block reservations
     - Shared deterministic simulation core powering both Driver Mode and Network Management Mode
   - Write `docs/CODING_AND_TEST_CONVENTIONS.md` defining folder layout, C# standards, Unity Assembly Definition (`.asmdef`) boundaries, EditMode/PlayMode testing rules, and Git commit standards.
   - Write `docs/UNITY_SETUP_WINDOWS.md` with exact Unity Hub + Unity 6 LTS + Windows Build Support installation steps, OneDrive relocation recommendation, disk space checklist, and exact URP project creation instructions.
3. **Directory Structure & Version Control**
   - Create clean, non-destructive directories (`docs/adr/`, `data/raw/`, `data/processed/`, `tools/`, `unity/`) with concise directory READMEs explaining usage boundaries.
   - Add Unity-aware `.gitignore` and `.gitattributes` (including Unity YAML merge hints and Git LFS rules for large binaries).
   - Initialize Git (`git init -b main`) without touching `Gera_Tram_Simulator_Antigravity_Master_Brief.md`, and make small, logical commits.

### Phase M0-B — Unity Project Creation & Verification (Blocked Until Unity 6 LTS Is Installed)
1. Confirm final local project path (recommended: outside OneDrive, e.g. `C:\Dev\gera-tram-simulator`) and verify sufficient disk space.
2. Create the Unity 6 LTS URP (3D) project at `unity/GeraTramSimulator/` via Unity Hub or Unity CLI batch creation.
3. Configure packages & project settings:
   - Universal Render Pipeline (URP) asset configured for crisp orthographic rendering.
   - Unity Input System (`com.unity.inputsystem`) enabled as active input handler.
   - TextMeshPro essentials imported (`com.unity.ugui`).
   - Unity Test Framework (`com.unity.test-framework`) configured for EditMode and PlayMode tests.
   - Company/Product metadata and Windows 64-bit build target configured.
4. Create `_Project` folder hierarchy and baseline `.asmdef` files for the core M0/M1 modules (`World`, `Camera`, `Simulation`, `Tools`, plus EditMode/PlayMode test assemblies) with a passing smoke test.
5. Create `Assets/_Project/Scenes/M0_FoundationTest.unity` containing:
   - An orthographic main camera angled at ~45° downward pitch (isometric foundation).
   - A directional light and a clearly labeled placeholder ground plane (e.g., 100 m × 100 m reference grid plane).
6. Run Unity batch compilation check, EditMode test suite, and produce a **Windows 64-bit Development Build** (`Builds/WindowsDev/GeraTramSimulator.exe`), verifying clean launch.

---

## 4. Assumptions, Dependencies & Risks

| Category | Item | Mitigation |
| --- | --- | --- |
| **Blocker** | Unity Hub & Unity 6 LTS not installed | Provide exact manual/winget instructions in `docs/UNITY_SETUP_WINDOWS.md`; wait for user approval/install. |
| **Operational Risk** | Only 18.4 GB free on `C:\` | Warn user before Unity install; recommend freeing >= 30 GB (or installing to another volume if added). |
| **Operational Risk** | Workspace inside OneDrive | Recommend moving/cloning repo outside OneDrive before creating `unity/GeraTramSimulator/` to avoid file locks and `Library/` sync corruption. |
| **Hardware Unknown** | GPU model & system RAM not readable in sandbox | Ask user to confirm GPU/RAM before M2/M7 performance budgeting; keep URP defaults conservative. |
| **Data / Legal Risk** | ODbL (OSM) vs. official Thuringia/GVB terms | Enforce `DATA_SOURCES.md` verification checklist before acquiring any dataset in M1. |
| **Tooling Gap** | No Python/.NET CLI on `PATH` yet | Decide in M1 whether offline geodata processing uses Python (GDAL/pyproj/shapely) or Node.js/C# tools, and ask approval before installing anything. |
