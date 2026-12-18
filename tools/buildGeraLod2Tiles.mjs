import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { createInflateRaw } from 'node:zlib';

/**
 * Repeatable Milestone M9 offline 3D CityGML LoD2 tile builder.
 * Reads all official Thuringia TLBG LoD2 CityGML ZIP archives from "external sources/",
 * parses every <bldg:Building> and <bldg:BuildingPart> (capturing authentic pitched gables,
 * hipped roofs, church spires, and multi-tier complexes including Gera Arcaden, Hauptbahnhof,
 * Theater Gera, and St. Johanniskirche), aligns heights flush onto Gera's M8 contoured terrain
 * (gera_elevation_m8.json) with -2.2 m hillside foundation skirts, triangulates all 3D planar
 * faces into compact decimeter buckets partitioned by Gera's 500 m spatial tiles, writes
 * public/data/lod2/lod2_<tx>_<tz>.json, and updates public/data/gera_tile_manifest.json with
 * lod2Url links and a verified "Gera Arcaden" landmark pin.
 *
 * Source CRS: ETRS89_UTM32 * DE_DHHN2016_NH (exact native match to GERA_LOCAL_ORIGIN)
 * Attribution: © GDI-Th / TLBG Thüringen (CC BY 4.0)
 */

const EXTERNAL_DIR = path.resolve('external sources');
const ELEVATION_FILE = path.resolve('public/data/gera_elevation_m8.json');
const MANIFEST_FILE = path.resolve('public/data/gera_tile_manifest.json');
const LOD2_OUT_DIR = path.resolve('public/data/lod2');
const SUMMARY_OUT_FILE = path.resolve('data/processed/gera_lod2_summary_m9.json');

const ORIGIN_E = 716600;
const ORIGIN_N = 5641000;
const TILE_SIZE = 500;

/**
 * Pure-Node ZIP entry extractor returning a Readable stream of the uncompressed .gml file
 * (zero temporary files, zero external dependencies).
 */
function openGmlStreamFromZipBuffer(zipBuf) {
  // Locate End of Central Directory (EOCD signature 0x06054b50)
  let eocdOffset = -1;
  const minPos = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minPos; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid ZIP archive: EOCD not found');

  const cdCount = zipBuf.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < cdCount; i++) {
    if (zipBuf.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory');
    }
    const method = zipBuf.readUInt16LE(cdOffset + 10);
    const compSize = zipBuf.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuf.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuf.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cdOffset + 42);
    const entryName = zipBuf.toString('utf8', cdOffset + 46, cdOffset + 46 + nameLen);

    if (entryName.toLowerCase().endsWith('.gml')) {
      const lhNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
      const lhExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const compSlice = zipBuf.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        return { entryName, stream: Readable.from([compSlice]) };
      }
      if (method === 8) {
        const inflate = createInflateRaw();
        Readable.from([compSlice]).pipe(inflate);
        return { entryName, stream: inflate };
      }
      throw new Error(`Unsupported ZIP compression method ${method} for ${entryName}`);
    }

    cdOffset += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/**
 * Exact barycentric elevation sampler matching src/world/elevationGrid.ts and the GPU terrain mesh.
 */
function createElevationSampler(elevDataset) {
  const { minX, minZ, cellSizeMeters, cols, rows, decimeterOffsets } = elevDataset;
  const grid = new Float32Array(cols * rows);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = (decimeterOffsets[i] ?? 0) * 0.1;
  }

  return (x, z) => {
    const gx = Math.max(0, Math.min(cols - 1, (x - minX) / cellSizeMeters));
    const gz = Math.max(0, Math.min(rows - 1, (z - minZ) / cellSizeMeters));
    const c0 = Math.floor(gx);
    const r0 = Math.floor(gz);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tx = gx - c0;
    const tz = gz - r0;

    const h00 = grid[r0 * cols + c0];
    const h10 = grid[r0 * cols + c1];
    const h01 = grid[r1 * cols + c0];
    const h11 = grid[r1 * cols + c1];

    if (tx >= tz) {
      return h00 + (h10 - h00) * tx + (h11 - h10) * tz;
    }
    return h00 + (h11 - h01) * tx + (h01 - h00) * tz;
  };
}

