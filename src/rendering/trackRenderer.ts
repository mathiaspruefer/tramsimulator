import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type TrackGraph, sampleSegmentPose } from '../track/trackGraph';
import type { LightingController } from './lightingController';

export interface TrackNetworkSceneRig {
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
    yMeters: number,
  ): void {
    const count = flatPoints.length / 2;
    if (count < 2) {
      return;
    }
    const halfW = widthMeters * 0.5;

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

      // Left perpendicular vector (-dz/len, dx/len)
      const lx = -dz / len;
      const lz = dx / len;

      // Slight overlap at segment joints to keep curved rails seamless
      const ex = (dx / len) * 0.08;
      const ez = (dz / len) * 0.08;

      const cx0 = x0 - ex + lx * lateralOffsetMeters;
      const cz0 = z0 - ez + lz * lateralOffsetMeters;
      const cx1 = x1 + ex + lx * lateralOffsetMeters;
      const cz1 = z1 + ez + lz * lateralOffsetMeters;

      const base = this.positions.length / 3;
      this.positions.push(
        cx0 + lx * halfW, yMeters, cz0 + lz * halfW,
        cx0 - lx * halfW, yMeters, cz0 - lz * halfW,
        cx1 - lx * halfW, yMeters, cz1 - lz * halfW,
        cx1 + lx * halfW, yMeters, cz1 + lz * halfW,
      );
      this.normals.push(
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
      );
      // Upward (+Y) front-face winding in Babylon.js (CCW in XZ)
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
 * Renders the verified central Gera 1,000 mm metre-gauge tram track network
 * and stop platform markers in minimal batched WebGL 2 draw calls.
 */
export function createTrackNetworkRenderer(
  scene: Scene,
  lighting: LightingController,
  graph: TrackGraph,
  highlightedSegmentIds: ReadonlySet<string>,
): TrackNetworkSceneRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];

  const gaugeMeters = graph.dataset.gaugeMillimeters / 1000; // 1.000 m for Gera
  const halfGauge = gaugeMeters * 0.5;

  const trackbedBatch = new RibbonAccumulator();
  const railBatch = new RibbonAccumulator();
  const routeHighlightBatch = new RibbonAccumulator();

  for (const seg of graph.getAllSegments()) {
    trackbedBatch.addOffsetStrip(seg.points, 0, 1.7, 0.17);
    railBatch.addOffsetStrip(seg.points, -halfGauge, 0.14, 0.2);
    railBatch.addOffsetStrip(seg.points, halfGauge, 0.14, 0.2);

    if (highlightedSegmentIds.has(seg.id)) {
      routeHighlightBatch.addOffsetStrip(seg.points, 0, 0.34, 0.185);
    }
  }

  // 1. Trackbed gravel/groove contrast strip
  const bedMat = new StandardMaterial('gera_trackbed_mat', scene);
  bedMat.diffuseColor = new Color3(0.22, 0.22, 0.23);
  bedMat.specularColor = new Color3(0.05, 0.05, 0.05);
  materials.push(bedMat);
  const bedMesh = trackbedBatch.build('gera_trackbed_batch', scene, bedMat);
  if (bedMesh) meshes.push(bedMesh);

  // 2. Dual 1,000 mm steel rails (subtle emissive sheen at night for clear readability)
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

  // 3. Highlighted prototype corridor centerline (Line 1 orange accent)
  const highlightMat = new StandardMaterial('gera_route_highlight_mat', scene);
  highlightMat.diffuseColor = new Color3(0.92, 0.5, 0.16);
  highlightMat.specularColor = new Color3(0.05, 0.05, 0.05);
  lighting.registerNightEmissive({
    material: highlightMat,
    dayEmissiveColor: new Color3(0.18, 0.08, 0.02),
    nightEmissiveColor: new Color3(0.55, 0.28, 0.08),
  });
  materials.push(highlightMat);
  const highlightMesh = routeHighlightBatch.build('gera_route_highlight_batch', scene, highlightMat);
  if (highlightMesh) meshes.push(highlightMesh);

  // 4. Verified central Gera stop platforms & glowing stop sign posts (merged per material)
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

  for (const stop of graph.getAllStops()) {
    const seg = graph.getSegment(stop.segmentId);
    if (!seg) continue;

    const pose = sampleSegmentPose(seg, stop.distanceAlongSegmentMeters, 'forward');
    const sideSign = stop.platformSide === 'left' ? -1 : 1;
    // Right perpendicular of heading (sin h, cos h) is (cos h, -sin h)
    const rx = Math.cos(pose.headingRad) * sideSign;
    const rz = -Math.sin(pose.headingRad) * sideSign;

    const plat = CreateBox(`stop_plat_${stop.id}`, { width: 2.0, height: 0.34, depth: 18.0 }, scene);
    plat.position.set(pose.x + rx * 2.45, 0.26, pose.z + rz * 2.45);
    plat.rotation.y = pose.headingRad;
    platformParts.push(plat);

    const sign = CreateBox(`stop_sign_${stop.id}`, { width: 0.45, height: 2.8, depth: 0.45 }, scene);
    sign.position.set(pose.x + rx * 3.1, 1.6, pose.z + rz * 3.1);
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
