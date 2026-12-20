/**
 * Out-of-the-box Night Building Window Generator for Google Maps 3D (<gmp-map-3d>):
 * Reads official Thuringia TLBG LoD2 3D building walls (public/data/lod2/lod2_*.json)
 * and generates ultra-compact Z-up ENU .glb chunks (1 km x 1 km) containing ONLY the
 * lit window quads (~24% natural apartment occupancy) pushed ~0.95 m outside each facade.
 *
 * Unlit windows are empty space (zero alpha-sorting artifacts, zero dark patches on Google's
 * photorealistic buildings), and every lit window glows warmly in 3 realistic color temperatures
 * aligned to the meter via exact WGS84 / EGM96 ABSOLUTE coordinates!
 *
 * Run via:
 *   node tools/buildGoogle3dNightWindows.mjs
 */

import fs from 'node:fs';
import path from 'node:path';

const WORKSPACE = process.cwd();
const LOD2_DIR = path.join(WORKSPACE, 'public', 'data', 'lod2');
const ELEV_PATH = path.join(WORKSPACE, 'public', 'data', 'gera_elevation_m8.json');
const OUT_DIR = path.join(WORKSPACE, 'public', 'assets', 'night_windows');

// Exact EPSG:25832 -> WGS84 inverse (matching src/world/coordinateConverter.ts)
const GERA_ORIGIN_E = 716600;
const GERA_ORIGIN_N = 5641000;
const GRS80_A = 6378137.0;
const GRS80_F = 1 / 298.257222101;
const GRS80_E2 = GRS80_F * (2 - GRS80_F);
const UTM_K0 = 0.9996;
const UTM_CM_RAD = (9.0 * Math.PI) / 180;
const N = GRS80_F / (2 - GRS80_F);
const N2 = N * N;
const N3 = N2 * N;
const N4 = N2 * N2;
const A_MERID = (GRS80_A / (1 + N)) * (1 + N2 / 4 + N4 / 64);

const BETA1 = N / 2 - (2 * N2) / 3 + (37 * N3) / 96 - N4 / 360;
const BETA2 = N2 / 48 + N3 / 15 - (437 * N4) / 1440;
const BETA3 = (17 * N3) / 480 - (37 * N4) / 840;
const BETA4 = (4397 * N4) / 161280;
const DELTA1 = 2 * N - (2 * N2) / 3 - 2 * N3 + (116 * N4) / 45;
const DELTA2 = (7 * N2) / 3 - (8 * N3) / 5 - (227 * N4) / 45;
const DELTA3 = (56 * N3) / 15 - (136 * N4) / 35;
const DELTA4 = (4279 * N4) / 630;

function localToWgs84(x, z) {
  const xi = (GERA_ORIGIN_N + z) / (UTM_K0 * A_MERID);
  const eta = (GERA_ORIGIN_E + x - 500000) / (UTM_K0 * A_MERID);

  const xiP =
    xi -
    (BETA1 * Math.sin(2 * xi) * Math.cosh(2 * eta) +
      BETA2 * Math.sin(4 * xi) * Math.cosh(4 * eta) +
      BETA3 * Math.sin(6 * xi) * Math.cosh(6 * eta) +
      BETA4 * Math.sin(8 * xi) * Math.cosh(8 * eta));
  const etaP =
    eta -
    (BETA1 * Math.cos(2 * xi) * Math.sinh(2 * eta) +
      BETA2 * Math.cos(4 * xi) * Math.sinh(4 * eta) +
      BETA3 * Math.cos(6 * xi) * Math.sinh(6 * eta) +
      BETA4 * Math.cos(8 * xi) * Math.sinh(8 * eta));

  const chi = Math.asin(Math.sin(xiP) / Math.cosh(etaP));
  const latRad =
    chi +
    DELTA1 * Math.sin(2 * chi) +
    DELTA2 * Math.sin(4 * chi) +
    DELTA3 * Math.sin(6 * chi) +
    DELTA4 * Math.sin(8 * chi);
  const lonRad = UTM_CM_RAD + Math.atan2(Math.sinh(etaP), Math.cos(xiP));

  return {
    latDeg: (latRad * 180) / Math.PI,
    lonDeg: (lonRad * 180) / Math.PI,
  };
}

