# Gera Tram Simulator

## Master Project Brief for Google Antigravity + Gemini

**Project type:** Windows PC 3D tram simulation / transport management
game\
**Working title:** Gera Tram Simulator\
**Primary engine:** Unity 6 LTS (use the latest supported LTS available
at project start)\
**Render pipeline:** Universal Render Pipeline (URP)\
**Primary language:** C#\
**Visual direction:** Classic isometric real-time strategy aesthetic
inspired by Desperados 1 and Commandos\
**Geographic scope:** Entire municipal area of Gera, Thuringia, Germany\
**Gameplay:** Both manual tram driving and network management\
**Core public transport scope:** Real Gera tram lines 1, 2 and 3

------------------------------------------------------------------------

# 1. Your role and working rules

You are the autonomous senior Unity engineering agent for this project.
You are responsible for planning, implementing, testing, documenting and
maintaining the project inside the opened workspace.

Do not attempt to build the entire game in one giant operation. Work in
small, reviewable milestones. Before substantial implementation:

1.  Inspect the repository and current project state.
2.  Read this brief and all project documentation.
3.  Produce a concise implementation plan.
4.  Identify assumptions, data dependencies, licensing issues and
    technical risks.
5.  Implement only the current milestone.
6.  Run available automated tests and Unity batch/build checks where
    possible.
7.  Report exactly what was implemented, what was tested, what failed
    and what remains.

Do not claim that a feature works unless you have run a meaningful test
or clearly label it as unverified.

Do not silently replace real Gera data with invented routes, stops,
buildings or track geometry. If authoritative data is unavailable,
create clearly marked placeholders and document what must be verified.

Do not overwrite user files, install software globally, purchase
services, create cloud resources or accept paid terms without explicit
user approval. Ask before any destructive operation.

Use Git from the beginning. Make small logical commits if Git access is
available. Do not commit secrets, API keys, credentials or private user
data.

Prefer stable, maintainable solutions over clever abstractions. Avoid
unnecessary dependencies.

------------------------------------------------------------------------

# 2. Product vision

Create a complete, geographically grounded 3D recreation of Gera in
which the player can:

-   Explore the city from a classic isometric camera.
-   Rotate the camera through four orientations: 0°, 90°, 180° and 270°.
-   Switch between three discrete zoom levels.
-   Switch between day and night lighting.
-   Select and manually drive a tram.
-   Operate doors and observe passenger boarding/alighting.
-   Observe and manage multiple trams operating simultaneously.
-   View lines, routes, stops, timetables, delays and service
    disruptions.
-   Switch between Driver Mode and Network Management Mode without
    changing to a separate game or simulation.

The city is the simulation environment, not merely a decorative
backdrop.

The game should evoke the readability, atmosphere and visual language of
classic isometric strategy games such as Desperados 1 and Commandos. Do
not copy copyrighted assets, maps, characters, UI artwork or textures.
Create original assets inspired by the broad visual characteristics:
hand-authored textures, readable silhouettes, warm environmental colors,
detailed but controlled geometry, and a fixed isometric camera.

## 2.1 Visual principles

-   True 3D environment, not a flat 2D background.
-   Orthographic isometric camera, approximately 45-degree downward
    tilt.
-   Four fixed camera rotations, each 90 degrees apart.
-   Three discrete zoom presets: city overview, district view,
    street-level detail.
-   Buildings, vehicles, tracks, vegetation and street furniture are
    real 3D objects.
-   Use stylized, authored materials and textures rather than trying to
    reproduce Google Earth photorealism.
-   Ensure track geometry and tram position remain readable at all zoom
    levels.
-   Provide a functional night mode with streetlights, building lights
    and tram lights.
-   Keep UI clear and unobtrusive, in a classic strategy-game style.

------------------------------------------------------------------------

# 3. Technical decisions

## 3.1 Engine and application

Use Unity 6 LTS and URP, unless a documented compatibility issue
requires another supported LTS version. Target Windows 10/11 64-bit PC.

Use C# for game logic. Use the Unity Input System for keyboard and mouse
input. Use TextMeshPro or the currently recommended Unity text solution
for UI.

Use an orthographic camera for the primary isometric view.

Do not introduce a database server for the first prototype. Use local,
version-controlled data files and Unity ScriptableObjects where
appropriate. Keep data formats portable so that a database or external
editor can be added later if justified.

