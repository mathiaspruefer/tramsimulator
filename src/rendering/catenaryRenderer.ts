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

  // 1. Single batched overhead catenary system: contact wire (+5.08 m), upper messenger cable (+5.92 m),
  //    and vertical dropper hangers along all unique physical track blocks (double-sided so visible from cab!)
  const wirePositions: number[] = [];
  const wireNormals: number[] = [];
  const wireIndices: number[] = [];
  const drawnBlocks = new Set<string>();
  const wireHalfWidth = 0.045;
  const wireHalfHeight = 0.032;
  const MESSENGER_HEIGHT_METERS = CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS + 0.84;
  const DROPPER_SPACING_METERS = 14;
  const maxStep = 26;

  const pushQuad = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    nx: number, ny: number, nz: number,
  ): void => {
    const base = wirePositions.length / 3;
    wirePositions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
    wireNormals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    wireIndices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (const seg of graph.getAllSegments()) {
    if (drawnBlocks.has(seg.blockId)) continue;
    drawnBlocks.add(seg.blockId);

    const pts = seg.points;
    const count = pts.length / 2;
    let dropperAccum = 7;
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

        const gA = elevationGrid.sampleLocalY(ax, az);
        const gB = elevationGrid.sampleLocalY(bx, bz);
        const yA = gA + CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS;
        const yB = gB + CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS;
        const mA = gA + MESSENGER_HEIGHT_METERS;
        const mB = gB + MESSENGER_HEIGHT_METERS;

        // Contact wire: horizontal + vertical crossed fin so crisp from both cab view and aerial view
        pushQuad(
          ax + lx, yA, az + lz,
          ax - lx, yA, az - lz,
          bx - lx, yB, bz - lz,
          bx + lx, yB, bz + lz,
          0, 1, 0,
        );
        pushQuad(
          ax, yA - wireHalfHeight, az,
          ax, yA + wireHalfHeight, az,
          bx, yB + wireHalfHeight, bz,
          bx, yB - wireHalfHeight, bz,
          -dz / len, 0, dx / len,
        );

        // Upper messenger / carrier wire
        pushQuad(
          ax + lx * 0.75, mA, az + lz * 0.75,
          ax - lx * 0.75, mA, az - lz * 0.75,
          bx - lx * 0.75, mB, bz - lz * 0.75,
          bx + lx * 0.75, mB, bz + lz * 0.75,
          0, 1, 0,
        );
        pushQuad(
          ax, mA - wireHalfHeight * 0.75, az,
          ax, mA + wireHalfHeight * 0.75, az,
          bx, mB + wireHalfHeight * 0.75, bz,
          bx, mB - wireHalfHeight * 0.75, bz,
          -dz / len, 0, dx / len,
        );
      }

      // Vertical dropper hangers connecting messenger wire to contact wire every ~14 m
      let d = dropperAccum;
      while (d <= len) {
        const frac = d / len;
        const px = x0 + dx * frac;
        const pz = z0 + dz * frac;
        const gP = elevationGrid.sampleLocalY(px, pz);
        const yBot = gP + CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS;
        const yTop = gP + MESSENGER_HEIGHT_METERS;
        const hw = 0.022;
        pushQuad(
          px - hw, yBot, pz,
          px + hw, yBot, pz,
          px + hw, yTop, pz,
          px - hw, yTop, pz,
          0, 0, 1,
        );
        d += DROPPER_SPACING_METERS;
      }
      dropperAccum = d - len;
    }
  }

  const wireMat = new StandardMaterial('gera_catenary_wire_mat', scene);
  wireMat.diffuseColor = new Color3(0.18, 0.19, 0.21);
  wireMat.specularColor = new Color3(0.42, 0.4, 0.34);
  wireMat.backFaceCulling = false;
  lighting.registerNightEmissive({
    material: wireMat,
    dayEmissiveColor: new Color3(0.05, 0.05, 0.06),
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