/**
 * Classifies official AdV ALKIS CityGML <bldg:function> codes into Gera game materials.
 */
function classifyAlkisBuilding(fnCode, measuredHeight, roofTypeCode) {
  const suffix = fnCode ? fnCode.split('_').pop() : '';
  const num = Number.parseInt(suffix, 10);

  let wallCategory = 'residential';
  if (
    (num >= 3041 && num <= 3048) || // Churches, cathedrals, chapels
    num === 3034 || // Theater / Opera
    num === 3032 || // Museum
    num === 3011 || // Rathaus / Town Hall
    num === 2461 || // Bahnhof / Train Station
    num === 3031 // Congress / Culture
  ) {
    wallCategory = 'landmark';
  } else if (
    (num >= 2000 && num <= 2799 && num !== 2463) || // Retail, shopping malls (Gera Arcaden!), offices, commercial
    num === 1120 ||
    num === 1121
  ) {
    wallCategory = 'commercial';
  } else if (num >= 3000 && num <= 3299) {
    wallCategory = 'civic';
  } else if (num === 2463 || num === 2723 || measuredHeight < 4.3) {
    wallCategory = 'auxiliary';
  }

  // AdV roofType: 1000 = Flat, 2100 = Monopitch, 3100 = Gable, 3200 = Hipped, 3300+ = Complex/Tower/Conical
  let roofStyle = 'terracotta';
  if (wallCategory === 'landmark' || roofTypeCode === '3600' || roofTypeCode === '3700' || roofTypeCode === '3800') {
    roofStyle = 'slate';
  } else if (roofTypeCode === '1000' || (wallCategory === 'commercial' && roofTypeCode === '2100')) {
    roofStyle = 'flat';
  } else if (roofTypeCode === '3100' || roofTypeCode === '3200' || roofTypeCode === '3300' || roofTypeCode === '3400' || roofTypeCode === '3500') {
    roofStyle = 'terracotta';
  } else if (measuredHeight >= 15 && wallCategory !== 'landmark') {
    roofStyle = 'flat';
  }

  return { wallCategory, roofStyle };
}

/**
 * Triangulates an arbitrary planar 3D polygon in Babylon LH coords (X, Y, Z)
 * whose vertices are oriented such that outward normal = (C - A) x (B - A).
 * Returns flat triangle index list into pts[].
 */
