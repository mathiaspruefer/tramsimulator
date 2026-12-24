import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable builder for geographically accurate Gera trees & hedges strictly within
 * 100 m of the tram tracks (saving memory and GPU overhead while maximizing corridor realism).
 *
 * Inputs:
 *  - data/raw/osm/2026-12-24/gera_trees_and_hedges_overpass.json (real OSM trees, tree_rows, hedges, scrubs)
 *  - public/data/gera_tracks_m5.json (verified Gera tram track polylines & stops)
 *  - public/data/gera_db_rail_m17.json (DB rail polylines for clearance)
 *  - public/data/tiles/tile_*.json (building footprints so no tree spawns inside a building)
 *  - public/data/gera_trees_m17.json (optional existing forest/park points, filtered to <= 100 m)
 *
 * Outputs:
 *  - public/data/gera_trees_m17.json (schemaVersion 1, strictly <= 100 m from tram tracks)
 *  - public/data/gera_corridor_hedges.json (OSM hedges & scrub bush clusters <= 100 m from tram tracks)
 */

const RAW_OSM_TREES_FILE = path.resolve('data/raw/osm/2026-12-24/gera_trees_and_hedges_overpass.json');
const TRACKS_FILE = path.resolve('public/data/gera_tracks_m5.json');
const DB_RAIL_FILE = path.resolve('public/data/gera_db_rail_m17.json');
const TILES_DIR = path.resolve('public/data/tiles');
const TREES_OUT_FILE = path.resolve('public/data/gera_trees_m17.json');
const HEDGES_OUT_FILE = path.resolve('public/data/gera_corridor_hedges.json');

const MAX_TRACK_DISTANCE_METERS = 100.0;
const MIN_TRAM_CLEARANCE_METERS = 6.2;
const MIN_DB_CLEARANCE_METERS = 9.0;
const MIN_STOP_CLEARANCE_METERS = 8.5;
const MIN_TREE_SPACING_METERS = 4.2;

const ORIGIN_E = 716600;
const ORIGIN_N = 5641000;
const GRS80_A = 6378137.0;
const GRS80_F = 1 / 298.257222101;
const GRS80_E = Math.sqrt(GRS80_F * (2 - GRS80_F));
const UTM32_LON0 = 9.0;
const UTM_K0 = 0.9996;
const UTM_FE = 500000.0;
const N = GRS80_F / (2 - GRS80_F);
const N2 = N * N;
const N3 = N2 * N;
const N4 = N2 * N2;
const MERIDION_A = (GRS80_A / (1 + N)) * (1 + N2 / 4 + N4 / 64);
const ALPHA = [
  0,
  (1 / 2) * N - (2 / 3) * N2 + (5 / 16) * N3 + (41 / 180) * N4,
  (13 / 48) * N2 - (3 / 5) * N3 + (557 / 1440) * N4,
  (61 / 240) * N3 - (103 / 140) * N4,
  (49561 / 161280) * N4,
];
const DEG_TO_RAD = Math.PI / 180;

function wgs84ToLocal(latDeg, lonDeg) {
  const phi = latDeg * DEG_TO_RAD;
  const dLambda = (lonDeg - UTM32_LON0) * DEG_TO_RAD;
  const tau = Math.tan(phi);
  const sigma = Math.sinh(GRS80_E * Math.atanh((GRS80_E * tau) / Math.hypot(1, tau)));
  const tauPrime = tau * Math.hypot(1, sigma) - sigma * Math.hypot(1, tau);
  const xiPrime = Math.atan2(tauPrime, Math.cos(dLambda));
  const etaPrime = Math.asinh(Math.sin(dLambda) / Math.hypot(tauPrime, Math.cos(dLambda)));

  let xi = xiPrime;
  let eta = etaPrime;
  for (let j = 1; j <= 4; j++) {
    xi += ALPHA[j] * Math.sin(2 * j * xiPrime) * Math.cosh(2 * j * etaPrime);
    eta += ALPHA[j] * Math.cos(2 * j * xiPrime) * Math.sinh(2 * j * etaPrime);
  }

  return {
    x: UTM_FE + UTM_K0 * MERIDION_A * eta - ORIGIN_E,
    z: UTM_K0 * MERIDION_A * xi - ORIGIN_N,
  };
}

