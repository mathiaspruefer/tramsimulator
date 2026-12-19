import type { WorldBoundsMeters } from '../camera/isometricCameraState';

export type TrackNodeKind = 'endpoint' | 'connector' | 'switch' | 'junction';
export type TrackDirection = 'forward' | 'backward';
export type TrackType = 'tram_single' | 'tram_double_track' | 'tram_loop' | 'tram_depot';

export interface TrackNode {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly kind: TrackNodeKind;
}

export interface TrackSegment {
  readonly id: string;
  readonly startNodeId: string;
  readonly endNodeId: string;
  /** Flat [x0, z0, x1, z1, ...] centerline points in local Gera meters */
  readonly points: readonly number[];
  readonly lengthMeters: number;
  readonly maxSpeedMps: number;
  readonly allowedDirections: readonly TrackDirection[];
  readonly trackType: TrackType;
  readonly blockId: string;
  readonly connectedForwardIds: readonly string[];
  readonly connectedBackwardIds: readonly string[];
  readonly osmWayId?: number;
}

export interface TrackStop {
  readonly id: string;
  readonly name: string;
  readonly segmentId: string;
  readonly distanceAlongSegmentMeters: number;
  readonly x: number;
  readonly z: number;
  readonly platformSide: 'right' | 'left' | 'both';
  readonly servedLines: readonly string[];
  readonly osmRef?: string;
}

export interface PrototypeRouteSpec {
  readonly id: string;
  readonly lineNumber: string;
  readonly lineColor?: string;
  readonly name: string;
  readonly description: string;
  readonly isPrototype: boolean;
  readonly peakOnly?: boolean;
  readonly osmRelationId?: number;
  readonly segmentIds: readonly string[];
  readonly stopIds: readonly string[];
}

export interface TrackNetworkDataset {
  readonly schemaVersion: 1;
  readonly datasetId: string;
  readonly attribution: string;
  readonly verificationDate: string;
  readonly sourceSha256?: string;
  readonly gaugeMillimeters: 1000;
  readonly bounds?: WorldBoundsMeters;
  readonly sharedBlockCount?: number;
  readonly nodes: readonly TrackNode[];
  readonly segments: readonly TrackSegment[];
  readonly stops: readonly TrackStop[];
  readonly prototypeRoutes: readonly PrototypeRouteSpec[];
}

export interface TrackPose {
  readonly x: number;
  readonly z: number;
  /** Heading in radians where 0 = +Z (North), +PI/2 = +X (East), matching atan2(dx, dz). */
  readonly headingRad: number;
}

/**
 * Computes exact Euclidean arc length of a flat [x0, z0, x1, z1, ...] polyline in meters.
 */
export function computePolylineLengthMeters(points: readonly number[]): number {
  const count = points.length / 2;
  if (count < 2) {
    return 0;
  }
  let total = 0;
  for (let i = 0; i < count - 1; i++) {
    const dx = points[(i + 1) * 2]! - points[i * 2]!;
    const dz = points[(i + 1) * 2 + 1]! - points[i * 2 + 1]!;
    total += Math.hypot(dx, dz);
  }
  return total;
}

const polylineArcLengthCache = new WeakMap<readonly number[], Float64Array>();

function getCumulativeArcLengths(pts: readonly number[]): Float64Array {
  let cached = polylineArcLengthCache.get(pts);
  if (cached) return cached;
  const count = pts.length / 2;
  cached = new Float64Array(count);
  let total = 0;
  for (let i = 1; i < count; i++) {
    const dx = pts[i * 2]! - pts[(i - 1) * 2]!;
    const dz = pts[i * 2 + 1]! - pts[(i - 1) * 2 + 1]!;
    total += Math.hypot(dx, dz);
    cached[i] = total;
  }
  polylineArcLengthCache.set(pts, cached);
  return cached;
}

/**
 * Samples world position (x, z) and forward tangent heading along a track segment
 * at a given distance in meters from its start node in O(log N) via cached cumulative lengths.
 */
export function sampleSegmentPose(
  segment: TrackSegment,
  distanceAlongSegmentMeters: number,
  travelDirection: TrackDirection = 'forward',
): TrackPose {
  const pts = segment.points;
  const count = pts.length / 2;
  if (count < 2) {
    throw new Error(`TrackSegment ${segment.id} has fewer than 2 points.`);
  }

  const cum = getCumulativeArcLengths(pts);
  const totalLen = cum[count - 1] ?? segment.lengthMeters;
  const clampedDist = Math.max(0, Math.min(totalLen, distanceAlongSegmentMeters));

  // Binary search for sub-segment i where cum[i] <= clampedDist <= cum[i+1]
  let lo = 0;
  let hi = count - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1]! < clampedDist) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  let idx = lo;
  // Skip degenerate zero-length sub-segments if present
  while (idx < count - 2 && cum[idx + 1]! - cum[idx]! < 1e-6) {
    idx++;
  }
  const segStart = cum[idx]!;
  const segLen = cum[idx + 1]! - segStart;
  const x0 = pts[idx * 2]!;
  const z0 = pts[idx * 2 + 1]!;
  const x1 = pts[(idx + 1) * 2]!;
  const z1 = pts[(idx + 1) * 2 + 1]!;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (clampedDist - segStart) / segLen)) : 0;
  const dirSign = travelDirection === 'forward' ? 1 : -1;

  return {
    x: x0 + dx * t,
    z: z0 + dz * t,
    headingRad: Math.atan2(dx * dirSign, dz * dirSign),
  };
}

