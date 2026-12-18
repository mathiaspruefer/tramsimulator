# Offline Pipeline & Validation Tools (`tools/`)

This directory will host repeatable offline scripts and utilities introduced starting in Milestone M1/M2:
- Source CRS validation and transformation to `EPSG:25832` and local Gera Unity meters
- Municipal boundary clipping and spatial tile indexing (configurable tile size, default 500 m × 500 m)
- Geometry cleanup and export to documented formats (GeoJSON / binary)
- Track graph and transit data schema validators

No pipeline scripts are implemented in Milestone M0.
