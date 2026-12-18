# Raw Source Geodata (`data/raw/`)

Place untouched, original downloaded source datasets here organized by source and download date, for example:

```text
data/raw/
├── osm/2026-12-XX/
├── tlbg_thuringia/2026-12-XX/
└── gvb_transit/2026-12-XX/
```

**Rules:**
- Never edit files in `data/raw/` in place; write transformed outputs to `data/processed/`.
- Contents of `data/raw/` (except this `README.md`) are excluded by `.gitignore` to keep the repository lightweight and avoid accidental redistribution of restricted or oversized raw extracts.
- Every dataset placed here **must** be documented with source, license, CRS, date, and SHA-256 checksum in `DATA_SOURCES.md`.
