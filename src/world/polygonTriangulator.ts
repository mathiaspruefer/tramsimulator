export interface Point2D {
  readonly x: number;
  readonly z: number;
}

/**
 * Computes signed area of a 2D polygon in the XZ plane.
 * Positive => counter-clockwise in standard (X right, Z up) coordinates.
 */
export function computeSignedAreaXZ(ring: readonly Point2D[]): number {
  let sum = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    sum += a.x * b.z - b.x * a.z;
  }
  return 0.5 * sum;
}

/**
 * Removes duplicate consecutive vertices and closing vertex if identical to start.
 */
export function normalizePolygonRing(ring: readonly Point2D[]): Point2D[] {
  const cleaned: Point2D[] = [];
  for (const pt of ring) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) > 1e-4) {
      cleaned.push({ x: pt.x, z: pt.z });
    }
  }
  if (cleaned.length >= 2) {
    const first = cleaned[0]!;
    const last = cleaned[cleaned.length - 1]!;
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 1e-4) {
      cleaned.pop();
    }
  }
  return cleaned;
}

/**
 * Ensures ring is counter-clockwise (positive signed area in XZ).
 */
export function ensureCounterClockwiseXZ(ring: readonly Point2D[]): Point2D[] {
  const normalized = normalizePolygonRing(ring);
  if (normalized.length < 3) {
    return normalized;
  }
  return computeSignedAreaXZ(normalized) < 0 ? normalized.reverse() : normalized;
}

function cross2D(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function pointInTriangleXZ(p: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean {
  const c1 = cross2D(a, b, p);
  const c2 = cross2D(b, c, p);
  const c3 = cross2D(c, a, p);
  return c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7;
}

/**
 * Triangulates a simple 2D polygon (convex or concave, no holes) in the XZ plane
 * using ear-clipping. Returns flat index triples referencing the normalized CCW ring.
 */
export function triangulatePolygonXZ(ccwRing: readonly Point2D[]): number[] {
  const n = ccwRing.length;
  if (n < 3) {
    return [];
  }
  if (n === 3) {
    return [0, 1, 2];
  }

  const remaining: number[] = [];
  for (let i = 0; i < n; i++) {
    remaining.push(i);
  }

  const triangles: number[] = [];
  let guard = n * n;

  while (remaining.length > 3 && guard-- > 0) {
    let earClipped = false;
    const len = remaining.length;

    for (let i = 0; i < len; i++) {
      const prevIdx = remaining[(i - 1 + len) % len]!;
      const currIdx = remaining[i]!;
      const nextIdx = remaining[(i + 1) % len]!;

      const a = ccwRing[prevIdx]!;
      const b = ccwRing[currIdx]!;
      const c = ccwRing[nextIdx]!;

      // Must be a convex vertex in CCW order
      if (cross2D(a, b, c) <= 1e-7) {
        continue;
      }

      let containsOther = false;
      for (let j = 0; j < len; j++) {
        const testIdx = remaining[j]!;
        if (testIdx === prevIdx || testIdx === currIdx || testIdx === nextIdx) {
          continue;
        }
        if (pointInTriangleXZ(ccwRing[testIdx]!, a, b, c)) {
          containsOther = true;
          break;
        }
      }

      if (!containsOther) {
        triangles.push(prevIdx, currIdx, nextIdx);
        remaining.splice(i, 1);
        earClipped = true;
        break;
      }
    }

    if (!earClipped) {
      // Degenerate or self-intersecting OSM polygon fallback: stop safely without infinite loop
      break;
    }
  }

  if (remaining.length === 3) {
    triangles.push(remaining[0]!, remaining[1]!, remaining[2]!);
  }

  return triangles;
}
