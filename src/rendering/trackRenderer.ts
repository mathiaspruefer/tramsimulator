import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type TrackGraph, sampleSegmentPose } from '../track/trackGraph';
import type { ElevationGrid } from '../world/elevationGrid';
import type { LightingController } from './lightingController';

export type LineHighlightFilter = 'all' | '1' | '2' | '3';

export interface TrackNetworkSceneRig {
  readonly setHighlightedLine: (filter: LineHighlightFilter) => void;
  readonly dispose: () => void;
}

class RibbonAccumulator {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];
  public readonly indices: number[] = [];

  public addOffsetStrip(
    flatPoints: readonly number[],
    lateralOffsetMeters: number,
    widthMeters: number,
    yOffsetMeters: number,
    elevationGrid: ElevationGrid,
  ): void {
    const count = flatPoints.length / 2;
    if (count < 2) {
      return;
    }
    const halfW = widthMeters * 0.5;
    const maxStep = 24;

    for (let i = 0; i < count - 1; i++) {
      const x0 = flatPoints[i * 2]!;
      const z0 = flatPoints[i * 2 + 1]!;
      const x1 = flatPoints[(i + 1) * 2]!;
      const z1 = flatPoints[(i + 1) * 2 + 1]!;

      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) {
        continue;
      }

      const lx = -dz / len;
      const lz = dx / len;
      const ex = (dx / len) * 0.08;
      const ez = (dz / len) * 0.08;

      const startCx = x0 - ex + lx * lateralOffsetMeters;
      const startCz = z0 - ez + lz * lateralOffsetMeters;
      const endCx = x1 + ex + lx * lateralOffsetMeters;
      const endCz = z1 + ez + lz * lateralOffsetMeters;
      const steps = Math.max(1, Math.ceil(len / maxStep));

      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const cx0 = startCx + (endCx - startCx) * t0;
        const cz0 = startCz + (endCz - startCz) * t0;
        const cx1 = startCx + (endCx - startCx) * t1;
        const cz1 = startCz + (endCz - startCz) * t1;

        const v0x = cx0 + lx * halfW;
        const v0z = cz0 + lz * halfW;
        const v1x = cx0 - lx * halfW;
        const v1z = cz0 - lz * halfW;
        const v2x = cx1 - lx * halfW;
        const v2z = cz1 - lz * halfW;
        const v3x = cx1 + lx * halfW;
        const v3z = cz1 + lz * halfW;

        const y0 = elevationGrid.sampleLocalY(v0x, v0z) + yOffsetMeters;
        const y1 = elevationGrid.sampleLocalY(v1x, v1z) + yOffsetMeters;
        const y2 = elevationGrid.sampleLocalY(v2x, v2z) + yOffsetMeters;
        const y3 = elevationGrid.sampleLocalY(v3x, v3z) + yOffsetMeters;

        const base = this.positions.length / 3;
        this.positions.push(v0x, y0, v0z, v1x, y1, v1z, v2x, y2, v2z, v3x, y3, v3z);
        this.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  public build(name: string, scene: Scene, material: StandardMaterial): Mesh | null {
    if (this.indices.length === 0) {
      return null;
    }
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

/**
 * Renders the full Gera 1,000 mm metre-gauge track network, stop platforms,
 * and toggleable official GVB Line 1 (#f78a21), Line 2 (#fbba00), and Line 3 (#ef1c29)
 * route overlays in minimal batched WebGL 2 draw calls.
 */
export function createTrackNetworkRenderer(
  scene: Scene,
  lighting: LightingController,
  graph: TrackGraph,
  elevationGrid: ElevationGrid,
): TrackNetworkSceneRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];

  const gaugeMeters = graph.dataset.gaugeMillimeters / 1000;
  const halfGauge = gaugeMeters * 0.5;

  const trackbedBatch = new RibbonAccumulator();
  const railBatch = new RibbonAccumulator();
  const lineBatches: Record<'1' | '2' | '3', RibbonAccumulator> = {
    '1': new RibbonAccumulator(),
    '2': new RibbonAccumulator(),
    '3': new RibbonAccumulator(),
  };

  // Deduplicate physical blocks so bidirectional single-track segments aren't rendered twice on top of each other
  const drawnBlocks = new Set<string>();
  for (const seg of graph.getAllSegments()) {
    if (drawnBlocks.has(seg.blockId)) continue;
    drawnBlocks.add(seg.blockId);

    trackbedBatch.addOffsetStrip(seg.points, 0, 1.7, 0.25, elevationGrid);
    railBatch.addOffsetStrip(seg.points, -halfGauge, 0.14, 0.3, elevationGrid);
    railBatch.addOffsetStrip(seg.points, halfGauge, 0.14, 0.3, elevationGrid);
  }

  // Build route overlay batches per GVB line (offset slightly in Y on shared sections for crisp layering)
  const lineYOffsets: Record<'1' | '2' | '3', number> = {
    '1': 0.272,
    '2': 0.28,
    '3': 0.288,
  };
  for (const route of graph.dataset.prototypeRoutes) {
    const lineKey = route.lineNumber as '1' | '2' | '3';
    const batch = lineBatches[lineKey];
    if (!batch) continue;
    const seen = new Set<string>();
    for (const segId of route.segmentIds) {
      if (seen.has(segId)) continue;
      seen.add(segId);
      const seg = graph.getSegment(segId);
      if (seg) {
        batch.addOffsetStrip(seg.points, 0, 0.36, lineYOffsets[lineKey], elevationGrid);
      }
    }
  }

  // 1. Trackbed contrast strip
  const bedMat = new StandardMaterial('gera_trackbed_mat', scene);
  bedMat.diffuseColor = new Color3(0.22, 0.22, 0.23);
  bedMat.specularColor = new Color3(0.05, 0.05, 0.05);
  materials.push(bedMat);
  const bedMesh = trackbedBatch.build('gera_trackbed_batch', scene, bedMat);
  if (bedMesh) meshes.push(bedMesh);

  // 2. Dual 1,000 mm steel rails
  const railMat = new StandardMaterial('gera_steel_rails_mat', scene);
  railMat.diffuseColor = new Color3(0.72, 0.75, 0.78);
  railMat.specularColor = new Color3(0.35, 0.38, 0.42);
  lighting.registerNightEmissive({
    material: railMat,
    dayEmissiveColor: new Color3(0.06, 0.06, 0.07),
    nightEmissiveColor: new Color3(0.28, 0.33, 0.4),
  });
  materials.push(railMat);
  const railMesh = railBatch.build('gera_steel_rails_batch', scene, railMat);
  if (railMesh) meshes.push(railMesh);

  // 3. Official GVB Line 1 / 2 / 3 route highlight meshes
  const lineColors: Record<'1' | '2' | '3', Color3> = {
    '1': Color3.FromHexString('#f78a21'), // GVB Line 1 Orange
    '2': Color3.FromHexString('#fbba00'), // GVB Line 2 Yellow-Gold
    '3': Color3.FromHexString('#ef1c29'), // GVB Line 3 Red
  };

  const lineHighlightMeshes: Partial<Record<'1' | '2' | '3', Mesh>> = {};
  for (const lineKey of ['1', '2', '3'] as const) {
    const color = lineColors[lineKey];
    const mat = new StandardMaterial(`gera_line_${lineKey}_highlight_mat`, scene);
    mat.diffuseColor = color;
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    lighting.registerNightEmissive({
      material: mat,
      dayEmissiveColor: color.scale(0.22),
      nightEmissiveColor: color.scale(0.65),
    });
    materials.push(mat);

    const mesh = lineBatches[lineKey].build(`gera_line_${lineKey}_highlight_batch`, scene, mat);
    if (mesh) {
      meshes.push(mesh);
      lineHighlightMeshes[lineKey] = mesh;
    }
  }

  // 4. Stop platforms & stop sign posts (deduplicated spatially within 6 m so shared stops render cleanly)
  const platformMat = new StandardMaterial('gera_stop_platform_mat', scene);
  platformMat.diffuseColor = new Color3(0.78, 0.75, 0.69);
  platformMat.specularColor = new Color3(0.06, 0.06, 0.06);
  materials.push(platformMat);

  const signMat = new StandardMaterial('gera_stop_sign_mat', scene);
  signMat.diffuseColor = new Color3(0.95, 0.72, 0.16);
  lighting.registerNightEmissive({
    material: signMat,
    dayEmissiveColor: new Color3(0.12, 0.08, 0.02),
    nightEmissiveColor: new Color3(0.88, 0.66, 0.22),
  });
  materials.push(signMat);

  const platformParts: Mesh[] = [];
  const signParts: Mesh[] = [];
  const placedStops: Array<{ x: number; z: number }> = [];

  for (const stop of graph.getAllStops()) {
    const tooClose = placedStops.some((p) => Math.hypot(p.x - stop.x, p.z - stop.z) < 5);
    if (tooClose) continue;

    const seg = graph.getSegment(stop.segmentId);
    if (!seg) continue;

    placedStops.push({ x: stop.x, z: stop.z });
    const pose = sampleSegmentPose(seg, stop.distanceAlongSegmentMeters, 'forward');
    const sideSign = stop.platformSide === 'left' ? -1 : 1;
    const rx = Math.cos(pose.headingRad) * sideSign;
    const rz = -Math.sin(pose.headingRad) * sideSign;

    const px = pose.x + rx * 2.45;
    const pz = pose.z + rz * 2.45;
    const platSlope = elevationGrid.sampleSlopeAlongHeading(px, pz, pose.headingRad, 8.0);
    const plat = CreateBox(`stop_plat_${stop.id}`, { width: 2.0, height: 0.44, depth: 18.0 }, scene);
    plat.position.set(px, platSlope.localYMeters + 0.3, pz);
    plat.rotation.set(-platSlope.pitchRad, pose.headingRad, 0);
    platformParts.push(plat);

    const sx = pose.x + rx * 3.1;
    const sz = pose.z + rz * 3.1;
    const signY = elevationGrid.sampleLocalY(sx, sz);
    const sign = CreateBox(`stop_sign_${stop.id}`, { width: 0.45, height: 2.8, depth: 0.45 }, scene);
    sign.position.set(sx, signY + 1.65, sz);
    sign.rotation.y = pose.headingRad;
    signParts.push(sign);
  }

  const mergedPlatforms = Mesh.MergeMeshes(platformParts, true, true, undefined, false, false);
  if (mergedPlatforms) {
    mergedPlatforms.name = 'gera_stop_platforms_batch';
    mergedPlatforms.material = platformMat;
    mergedPlatforms.receiveShadows = true;
    mergedPlatforms.freezeWorldMatrix();
    meshes.push(mergedPlatforms);
  }

  const mergedSigns = Mesh.MergeMeshes(signParts, true, true, undefined, false, false);
  if (mergedSigns) {
    mergedSigns.name = 'gera_stop_signs_batch';
    mergedSigns.material = signMat;
    mergedSigns.freezeWorldMatrix();
    meshes.push(mergedSigns);
  }

  return {
    setHighlightedLine: (filter: LineHighlightFilter) => {
      for (const lineKey of ['1', '2', '3'] as const) {
        const m = lineHighlightMeshes[lineKey];
        if (m) {
          m.isVisible = filter === 'all' || filter === lineKey;
        }
      }
    },
    dispose: () => {
      for (const mesh of meshes) {
        mesh.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }
    },
  };
}
