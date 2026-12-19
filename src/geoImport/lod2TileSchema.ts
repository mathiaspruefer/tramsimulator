import type { BuildingCategory, BuildingRoofStyle } from './cityDataSchema';
import type { GeraFacadeStyle } from '../rendering/facadeTextureAtlas';

export interface Lod2FaceBucket {
  /** Quantized decimeter positions [dx0, dy0, dz0, ...] relative to (originX, 0, originZ) */
  readonly p: readonly number[];
  /** Triangle indices into p (vertex index = idx * 3) */
  readonly i: readonly number[];
}

export interface Lod2TileData {
  readonly schemaVersion: 1;
  readonly key: string;
  readonly tx: number;
  readonly tz: number;
  readonly originX: number;
  readonly originZ: number;
  readonly buildingCount: number;
  readonly walls: Partial<Record<BuildingCategory, Lod2FaceBucket>>;
  readonly roofs: Partial<Record<BuildingRoofStyle, Lod2FaceBucket>>;
}

export interface ExpandedLod2MeshBuffers {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * Expands a compact decimeter-quantized TLBG LoD2 triangle bucket into flat-faceted
 * Babylon.js VertexData buffers with exact outward normals ((C - A) x (B - A) in LH space),
 * realistic human-scale architectural UVs (3.2 m/story, 3.4 m/bay), and baked static
 * directional sun/shade + vertical ambient occlusion vertex colors (zero shadow flicker!).
 */
export function expandLod2BucketToBuffers(
  bucket: Lod2FaceBucket,
  originX: number,
  originZ: number,
  isWall: boolean,
): ExpandedLod2MeshBuffers | null {
  const triCount = Math.floor(bucket.i.length / 3);
  if (triCount <= 0) {
    return null;
  }

  const outVertCount = triCount * 3;
  const positions = new Float32Array(outVertCount * 3);
  const normals = new Float32Array(outVertCount * 3);
  const uvs = new Float32Array(outVertCount * 2);
  const colors = new Float32Array(outVertCount * 4);
  const indices = new Uint32Array(outVertCount);

  const p = bucket.p;
  const idx = bucket.i;
  let vOut = 0;

  // Fixed sun vector matching LightingController (-0.55, -0.78, -0.30) -> light FROM (+0.55, +0.78, +0.30)
  const sunFromX = 0.549;
  const sunFromY = 0.779;
  const sunFromZ = 0.3;

  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3]! * 3;
    const i1 = idx[t * 3 + 1]! * 3;
    const i2 = idx[t * 3 + 2]! * 3;

    const ax = originX + p[i0]! * 0.1;
    const ay = p[i0 + 1]! * 0.1;
    const az = originZ + p[i0 + 2]! * 0.1;

    const bx = originX + p[i1]! * 0.1;
    const by = p[i1 + 1]! * 0.1;
    const bz = originZ + p[i1 + 2]! * 0.1;

    const cx = originX + p[i2]! * 0.1;
    const cy = p[i2 + 1]! * 0.1;
    const cz = originZ + p[i2 + 2]! * 0.1;

    // Outward normal in Babylon LH space: (C - A) x (B - A)
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;

    let nx = acy * abz - acz * aby;
    let ny = acz * abx - acx * abz;
    let nz = acx * aby - acy * abx;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen < 1e-6) {
      nx = 0;
      ny = 1;
      nz = 0;
    } else {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    }

    const base = vOut * 3;
    positions[base] = ax;
    positions[base + 1] = ay;
    positions[base + 2] = az;
    positions[base + 3] = bx;
    positions[base + 4] = by;
    positions[base + 5] = bz;
    positions[base + 6] = cx;
    positions[base + 7] = cy;
    positions[base + 8] = cz;

    normals[base] = nx;
    normals[base + 1] = ny;
    normals[base + 2] = nz;
    normals[base + 3] = nx;
    normals[base + 4] = ny;
    normals[base + 5] = nz;
    normals[base + 6] = nx;
    normals[base + 7] = ny;
    normals[base + 8] = nz;

    const uvBase = vOut * 2;
    if (isWall) {
      // 4 bays x 3.4 m = 13.6 m per U tile; 4 floors x 3.2 m = 12.8 m per V tile
      const hLen = Math.hypot(nx, nz);
      const tx = hLen > 1e-4 ? nz / hLen : 1;
      const tz = hLen > 1e-4 ? -nx / hLen : 0;
      uvs[uvBase] = (ax * tx + az * tz) / 13.6;
      uvs[uvBase + 1] = ay / 12.8;
      uvs[uvBase + 2] = (bx * tx + bz * tz) / 13.6;
      uvs[uvBase + 3] = by / 12.8;
      uvs[uvBase + 4] = (cx * tx + cz * tz) / 13.6;
      uvs[uvBase + 5] = cy / 12.8;
    } else {
      uvs[uvBase] = ax * 0.055;
      uvs[uvBase + 1] = az * 0.055;
      uvs[uvBase + 2] = bx * 0.055;
      uvs[uvBase + 3] = bz * 0.055;
      uvs[uvBase + 4] = cx * 0.055;
      uvs[uvBase + 5] = cz * 0.055;
    }

    // Baked static architectural shading: directional warmth + vertical ground contact AO
    const sunDot = Math.max(-1, Math.min(1, nx * sunFromX + ny * sunFromY + nz * sunFromZ));
    const faceShade = isWall ? 0.86 + sunDot * 0.14 : 0.9 + sunDot * 0.1;
    const minTriY = Math.min(ay, by, cy);
    const maxTriY = Math.max(ay, by, cy);
    const triH = Math.max(1.5, maxTriY - minTriY);

    const vertYs = [ay, by, cy];
    const cBase = vOut * 4;
    for (let k = 0; k < 3; k++) {
      // Subtle lower-wall ambient occlusion grounding buildings onto the streets with zero flicker
      const hFrac = isWall ? Math.min(1, (vertYs[k]! - minTriY) / triH) : 1;
      const ao = isWall ? 0.82 + 0.18 * hFrac : 1.0;
      const shade = faceShade * ao;
      colors[cBase + k * 4] = shade;
      colors[cBase + k * 4 + 1] = shade;
      colors[cBase + k * 4 + 2] = Math.min(1, shade * (sunDot < 0 ? 1.03 : 0.99));
      colors[cBase + k * 4 + 3] = 1.0;
    }

    indices[vOut] = vOut;
    indices[vOut + 1] = vOut + 1;
    indices[vOut + 2] = vOut + 2;
    vOut += 3;
  }

  return { positions, normals, uvs, colors, indices };
}

