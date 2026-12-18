import type { BuildingCategory, BuildingRoofStyle } from './cityDataSchema';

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
  readonly indices: Uint32Array;
}

/**
 * Expands a compact decimeter-quantized TLBG LoD2 triangle bucket into flat-faceted
 * Babylon.js VertexData buffers with exact outward normals ((C - A) x (B - A) in LH space)
 * and architecturally aligned facade/roof UVs.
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
  const indices = new Uint32Array(outVertCount);

  const p = bucket.p;
  const idx = bucket.i;
  let vOut = 0;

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
      // Project horizontal wall coordinate perpendicular to wall normal so windows tile cleanly horizontally
      const hLen = Math.hypot(nx, nz);
      const tx = hLen > 1e-4 ? nz / hLen : 1;
      const tz = hLen > 1e-4 ? -nx / hLen : 0;
      uvs[uvBase] = (ax * tx + az * tz) / 4.2;
      uvs[uvBase + 1] = ay / 3.4;
      uvs[uvBase + 2] = (bx * tx + bz * tz) / 4.2;
      uvs[uvBase + 3] = by / 3.4;
      uvs[uvBase + 4] = (cx * tx + cz * tz) / 4.2;
      uvs[uvBase + 5] = cy / 3.4;
    } else {
      uvs[uvBase] = ax * 0.08;
      uvs[uvBase + 1] = az * 0.08;
      uvs[uvBase + 2] = bx * 0.08;
      uvs[uvBase + 3] = bz * 0.08;
      uvs[uvBase + 4] = cx * 0.08;
      uvs[uvBase + 5] = cz * 0.08;
    }

    indices[vOut] = vOut;
    indices[vOut + 1] = vOut + 1;
    indices[vOut + 2] = vOut + 2;
    vOut += 3;
  }

  return { positions, normals, uvs, indices };
}