## 3.2 Suggested project architecture

Keep systems separated by responsibility:

-   `World`: geographic coordinates, city tiles, terrain and world
    streaming.
-   `GeoImport`: import and validation of source geodata.
-   `Rendering`: generated meshes, materials, LOD and lighting.
-   `Camera`: rotation, zoom, panning and follow mode.
-   `Track`: track graph, segments, nodes, switches and reservations.
-   `Transit`: lines, routes, stops, timetables and service instances.
-   `Vehicles`: tram movement, vehicle configuration and controls.
-   `Traffic`: optional road vehicles and pedestrian simulation.
-   `Simulation`: simulation clock, pause, speed and deterministic
    updates.
-   `GameModes`: Driver Mode and Network Management Mode.
-   `UI`: HUD, route map, timetable, vehicle panels and settings.
-   `Audio`: tram sounds, bells, doors, ambience and UI sounds.
-   `SaveLoad`: save games and configuration.
-   `Tools`: editor utilities, importers, validators and debug
    visualizations.

Use interfaces and clear boundaries where they improve testability.
Avoid creating a complex framework before it is needed.

## 3.3 Coordinate system

Use ETRS89 / UTM zone 32N (EPSG:25832) as the projected source
coordinate reference system when source data supports it.

Convert projected coordinates to a local Unity origin close to Gera.
Unity world coordinates should use meters. Keep the transformation
explicit, tested and documented.

Never use raw latitude/longitude values directly as Unity X/Z
coordinates.

Create automated tests for coordinate conversion, origin offsets,
distances and round-trip precision.

## 3.4 City tiling and levels of detail

The entire municipal area must be represented in the project data, but
it does not need to be rendered at maximum detail simultaneously.

Use a configurable spatial tile system. Start with 500 m × 500 m tiles
as a tunable default, not a hard-coded assumption.

Implement: - City-wide geographic index. - Tile metadata and bounds. -
Loading/unloading or activation of detailed content near the camera. -
LOD levels for buildings and vegetation. - Simplified distant
representation. - Shared coordinate reference across tile boundaries.

Do not create artificial gameplay boundaries between tiles. Tram routes
and simulation must work across tile boundaries.

For distant or off-screen trams, support lightweight simulation that
does not require full visual GameObjects.

------------------------------------------------------------------------

# 4. Geographic reconstruction of Gera

The intended geographic scope is the entire official municipal area of
Gera, not just the center.

The city data pipeline is a foundational project component. Build it
before producing large amounts of hand-authored city content.

## 4.1 Candidate data sources

Investigate and document: - OpenStreetMap for roads, paths, building
footprints, land use and available transport features. - Official
Thuringia and municipal geoportals for suitable public geodata,
elevation data and orthophotos. - Gera municipal open data or planning
data, if available. - GVB official information for tram lines, stops,
service patterns and timetables. - Other authoritative public sources
where necessary.

For each source, record: - Dataset name and provider. - Download date
and version. - Coordinate reference system. - Coverage and known gaps. -
License and attribution obligations. - Permitted use in a commercial or
non-commercial game. - Whether redistribution or modification is
allowed.

Do not assume that a publicly viewable map or imagery can be downloaded,
extracted or redistributed.

## 4.2 Google Maps / Google 3D

Google Maps may be used manually as a visual reference for research
where permitted.

Do not scrape Google Maps, extract Google 3D meshes, bypass access
controls, or convert Google imagery into permanent game assets unless
the exact Google product terms explicitly permit the intended use.

The project must not depend on Google Photorealistic 3D Tiles. In
particular, verify current regional and EEA availability and terms
before considering any Google Maps Platform integration.

Prefer independently licensed source data and original Blender assets.

## 4.3 City generation pipeline

Create a repeatable pipeline:

1.  Acquire source datasets.
2.  Preserve original downloaded files separately from processed data.
3.  Validate source CRS and transform to the project CRS.
4.  Clip or index data to the official Gera municipal boundary.
5.  Clean and normalize geometry.
6.  Generate roads, building footprints, paths, parks and water
    features.
7.  Generate initial building volumes from available attributes.
8.  Export processed data in documented formats such as GeoJSON or a
    suitable binary format.
