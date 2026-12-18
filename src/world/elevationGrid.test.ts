import { describe, expect, it } from 'vitest';
import realGeraElevation from '../../public/data/gera_elevation_m8.json';
import {
  ElevationGrid,
  createFlatElevationGrid,
  validateElevationDataset,
} from './elevationGrid';

describe('ElevationGrid (M8 Real Gera Topography)', () => {
  it('validates the generated Gera elevation dataset and verifies real valley vs upland relief', () => {
    const validated = validateElevationDataset(realGeraElevation);
    const grid = new ElevationGrid(validated);

    // Central Gera anchor sits near localY = 0 (~198.6 m NHN)
    expect(Math.abs(grid.sampleLocalY(0, 0))).toBeLessThan(0.2);

    // White Elster valley in Untermhaus is lower than Central Gera
    const untermhausNhn = grid.sampleElevationMetersNhn(-926, 749);
    const centerNhn = grid.sampleElevationMetersNhn(0, 0);
    expect(untermhausNhn).toBeLessThan(centerNhn - 4);

    // Bieblach-Ost (north) and Lusan/Zeulsdorf (south) sit substantially higher than the Elster valley
    const bieblachNhn = grid.sampleElevationMetersNhn(2450, 3330);
    const lusanNhn = grid.sampleElevationMetersNhn(-1639, -4370);
    expect(bieblachNhn).toBeGreaterThan(centerNhn + 15);
    expect(lusanNhn).toBeGreaterThan(centerNhn + 30);
  });

  it('computes consistent bilinear interpolation and directional climbing pitch', () => {
    const synthetic = new ElevationGrid({
      schemaVersion: 1,
      generatedAtIso: '2026-12-18T00:00:00.000Z',
      sourceFile: 'synthetic',
      sourceSha256: 'synthetic',
      attribution: 'synthetic',
      originEpsg25832: { eastingMeters: 716600, northingMeters: 5641000 },
      referenceElevationMetersNhn: 200,
      minElevationMetersNhn: 200,
      maxElevationMetersNhn: 210,
      minX: 0,
      maxX: 100,
      minZ: 0,
      maxZ: 100,
      cellSizeMeters: 100,
      cols: 2,
      rows: 2,
      // +10 m higher to the North (+Z): row 0 (z=0) = 0 dm, row 1 (z=100) = +100 dm (+10 m) -> 10% northward slope
      decimeterOffsets: [0, 0, 100, 100],
    });

    expect(synthetic.sampleLocalY(50, 50)).toBeCloseTo(5.0, 5);
    // Heading 0 rad = due North (+Z) -> +10% climb
    const northSlope = synthetic.sampleSlopeAlongHeading(50, 50, 0, 10);
    expect(northSlope.gradeRatio).toBeCloseTo(0.1, 4);
    expect(northSlope.pitchRad).toBeGreaterThan(0.09);

    // Heading PI rad = due South (-Z) -> -10% descent
    const southSlope = synthetic.sampleSlopeAlongHeading(50, 50, Math.PI, 10);
    expect(southSlope.gradeRatio).toBeCloseTo(-0.1, 4);
    expect(southSlope.pitchRad).toBeLessThan(-0.09);
  });

  it('provides a flat fallback grid for tests', () => {
    const flat = createFlatElevationGrid(198.6);
    expect(flat.sampleLocalY(1234, -2345)).toBe(0);
    expect(flat.sampleElevationMetersNhn(1234, -2345)).toBeCloseTo(198.6, 4);
  });
});
