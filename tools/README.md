# Offline Pipeline & Validation Tools (`tools/`)

This directory will host repeatable offline scripts and utilities introduced starting in Milestone M2:
- Source CRS validation and transformation to `EPSG:25832` and local Gera meters
- Gera municipal boundary clipping and spatial tile partitioning (`500 m × 500 m` tunable default)
- Geometry cleanup and export to compact web-ready static JSON / GeoJSON / binary tile bundles
- `.glb` asset budget checks (triangle count, materials, byte size) and track-graph schema validators

No pipeline scripts are implemented in Milestone M0.