9.  Import into Unity and generate meshes or prefabs.
10. Validate tile boundaries, coordinate alignment and object counts.

Do not hand-place thousands of buildings. Use procedural generation for
the broad city and reserve manual modeling for distinctive landmarks and
important locations.

The first generated city should be intentionally simple. Correct
geography is more important than visual detail at this stage.

------------------------------------------------------------------------

# 5. Tram network and transit simulation

The real Gera tram network has lines 1, 2 and 3. Reconstruct their
current routes from official GVB information and other authoritative
sources.

Do not rely on memory, search snippets or invented stop lists.
Timetables and route patterns can change. Record the date of
verification.

## 5.1 Separate infrastructure from services

Model these as distinct concepts:

-   **Track network:** Physical rails, connections, switches and blocks.
-   **Line:** Public-facing service identifier, e.g. 1, 2 or 3.
-   **Route pattern:** Ordered sequence of track references and stops in
    one direction.
-   **Trip:** A scheduled instance of a route pattern.
-   **Timetable:** Planned departure/arrival times and service
    calendars.
-   **Vehicle:** A tram assigned to a trip or controlled manually.

Multiple lines must be able to share the same physical track segments.

## 5.2 Track graph

Represent the track network as a directed graph.

A track node represents a connection, junction, switch or endpoint. A
track segment connects two nodes and stores geometry and operational
properties.

Each segment should support: - Stable unique ID. - Start and end node
IDs. - Centerline geometry. - Length in meters. - Permitted
directions. - Maximum speed. - Track type and number of tracks. -
Connected segments. - Optional block or reservation ID. - Optional stop,
signal or speed-restriction references.

Use a spline or sampled centerline for rendering and vehicle
positioning, but keep the graph as the source of truth for connectivity
and routing.

## 5.3 Switches, signals and collision prevention

Implement a basic route reservation system before adding complex
traffic.

Requirements: - A tram reserves the next exclusive track block before
entering it. - A conflicting tram cannot reserve the same block in an
incompatible direction. - Switches have explicit state and permitted
movements. - Signals reflect reservation and route state. - Trams stop
safely before an unavailable block. - Deadlocks are detected or
prevented with a documented simple policy.

Do not attempt to simulate railway interlocking at full professional
signaling fidelity in the first milestone. Build a robust extensible
foundation.

## 5.4 Tram movement

Use distance along the active track segment as the primary movement
variable.

A vehicle should have: - Current speed. - Target speed. -
Acceleration. - Service braking. - Emergency braking. - Maximum speed. -
Current track segment. - Distance along segment. - Travel direction. -
Current route and next stop. - Door state. - Passenger count and
capacity. - Operating mode: manual, automatic, stopped, disabled.

Movement should be based on elapsed simulation time and stable
physics-like calculations, not frame-rate-dependent position increments.

Implement safe stopping distance and speed limits. Keep vehicle
parameters configurable per tram type.

## 5.5 Stops and passenger handling

A stop has: - Stable ID. - Name. - Geographic position. - Track
reference and distance/position. - Platform geometry and side. - Served
route patterns. - Dwell-time configuration.

At a stop, the automatic system should: 1. Approach at a suitable speed.
2. Stop within a configurable tolerance. 3. Open doors on the correct
side. 4. Simulate passenger exchange. 5. Close doors. 6. Continue
according to the timetable.

Passenger simulation can initially use simple counts and dwell-time
rules. Detailed pedestrian animations are later work.

## 5.6 Timetable and simulation clock

Build a simulation clock that supports: - Pause. - 1×, 2×, 5× and 10×
speed (configurable). - Time-of-day display. - Trip start and end. -
Schedule adherence and delay. - Service calendar abstraction for
weekdays, weekends and exceptions.

Use verified GVB timetable data only where licensing and availability
permit. Otherwise create clearly labeled prototype schedules, not
falsely presented as official timetables.

------------------------------------------------------------------------

# 6. Game modes

Both modes must use the same underlying simulation and world state.

## 6.1 Driver Mode

The player selects one tram and takes manual control.

Minimum controls: - Accelerate. - Service brake. - Emergency brake. -
Direction selection. - Door open/close. - Bell or warning signal. -
Camera follow selected tram. - Return to network overview.

The UI should show speed, target speed, current line/trip, next stop,
distance to stop, signal state, door state and delay.