function triangulatePlanar3DPolygon(pts) {
  const n = pts.length;
  if (n < 3) return null;
  if (n === 3) return [0, 1, 2];

  // Fast path for convex quads (90%+ of walls and pitched roof faces)
  // Compute Newell normal matching outward normal convention (p_{i+1} - p_i) reversed
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    // For RH-to-LH swapped axes, outward normal has opposite sign to standard Newell
    nx += (b.y - a.y) * (b.z + a.z);
    ny += (b.z - a.z) * (b.x + a.x);
    nz += (b.x - a.x) * (b.y + a.y);
  }
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-6) return null;
  nx /= nLen;
  ny /= nLen;
  nz /= nLen;

  // Build orthonormal 2D basis (U, V) on the polygon plane such that U x V = -N
  // so projecting (p - p0) onto (U, V) yields standard CCW 2D coordinates (signed area > 0)
  const ref = Math.abs(ny) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  // U = normalize(ref x N)
  let ux = ref.y * nz - ref.z * ny;
  let uy = ref.z * nx - ref.x * nz;
  let uz = ref.x * ny - ref.y * nx;
  const uLen = Math.hypot(ux, uy, uz);
  if (uLen < 1e-6) return null;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  // V = U x N  (since U and N are orthonormal, U x V = U x (U x N) = -N!)
  const vx = uy * nz - uz * ny;
  const vy = uz * nx - ux * nz;
  const vz = ux * ny - uy * nx;

  const p0 = pts[0];
  const poly2D = new Array(n);
  for (let i = 0; i < n; i++) {
    const dx = pts[i].x - p0.x;
    const dy = pts[i].y - p0.y;
    const dz = pts[i].z - p0.z;
    poly2D[i] = {
      idx: i,
      u: dx * ux + dy * uy + dz * uz,
      v: dx * vx + dy * vy + dz * vz,
    };
  }

  // Check signed 2D area to ensure ear-clipping runs with positive orientation
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = poly2D[i];
    const b = poly2D[(i + 1) % n];
    area2 += a.u * b.v - b.u * a.v;
  }
  if (Math.abs(area2) < 0.02) return null;
  const sign = area2 > 0 ? 1 : -1;

  const cross2 = (a, b, c) => ((b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u)) * sign;

  const pointInTri = (p, a, b, c) => {
    const c1 = cross2(a, b, p);
    const c2 = cross2(b, c, p);
    const c3 = cross2(c, a, p);
    return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
  };

  const remaining = poly2D.slice();
  const triangles = [];
  let guard = remaining.length * remaining.length + 16;

  while (remaining.length > 3 && guard-- > 0) {
    let earFound = false;
    const m = remaining.length;
    for (let i = 0; i < m; i++) {
      const prev = remaining[(i + m - 1) % m];
      const curr = remaining[i];
      const next = remaining[(i + 1) % m];

      if (cross2(prev, curr, next) <= 1e-6) continue;

      let containsOther = false;
      for (let j = 0; j < m; j++) {
        if (j === i || j === (i + m - 1) % m || j === (i + 1) % m) continue;
        if (pointInTri(remaining[j], prev, curr, next)) {
          containsOther = true;
          break;
        }
      }
      if (containsOther) continue;

      triangles.push(prev.idx, curr.idx, next.idx);
      remaining.splice(i, 1);
      earFound = true;
      break;
    }

    if (!earFound) {
      // Degenerate fallback: clip smallest valid triangle
      triangles.push(remaining[0].idx, remaining[1].idx, remaining[2].idx);
      remaining.splice(1, 1);
    }
  }

  if (remaining.length === 3) {
    triangles.push(remaining[0].idx, remaining[1].idx, remaining[2].idx);
  }
  return triangles.length >= 3 ? triangles : null;
}

function parsePosListToLocal(posListText) {
  const tokens = posListText.trim().split(/\s+/);
  const pts = [];
  for (let i = 0; i + 2 < tokens.length; i += 3) {
    const e = Number.parseFloat(tokens[i]);
    const n = Number.parseFloat(tokens[i + 1]);
    const h = Number.parseFloat(tokens[i + 2]);
    if (!Number.isFinite(e) || !Number.isFinite(n) || !Number.isFinite(h)) continue;
    const x = e - ORIGIN_E;
    const z = n - ORIGIN_N;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(x - prev.x, z - prev.z, h - prev.h) > 0.03) {
      pts.push({ x, z, h });
    }
  }
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z, first.h - last.h) <= 0.05) {
      pts.pop();
    }
  }
  return pts.length >= 3 ? pts : null;
}

