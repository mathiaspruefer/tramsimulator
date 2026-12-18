# Static Web Assets (`public/`)

Vite copies everything inside `public/` directly into the static `dist/` build output for Cloudflare Pages or GitHub Pages hosting.

Planned structure in later milestones:
- `public/assets/` — Exported, optimized `.glb` (glTF 2.0) models from Blender (trams, modular buildings, landmarks, stops, trees)
- `public/data/` — Compact, license-verified static Gera tile manifests, tile chunks, track graph JSON, and transit route data

No game assets or geographic datasets are added in Milestone M0.