Provide keyboard bindings and a configurable input mapping.

The manual tram must obey track connectivity, speed restrictions and
block reservations.

## 6.2 Network Management Mode

The player observes and manages all active tram services.

Minimum functions: - Select a tram. - Display all active trams. -
Highlight a line and route. - Show next stop and timetable state. - Show
delays and stopped vehicles. - Switch a selected tram between automatic
and manual operation where safe. - Open a stop or route information
panel. - Pause and change simulation speed.

Do not implement an economy or complex dispatch campaign in the first
milestones.

------------------------------------------------------------------------

# 7. Camera, graphics and lighting

## 7.1 Camera

Implement one reusable camera controller: - Orthographic projection. -
Approximately 45° downward tilt. - Four fixed yaw orientations at 0°,
90°, 180° and 270°. - Three configurable zoom presets. - Mouse/keyboard
panning. - Optional follow-selected-tram mode. - Smooth but
deterministic transitions. - Camera bounds based on loaded city extents.

Camera rotation must not change world data or vehicle route logic.

## 7.2 Visual style

Create an original classic isometric strategy-game look: - Readable
silhouettes. - Stylized but geographically grounded European
buildings. - Hand-authored or carefully generated textures. - Warm,
slightly muted palette. - Strong visual separation between road,
pavement, rails and vegetation. - Detailed landmarks but economical
background geometry. - Clear tram visibility and route readability.

Do not use copyrighted Desperados or Commandos game assets.

## 7.3 Day/night

Create a time-of-day lighting controller: - Sun direction and
intensity. - Ambient light. - Sky and fog settings. - Streetlights. -
Building windows. - Tram headlights and interior lights. - Optional
emissive materials.

Night mode must remain readable and must not make tracks or trams
difficult to see.

------------------------------------------------------------------------

# 8. First implementation milestone: playable vertical slice

The first milestone is not the whole city. It is a technically complete
playable test area that proves the core architecture.

## 8.1 Initial test area

Use the central Gera area around: - Heinrichstraße. - Gera
Hauptbahnhof. - Theater and nearby streets.

Treat this as a proposed test area. Verify actual track alignments,
stops and line assignments from authoritative GVB sources before
encoding them.

## 8.2 Required deliverables

1.  A working Unity Windows project using URP.
2.  Git repository and project README.
3.  Coordinate conversion utility with automated tests.
4.  A documented import pipeline for a small real Gera dataset.
5.  A generated 3D scene with real street and building-footprint
    positions.
6.  Orthographic camera with four rotations and three zoom levels.
7.  Basic day/night toggle.
8.  A track graph for the verified prototype area.
9.  At least one drivable tram placeholder.
10. Manual acceleration, braking and door control.
11. One automatic test trip between at least two verified stops.
12. Basic stop dwell behavior.
13. A minimal network overview showing the tram and its route.
14. Automated tests for graph connectivity, track movement and stopping
    behavior.
15. A milestone report with screenshots and known limitations.

## 8.3 Acceptance criteria

The milestone is accepted only when: - The Unity project opens without
compilation errors. - A Windows development build launches. - The
prototype city geometry aligns with its source geographic data. - The
camera rotates through all four orientations. - All three zoom presets
work. - Day/night mode changes lighting visibly. - The tram follows the
track graph without drifting off the rails. - The tram can be
accelerated and stopped manually. - Doors can be operated. - An
automatic trip reaches the configured stop and performs a dwell. - The
route is visible in the network UI. - Automated tests pass, or any
failing tests are explicitly documented.

Do not claim the entire Gera city or all three real lines are complete
at this milestone.

------------------------------------------------------------------------

# 9. Development roadmap

Work in these milestones:

### M0 --- Repository and technical foundation

-   Inspect machine and installed Unity versions.
-   Create Unity URP project.
-   Configure input, assembly structure, Git and documentation.
-   Create a Windows development build.
-   Establish coding and test conventions.

### M1 --- Geographic vertical slice

-   Coordinate conversion.
-   Import a small verified Gera dataset.
-   Generate streets and basic building volumes.
-   Create camera and day/night controls.
-   Create a prototype track graph.
-   Implement one drivable tram and one automatic trip.

### M2 --- City data pipeline