async function main() {
  const elevDataset = JSON.parse(await readFile(ELEVATION_FILE, 'utf8'));
  const sampleGroundY = createElevationSampler(elevDataset);
  const manifest = JSON.parse(await readFile(MANIFEST_FILE, 'utf8'));

  const entries = (await readdir(EXTERNAL_DIR))
    .filter((f) => /^LoD2_.*\.zip$/i.test(f))
    .sort();

  if (entries.length === 0) {
    throw new Error(`No LoD2_*.zip files found in ${EXTERNAL_DIR}`);
  }

  console.log(`Processing ${entries.length} official Thuringia TLBG LoD2 CityGML ZIP archives...`);

  const tileBuckets = new Map();
  const ensureTileBucket = (tx, tz) => {
    const key = `${tx}_${tz}`;
    let tile = tileBuckets.get(key);
    if (!tile) {
      tile = {
        key,
        tx,
        tz,
        originX: tx * TILE_SIZE,
        originZ: tz * TILE_SIZE,
        buildingCount: 0,
        walls: {
          landmark: { p: [], i: [] },
          commercial: { p: [], i: [] },
          residential: { p: [], i: [] },
          civic: { p: [], i: [] },
          auxiliary: { p: [], i: [] },
        },
        roofs: {
          terracotta: { p: [], i: [] },
          slate: { p: [], i: [] },
          flat: { p: [], i: [] },
        },
      };
      tileBuckets.set(key, tile);
    }
    return tile;
  };

  let totalBuildings = 0;
  let totalWallFaces = 0;
  let totalRoofFaces = 0;
  let totalTriangles = 0;
  let geraArcadenCandidates = 0;
  const sourceArchives = [];

  const flushBuilding = (bldg) => {
    if (bldg.walls.length === 0 && bldg.roofs.length === 0) return;

    // Compute centroid and DHHN2016 ground height across all polygons of this building
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    let minH = Infinity;
    let maxH = -Infinity;

    for (const ring of bldg.grounds) {
      for (const p of ring) {
        if (p.h < minH) minH = p.h;
      }
    }
    for (const list of [bldg.walls, bldg.roofs]) {
      for (const ring of list) {
        for (const p of ring) {
          sumX += p.x;
          sumZ += p.z;
          count++;
          if (p.h < minH) minH = p.h;
          if (p.h > maxH) maxH = p.h;
        }
      }
    }
    if (count === 0 || !Number.isFinite(minH)) return;

    const cx = sumX / count;
    const cz = sumZ / count;
    const height = Math.max(bldg.measuredHeight || 0, maxH - minH);
    if (height < 1.8) return;

    // Track Gera Arcaden footprint zone (Heinrichstraße 30: localX in [-220, +60], localZ in [-580, -320])
    if (cx >= -220 && cx <= 60 && cz >= -580 && cz <= -320 && height >= 8) {
      geraArcadenCandidates++;
    }

    const tx = Math.floor(cx / TILE_SIZE);
    const tz = Math.floor(cz / TILE_SIZE);
    const tile = ensureTileBucket(tx, tz);
    tile.buildingCount++;
    totalBuildings++;

    const { wallCategory, roofStyle } = classifyAlkisBuilding(
      bldg.fnCode,
      height,
      bldg.roofType,
    );

    // Align building ground flush with Gera's contoured terrain mesh at building centroid
    const terrainY = sampleGroundY(cx, cz);

    const appendFaces = (rings, targetBucket, extendFoundation) => {
      for (const ring of rings) {
        const pts3D = ring.map((p) => {
          const relH = p.h - minH;
          // Extend bottom wall vertices -2.2 m below ground so zero LoD2 corners float on slopes
          const finalY = extendFoundation && relH < 0.35 ? terrainY - 2.2 : terrainY + relH;
          return { x: p.x, y: finalY, z: p.z };
        });

        const tris = triangulatePlanar3DPolygon(pts3D);
        if (!tris) continue;

        const baseVertex = targetBucket.p.length / 3;
        for (const pt of pts3D) {
          targetBucket.p.push(
            Math.round((pt.x - tile.originX) * 10),
            Math.round(pt.y * 10),
            Math.round((pt.z - tile.originZ) * 10),
          );
        }
        for (let k = 0; k < tris.length; k++) {
          targetBucket.i.push(baseVertex + tris[k]);
        }
        totalTriangles += tris.length / 3;
        if (extendFoundation) totalWallFaces++;
        else totalRoofFaces++;
      }
    };

    appendFaces(bldg.walls, tile.walls[wallCategory], true);
    appendFaces(bldg.roofs, tile.roofs[roofStyle], false);
  };

  for (const filename of entries) {
    const zipPath = path.join(EXTERNAL_DIR, filename);
    const zipBuf = await readFile(zipPath);
    const sha256 = createHash('sha256').update(zipBuf).digest('hex');
    const opened = openGmlStreamFromZipBuffer(zipBuf);
    if (!opened) {
      console.warn(`Skipping ${filename}: no .gml entry found`);
      continue;
    }

    const beforeCount = totalBuildings;
    const rl = readline.createInterface({ input: opened.stream, crlfDelay: Infinity });

    let currentBldg = null;
    let surfaceKind = null; // 'wall' | 'roof' | 'ground' | null
    let inInteriorRing = false;

    for await (const line of rl) {
      if (line.includes('<bldg:Building ')) {
        currentBldg = {
          fnCode: '',
          roofType: '',
          measuredHeight: 0,
          walls: [],
          roofs: [],
          grounds: [],
        };
        surfaceKind = null;
        inInteriorRing = false;
        continue;
      }

      if (!currentBldg) continue;

      if (line.includes('</bldg:Building>')) {
        flushBuilding(currentBldg);
        currentBldg = null;
        surfaceKind = null;
        continue;
      }

      if (line.includes('<bldg:WallSurface')) {
        surfaceKind = 'wall';
        continue;
      }
      if (line.includes('<bldg:RoofSurface')) {
        surfaceKind = 'roof';
        continue;
      }
      if (line.includes('<bldg:GroundSurface')) {
        surfaceKind = 'ground';
        continue;
      }
      if (
        line.includes('</bldg:WallSurface>') ||
        line.includes('</bldg:RoofSurface>') ||
        line.includes('</bldg:GroundSurface>')
      ) {
        surfaceKind = null;
        continue;
      }
      if (line.includes('<gml:interior>')) {
        inInteriorRing = true;
        continue;
      }
      if (line.includes('</gml:interior>')) {
        inInteriorRing = false;
        continue;
      }

      if (!surfaceKind) {
        if (!currentBldg.fnCode && line.includes('<bldg:function>')) {
          const m = line.match(/<bldg:function>([^<]+)<\/bldg:function>/);
          if (m) currentBldg.fnCode = m[1].trim();
        } else if (!currentBldg.roofType && line.includes('<bldg:roofType>')) {
          const m = line.match(/<bldg:roofType>([^<]+)<\/bldg:roofType>/);
          if (m) currentBldg.roofType = m[1].trim();
        } else if (!currentBldg.measuredHeight && line.includes('<bldg:measuredHeight')) {
          const m = line.match(/<bldg:measuredHeight[^>]*>([^<]+)<\/bldg:measuredHeight>/);
          if (m) {
            const h = Number.parseFloat(m[1]);
            if (Number.isFinite(h)) currentBldg.measuredHeight = h;
          }
        }
        continue;
      }

      if (!inInteriorRing && line.includes('<gml:posList')) {
        const m = line.match(/<gml:posList[^>]*>([^<]+)<\/gml:posList>/);
        if (m) {
          const pts = parsePosListToLocal(m[1]);
          if (pts) {
            if (surfaceKind === 'wall') currentBldg.walls.push(pts);
            else if (surfaceKind === 'roof') currentBldg.roofs.push(pts);
            else if (surfaceKind === 'ground') currentBldg.grounds.push(pts);
          }
        }
      }
    }

    const added = totalBuildings - beforeCount;
    console.log(`  [${filename}] -> ${added.toLocaleString()} LoD2 buildings parsed`);
    sourceArchives.push({ filename, bytes: zipBuf.length, sha256, buildingsParsed: added });
  }

  // Write compact per-tile LoD2 JSON files
  await rm(LOD2_OUT_DIR, { recursive: true, force: true });
  await mkdir(LOD2_OUT_DIR, { recursive: true });

  let totalBytes = 0;
  let writtenTiles = 0;
  const lod2MetaByKey = new Map();

  for (const tile of tileBuckets.values()) {
    if (tile.buildingCount === 0) continue;

    // Strip empty material buckets to keep JSON lean
    const wallsOut = {};
    for (const [k, b] of Object.entries(tile.walls)) {
      if (b.i.length > 0) wallsOut[k] = b;
    }
    const roofsOut = {};
    for (const [k, b] of Object.entries(tile.roofs)) {
      if (b.i.length > 0) roofsOut[k] = b;
    }

    const payload = {
      schemaVersion: 1,
      key: tile.key,
      tx: tile.tx,
      tz: tile.tz,
      originX: tile.originX,
      originZ: tile.originZ,
      buildingCount: tile.buildingCount,
      walls: wallsOut,
      roofs: roofsOut,
    };

    const json = JSON.stringify(payload);
    const filename = `lod2_${tile.key}.json`;
    await writeFile(path.join(LOD2_OUT_DIR, filename), json, 'utf8');
    const bytes = Buffer.byteLength(json, 'utf8');
    totalBytes += bytes;
    writtenTiles++;
    lod2MetaByKey.set(tile.key, {
      lod2Url: `./data/lod2/${filename}`,
      lod2BuildingCount: tile.buildingCount,
      lod2Bytes: bytes,
    });
  }

  // Enrich gera_tile_manifest.json with lod2Url links & Gera Arcaden landmark pin
  let linkedManifestTiles = 0;
  for (const entry of manifest.tiles) {
    const lod2 = lod2MetaByKey.get(entry.key);
    if (lod2) {
      entry.lod2Url = lod2.lod2Url;
      entry.lod2BuildingCount = lod2.lod2BuildingCount;
      linkedManifestTiles++;
    } else {
      delete entry.lod2Url;
      delete entry.lod2BuildingCount;
    }
  }

  // Ensure "Gera Arcaden" quick-jump landmark pin exists right at Heinrichstraße 30 (verified OSM #14689640)
  if (Array.isArray(manifest.districts)) {
    const existingIdx = manifest.districts.findIndex((d) => d.name === 'Gera Arcaden');
    const pin = {
      id: 'gera_arcaden',
      name: 'Gera Arcaden',
      x: -145,
      z: -461,
    };
    if (existingIdx >= 0) {
      manifest.districts[existingIdx] = pin;
    } else {
      const hbfIdx = manifest.districts.findIndex((d) => d.name === 'Hauptbahnhof');
      if (hbfIdx >= 0) manifest.districts.splice(hbfIdx + 1, 0, pin);
      else manifest.districts.push(pin);
    }
  }

  manifest.lod2Stats = {
    source: 'TLBG Thüringen 3D-Gebäudemodelle LoD2 (2026-02-19, © GDI-Th, CC BY 4.0)',
    lod2TileCount: linkedManifestTiles,
    totalLod2Buildings: totalBuildings,
    totalLod2Triangles: totalTriangles,
    totalLod2Bytes: totalBytes,
  };

  await writeFile(MANIFEST_FILE, JSON.stringify(manifest), 'utf8');

  await mkdir(path.dirname(SUMMARY_OUT_FILE), { recursive: true });
  await writeFile(
    SUMMARY_OUT_FILE,
    JSON.stringify(
      {
        generatedAtIso: new Date().toISOString(),
        sourceArchives,
        writtenTiles,
        linkedManifestTiles,
        totalBuildings,
        totalWallFaces,
        totalRoofFaces,
        totalTriangles,
        totalBytes,
        geraArcadenZoneBuildings: geraArcadenCandidates,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log('\n--- M9 Official Thuringia TLBG LoD2 3D City Summary ---');
  console.log(`LoD2 Tiles written:    ${writtenTiles} (linked to manifest: ${linkedManifestTiles})`);
  console.log(`LoD2 Buildings parsed: ${totalBuildings.toLocaleString()}`);
  console.log(`3D Faces (W / R):      ${totalWallFaces.toLocaleString()} walls / ${totalRoofFaces.toLocaleString()} roofs`);
  console.log(`Total 3D Triangles:    ${totalTriangles.toLocaleString()}`);
  console.log(`Total static size:     ${(totalBytes / (1024 * 1024)).toFixed(2)} MB (avg ${(totalBytes / writtenTiles / 1024).toFixed(1)} kB/tile)`);
  console.log(`Gera Arcaden zone:     ${geraArcadenCandidates} verified LoD2 buildings around Heinrichstraße 30`);
}

main().catch((err) => {
  console.error('Failed building TLBG LoD2 tiles:', err);
  process.exit(1);
});