function pointToSegDistSq(px, pz, x0, z0, x1, z1) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-8) {
    const ox = px - x0;
    const oz = pz - z0;
    return ox * ox + oz * oz;
  }
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  const ox = px - (x0 + dx * t);
  const oz = pz - (z0 + dz * t);
  return ox * ox + oz * oz;
}

class SegmentSpatialIndex {
  constructor(cellSize = 100) {
    this.cellSize = cellSize;
    this.cells = new Map();
  }

  addPolyline(flatPts, padMeters, scale = 1) {
    const count = Math.floor(flatPts.length / 2);
    for (let i = 0; i < count - 1; i++) {
      const x0 = flatPts[i * 2] * scale;
      const z0 = flatPts[i * 2 + 1] * scale;
      const x1 = flatPts[(i + 1) * 2] * scale;
      const z1 = flatPts[(i + 1) * 2 + 1] * scale;
      const seg = {
        x0,
        z0,
        x1,
        z1,
        minX: Math.min(x0, x1) - padMeters,
        maxX: Math.max(x0, x1) + padMeters,
        minZ: Math.min(z0, z1) - padMeters,
        maxZ: Math.max(z0, z1) + padMeters,
      };
      const cMinX = Math.floor(seg.minX / this.cellSize);
      const cMaxX = Math.floor(seg.maxX / this.cellSize);
      const cMinZ = Math.floor(seg.minZ / this.cellSize);
      const cMaxZ = Math.floor(seg.maxZ / this.cellSize);
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
          const k = `${cx}_${cz}`;
          let arr = this.cells.get(k);
          if (!arr) {
            arr = [];
            this.cells.set(k, arr);
          }
          arr.push(seg);
        }
      }
    }
  }

  minDistanceTo(x, z, maxCheckMeters) {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const bucket = this.cells.get(`${cx}_${cz}`);
    if (!bucket) return Infinity;
    let bestSq = maxCheckMeters * maxCheckMeters;
    for (let i = 0; i < bucket.length; i++) {
      const s = bucket[i];
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
      const dSq = pointToSegDistSq(x, z, s.x0, s.z0, s.x1, s.z1);
      if (dSq < bestSq) bestSq = dSq;
    }
    return bestSq < maxCheckMeters * maxCheckMeters ? Math.sqrt(bestSq) : Infinity;
  }
}

