# Coding, Assembly & Testing Conventions

These conventions govern all C# runtime code, Unity Editor tooling, data schemas, and Git history in **Gera Tram Simulator**.

---

## 1. Unity Project Folder Layout (Target for M0-B / M1+)

Once the Unity 6 LTS URP project is created at `unity/GeraTramSimulator/`, project-authored assets live strictly under `Assets/_Project/` to keep third-party packages and Unity defaults clearly separated:

```text
unity/GeraTramSimulator/Assets/_Project/
├── Art/                  # Original Blender models, materials, stylized textures, prefabs
├── Audio/                # Original/licensed audio clips and mixer assets
├── Config/               # ScriptableObjects (camera presets, vehicle specs, tile config)
├── Data/                 # Runtime-imported processed data assets (never raw downloads)
├── Input/                # Unity Input System .inputactions assets
├── Prefabs/              # Reusable prefabs (trams, stops, lighting rigs, UI)
├── Scenes/               # Scenes (M0_FoundationTest.unity, vertical slice, main game)
├── Scripts/
│   ├── World/            # GeraTram.World.asmdef
│   ├── GeoImport/        # GeraTram.GeoImport.asmdef
│   ├── Rendering/        # GeraTram.Rendering.asmdef
│   ├── Camera/           # GeraTram.Camera.asmdef
│   ├── Track/            # GeraTram.Track.asmdef
│   ├── Transit/          # GeraTram.Transit.asmdef
│   ├── Vehicles/         # GeraTram.Vehicles.asmdef
│   ├── Traffic/          # GeraTram.Traffic.asmdef
│   ├── Simulation/       # GeraTram.Simulation.asmdef
│   ├── GameModes/        # GeraTram.GameModes.asmdef
│   ├── UI/               # GeraTram.UI.asmdef
│   ├── Audio/            # GeraTram.Audio.asmdef
│   ├── SaveLoad/         # GeraTram.SaveLoad.asmdef
│   └── Tools/            # GeraTram.Tools.Editor.asmdef (Editor-only)
└── Tests/
    ├── EditMode/         # GeraTram.Tests.EditMode.asmdef (fast headless unit tests)
    └── PlayMode/         # GeraTram.Tests.PlayMode.asmdef (scene/runtime integration tests)
```

---

## 2. Assembly Definition (`.asmdef`) Dependency Rules

Use Unity Assembly Definitions from the beginning to enforce separation of concerns and fast incremental compilation:

- **Namespace convention:** `GeraTram.<Module>` (e.g., `GeraTram.World`, `GeraTram.Track`, `GeraTram.Simulation`).
- **Pure simulation/domain assemblies** (`World`, `Track`, `Transit`, `Simulation`, and core physics logic in `Vehicles`) should avoid depending on `UI`, `Camera`, `Rendering`, `Audio`, or `UnityEditor`.
- **Dependency direction (acyclic):**
  - `World`, `Simulation` -> no internal project dependencies (leaf modules).
  - `Track` -> `World` (optional math/types only).
  - `Transit` -> `Track`, `Simulation`.
  - `Vehicles` -> `Track`, `Transit`, `Simulation`.
  - `GameModes` -> `Simulation`, `Track`, `Transit`, `Vehicles`, `Camera`.
  - `Rendering`, `Camera`, `Audio` -> read-only views over `World`, `Track`, `Vehicles`, `Simulation`.
  - `UI` -> `GameModes`, `Simulation`, `Transit`, `Vehicles` (never mutates track topology directly).
  - `GeoImport` -> `World`, `Track` (editor/runtime import parsers).
  - `Tools` -> Editor-only (`includePlatforms: ["Editor"]`).
- Do **not** create empty boilerplate `.asmdef` folders for modules not yet needed in the active milestone; introduce each assembly when its milestone starts (starting with `World`, `Camera`, `Simulation`, `Tools`, and `Tests.EditMode` in M0-B/M1).

---

## 3. C# Coding Standards

- **Style:** Standard Microsoft / Unity C# conventions:
  - `PascalCase` for namespaces, types, methods, properties, constants, and public fields.
  - `_camelCase` for private instance fields (`[SerializeField] private float _tiltAngleDegrees = 45f;`).
  - `camelCase` for local variables and parameters.
  - `I` prefix for interfaces (`ICoordinateConverter`, `ITrackReservationService`).
- **Units in identifiers:** Always include units where ambiguity is possible (`SpeedMetersPerSecond`, `LengthMeters`, `TileSizeMeters`, `TiltDegrees`, `DwellTimeSeconds`).
- **Coordinate precision:** Use `double` for projected EPSG:25832 / WGS 84 geographic math; convert to `float` (`Vector3`) only after applying the local Gera origin offset.
- **Determinism:** Simulation updates must take explicit `float deltaTimeSeconds` (or `double simTimeSeconds`) from the simulation clock rather than calling `Time.deltaTime` directly inside domain logic.
- **No magic placeholders:** Any temporary stub, prototype timetable, or unverified test coordinate must include a clear `[Placeholder]` comment / tag and be logged in `PROJECT_STATUS.md`.
- **Null safety & validation:** Validate external/imported data aggressively at load boundaries (`GeoImport`) with clear, actionable error messages.

---

## 4. Automated Testing Conventions

Use **Unity Test Framework (NUnit)**:

- **EditMode Tests (`GeraTram.Tests.EditMode`):**
  - Default home for pure logic: coordinate conversion & round-trip precision, tile indexing, track graph connectivity, block reservation conflict/deadlock rules, tram acceleration/braking/stopping distance, timetable adherence, and schema validation.
  - Must run fast (< a few seconds) with zero scene setup required.
- **PlayMode Tests (`GeraTram.Tests.PlayMode`):**
  - Use for runtime integration: orthographic camera rotation/zoom transitions, day/night lighting toggles, tram visual following along a test track, door dwell sequences, and UI bindings.
- **Naming:** `<SystemUnderTest>Tests.cs` with clear test method names: `MethodName_Condition_ExpectedOutcome`.
- **Verification discipline:** Never mark a milestone acceptance criterion as verified unless the test or build check actually executed and passed. Report skipped or failing checks explicitly.

---

## 5. Git & Commit Conventions

- **Branching:** Mainline development on `main`, with short-lived milestone/feature branches if needed (e.g., `m0/foundation`, `m1/coordinate-converter`).
- **Commit messages:** Concise, imperative, logical commits scoped to one concern:
  - Example: `m0: add core architecture ADR and data sources registry`
  - Example: `m1: implement EPSG:25832 to local Unity coordinate converter with unit tests`
- **Never commit:**
  - Unity generated folders (`Library/`, `Temp/`, `Obj/`, `Build/`, `Builds/`, `Logs/`, `UserSettings/`).
  - Secrets, API keys, credentials, or personal user config files.
  - Untouched bulk raw GIS downloads (`data/raw/`) unless explicitly small and license-cleared.
- **Unity serialization:** Once Unity is configured, enforce **Asset Serialization: Force Text** and **Version Control Mode: Visible Meta Files** (default in Unity 6, still verify in `ProjectSettings/EditorSettings.asset`).