-   Official municipal boundary.
-   Full city street/building/land-use import.
-   Tile indexing and streaming.
-   LOD and generated asset optimization.
-   Data provenance and license documentation.

### M3 --- Complete tram infrastructure

-   Verify and import the physical track network.
-   Add junctions, switches, signals, blocks and stops.
-   Validate topology and route connectivity.

### M4 --- Real lines 1, 2 and 3

-   Verify current route patterns.
-   Implement both directions and variants where applicable.
-   Import or create properly labeled timetables.
-   Validate shared track sections.

### M5 --- Fleet and network simulation

-   Multiple simultaneous trams.
-   Automatic service.
-   Reservations and conflict handling.
-   Delay and disruption handling.
-   Passenger counts and stop dwell.

### M6 --- Visual production

-   Final tram models.
-   Landmark buildings.
-   Building styles and materials.
-   Vegetation, vehicles and pedestrians.
-   Audio and night lighting.

### M7 --- Game modes and polish

-   Driver Mode UI.
-   Network Management UI.
-   Save/load.
-   Settings and controls.
-   Performance profiling.
-   Windows packaging and QA.

------------------------------------------------------------------------

# 10. Performance and quality requirements

Target a smooth experience on a typical modern Windows gaming PC. Do not
assume a particular GPU until the user's hardware is known.

Measure: - Frame rate. - CPU and GPU frame time. - Draw calls. - Visible
object count. - Memory usage. - Tile loading time. - Number of active
tram simulations.

Use: - LOD. - GPU instancing where appropriate. - Occlusion culling
where beneficial. - Spatial partitioning. - Object pooling for repeated
dynamic objects. - Lightweight off-screen vehicle simulation. - Baked
lighting for static geometry where appropriate.

Do not optimize prematurely. Establish a measurable baseline with the
first city tile.

------------------------------------------------------------------------

# 11. Data and licensing requirements

This is a real-world city recreation. Maintain a `DATA_SOURCES.md` file.

For every imported dataset or asset, document: - Source. - License. -
Attribution text. - Date obtained. - Modifications. - Redistribution
restrictions.

For OpenStreetMap-derived data, comply with the applicable OSM
attribution and ODbL requirements. Do not assume that combining datasets
automatically removes their license obligations.

For official imagery, elevation data and municipal datasets, verify the
specific terms for game use and redistribution.

Do not use Google Maps or Google 3D Tiles as a source of extracted
permanent assets unless the applicable terms explicitly permit the exact
use and the regional service is available.

------------------------------------------------------------------------

# 12. First task to execute now

Start with **Milestone M0 only**.

1.  Inspect the local machine, workspace and installed tools. Do not
    install anything without asking.
2.  Check whether Unity 6 LTS and the required Windows build modules are
    installed.
3.  Check Git availability.
4.  Create a concise implementation plan.
5.  Create the Unity URP project if the required editor is available;
    otherwise provide exact installation/setup instructions and prepare
    only non-destructive repository files.
6.  Create the initial folder structure and README.
7.  Add a `PROJECT_STATUS.md` tracking completed, pending and blocked
    work.
8.  Add `DATA_SOURCES.md` with the intended data sources and licensing
    checklist.
9.  Add an architecture decision record explaining Unity URP, local
    projected coordinates, tile streaming, graph-based tracks and the
    shared simulation for both game modes.
10. Create a minimal test scene with an orthographic camera and a
    placeholder ground plane if Unity is available.
11. Verify compilation and create a Windows development build if
    possible.
12. Report exact results and ask for approval before moving to M1.

Do not start generating the complete city yet. Do not invent tram routes
or stop positions. Do not create large quantities of placeholder art.
The purpose of M0 is to establish a clean, reproducible project
foundation.

------------------------------------------------------------------------

# 13. Required response format after each milestone

At the end of each milestone, report:

-   **Completed:** Exact files, systems and features created.
-   **Verified:** Tests, builds and manual checks actually performed.
-   **Not verified:** Features that exist but have not been tested.
-   **Blocked:** Missing software, data, access or user decisions.
-   **Risks:** Licensing, performance or architecture concerns.
-   **Next milestone:** Proposed next tasks.
-   **User action required:** Only concrete actions the user must
    perform.

Be honest about incomplete work. Never describe a mock-up as a
functioning simulation or a small test area as the complete city.

# End of master brief
