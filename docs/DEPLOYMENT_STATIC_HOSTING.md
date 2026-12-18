# Static Web Hosting Deployment Guide — Gera Tram Simulator

**Gera Tram Simulator** compiles to a 100% static browser application (`dist/`) with zero backend servers, zero accounts, and **€0/month** free-tier hosting compatibility on **Cloudflare Pages** or **GitHub Pages**.

---

## 1. Local Production Build Verification

Before deploying, verify everything locally:

```powershell
npm run typecheck
npm test
npm run build
npm run preview
```

Vite outputs the complete static site into `dist/` using relative asset paths (`base: './'`), so the exact same build works both on a root domain (Cloudflare Pages) and a repository subpath (GitHub Pages).

---

## 2. Option A — Cloudflare Pages (Free Tier, Recommended)

1. Push this repository to GitHub (or GitLab).
2. Open **Cloudflare Dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git**.
3. Select the repository and configure:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Click **Save and Deploy**. Every push to `main` automatically publishes a fresh static bundle over Cloudflare's global CDN at **€0/month**.

---

## 3. Option B — GitHub Pages (Free Tier)

A ready-to-use GitHub Actions workflow is included at [../.github/workflows/deploy-pages.yml](../.github/workflows/deploy-pages.yml).

1. Push the `main` branch to GitHub.
2. In your GitHub repository, open **Settings -> Pages -> Build and deployment -> Source** and select **GitHub Actions**.
3. Trigger the **Deploy Gera Tram Simulator to GitHub Pages** workflow (or push to `main`). It runs `npm run typecheck`, `npm test`, and `npm run build`, then publishes `dist/` automatically.

---

## 4. Static Payload Footprint

- Startup app + Babylon.js bundles: ~`670 kB` gzipped (`index.js` ~25 kB + `babylon-loaders` ~55 kB + `babylon-core` ~590 kB)
- Startup geographic manifests: `gera_tile_manifest.json` (`142 kB` raw) + `gera_tracks_m5.json` (`240 kB` raw) + `placeholder_tram.glb` (`36.5 kB`)
- Streamed `500 m × 500 m` city tiles (`public/data/tiles/`): `323` static JSON files totaling `4.53 MB` raw (average `14.4 kB` per tile), fetched lazily on demand only around the player's camera.