function pointInRing(px, pz, flatRing) {
  let inside = false;
  const n = Math.floor(flatRing.length / 2);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flatRing[i * 2];
    const zi = flatRing[i * 2 + 1];
    const xj = flatRing[j * 2];
    const zj = flatRing[j * 2 + 1];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function hash01(seed) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function classifyTreeKind(tags, seed) {
  const leafType = (tags?.leaf_type || '').toLowerCase();
  const species = `${tags?.species || ''} ${tags?.['species:de'] || ''} ${tags?.genus || ''}`.toLowerCase();
  if (
    leafType === 'needleleaved' ||
    /picea|pinus|abies|larix|taxus|thuja|fichte|kiefer|tanne|eibe|lärche/.test(species)
  ) {
    return 1; // Conifer
  }
  if (
    /betula|tilia|acer|prunus|sorbus|birke|linde|ahorn|kirsche/.test(species) ||
    hash01(seed + 19.3) < 0.35
  ) {
    return 2; // Park / sunlit ornamental broadleaf
  }
  return 0; // Deciduous broadleaf
}

function parseTreeScale10(tags, seed) {
  const rawHeight = tags?.height;
  if (typeof rawHeight === 'string') {
    const m = rawHeight.trim().match(/^(\d+(?:\.\d+)?)/);
    if (m) {
      const h = Number.parseFloat(m[1]);
      if (Number.isFinite(h) && h >= 2.5 && h <= 28) {
        // Our standard tree mesh is ~8 m tall at scale 1.0
        return Math.max(7, Math.min(16, Math.round((h / 8.0) * 10)));
      }
    }
  }
  return Math.round(8 + hash01(seed * 3.1 + 7.7) * 6); // 0.8 .. 1.4
}

async function main() {
  const tracks = JSON.parse(await readFile(TRACKS_FILE, 'utf8'));
  const dbRail = JSON.parse(await readFile(DB_RAIL_FILE, 'utf8'));
  const osmRaw = JSON.parse(await readFile(RAW_OSM_TREES_FILE, 'utf8'));

  // 1. Spatial index of tram tracks (100 m corridor) & DB rail clearance
  const tramIndex = new SegmentSpatialIndex(100);
  const seenBlocks = new Set();
  for (const seg of tracks.segments) {
    if (seenBlocks.has(seg.blockId)) continue;
    seenBlocks.add(seg.blockId);
    tramIndex.addPolyline(seg.points, MAX_TRACK_DISTANCE_METERS, 1);
  }
  const dbIndex = new SegmentSpatialIndex(50);
  for (const line of dbRail.lines) {
    dbIndex.addPolyline(line, MIN_DB_CLEARANCE_METERS, dbRail.quantScale);
  }
  const stops = tracks.stops || [];

  // 2. Load building footprints from public/data/tiles/ into 100 m spatial grid
  const bldgCells = new Map();
  const tileFiles = (await readdir(TILES_DIR)).filter((f) => f.endsWith('.json'));
  for (const file of tileFiles) {
    const tile = JSON.parse(await readFile(path.join(TILES_DIR, file), 'utf8'));
    if (!Array.isArray(tile.buildings)) continue;
    for (const b of tile.buildings) {
      const ring = b.ring;
      if (!Array.isArray(ring) || ring.length < 6) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < ring.length; i += 2) {
        if (ring[i] < minX) minX = ring[i];
        if (ring[i] > maxX) maxX = ring[i];
        if (ring[i + 1] < minZ) minZ = ring[i + 1];
        if (ring[i + 1] > maxZ) maxZ = ring[i + 1];
      }
      const rec = { ring, minX: minX - 1.5, maxX: maxX + 1.5, minZ: minZ - 1.5, maxZ: maxZ + 1.5 };
      const cMinX = Math.floor(rec.minX / 100);
      const cMaxX = Math.floor(rec.maxX / 100);
      const cMinZ = Math.floor(rec.minZ / 100);
      const cMaxZ = Math.floor(rec.maxZ / 100);
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
          const k = `${cx}_${cz}`;
          let arr = bldgCells.get(k);
          if (!arr) {
            arr = [];
            bldgCells.set(k, arr);
          }
          arr.push(rec);
        }
      }
    }
  }

  const isInsideBuilding = (x, z) => {
    const bucket = bldgCells.get(`${Math.floor(x / 100)}_${Math.floor(z / 100)}`);
    if (!bucket) return false;
    for (let i = 0; i < bucket.length; i++) {
      const b = bucket[i];
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      if (pointInRing(x, z, b.ring)) return true;
    }
    return false;
  };

  const isNearStop = (x, z) => {
    for (let i = 0; i < stops.length; i++) {
      const st = stops[i];
      if (Math.hypot(x - st.x, z - st.z) < MIN_STOP_CLEARANCE_METERS) return true;
    }
    return false;
  };

  // Spatial deduplication grid (5 m cells) so trees never overlap each other
  const treeGrid = new Map();
  const isTooCloseToTree = (x, z, minSpacing = MIN_TREE_SPACING_METERS) => {
    const cx = Math.floor(x / 8);
    const cz = Math.floor(z / 8);
    const minSq = minSpacing * minSpacing;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const arr = treeGrid.get(`${cx + dx}_${cz + dz}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i += 2) {
          const ox = x - arr[i];
          const oz = z - arr[i + 1];
          if (ox * ox + oz * oz < minSq) return true;
        }
      }
    }
    return false;
  };

  const outTrees = [];
  let osmNodeCount = 0;
  let osmRowCount = 0;
  let legacyForestCount = 0;
  let parkFillCount = 0;

  const tryAddTree = (x, z, scale10, kind, minSpacing = MIN_TREE_SPACING_METERS) => {
    const distTram = tramIndex.minDistanceTo(x, z, MAX_TRACK_DISTANCE_METERS);
    if (distTram > MAX_TRACK_DISTANCE_METERS) return false;
    if (distTram < MIN_TRAM_CLEARANCE_METERS) return false;
    if (dbIndex.minDistanceTo(x, z, MIN_DB_CLEARANCE_METERS) < MIN_DB_CLEARANCE_METERS) return false;
    if (isNearStop(x, z)) return false;
    if (isInsideBuilding(x, z)) return false;
    if (isTooCloseToTree(x, z, minSpacing)) return false;

    const cx = Math.floor(x / 8);
    const cz = Math.floor(z / 8);
    const k = `${cx}_${cz}`;
    let arr = treeGrid.get(k);
    if (!arr) {
      arr = [];
      treeGrid.set(k, arr);
    }
    arr.push(x, z);
    outTrees.push(Math.round(x * 10), Math.round(z * 10), scale10, kind);
    return true;
  };

  // Build OSM node map
  const nodeMap = new Map();
  for (const el of osmRaw.elements) {
    if (el.type === 'node') nodeMap.set(el.id, el);
  }

  // 3a. Exact OSM individual trees (natural=tree)
  for (const el of osmRaw.elements) {
    if (el.type !== 'node' || el.tags?.natural !== 'tree') continue;
    const local = wgs84ToLocal(el.lat, el.lon);
    const kind = classifyTreeKind(el.tags, el.id);
    const scale10 = parseTreeScale10(el.tags, el.id);
    if (tryAddTree(local.x, local.z, scale10, kind, 3.6)) {
      osmNodeCount++;
    }
  }

  // 3b. Exact OSM tree rows (natural=tree_row) sampled every ~9.5 m
  for (const el of osmRaw.elements) {
    if (el.type !== 'way' || el.tags?.natural !== 'tree_row' || !Array.isArray(el.nodes)) continue;
    const pts = [];
    for (const nid of el.nodes) {
      const n = nodeMap.get(nid);
      if (n) pts.push(wgs84ToLocal(n.lat, n.lon));
    }
    if (pts.length < 2) continue;
    let carry = 0;
    const spacing = 9.5;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (segLen < 0.5) continue;
      let d = carry;
      while (d <= segLen) {
        const t = d / segLen;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        const seed = el.id + i * 31 + d;
        if (tryAddTree(px, pz, parseTreeScale10(el.tags, seed), classifyTreeKind(el.tags, seed), 5.0)) {
          osmRowCount++;
        }
        d += spacing;
      }
      carry = d - segLen;
    }
  }

  // 3c. Existing Gera.blend forest/park tree points (filtered strictly to <= 100 m of tram tracks)
  try {
    const existingTrees = JSON.parse(await readFile(TREES_OUT_FILE, 'utf8'));
    if (Array.isArray(existingTrees.t) && !String(existingTrees.source || '').includes('100m')) {
      const q = existingTrees.quantScale || 0.1;
      const count = Math.floor(existingTrees.t.length / 4);
      for (let i = 0; i < count; i++) {
        const x = existingTrees.t[i * 4] * q;
        const z = existingTrees.t[i * 4 + 1] * q;
        const scale10 = existingTrees.t[i * 4 + 2];
        const kind = existingTrees.t[i * 4 + 3];
        if (tryAddTree(x, z, scale10, kind, 6.5)) {
          legacyForestCount++;
        }
      }
    }
  } catch {
    // Optional if file missing
  }

  // 3d. Fill OSM park & woodland polygons (from existing tile areas) within 100 m of tracks
  //     where individual OSM trees aren't mapped yet (gives natural canopy in parks/woods along tracks)
  for (const file of tileFiles) {
    const tile = JSON.parse(await readFile(path.join(TILES_DIR, file), 'utf8'));
    if (!Array.isArray(tile.areas)) continue;
    for (const area of tile.areas) {
      if (area.c !== 'park' || !Array.isArray(area.ring) || area.ring.length < 6) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < area.ring.length; i += 2) {
        if (area.ring[i] < minX) minX = area.ring[i];
        if (area.ring[i] > maxX) maxX = area.ring[i];
        if (area.ring[i + 1] < minZ) minZ = area.ring[i + 1];
        if (area.ring[i + 1] > maxZ) maxZ = area.ring[i + 1];
      }
      // Quick coarse reject if park bbox is far from tracks
      const midX = (minX + maxX) * 0.5;
      const midZ = (minZ + maxZ) * 0.5;
      const radius = Math.hypot(maxX - minX, maxZ - minZ) * 0.5;
      if (tramIndex.minDistanceTo(midX, midZ, MAX_TRACK_DISTANCE_METERS + radius) > MAX_TRACK_DISTANCE_METERS + radius) {
        continue;
      }

      const step = 18;
      const startX = Math.floor(minX / step) * step;
      const startZ = Math.floor(minZ / step) * step;
      for (let gx = startX; gx <= maxX; gx += step) {
        for (let gz = startZ; gz <= maxZ; gz += step) {
          const seed = gx * 13.7 + gz * 29.3;
          const px = gx + (hash01(seed) - 0.5) * 11;
          const pz = gz + (hash01(seed + 5.1) - 0.5) * 11;
          if (!pointInRing(px, pz, area.ring)) continue;
          const scale10 = Math.round(9 + hash01(seed + 11.2) * 5);
          const kind = hash01(seed + 23.4) < 0.2 ? 1 : hash01(seed + 41.1) < 0.5 ? 2 : 0;
          if (tryAddTree(px, pz, scale10, kind, 11.5)) {
            parkFillCount++;
          }
        }
      }
    }
  }

  // 4. Extract OSM hedges (barrier=hedge) & scrub bushes (natural=scrub) strictly within 100 m of tracks
  const hedges = [];
  const bushes = [];
  for (const el of osmRaw.elements) {
    if (el.type !== 'way' || !Array.isArray(el.nodes) || el.nodes.length < 2) continue;
    const isHedge = el.tags?.barrier === 'hedge';
    const isScrub = el.tags?.natural === 'scrub';
    if (!isHedge && !isScrub) continue;

    const pts = [];
    for (const nid of el.nodes) {
      const n = nodeMap.get(nid);
      if (n) pts.push(wgs84ToLocal(n.lat, n.lon));
    }
    if (pts.length < 2) continue;

    if (isHedge) {
      // Keep only segments within 100 m of tram tracks & outside track clearance
      const filtered = [];
      for (const p of pts) {
        const d = tramIndex.minDistanceTo(p.x, p.z, MAX_TRACK_DISTANCE_METERS);
        if (d <= MAX_TRACK_DISTANCE_METERS && d >= 4.0) {
          filtered.push(Math.round(p.x * 10), Math.round(p.z * 10));
        }
      }
      if (filtered.length >= 4) {
        hedges.push(filtered);
      }
    } else if (isScrub) {
      // Sample bush clusters along scrub perimeter/interior within 100 m of tracks
      for (let i = 0; i < pts.length; i += 2) {
        const p = pts[i];
        const d = tramIndex.minDistanceTo(p.x, p.z, MAX_TRACK_DISTANCE_METERS);
        if (d <= MAX_TRACK_DISTANCE_METERS && d >= 5.0 && !isInsideBuilding(p.x, p.z)) {
          const scale10 = Math.round(8 + hash01(el.id + i * 7.3) * 7);
          bushes.push(Math.round(p.x * 10), Math.round(p.z * 10), scale10);
        }
      }
    }
  }

  const totalTrees = outTrees.length / 4;
  const treesPayload = {
    schemaVersion: 1,
    source: 'OpenStreetMap (natural=tree, tree_row) + Gera corridor parks/forests (filtered <= 100m from tram tracks)',
    quantScale: 0.1,
    count: totalTrees,
    t: outTrees,
  };

  const hedgesPayload = {
    schemaVersion: 1,
    source: 'OpenStreetMap (barrier=hedge, natural=scrub, filtered <= 100m from tram tracks)',
    quantScale: 0.1,
    hedgeCount: hedges.length,
    bushCount: bushes.length / 3,
    hedges,
    bushes,
  };

  await mkdir(path.dirname(TREES_OUT_FILE), { recursive: true });
  await writeFile(TREES_OUT_FILE, JSON.stringify(treesPayload), 'utf8');
  await writeFile(HEDGES_OUT_FILE, JSON.stringify(hedgesPayload), 'utf8');

  console.log('--- Gera 100m Track-Corridor Trees & Hedges Build Summary ---');
  console.log(`Total corridor trees (<=100m): ${totalTrees}`);
  console.log(`  - Exact OSM natural=tree:    ${osmNodeCount}`);
  console.log(`  - Exact OSM tree_row:        ${osmRowCount}`);
  console.log(`  - Legacy forest (<=100m):    ${legacyForestCount}`);
  console.log(`  - OSM park canopy (<=100m):  ${parkFillCount}`);
  console.log(`Corridor hedges (<=100m):      ${hedges.length}`);
  console.log(`Corridor scrub bushes:         ${bushes.length / 3}`);
  console.log(`Trees file size:               ${(Buffer.byteLength(JSON.stringify(treesPayload), 'utf8') / 1024).toFixed(1)} kB`);
  console.log(`Hedges file size:              ${(Buffer.byteLength(JSON.stringify(hedgesPayload), 'utf8') / 1024).toFixed(1)} kB`);
}

main().catch((err) => {
  console.error('Failed to build Gera corridor trees:', err);
  process.exit(1);
});