export class TrackGraph {
  public readonly dataset: TrackNetworkDataset;
  private readonly nodeById = new Map<string, TrackNode>();
  private readonly segmentById = new Map<string, TrackSegment>();
  private readonly stopById = new Map<string, TrackStop>();

  public constructor(dataset: TrackNetworkDataset) {
    this.dataset = dataset;
    for (const node of dataset.nodes) {
      this.nodeById.set(node.id, node);
    }
    for (const seg of dataset.segments) {
      this.segmentById.set(seg.id, seg);
    }
    for (const stop of dataset.stops) {
      this.stopById.set(stop.id, stop);
    }
  }

  public getNode(id: string): TrackNode | undefined {
    return this.nodeById.get(id);
  }

  public getSegment(id: string): TrackSegment | undefined {
    return this.segmentById.get(id);
  }

  public getStop(id: string): TrackStop | undefined {
    return this.stopById.get(id);
  }

  public getAllSegments(): readonly TrackSegment[] {
    return this.dataset.segments;
  }

  public getAllStops(): readonly TrackStop[] {
    return this.dataset.stops;
  }

  public getPrototypeRoute(id: string): PrototypeRouteSpec | undefined {
    return this.dataset.prototypeRoutes.find((r) => r.id === id);
  }

  /**
   * Validates graph topology invariants: node references, positive segment lengths
   * matching polyline geometry, connected segment references, stop segment bindings,
   * and contiguous prototype route chains.
   */
  public validate(): string[] {
    const errors: string[] = [];

    if (this.dataset.gaugeMillimeters !== 1000) {
      errors.push(`Expected 1000 mm Gera metre gauge, got ${this.dataset.gaugeMillimeters}`);
    }

    for (const seg of this.dataset.segments) {
      if (!this.nodeById.has(seg.startNodeId)) {
        errors.push(`Segment ${seg.id} references missing startNodeId ${seg.startNodeId}`);
      }
      if (!this.nodeById.has(seg.endNodeId)) {
        errors.push(`Segment ${seg.id} references missing endNodeId ${seg.endNodeId}`);
      }
      if (seg.points.length < 4 || seg.points.length % 2 !== 0) {
        errors.push(`Segment ${seg.id} has invalid polyline point array`);
      }
      const computedLen = computePolylineLengthMeters(seg.points);
      if (seg.lengthMeters <= 0 || Math.abs(computedLen - seg.lengthMeters) > 0.25) {
        errors.push(
          `Segment ${seg.id} lengthMeters (${seg.lengthMeters}) disagrees with polyline length (${computedLen.toFixed(2)})`,
        );
      }
      if (seg.maxSpeedMps <= 0) {
        errors.push(`Segment ${seg.id} has non-positive maxSpeedMps (${seg.maxSpeedMps})`);
      }
      for (const nextId of seg.connectedForwardIds) {
        if (!this.segmentById.has(nextId)) {
          errors.push(`Segment ${seg.id} references missing forward segment ${nextId}`);
        }
      }
      for (const prevId of seg.connectedBackwardIds) {
        if (!this.segmentById.has(prevId)) {
          errors.push(`Segment ${seg.id} references missing backward segment ${prevId}`);
        }
      }
    }

    for (const stop of this.dataset.stops) {
      const seg = this.segmentById.get(stop.segmentId);
      if (!seg) {
        errors.push(`Stop ${stop.id} (${stop.name}) references missing segment ${stop.segmentId}`);
      } else if (
        stop.distanceAlongSegmentMeters < 0 ||
        stop.distanceAlongSegmentMeters > seg.lengthMeters + 0.1
      ) {
        errors.push(`Stop ${stop.id} distance ${stop.distanceAlongSegmentMeters} out of segment bounds`);
      }
    }

    for (const route of this.dataset.prototypeRoutes) {
      if (route.segmentIds.length === 0) {
        errors.push(`Route ${route.id} has no segments`);
        continue;
      }
      for (let i = 0; i < route.segmentIds.length; i++) {
        const segId = route.segmentIds[i]!;
        const seg = this.segmentById.get(segId);
        if (!seg) {
          errors.push(`Route ${route.id} references missing segment ${segId}`);
          continue;
        }
        if (i < route.segmentIds.length - 1) {
          const nextSegId = route.segmentIds[i + 1]!;
          const nextSeg = this.segmentById.get(nextSegId);
          if (nextSeg && seg.endNodeId !== nextSeg.startNodeId) {
            errors.push(
              `Route ${route.id} discontinuity between ${seg.id} (end=${seg.endNodeId}) and ${nextSeg.id} (start=${nextSeg.startNodeId})`,
            );
          }
        }
      }
    }

    return errors;
  }
}