function hash01(a, b, c, d) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647) + Math.imul(d | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function pointInTri2D(px, py, ax, ay, bx, by, cx, cy) {
  const v0x = cx - ax;
  const v0y = cy - ay;
  const v1x = bx - ax;
  const v1y = by - ay;
  const v2x = px - ax;
  const v2y = py - ay;

  const dot00 = v0x * v0x + v0y * v0y;
  const dot01 = v0x * v1x + v0y * v1y;
  const dot02 = v0x * v2x + v0y * v2y;
  const dot11 = v1x * v1x + v1y * v1y;
  const dot12 = v1x * v2x + v1y * v2y;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-8) return false;
  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -0.02 && v >= -0.02 && u + v <= 1.02;
}

function pointInAnyTri(px, py, tris2d) {
  for (let i = 0; i < tris2d.length; i++) {
    const t = tris2d[i];
    if (pointInTri2D(px, py, t[0], t[1], t[2], t[3], t[4], t[5])) return true;
  }
  return false;
}

/**
 * Packs 3 emissive material buckets (warm tungsten, soft warm white, cool TV blue)
 * into a single minimal spec-compliant GLB 2.0 binary file.
 */
function buildGlbFromBuckets(buckets) {
  const materialDefs = [
    {
      name: 'win_warm_tungsten',
      pbrMetallicRoughness: {
        baseColorFactor: [1.0, 0.84, 0.45, 1.0],
        metallicFactor: 0.0,
        roughnessFactor: 0.9,
      },
      emissiveFactor: [1.0, 0.74, 0.32],
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 3.4 } },
      doubleSided: true,
    },
    {
      name: 'win_soft_ivory',
      pbrMetallicRoughness: {
        baseColorFactor: [1.0, 0.93, 0.76, 1.0],
        metallicFactor: 0.0,
        roughnessFactor: 0.9,
      },
      emissiveFactor: [1.0, 0.89, 0.68],
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 3.0 } },
      doubleSided: true,
    },
    {
      name: 'win_cool_tv',
      pbrMetallicRoughness: {
        baseColorFactor: [0.74, 0.88, 1.0, 1.0],
        metallicFactor: 0.0,
        roughnessFactor: 0.9,
      },
      emissiveFactor: [0.60, 0.82, 1.0],
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 2.5 } },
      doubleSided: true,
    },
  ];

  const bufferViews = [];
  const accessors = [];
  const primitives = [];
  const binaryChunks = [];
  let byteOffset = 0;

  const pushBuffer = (typedArray, target) => {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const padLen = (4 - (raw.length % 4)) % 4;
    const padded = padLen > 0 ? Buffer.concat([raw, Buffer.alloc(padLen)]) : raw;
    const bvIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.length,
      ...(target ? { target } : {}),
    });
    binaryChunks.push(padded);
    byteOffset += padded.length;
    return bvIndex;
  };

  for (let matIdx = 0; matIdx < buckets.length; matIdx++) {
    const b = buckets[matIdx];
    if (b.positions.length === 0) continue;

    const posArr = new Float32Array(b.positions);
    const normArr = new Float32Array(b.normals);
    const vertCount = posArr.length / 3;
    const useUint32 = vertCount > 65535;
    const idxArr = useUint32 ? new Uint32Array(b.indices) : new Uint16Array(b.indices);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < posArr.length; i += 3) {
      const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const posBv = pushBuffer(posArr, 34962);
    const posAcc = accessors.length;
    accessors.push({
      bufferView: posBv,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const normBv = pushBuffer(normArr, 34962);
    const normAcc = accessors.length;
    accessors.push({
      bufferView: normBv,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
    });

    const idxBv = pushBuffer(idxArr, 34963);
    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxBv,
      componentType: useUint32 ? 5125 : 5123,
      count: idxArr.length,
      type: 'SCALAR',
    });

    primitives.push({
      attributes: { POSITION: posAcc, NORMAL: normAcc },
      indices: idxAcc,
      material: matIdx,
      mode: 4,
    });
  }

  if (primitives.length === 0) return null;

  const gltf = {
    asset: { version: '2.0', generator: 'GeraTramSimulator NightWindows GLB Builder' },
    extensionsUsed: ['KHR_materials_emissive_strength'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'gera_night_windows' }],
    meshes: [{ name: 'gera_night_windows_mesh', primitives }],
    materials: materialDefs,
    bufferViews,
    accessors,
    buffers: [{ byteLength: byteOffset }],
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const binChunk = Buffer.concat(binaryChunks);

  const totalLen = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonChunk.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binChunk.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHdr, jsonChunk, binHdr, binChunk]);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const elev = JSON.parse(fs.readFileSync(ELEV_PATH, 'utf8'));
  const refNhn = elev.referenceElevationMetersNhn;

  // Group all available 500 m LoD2 tiles into 1 km x 1 km chunks (2x2 tiles)
  const files = fs.readdirSync(LOD2_DIR).filter((f) => f.startsWith('lod2_') && f.endsWith('.json'));
  const chunks = new Map();

  for (const file of files) {
    const m = file.match(/^lod2_(-?\d+)_(-?\d+)\.json$/);
    if (!m) continue;
    const tx = Number(m[1]);
    const tz = Number(m[2]);
    // Focus on Gera's urban & tram-network envelope (excludes distant rural fields)
    if (tx < -5 || tx > 5 || tz < -11 || tz > 7) continue;

    const cx = Math.floor(tx / 2);
    const cz = Math.floor(tz / 2);
    const cKey = `${cx}_${cz}`;
    let list = chunks.get(cKey);
    if (!list) {
      list = [];
      chunks.set(cKey, list);
    }
    list.push({ file, tx, tz });
  }

  const manifestChunks = [];
  let totalWindows = 0;
  let totalBytes = 0;

  for (const [cKey, tileEntries] of chunks.entries()) {
    const [cxStr, czStr] = cKey.split('_');
    const cx = Number(cxStr);
    const cz = Number(czStr);
    // Exact center of the 1 km x 1 km chunk in local Gera meters
    const centerX = (cx * 2 + 1) * 500;
    const centerZ = (cz * 2 + 1) * 500;
    const anchorWgs = localToWgs84(centerX, centerZ);
    const latRad = (anchorWgs.latDeg * Math.PI) / 180;
    const sinLat = Math.sin(latRad);
    const cosLat = Math.cos(latRad);
    const primeN = GRS80_A / Math.sqrt(1 - GRS80_E2 * sinLat * sinLat);
    const meridM = (GRS80_A * (1 - GRS80_E2)) / Math.pow(1 - GRS80_E2 * sinLat * sinLat, 1.5);
    const metersPerDegLat = (Math.PI / 180) * meridM;
    const metersPerDegLon = (Math.PI / 180) * primeN * cosLat;

    const localToEnu = (wx, wy, wz) => {
      const p = localToWgs84(wx, wz);
      return [
        (p.lonDeg - anchorWgs.lonDeg) * metersPerDegLon, // +X = East
        (p.latDeg - anchorWgs.latDeg) * metersPerDegLat, // +Y = North
        wy, // +Z = Up relative to refNhn
      ];
    };

    const buckets = [
      { positions: [], normals: [], indices: [] },
      { positions: [], normals: [], indices: [] },
      { positions: [], normals: [], indices: [] },
    ];
    let chunkWinCount = 0;

    // 1. Collect vertical wall triangles grouped by coplanar facade plane
    for (const entry of tileEntries) {
      const lod2 = JSON.parse(fs.readFileSync(path.join(LOD2_DIR, entry.file), 'utf8'));
      const originX = lod2.originX;
      const originZ = lod2.originZ;

      for (const [category, bucket] of Object.entries(lod2.walls)) {
        if (!bucket || !bucket.p || !bucket.i) continue;
        if (category === 'auxiliary') continue; // Skip garages/sheds

        const isCommercial = category === 'commercial' || category === 'landmark';
        const p = bucket.p;
        const idx = bucket.i;
        const triCount = Math.floor(idx.length / 3);

        // Group triangles belonging to the same vertical wall face
        const wallGroups = new Map();

        for (let t = 0; t < triCount; t++) {
          const i0 = idx[t * 3] * 3;
          const i1 = idx[t * 3 + 1] * 3;
          const i2 = idx[t * 3 + 2] * 3;

          const ax = originX + p[i0] * 0.1;
          const ay = p[i0 + 1] * 0.1;
          const az = originZ + p[i0 + 2] * 0.1;
          const bx = originX + p[i1] * 0.1;
          const by = p[i1 + 1] * 0.1;
          const bz = originZ + p[i1 + 2] * 0.1;
          const cxp = originX + p[i2] * 0.1;
          const cyp = p[i2 + 1] * 0.1;
          const czp = originZ + p[i2 + 2] * 0.1;

          // Outward normal in Babylon LH: (C - A) x (B - A)
          const acx = cxp - ax, acy = cyp - ay, acz = czp - az;
          const abx = bx - ax, aby = by - ay, abz = bz - az;
          let nx = acy * abz - acz * aby;
          let ny = acz * abx - acx * abz;
          let nz = acx * aby - acy * abx;
          const nLen = Math.hypot(nx, ny, nz);
          if (nLen < 0.25) continue;
          nx /= nLen; ny /= nLen; nz /= nLen;
          if (Math.abs(ny) > 0.22) continue; // Vertical facades only

          const hLen = Math.hypot(nx, nz);
          if (hLen < 0.5) continue;
          nx /= hLen; nz /= hLen;

          const planeD = nx * ax + nz * az;
          // Tangent along facade: tx = nz, tz = -nx
          const txv = nz;
          const tzv = -nx;
          const ua = txv * ax + tzv * az;
          const ub = txv * bx + tzv * bz;
          const uc = txv * cxp + tzv * czp;
          const uMid = (ua + ub + uc) / 3;
          const gKey = `${Math.round(nx * 16)}_${Math.round(nz * 16)}_${Math.round(planeD * 1.5)}_${Math.floor(uMid / 18)}`;

          let grp = wallGroups.get(gKey);
          if (!grp) {
            grp = {
              nx,
              nz,
              tx: txv,
              tz: tzv,
              planeD,
              tris2d: [],
              uMin: Infinity,
              uMax: -Infinity,
              vMin: Infinity,
              vMax: -Infinity,
            };
            wallGroups.set(gKey, grp);
          }
          grp.tris2d.push([ua, ay, ub, by, uc, cyp]);
          grp.uMin = Math.min(grp.uMin, ua, ub, uc);
          grp.uMax = Math.max(grp.uMax, ua, ub, uc);
          grp.vMin = Math.min(grp.vMin, ay, by, cyp);
          grp.vMax = Math.max(grp.vMax, ay, by, cyp);
        }

        // 2. Place realistic lit windows strictly inside each vertical wall's LoD2 triangles
        const WALL_PUSH_OUT = 1.05; // Clears Google's slightly rounded photogrammetry facades cleanly!
        const BAY_W = 2.75;
        const FLOOR_H = 3.15;
        const WIN_HALF_W = 0.62;
        const WIN_HALF_H = 0.68;

        for (const grp of wallGroups.values()) {
          const width = grp.uMax - grp.uMin;
          const height = grp.vMax - grp.vMin;
          if (width < 3.4 || height < 4.4) continue;

          const bldgSeed = Math.round(grp.planeD * 3) + Math.round(grp.uMin * 0.4) * 31;
          // Give each building slightly different occupancy (some quiet, some lively)
          const bldgOccupancy = isCommercial
            ? 0.24 + hash01(bldgSeed, 11, cx, cz) * 0.22
            : 0.14 + hash01(bldgSeed, 17, cx, cz) * 0.22;

          const startV = grp.vMin + 1.85;
          const endV = grp.vMax - 1.15;
          const startU = grp.uMin + 1.1;
          const endU = grp.uMax - 1.1;
          if (endV <= startV || endU <= startU) continue;

          let floorIdx = 0;
          for (let v = startV; v <= endV; v += FLOOR_H, floorIdx++) {
            let bayIdx = 0;
            for (let u = startU; u <= endU; u += BAY_W, bayIdx++) {
              // Cluster apartment rooms in 2-bay pairs for natural lived-in patterns
              const roomIdx = Math.floor(bayIdx / 2);
              const roomRand = hash01(bldgSeed, floorIdx * 131 + roomIdx * 17, cx, cz);
              const floorBoost = floorIdx === 0 && isCommercial ? 1.45 : 1.0;
              if (roomRand > bldgOccupancy * floorBoost) continue;

              // Within a lit room, ~72% of its windows are uncovered/lit
              const paneRand = hash01(bldgSeed + 7, floorIdx * 97 + bayIdx * 29, cx, cz);
              if (paneRand > 0.72) continue;

              // Ensure ALL 4 corners of the window lie strictly inside the real LoD2 wall geometry
              const u0 = u - WIN_HALF_W;
              const u1 = u + WIN_HALF_W;
              const v0 = v - WIN_HALF_H;
              const v1 = v + WIN_HALF_H;
              if (
                !pointInAnyTri(u0, v0, grp.tris2d) ||
                !pointInAnyTri(u1, v0, grp.tris2d) ||
                !pointInAnyTri(u1, v1, grp.tris2d) ||
                !pointInAnyTri(u0, v1, grp.tris2d)
              ) {
                continue;
              }

              // Choose warm tungsten (60%), soft ivory (28%), or cool TV blue (12%) per room
              const colorRand = hash01(bldgSeed + 41, floorIdx * 53 + roomIdx * 19, cx, cz);
              const matIdx = colorRand < 0.6 ? 0 : colorRand < 0.88 ? 1 : 2;
              const out = buckets[matIdx];

              const dOut = grp.planeD + WALL_PUSH_OUT;
              const p0x = grp.nx * dOut + grp.tx * u0;
              const p0z = grp.nz * dOut + grp.tz * u0;
              const p1x = grp.nx * dOut + grp.tx * u1;
              const p1z = grp.nz * dOut + grp.tz * u1;

              const c0 = localToEnu(p0x, v0, p0z);
              const c1 = localToEnu(p1x, v0, p1z);
              const c2 = localToEnu(p1x, v1, p1z);
              const c3 = localToEnu(p0x, v1, p0z);

              // Outward ENU normal (approx from local normal; exact enough for emissive unlit/doubleSided quads)
              const e0 = localToEnu(grp.nx * dOut, 0, grp.nz * dOut);
              const e1 = localToEnu(grp.nx * (dOut + 1), 0, grp.nz * (dOut + 1));
              let enx = e1[0] - e0[0];
              let eny = e1[1] - e0[1];
              const elen = Math.hypot(enx, eny) || 1;
              enx /= elen;
              eny /= elen;

              const baseVert = out.positions.length / 3;
              out.positions.push(
                c0[0], c0[1], c0[2],
                c1[0], c1[1], c1[2],
                c2[0], c2[1], c2[2],
                c3[0], c3[1], c3[2],
              );
              out.normals.push(
                enx, eny, 0,
                enx, eny, 0,
                enx, eny, 0,
                enx, eny, 0,
              );
              out.indices.push(
                baseVert, baseVert + 1, baseVert + 2,
                baseVert, baseVert + 2, baseVert + 3,
              );
              chunkWinCount++;
            }
          }
        }
      }
    }

    if (chunkWinCount < 8) continue;
    const glb = buildGlbFromBuckets(buckets);
    if (!glb) continue;

    const filename = `gera_night_win_${cKey}.glb`;
    fs.writeFileSync(path.join(OUT_DIR, filename), glb);
    totalWindows += chunkWinCount;
    totalBytes += glb.length;

    manifestChunks.push({
      key: cKey,
      url: `./assets/night_windows/${filename}`,
      centerX,
      centerZ,
      latDeg: Number(anchorWgs.latDeg.toFixed(7)),
      lonDeg: Number(anchorWgs.lonDeg.toFixed(7)),
      altitudeMeters: Number(refNhn.toFixed(2)),
      windowCount: chunkWinCount,
      bytes: glb.length,
    });
  }

  manifestChunks.sort((a, b) => a.key.localeCompare(b.key));
  fs.writeFileSync(
    path.join(OUT_DIR, 'manifest.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        referenceElevationMetersNhn: refNhn,
        chunkSizeMeters: 1000,
        totalChunks: manifestChunks.length,
        totalLitWindows: totalWindows,
        totalBytes,
        chunks: manifestChunks,
      },
      null,
      2,
    ),
  );

  console.log(
    `[OK] Generated ${manifestChunks.length} Google 3D night-window GLB chunks ` +
      `(${totalWindows.toLocaleString('en-US')} lit windows across Gera, ${(totalBytes / 1024 / 1024).toFixed(2)} MB total)`,
  );
}

main();
