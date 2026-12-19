import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrackGraph } from '../track/trackGraph';
import type { ElevationGrid } from '../world/elevationGrid';
import {
  CATENARY_MAST_HEIGHT_METERS,
  CATENARY_MAST_LATERAL_OFFSET_METERS,
  CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS,
  computeCatenaryMastPlacements,
} from './catenaryGeometry';
import type { LightingController } from './lightingController';

export interface CatenarySceneRig {
  readonly mastCount: number;
  readonly dispose: () => void;
}

/**
 * Renders the complete Gera overhead tram catenary system (contact wire at +5.08 m touching
 * the M11 diamond pantograph collector, dark-steel support masts, and cantilever cross-arms)
 * in just THREE WebGL 2 draw calls across the entire city!
 */
export function createCatenaryRenderer(
  scene: Scene,
  lighting: LightingController,
  graph: TrackGraph,
  elevationGrid: ElevationGrid,
): CatenarySceneRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];

  // 1. Single batched overhead contact wire along all unique physical track blocks
  const wirePositions: number[] = [];
  const wireNormals: number[] = [];
  const wireIndices: number[] = [];
  const drawnBlocks = new Set<string>();
  const wireHalfWidth = 0.055;
  const maxStep = 26;

  for (const seg of graph.getAllSegments()) {
    if (drawnBlocks.has(seg.blockId)) continue;
    drawnBlocks.add(seg.blockId);

    const pts = seg.points;
    const count = pts.length / 2;
    for (let i = 0; i < count - 1; i++) {
      const x0 = pts[i * 2]!;
      const z0 = pts[i * 2 + 1]!;
      const x1 = pts[(i + 1) * 2]!;
      const z1 = pts[(i + 1) * 2 + 1]!;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;

      const lx = (-dz / len) * wireHalfWidth;
      const lz = (dx / len) * wireHalfWidth;
      const steps = Math.max(1, Math.ceil(len / maxStep));

      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const ax = x0 + dx * t0;
        const az = z0 + dz * t0;
        const bx = x0 + dx * t1;
        const bz = z0 + dz * t1;

        const yA = elevationGrid.sampleLocalY(ax, az) + CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS;
        const yB = elevationGrid.sampleLocalY(bx, bz) + CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS;

        const base = wirePositions.length / 3;
        wirePositions.push(
          ax + lx, yA, az + lz,
          ax - lx, yA, az - lz,
          bx - lx, yB, bz - lz,
          bx + lx, yB, bz + lz,
        );
        wireNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        wireIndices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  const wireMat = new StandardMaterial('gera_catenary_wire_mat', scene);
  wireMat.diffuseColor = new Color3(0.24, 0.25, 0.27);
  wireMat.specularColor = new Color3(0.45, 0.42, 0.35);
  lighting.registerNightEmissive({
    material: wireMat,
    dayEmissiveColor: new Color3(0.06, 0.06, 0.07),
    nightEmissiveColor: new Color3(0.22, 0.24, 0.28),
  });
  materials.push(wireMat);

  if (wireIndices.length > 0) {
    const wireMesh = new Mesh('gera_catenary_wire_batch', scene);
    const vData = new VertexData();
    vData.positions = wirePositions;
    vData.normals = wireNormals;
    vData.indices = wireIndices;
    vData.applyToMesh(wireMesh);
    wireMesh.material = wireMat;
    wireMesh.isPickable = false;
    wireMesh.freezeWorldMatrix();
    meshes.push(wireMesh);
  }

  // 2. ThinInstance support masts & cantilever cross-arms (2 draw calls total!)
  const placements = computeCatenaryMastPlacements(graph, elevationGrid);
  if (placements.length > 0) {
    const steelMat = new StandardMaterial('gera_catenary_mast_mat', scene);
    steelMat.diffuseColor = new Color3(0.22, 0.26, 0.24); // Classic dark urban steel-green
    steelMat.specularColor = new Color3(0.18, 0.2, 0.2);
    materials.push(steelMat);

    const mastMesh = CreateCylinder(
      'gera_catenary_masts_instanced',
      {
        height: CATENARY_MAST_HEIGHT_METERS + 0.6,
        diameterTop: 0.14,
        diameterBottom: 0.22,
        tessellation: 6,
      },
      scene,
    );
    mastMesh.material = steelMat;
    mastMesh.isPickable = false;

    const armMesh = CreateBox(
      'gera_catenary_arms_instanced',
      {
        width: CATENARY_MAST_LATERAL_OFFSET_METERS + 0.35,
        height: 0.09,
        depth: 0.09,
      },
      scene,
    );
    armMesh.material = steelMat;
    armMesh.isPickable = false;

    const mastMatrices = new Float32Array(placements.length * 16);
    const armMatrices = new Float32Array(placements.length * 16);
    const idRot = Quaternion.Identity();
    const oneScale = Vector3.OneReadOnly;

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      Matrix.Compose(
        oneScale,
        idRot,
        new Vector3(p.mastX, p.groundY + (CATENARY_MAST_HEIGHT_METERS - 0.6) * 0.5, p.mastZ),
      ).copyToArray(mastMatrices, i * 16);

      const armRot = Quaternion.RotationAxis(Vector3.UpReadOnly, p.trackHeadingRad);
      Matrix.Compose(
        oneScale,
        armRot,
        new Vector3(p.armMidX, p.armY, p.armMidZ),
      ).copyToArray(armMatrices, i * 16);
    }

    mastMesh.thinInstanceSetBuffer('matrix', mastMatrices, 16, false);
    armMesh.thinInstanceSetBuffer('matrix', armMatrices, 16, false);
    mastMesh.alwaysSelectAsActiveMesh = true;
    armMesh.alwaysSelectAsActiveMesh = true;
    meshes.push(mastMesh, armMesh);
  }

  return {
    mastCount: placements.length,
    dispose: () => {
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
    },
  };
}
