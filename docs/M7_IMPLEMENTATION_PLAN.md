# Milestone M7 Implementation Plan — Timetables, Passengers, Night Polish, IndexedDB Saves & Static Deployment

**Date:** 2026-12-18  
**Authoritative Brief:** `Gera_Tram_Simulator_Browser_Master_Brief.md` (Sections 2, 3.1, 5.5–5.6, 7.3–7.4, 9, 10, 11)  
**Scope:** Final Milestone M7 — completes the playable browser-native **Gera Tram Simulator** ready for free static hosting on Cloudflare Pages or GitHub Pages at **€0.00** additional cost.

---

## 1. Objective

Polish and finalize all remaining core requirements from the Master Brief:
- **Service Calendar, Timetables & Passenger Demand:** Weekday/Saturday/Sunday calendar abstraction, time-of-day passenger demand curves, optional simulation-clock-driven Day/Night cycle, and an interactive `[Prototype Schedule]` Timetable modal for Lines 1, 2, and 3.
- **IndexedDB Local Persistence:** Account-free, backend-free local browser save/load of the entire live simulation (clock, all 6 trams' rail positions/passengers/stops, camera, lighting, line filter) plus automatic persistence of user settings (`qualityPreset`, `audioEnabled`, `autoDayNight`).
- **Visual & Audio Polish:** 1-draw-call `ThinInstance` stylized park trees in loaded `LOD 3` tiles, 1-draw-call `ThinInstance` warm night streetlamp glow pools along arterial corridors, and synthesized Web Audio door chimes + subtle speed-modulated traction hum alongside the tram warning bell.
- **Responsive UI & Settings/Credits Modal:** Clean layouts verified at `1920 × 1080` and `1280 × 720`, quality presets (`High` / `Balanced`), and full ODbL 1.0 + GVB attribution panel.
- **Static Hosting Packaging:** Ready-to-use GitHub Pages workflow (`.github/workflows/deploy-pages.yml`) and Cloudflare Pages / GitHub Pages deployment guide (`docs/DEPLOYMENT_STATIC_HOSTING.md`).
