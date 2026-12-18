export interface GeraElevationDataset {
  readonly schemaVersion: 1;
  readonly generatedAtIso: string;
  readonly sourceFile: string;
  readonly sourceSha256: string;
  readonly attribution: string;
  readonly originEpsg25832: {
    readonly eastingMeters: number;
    readonly northingMeters: number;
  };
  readonly referenceElevationMetersNhn: number;
  readonly minElevationMetersNhn: number;
  readonly maxElevationMetersNhn: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cellSizeMeters: number;
  readonly cols: number;
  readonly rows: number;
  /** Elevation offsets in decimeters (0.1 m) relative to referenceElevationMetersNhn */
  readonly decimeterOffsets: readonly number[];
}

export interface SurfaceSlopeSample {
  readonly elevationMetersNhn: number;
  readonly localYMeters: number;
  /** Surface normal (nx, ny, nz), unit length, ny > 0 */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  /** Directional track/road slope grade (rise / run, e.g. +0.04 = +4.0% climb) */
  readonly gradeRatio: number;
  /** Longitudinal pitch in radians (positive = climbing nose-up along heading) */
  readonly pitchRad: number;
}

export function validateElevationDataset(raw: unknown): GeraElevationDataset {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Gera elevation dataset must be a JSON object.');
  }
  const obj = raw as Partial<GeraElevationDataset>;
  if (obj.schemaVersion !== 1) {
    throw new Error(`Unsupported elevation dataset schemaVersion: ${String(obj.schemaVersion)}`);
  }
  if (
    typeof obj.cols !== 'number' ||
    typeof obj.rows !== 'number' ||
    typeof obj.cellSizeMeters !== 'number' ||
    obj.cols < 2 ||
    obj.rows < 2 ||
    obj.cellSizeMeters <= 0
  ) {
    throw new Error('Invalid elevation grid dimensions.');
  }
  if (!Array.isArray(obj.decimeterOffsets) || obj.decimeterOffsets.length !== obj.cols * obj.rows) {
    throw new Error(
      `Elevation decimeterOffsets length mismatch: expected ${obj.cols * obj.rows}, got ${obj.decimeterOffsets?.length ?? 0}.`,
    );
  }
  return obj as GeraElevationDataset;
}

/**
 * Pure-TypeScript bilinear elevation sampler & slope calculator for Gera.
 * Maps real-world meters above sea level (NHN) into local 3D world Y relative
 * to GERA_LOCAL_ORIGIN (Central Gera = ~198.6 m NHN -> localY = 0 m).
 */
export class ElevationGrid {
  public readonly dataset: GeraElevationDataset;
  private readonly localYGrid: Float32Array;

  public constructor(dataset: GeraElevationDataset) {
    this.dataset = dataset;
    const count = dataset.cols * dataset.rows;
    this.localYGrid = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.localYGrid[i] = (dataset.decimeterOffsets[i] ?? 0) * 0.1;
    }
  }

  public sampleLocalY(x: number, z: number): number {
    const { minX, minZ, cellSizeMeters, cols, rows } = this.dataset;
    const gx = Math.max(0, Math.min(cols - 1, (x - minX) / cellSizeMeters));
    const gz = Math.max(0, Math.min(rows - 1, (z - minZ) / cellSizeMeters));
    const c0 = Math.floor(gx);
    const r0 = Math.floor(gz);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tx = gx - c0;
    const tz = gz - r0;

    const h00 = this.localYGrid[r0 * cols + c0]!;
    const h10 = this.localYGrid[r0 * cols + c1]!;
    const h01 = this.localYGrid[r1 * cols + c0]!;
    const h11 = this.localYGrid[r1 * cols + c1]!;

    // Exact barycentric interpolation matching the GPU terrain mesh split diagonal (i00 -> i11)
    if (tx >= tz) {
      return h00 + (h10 - h00) * tx + (h11 - h10) * tz;
    }
    return h00 + (h11 - h01) * tx + (h01 - h00) * tz;
  }

  public sampleElevationMetersNhn(x: number, z: number): number {
    return this.dataset.referenceElevationMetersNhn + this.sampleLocalY(x, z);
  }

  /**
   * Samples local Y, smooth central-difference surface normal, and directional
   * slope grade along a vehicle heading (Babylon headingRad: dx=sin(h), dz=cos(h)).
   */
  public sampleSlopeAlongHeading(
    x: number,
    z: number,
    headingRad: number,
    wheelbaseHalfMeters = 7.0,
  ): SurfaceSlopeSample {
    const localY = this.sampleLocalY(x, z);
    const eps = 12.0;
    const dhdx = (this.sampleLocalY(x + eps, z) - this.sampleLocalY(x - eps, z)) / (2 * eps);
    const dhdz = (this.sampleLocalY(x, z + eps) - this.sampleLocalY(x, z - eps)) / (2 * eps);

    const nLen = Math.hypot(-dhdx, 1, -dhdz);
    const nx = -dhdx / nLen;
    const ny = 1 / nLen;
    const nz = -dhdz / nLen;

    const dirX = Math.sin(headingRad);
    const dirZ = Math.cos(headingRad);
    const frontY = this.sampleLocalY(x + dirX * wheelbaseHalfMeters, z + dirZ * wheelbaseHalfMeters);
    const rearY = this.sampleLocalY(x - dirX * wheelbaseHalfMeters, z - dirZ * wheelbaseHalfMeters);
    const rise = frontY - rearY;
    const run = wheelbaseHalfMeters * 2;
    const gradeRatio = rise / run;
    const pitchRad = Math.atan2(rise, run);

    return {
      elevationMetersNhn: this.dataset.referenceElevationMetersNhn + localY,
      localYMeters: localY,
      nx,
      ny,
      nz,
      gradeRatio,
      pitchRad,
    };
  }
}

/**
 * Deterministic flat elevation grid helper for unit tests and fallbacks.
 */
export function createFlatElevationGrid(referenceMetersNhn = 198.6): ElevationGrid {
  return new ElevationGrid({
    schemaVersion: 1,
    generatedAtIso: '2026-12-18T00:00:00.000Z',
    sourceFile: 'synthetic-flat-test',
    sourceSha256: 'test',
    attribution: 'Flat test grid',
    originEpsg25832: { eastingMeters: 716600, northingMeters: 5641000 },
    referenceElevationMetersNhn: referenceMetersNhn,
    minElevationMetersNhn: referenceMetersNhn,
    maxElevationMetersNhn: referenceMetersNhn,
    minX: -5500,
    maxX: 6000,
    minZ: -9000,
    maxZ: 7000,
    cellSizeMeters: 5750,
    cols: 3,
    rows: 3,
    decimeterOffsets: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  });
}
