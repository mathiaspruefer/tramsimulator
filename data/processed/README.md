# Processed Geodata & Transit Data (`data/processed/`)

Normalized, validated, CRS-transformed (`EPSG:25832` -> local Gera Unity meter coordinates), and documented datasets exported by the pipeline in `tools/` belong here.

**Rules:**
- Every processed file must trace back to an entry in `DATA_SOURCES.md`.
- Any prototype/placeholder test dataset created before authoritative verification must carry an explicit `_placeholder` suffix and metadata flag so it cannot be mistaken for official Gera or GVB data.
- No geographic or transit datasets have been generated in Milestone M0.