function blockHash01(bx: number, bz: number): number {
  const s = Math.sin(bx * 127.1 + bz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Deterministically assigns an authentic Gera architectural facade style based on
 * OSM/TLBG building category, district geography (Lusan / Bieblach-Ost Plattenbau,
 * Zentrum Gründerzeit, Zwötzen/Untermhaus Klinker brick), and a 22 m block hash.
 */
export function selectGeraFacadeStyle(
  category: BuildingCategory,
  worldX: number,
  worldZ: number,
): GeraFacadeStyle {
  if (category === 'landmark') return 'landmark_heritage';
  if (category === 'auxiliary') return 'auxiliary';

  const bx = Math.floor(worldX / 22);
  const bz = Math.floor(worldZ / 22);
  const h = blockHash01(bx, bz);

  if (category === 'commercial') {
    return h < 0.78 ? 'commercial_modern' : 'gruenderzeit_ochre';
  }

  const isPlattenbauDistrict =
    worldZ < -1250 || // Lusan / Zeulsdorf
    (worldZ > 950 && worldX > 120); // Bieblach-Ost

  if (category === 'civic') {
    if (isPlattenbauDistrict) return 'plattenbau_wbs70';
    return h < 0.48 ? 'brick_industrial' : 'commercial_modern';
  }

  // Residential: district-aware authentic Gera architectural mix
  if (isPlattenbauDistrict) {
    if (h < 0.68) return 'plattenbau_wbs70';
    return h < 0.84 ? 'gruenderzeit_ochre' : 'gruenderzeit_terracotta';
  }

  // Zwötzen / rail corridors (higher historic Klinker brick ratio)
  if (worldZ < -900 && worldX > -250) {
    if (h < 0.34) return 'brick_industrial';
    if (h < 0.68) return 'gruenderzeit_terracotta';
    return 'gruenderzeit_ochre';
  }

  // Central Gera / Heinrichstraße / Sorge / Untermhaus (rich Gründerzeit + renovated Plattenbau + brick mix)
  if (h < 0.36) return 'gruenderzeit_ochre';
  if (h < 0.64) return 'gruenderzeit_terracotta';
  if (h < 0.84) return 'plattenbau_wbs70';
  return 'brick_industrial';
}

/**
 * Expands all wall buckets in a TLBG LoD2 tile into per-style PBR mesh buffers with:
 * - True Ground-Floor (Erdgeschoss) aligned V coordinates (`v = (y - groundY) / 13.6`),
 * - District-aware Gera architectural style splitting, and
 * - Subtle per-building plaster hue variation (±6%) + static directional sun/AO shading.
 */
export function expandLod2WallsByGeraStyle(
  tile: Lod2TileData,
  sampleGroundY: (x: number, z: number) => number,
): Partial<Record<GeraFacadeStyle, ExpandedLod2MeshBuffers>> {
  const accum: Record<
    GeraFacadeStyle,
    { p: number[]; n: number[]; u: number[]; c: number[]; i: number[] }
  > = {
    gruenderzeit_ochre: { p: [], n: [], u: [], c: [], i: [] },
    gruenderzeit_terracotta: { p: [], n: [], u: [], c: [], i: [] },
    plattenbau_wbs70: { p: [], n: [], u: [], c: [], i: [] },
    commercial_modern: { p: [], n: [], u: [], c: [], i: [] },
    brick_industrial: { p: [], n: [], u: [], c: [], i: [] },
    landmark_heritage: { p: [], n: [], u: [], c: [], i: [] },
    auxiliary: { p: [], n: [], u: [], c: [], i: [] },
  };

  const sunFromX = 0.549;
  const sunFromY = 0.779;
  const sunFromZ = 0.3;

  const categories: readonly BuildingCategory[] = [
    'landmark',
    'commercial',
    'residential',
    'civic',
    'auxiliary',
  ];

  for (const cat of categories) {
    const bucket = tile.walls[cat];
    if (!bucket) continue;
    const triCount = Math.floor(bucket.i.length / 3);
    const p = bucket.p;
    const idx = bucket.i;

    for (let t = 0; t < triCount; t++) {
      const i0 = idx[t * 3]! * 3;
      const i1 = idx[t * 3 + 1]! * 3;
      const i2 = idx[t * 3 + 2]! * 3;

      const ax = tile.originX + p[i0]! * 0.1;
      const ay = p[i0 + 1]! * 0.1;
      const az = tile.originZ + p[i0 + 2]! * 0.1;

      const bx = tile.originX + p[i1]! * 0.1;
      const by = p[i1 + 1]! * 0.1;
      const bz = tile.originZ + p[i1 + 2]! * 0.1;

      const cx = tile.originX + p[i2]! * 0.1;
      const cy = p[i2 + 1]! * 0.1;
      const cz = tile.originZ + p[i2 + 2]! * 0.1;

      const acx = cx - ax;
      const acy = cy - ay;
      const acz = cz - az;
      const abx = bx - ax;
      const aby = by - ay;
      const abz = bz - az;

      let nx = acy * abz - acz * aby;
      let ny = acz * abx - acx * abz;
      let nz = acx * aby - acy * abx;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen < 1e-6) {
        nx = 0;
        ny = 1;
        nz = 0;
      } else {
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
      }

      const midX = (ax + bx + cx) / 3;
      const midZ = (az + bz + cz) / 3;
      const style = selectGeraFacadeStyle(cat, midX, midZ);
      const dst = accum[style];
      const vBase = dst.p.length / 3;

      dst.p.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      dst.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);

      // Ground-floor-aligned UVs: V = 0 starts cleanly at local terrain ground height!
      // Per-building horizontal UV phase offset (in 0.25-bay steps across the 2x-wide night map)
      // breaks up lit-window repetition across neighboring houses while staying bay-aligned.
      const groundY = sampleGroundY(midX, midZ);
      const hLen = Math.hypot(nx, nz);
      const tx = hLen > 1e-4 ? nz / hLen : 1;
      const tz = hLen > 1e-4 ? -nx / hLen : 0;
      const cellX = Math.floor(midX / 22);
      const cellZ = Math.floor(midZ / 22);
      const uPhase = Math.floor(blockHash01(cellX + 13, cellZ + 29) * 8) * 0.25;
      dst.u.push(
        (ax * tx + az * tz) / 14.0 + uPhase,
        Math.max(0, (ay - groundY) / 13.6),
        (bx * tx + bz * tz) / 14.0 + uPhase,
        Math.max(0, (by - groundY) / 13.6),
        (cx * tx + cz * tz) / 14.0 + uPhase,
        Math.max(0, (cy - groundY) / 13.6),
      );

      // Static directional sun/shade + lower-wall AO + subtle per-building stucco tint variation
      const sunDot = Math.max(-1, Math.min(1, nx * sunFromX + ny * sunFromY + nz * sunFromZ));
      const faceShade = 0.85 + sunDot * 0.15;
      const tintHash = blockHash01(cellX + 7, cellZ + 19);
      const tintR = 0.94 + tintHash * 0.11;
      const tintG = 0.95 + blockHash01(Math.floor(midX / 22) + 31, Math.floor(midZ / 22)) * 0.09;
      const tintB = 0.93 + (1 - tintHash) * 0.1;

      const minTriY = Math.min(ay, by, cy);
      const maxTriY = Math.max(ay, by, cy);
      const triH = Math.max(1.5, maxTriY - minTriY);
      const ys = [ay, by, cy];
      for (let k = 0; k < 3; k++) {
        const hFrac = Math.min(1, (ys[k]! - minTriY) / triH);
        const ao = 0.82 + 0.18 * hFrac;
        const shade = faceShade * ao;
        dst.c.push(
          Math.min(1, shade * tintR),
          Math.min(1, shade * tintG),
          Math.min(1, shade * tintB),
          1.0,
        );
      }

      dst.i.push(vBase, vBase + 1, vBase + 2);
    }
  }

  const out: Partial<Record<GeraFacadeStyle, ExpandedLod2MeshBuffers>> = {};
  for (const style of Object.keys(accum) as GeraFacadeStyle[]) {
    const a = accum[style];
    if (a.i.length === 0) continue;
    out[style] = {
      positions: new Float32Array(a.p),
      normals: new Float32Array(a.n),
      uvs: new Float32Array(a.u),
      colors: new Float32Array(a.c),
      indices: new Uint32Array(a.i),
    };
  }
  return out;
}
