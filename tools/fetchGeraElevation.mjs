import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable offline elevation tile fetcher for Milestone M8.
 * Downloads untouched Mapzen / Tilezen Terrarium PNG elevation tiles (Zoom 12, ~24 m/px)
 * from AWS Open Data Registry (s3.amazonaws.com/elevation-tiles-prod) covering the full
 * Gera municipal bounding box (X in [-5500, +6000] m, Z in [-9000, +7000] m).
 *
 * Attribution:
 * Terrain Tiles by Mapzen / Tilezen (AWS Open Data Registry) — based on EU-DEM and SRTM.
 */

const OUT_DIR = path.resolve('data/raw/elevation/2026-12-18');
const MANIFEST_OUT = path.join(OUT_DIR, 'terrarium_z12_manifest.json');

const ZOOM = 12;
const ORIGIN = { eastingMeters: 716600, northingMeters: 5641000 };
const BOUNDS = { minX: -5500, maxX: 6000, minZ: -9000, maxZ: 7000 };

// Exact GRS80 Krüger-Karney EPSG:25832 -> EPSG:4326 inverse (matching src/world/coordinateConverter.ts)
const GRS80_A = 6378137.0;
const GRS80_F = 1 / 298.257222101;
const GRS80_E2 = GRS80_F * (2 - GRS80_F);
const GRS80_E = Math.sqrt(GRS80_E2);
const UTM32_LON0 = 9.0;
const UTM_K0 = 0.9996;
const UTM_FE = 500000.0;
const N = GRS80_F / (2 - GRS80_F);
const N2 = N * N;
const N3 = N2 * N;
const N4 = N2 * N2;
const MERIDION_A = (GRS80_A / (1 + N)) * (1 + N2 / 4 + N4 / 64);
const BETA = [
  0,
  (1 / 2) * N - (2 / 3) * N2 + (37 / 96) * N3 - (1 / 360) * N4,
  (1 / 48) * N2 + (1 / 15) * N3 - (437 / 1440) * N4,
  (17 / 480) * N3 - (37 / 840) * N4,
  (4397 / 161280) * N4,
];
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

function localToWgs84(x, z) {
  const easting = ORIGIN.eastingMeters + x;
  const northing = ORIGIN.northingMeters + z;
  const xi = northing / (UTM_K0 * MERIDION_A);
  const eta = (easting - UTM_FE) / (UTM_K0 * MERIDION_A);

  let xiPrime = xi;
  let etaPrime = eta;
  for (let j = 1; j <= 4; j++) {
    xiPrime -= BETA[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etaPrime -= BETA[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }

  const sinhEtaPrime = Math.sinh(etaPrime);
  const cosXiPrime = Math.cos(xiPrime);
  const tauPrime = Math.sin(xiPrime) / Math.hypot(sinhEtaPrime, cosXiPrime);
  const dLambda = Math.atan2(sinhEtaPrime, cosXiPrime);

  let tau = tauPrime;
  for (let iter = 0; iter < 6; iter++) {
    const hypotTau = Math.hypot(1, tau);
    const sigma = Math.sinh(GRS80_E * Math.atanh((GRS80_E * tau) / hypotTau));
    const tauI = tau * Math.hypot(1, sigma) - sigma * hypotTau;
    const dTau =
      ((tauPrime - tauI) * (1 + (1 - GRS80_E2) * tau * tau)) /
      ((1 - GRS80_E2) * hypotTau * Math.hypot(1, tauI));
    tau += dTau;
    if (Math.abs(dTau) < 1e-13) break;
  }

  return {
    lat: Math.atan(tau) * RAD_TO_DEG,
    lon: UTM32_LON0 + dLambda * RAD_TO_DEG,
  };
}

function wgs84ToSlippyTile(latDeg, lonDeg, zoom) {
  const n = 2 ** zoom;
  const latRad = latDeg * DEG_TO_RAD;
  const x = Math.floor(((lonDeg + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return { x, y };
}

async function main() {
  const corners = [
    localToWgs84(BOUNDS.minX, BOUNDS.minZ),
    localToWgs84(BOUNDS.maxX, BOUNDS.minZ),
    localToWgs84(BOUNDS.minX, BOUNDS.maxZ),
    localToWgs84(BOUNDS.maxX, BOUNDS.maxZ),
  ];

  const tileCoords = corners.map((c) => wgs84ToSlippyTile(c.lat, c.lon, ZOOM));
  const minTx = Math.min(...tileCoords.map((t) => t.x));
  const maxTx = Math.max(...tileCoords.map((t) => t.x));
  const minTy = Math.min(...tileCoords.map((t) => t.y));
  const maxTy = Math.max(...tileCoords.map((t) => t.y));

  await mkdir(OUT_DIR, { recursive: true });

  const downloaded = [];
  let totalBytes = 0;

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${tx}/${ty}.png`;
      const filename = `terrarium_z${ZOOM}_${tx}_${ty}.png`;
      const filePath = path.join(OUT_DIR, filename);

      console.log(`Downloading ${url}...`);
      const res = await fetch(url, {
        headers: { 'User-Agent': 'GeraTramSimulator/M8 (offline terrain builder)' },
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(filePath, buf);
      const sha256 = createHash('sha256').update(buf).digest('hex');
      totalBytes += buf.length;
      downloaded.push({ z: ZOOM, x: tx, y: ty, filename, bytes: buf.length, sha256, url });
    }
  }

  const manifest = {
    source: 'Mapzen / Tilezen Terrain Tiles (AWS Open Data Registry — Terrarium PNG)',
    license: 'Open Data (AWS Open Data Registry; EU-DEM & SRTM mosaic, attribution required)',
    fetchedAtIso: new Date().toISOString(),
    zoom: ZOOM,
    originEpsg25832: ORIGIN,
    boundsLocalMeters: BOUNDS,
    tileRange: { minTx, maxTx, minTy, maxTy },
    totalBytes,
    tiles: downloaded,
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  await writeFile(MANIFEST_OUT, manifestJson, 'utf8');
  const manifestSha = createHash('sha256').update(manifestJson, 'utf8').digest('hex');

  console.log(
    `Downloaded ${downloaded.length} Terrarium Z${ZOOM} PNG tiles (${(totalBytes / 1024).toFixed(1)} kB total).`,
  );
  console.log(`Manifest: ${MANIFEST_OUT} (SHA-256: ${manifestSha})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
