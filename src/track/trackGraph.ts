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
  /** Physical platform length in meters derived from OSM platform geometry when available. */
  readonly platformLengthMeters?: number;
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
const smoothedPolylineCache = new WeakMap<readonly number[], readonly number[]>();

/**
 * Generates an endpoint-preserving C1-smooth track centerline polyline by replacing
 * sharp interior corner vertices with symmetric quadratic Bezier transition fillets.
 * - Straight sections remain exactly straight (zero overshoot or wobble).
 * - Start and end coordinates are preserved verbatim for exact switch/junction continuity.
 */
export function smoothTrackPolyline(
  points: readonly number[],
  maxFilletMeters = 8.0,
  minTurnAngleDeg = 2.5,
  arcSubdivisions = 5,
): readonly number[] {
  const count = points.length / 2;
  if (count < 3) {
    return points;
  }

  const isDefaultParams =
    maxFilletMeters === 8.0 && minTurnAngleDeg === 2.5 && arcSubdivisions === 5;
  if (isDefaultParams) {
    const cached = smoothedPolylineCache.get(points);
    if (cached) return cached;
  }

  const minTurnRad = (minTurnAngleDeg * Math.PI) / 180;
  const out: number[] = [points[0]!, points[1]!];

  for (let i = 1; i < count - 1; i++) {
    const px = points[(i - 1) * 2]!;
    const pz = points[(i - 1) * 2 + 1]!;
    const cx = points[i * 2]!;
    const cz = points[i * 2 + 1]!;
    const nx = points[(i + 1) * 2]!;
    const nz = points[(i + 1) * 2 + 1]!;

    const dx1 = cx - px;
    const dz1 = cz - pz;
    const dx2 = nx - cx;
    const dz2 = nz - cz;
    const len1 = Math.hypot(dx1, dz1);
    const len2 = Math.hypot(dx2, dz2);

    if (len1 < 0.25 || len2 < 0.25) {
      out.push(cx, cz);
      continue;
    }

    const ux1 = dx1 / len1;
    const uz1 = dz1 / len1;
    const ux2 = dx2 / len2;
    const uz2 = dz2 / len2;
    const dot = Math.max(-1, Math.min(1, ux1 * ux2 + uz1 * uz2));
    const turnAngle = Math.acos(dot);

    if (turnAngle < minTurnRad) {
      out.push(cx, cz);
      continue;
    }

    // Symmetric fillet distance capped at 40% of each adjacent edge so adjacent fillets never overlap
    const cut = Math.min(len1 * 0.4, len2 * 0.4, maxFilletMeters);
    const qx = cx - ux1 * cut;
    const qz = cz - uz1 * cut;
    const rx = cx + ux2 * cut;
    const rz = cz + uz2 * cut;

    for (let s = 0; s <= arcSubdivisions; s++) {
      const t = s / arcSubdivisions;
      const inv = 1 - t;
      const bx = inv * inv * qx + 2 * inv * t * cx + t * t * rx;
      const bz = inv * inv * qz + 2 * inv * t * cz + t * t * rz;
      out.push(bx, bz);
    }
  }

  out.push(points[(count - 1) * 2]!, points[(count - 1) * 2 + 1]!);

  if (isDefaultParams) {
    smoothedPolylineCache.set(points, out);
  }
  return out;
}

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

/**
 * Samples world position (x, z) and smooth tangent heading along a track segment's
 * quadratic-Bezier-filleted centerline polyline, eliminating sharp polygonal corner snaps.
 * Maps [0..segment.lengthMeters] monotonically onto the smoothed arc length so start/end
 * node positions remain exact.
 */
export function sampleSmoothSegmentPose(
  segment: TrackSegment,
  distanceAlongSegmentMeters: number,
  travelDirection: TrackDirection = 'forward',
): TrackPose {
  const smoothPts = smoothTrackPolyline(segment.points);
  if (smoothPts === segment.points) {
    return sampleSegmentPose(segment, distanceAlongSegmentMeters, travelDirection);
  }

  const count = smoothPts.length / 2;
  const cum = getCumulativeArcLengths(smoothPts);
  const smoothTotalLen = cum[count - 1] ?? segment.lengthMeters;
  const origTotalLen = segment.lengthMeters;
  const ratio = origTotalLen > 1e-6 ? Math.max(0, Math.min(1, distanceAlongSegmentMeters / origTotalLen)) : 0;
  const clampedDist = ratio * smoothTotalLen;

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
  while (idx < count - 2 && cum[idx + 1]! - cum[idx]! < 1e-6) {
    idx++;
  }
  const segStart = cum[idx]!;
  const segLen = cum[idx + 1]! - segStart;
  const x0 = smoothPts[idx * 2]!;
  const z0 = smoothPts[idx * 2 + 1]!;
  const x1 = smoothPts[(idx + 1) * 2]!;
  const z1 = smoothPts[(idx + 1) * 2 + 1]!;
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

export interface PhysicalStopPlatform {
  readonly stop: TrackStop;
  readonly stopIds: string[];
  readonly pose: TrackPose;
  readonly sideSign: 1 | -1;
  readonly fx: number;
  readonly fz: number;
  readonly rx: number;
  readonly rz: number;
}

/**
 * Collects unique physical directional stop platforms across the network.
 * Merges multiple route-stop bindings that share the exact same physical platform
 * (same travel direction, same platform side, within 5 m — or within 12 m for
 * arrival/departure anchors on a single-direction terminus loop like Zwötzen),
 * while ALWAYS preserving opposite-direction platforms on double-track stations.
 */
export function collectPhysicalStopPlatforms(graph: TrackGraph): PhysicalStopPlatform[] {
  const placed: PhysicalStopPlatform[] = [];

  for (const stop of graph.getAllStops()) {
    const seg = graph.getSegment(stop.segmentId);
    if (!seg) continue;

    const pose = sampleSegmentPose(seg, stop.distanceAlongSegmentMeters, 'forward');
    const sideSign: 1 | -1 = stop.platformSide === 'left' ? -1 : 1;
    const fx = Math.sin(pose.headingRad);
    const fz = Math.cos(pose.headingRad);
    const rx = Math.cos(pose.headingRad) * sideSign;
    const rz = -Math.sin(pose.headingRad) * sideSign;

    const existing = placed.find((p) => {
      const headingDot = p.fx * fx + p.fz * fz;
      if (headingDot <= 0.5 || p.sideSign !== sideSign) return false;
      const dist = Math.hypot(p.pose.x - pose.x, p.pose.z - pose.z);
      return dist < 5 || (p.stop.name === stop.name && dist < 12);
    });

    if (existing) {
      existing.stopIds.push(stop.id);
      continue;
    }

    placed.push({
      stop,
      stopIds: [stop.id],
      pose,
      sideSign,
      fx,
      fz,
      rx,
      rz,
    });
  }

  return placed;
}
