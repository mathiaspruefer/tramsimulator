import { describe, expect, it } from 'vitest';
import {
  computeSignedAreaXZ,
  ensureCounterClockwiseXZ,
  triangulatePolygonXZ,
} from './polygonTriangulator';

describe('polygonTriangulator', () => {
  it('normalizes CW rings to CCW and triangulates a convex rectangle', () => {
    const cwRect = [
      { x: 0, z: 0 },
      { x: 0, z: 10 },
      { x: 20, z: 10 },
      { x: 20, z: 0 },
      { x: 0, z: 0 },
    ];

    const ccw = ensureCounterClockwiseXZ(cwRect);
    expect(ccw).toHaveLength(4);
    expect(computeSignedAreaXZ(ccw)).toBeCloseTo(200, 6);

    const indices = triangulatePolygonXZ(ccw);
    expect(indices).toHaveLength(6);
  });

  it('triangulates a concave L-shaped building footprint with exact total area', () => {
    const lShape = ensureCounterClockwiseXZ([
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 4 },
      { x: 4, z: 4 },
      { x: 4, z: 10 },
      { x: 0, z: 10 },
    ]);

    const indices = triangulatePolygonXZ(lShape);
    expect(indices).toHaveLength(12); // 6 vertices => 4 triangles => 12 indices

    let totalArea = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const a = lShape[indices[i]!]!;
      const b = lShape[indices[i + 1]!]!;
      const c = lShape[indices[i + 2]!]!;
      totalArea += Math.abs(computeSignedAreaXZ([a, b, c]));
    }
    expect(totalArea).toBeCloseTo(64, 5); // 10*4 + 4*6 = 64 m^2
  });
});
