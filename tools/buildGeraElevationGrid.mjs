import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

/**
 * Repeatable offline elevation processor for Milestone M8.
 * Decodes untouched Mapzen / Tilezen Terrarium Z12 PNG tiles from
 * data/raw/elevation/2026-12-18/ using pure Node.js (zero external dependencies),
 * samples an exact 125 m regular grid aligned to Gera's 500 m spatial tiles
 * (X in [-5500, +6000] m, Z in [-9000, +7000] m -> 93 x 129 = 11,997 points),
 * validates Gera valley/upland elevations, and writes compact decimeter offsets
 * to data/processed/gera_elevation_m8.json & public/data/gera_elevation_m8.json.
 */

const RAW_DIR = path.resolve('data/raw/elevation/2026-12-18');
const MANIFEST_FILE = path.join(RAW_DIR, 'terrarium_z12_manifest.json');
const PROCESSED_FILE = path.resolve('data/processed/gera_elevation_m8.json');
const PUBLIC_FILE = path.resolve('public/data/gera_elevation_m8.json');

const CELL_SIZE_METERS = 125;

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

function localToWgs84(x, z, origin) {
  const easting = origin.eastingMeters + x;
  const northing = origin.northingMeters + z;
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

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Minimal RFC-2083 8-bit RGB/RGBA PNG decoder using Node built-in zlib.
 */
function decodePng(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  let offset = 8;
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;

    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4; // skip CRC
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const pixels = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;

    for (let x = 0; x < stride; x++) {
      const rawByte = inflated[srcRow + x];
      const left = x >= bpp ? pixels[dstRow + x - bpp] : 0;
      const up = y > 0 ? pixels[dstRow - stride + x] : 0;
      const upLeft = x >= bpp && y > 0 ? pixels[dstRow - stride + x - bpp] : 0;

      let recon = rawByte;
      if (filter === 1) recon = (rawByte + left) & 0xff;
      else if (filter === 2) recon = (rawByte + up) & 0xff;
      else if (filter === 3) recon = (rawByte + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (rawByte + paethPredictor(left, up, upLeft)) & 0xff;
      else if (filter !== 0) throw new Error(`Unknown PNG filter type: ${filter}`);

      pixels[dstRow + x] = recon;
    }
  }

  return { width, height, bpp, pixels };
}

function decodeTerrariumPixel(png, px, py) {
  const x = Math.max(0, Math.min(png.width - 1, px));
  const y = Math.max(0, Math.min(png.height - 1, py));
  const idx = (y * png.width + x) * png.bpp;
  const r = png.pixels[idx];
  const g = png.pixels[idx + 1];
  const b = png.pixels[idx + 2];
  return r * 256 + g + b / 256 - 32768;
}

function sampleTerrariumMosaic(latDeg, lonDeg, zoom, tileMap) {
  const n = 2 ** zoom;
  const latRad = latDeg * DEG_TO_RAD;
  const worldPxX = (((lonDeg + 180) / 360) * n) * 256;
  const worldPxY =
    (((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n) * 256;

  const sampleAtPixel = (gx, gy) => {
    const tx = Math.floor(gx / 256);
    const ty = Math.floor(gy / 256);
    const png = tileMap.get(`${tx}_${ty}`);
    if (!png) {
      throw new Error(`Missing Terrarium tile ${tx}_${ty} for (${latDeg}, ${lonDeg})`);
    }
    const lx = gx - tx * 256;
    const ly = gy - ty * 256;
    return decodeTerrariumPixel(png, lx, ly);
  };

  // Bilinear interpolation across exact global pixel coordinates (handles tile boundaries seamlessly)
  const fx = worldPxX - 0.5;
  const fy = worldPxY - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const dx = fx - x0;
  const dy = fy - y0;

  const h00 = sampleAtPixel(x0, y0);
  const h10 = sampleAtPixel(x0 + 1, y0);
  const h01 = sampleAtPixel(x0, y0 + 1);
  const h11 = sampleAtPixel(x0 + 1, y0 + 1);

  const h0 = h00 + (h10 - h00) * dx;
  const h1 = h01 + (h11 - h01) * dx;
  return h0 + (h1 - h0) * dy;
}

function sampleBilinearGrid(elevations, cols, rows, minX, minZ, cellSize, x, z) {
  const gx = Math.max(0, Math.min(cols - 1, (x - minX) / cellSize));
  const gz = Math.max(0, Math.min(rows - 1, (z - minZ) / cellSize));
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gz);
  const c1 = Math.min(cols - 1, c0 + 1);
  const r1 = Math.min(rows - 1, r0 + 1);
  const tx = gx - c0;
  const tz = gz - r0;

  const h00 = elevations[r0 * cols + c0];
  const h10 = elevations[r0 * cols + c1];
  const h01 = elevations[r1 * cols + c0];
  const h11 = elevations[r1 * cols + c1];
  return h00 + (h10 - h00) * tx + ((h01 + (h11 - h01) * tx) - (h00 + (h10 - h00) * tx)) * tz;
}

async function main() {
  const manifestText = await readFile(MANIFEST_FILE, 'utf8');
  const manifestSha256 = createHash('sha256').update(manifestText, 'utf8').digest('hex');
  const manifest = JSON.parse(manifestText);

  const tileMap = new Map();
  for (const t of manifest.tiles) {
    const pngBuf = await readFile(path.join(RAW_DIR, t.filename));
    tileMap.set(`${t.x}_${t.y}`, decodePng(pngBuf));
  }

  const { minX, maxX, minZ, maxZ } = manifest.boundsLocalMeters;
  const origin = manifest.originEpsg25832;
  const cols = Math.round((maxX - minX) / CELL_SIZE_METERS) + 1;
  const rows = Math.round((maxZ - minZ) / CELL_SIZE_METERS) + 1;
  const totalPoints = cols * rows;

  const rawElevations = new Float64Array(totalPoints);
  let minNhn = Infinity;
  let maxNhn = -Infinity;

  for (let r = 0; r < rows; r++) {
    const z = minZ + r * CELL_SIZE_METERS;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * CELL_SIZE_METERS;
      const wgs = localToWgs84(x, z, origin);
      const h = sampleTerrariumMosaic(wgs.lat, wgs.lon, manifest.zoom, tileMap);
      if (!Number.isFinite(h) || h < 120 || h > 450) {
        throw new Error(`Out-of-range Gera elevation ${h} m at (${x}, ${z})`);
      }
      rawElevations[r * cols + c] = h;
      if (h < minNhn) minNhn = h;
      if (h > maxNhn) maxNhn = h;
    }
  }

  // Reference elevation at GERA_LOCAL_ORIGIN (x=0, z=0) in Central Gera
  const originElevNhn =
    Math.round(sampleBilinearGrid(rawElevations, cols, rows, minX, minZ, CELL_SIZE_METERS, 0, 0) * 10) / 10;

  // Quantize to decimeters (0.1 m) relative to originElevNhn for super compact static JSON
  const decimeterOffsets = new Array(totalPoints);
  for (let i = 0; i < totalPoints; i++) {
    decimeterOffsets[i] = Math.round((rawElevations[i] - originElevNhn) * 10);
  }

  const checkpoints = [
    { name: 'Central Gera Origin (Heinrichstraße / Hbf)', x: 0, z: 0 },
    { name: 'Untermhaus (White Elster Valley)', x: -926, z: 749 },
    { name: 'Bieblach-Ost (Northern Upland)', x: 2450, z: 3330 },
    { name: 'Zwötzen (Southern Elster Valley)', x: 1002, z: -3808 },
    { name: 'Lusan / Brüte (Southern Slope)', x: -1200, z: -3800 },
    { name: 'Lusan / Zeulsdorf (Southern Upland)', x: -1639, z: -4370 },
  ];

  const dataset = {
    schemaVersion: 1,
    generatedAtIso: new Date().toISOString(),
    sourceFile: 'data/raw/elevation/2026-12-18/terrarium_z12_manifest.json',
    sourceSha256: manifestSha256,
    attribution:
      'Elevation: Mapzen / Tilezen Terrain Tiles (AWS Open Data Registry — EU-DEM & SRTM)',
    originEpsg25832: origin,
    referenceElevationMetersNhn: originElevNhn,
    minElevationMetersNhn: Math.round(minNhn * 10) / 10,
    maxElevationMetersNhn: Math.round(maxNhn * 10) / 10,
    minX,
    maxX,
    minZ,
    maxZ,
    cellSizeMeters: CELL_SIZE_METERS,
    cols,
    rows,
    decimeterOffsets,
  };

  await mkdir(path.dirname(PROCESSED_FILE), { recursive: true });
  await mkdir(path.dirname(PUBLIC_FILE), { recursive: true });

  const outJson = JSON.stringify(dataset);
  await writeFile(PROCESSED_FILE, outJson, 'utf8');
  await writeFile(PUBLIC_FILE, outJson, 'utf8');

  console.log(`Built Gera elevation grid: ${cols}x${rows} (${totalPoints} samples, ${CELL_SIZE_METERS} m spacing)`);
  console.log(`Output size: ${(outJson.length / 1024).toFixed(1)} kB`);
  console.log(`Reference origin (0,0): ${originElevNhn} m NHN | Gera range: ${dataset.minElevationMetersNhn}..${dataset.maxElevationMetersNhn} m NHN`);
  for (const cp of checkpoints) {
    const h = sampleBilinearGrid(rawElevations, cols, rows, minX, minZ, CELL_SIZE_METERS, cp.x, cp.z);
    console.log(`  - ${cp.name}: ${h.toFixed(1)} m NHN (localY ${(h - originElevNhn).toFixed(1)} m)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
