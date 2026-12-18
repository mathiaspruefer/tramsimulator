import '@babylonjs/loaders/glTF';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrafficCarAgent } from '../traffic/roadTrafficSimulation';
import type { ElevationGrid } from '../world/elevationGrid';
import type { LightingController } from './lightingController';

const CAR_PALETTE_RGBA: readonly [number, number, number, number][] = [
  [0.72, 0.22, 0.18, 1], // Crimson red
  [0.2, 0.34, 0.52, 1], // Deep metallic blue
  [0.82, 0.81, 0.77, 1], // Silver-ivory
  [0.24, 0.26, 0.29, 1], // Anthracite
  [0.28, 0.42, 0.3, 1], // Forest green
  [0.78, 0.62, 0.28, 1], // Warm ochre-gold
];

/**
 * Renders all active ambient road vehicles using the sculpted 4.7 m Blender European sedan
 * (.glb) via GPU ThinInstances (per-instance paint colors, glowing night headlights/taillights,
 * and terrain pitch along Gera's hills) — falling back safely to a clean box if GLB load fails.
 */
export class RoadTrafficRenderer {
  private readonly elevationGrid: ElevationGrid;
  private readonly scene: Scene;
  private readonly lighting: LightingController;
  private partMeshes: Mesh[] = [];
  private bodyMeshIndex = -1;
  private fallbackMesh: Mesh | null = null;
  private fallbackMat: StandardMaterial | null = null;
  private matrixBuffer: Float32Array;
  private colorBuffer: Float32Array;
  private readonly scaleVec = new Vector3(1, 1, 1);
  // Positive-determinant 180° Y rotation aligns glTF (-Z forward) to Babylon (+Z forward) without inverting winding
  private readonly gltfForwardMat = Matrix.RotationY(Math.PI);
  private isDisposed = false;

  public constructor(
    scene: Scene,
    lighting: LightingController,
    elevationGrid: ElevationGrid,
    maxCars = 48,
  ) {
    this.scene = scene;
    this.lighting = lighting;
    this.elevationGrid = elevationGrid;
    this.matrixBuffer = new Float32Array(maxCars * 16);
    this.colorBuffer = new Float32Array(maxCars * 4);

    // Lightweight immediate fallback while ambient_sedan.glb streams (~22 kB)
    this.fallbackMesh = CreateBox('gera_ambient_cars_fallback', { width: 1.84, height: 1.35, depth: 4.65 }, scene);
    this.fallbackMat = new StandardMaterial('gera_ambient_cars_fallback_mat', scene);
    this.fallbackMat.diffuseColor = Color3.White();
    this.fallbackMesh.material = this.fallbackMat;
    this.fallbackMesh.isPickable = false;
    this.fallbackMesh.isVisible = false;

    void this.loadSculptedSedanGlb();
  }

  public syncCars(cars: readonly TrafficCarAgent[]): void {
    const count = cars.length;
    if (this.partMeshes.length === 0) {
      if (!this.fallbackMesh) return;
      if (count === 0) {
        this.fallbackMesh.isVisible = false;
        return;
      }
      this.ensureBuffers(count);
      for (let i = 0; i < count; i++) {
        const car = cars[i]!;
        const slope = this.elevationGrid.sampleSlopeAlongHeading(car.x, car.z, car.headingRad, 2.2);
        const rot = Quaternion.RotationYawPitchRoll(car.headingRad, -slope.pitchRad, 0);
        Matrix.Compose(this.scaleVec, rot, new Vector3(car.x, slope.localYMeters + 0.85, car.z)).copyToArray(
          this.matrixBuffer,
          i * 16,
        );
        const rgba = CAR_PALETTE_RGBA[car.colorIndex % CAR_PALETTE_RGBA.length]!;
        this.colorBuffer.set(rgba, i * 4);
      }
      this.fallbackMesh.isVisible = true;
      this.fallbackMesh.thinInstanceSetBuffer('matrix', this.matrixBuffer.subarray(0, count * 16), 16, false);
      this.fallbackMesh.thinInstanceSetBuffer('color', this.colorBuffer.subarray(0, count * 4), 4, false);
      return;
    }

    if (count === 0) {
      for (const m of this.partMeshes) m.isVisible = false;
      return;
    }

    this.ensureBuffers(count);
    for (let i = 0; i < count; i++) {
      const car = cars[i]!;
      const slope = this.elevationGrid.sampleSlopeAlongHeading(car.x, car.z, car.headingRad, 2.2);
      const rot = Quaternion.RotationYawPitchRoll(car.headingRad, -slope.pitchRad, 0);
      const worldMat = Matrix.Compose(
        this.scaleVec,
        rot,
        new Vector3(car.x, slope.localYMeters + 0.04, car.z),
      );
      // Rotate glTF (-Z forward) -> Babylon (+Z forward) with positive +1 determinant
      this.gltfForwardMat.multiply(worldMat).copyToArray(this.matrixBuffer, i * 16);

      const rgba = CAR_PALETTE_RGBA[car.colorIndex % CAR_PALETTE_RGBA.length]!;
      this.colorBuffer.set(rgba, i * 4);
    }

    const matSlice = this.matrixBuffer.subarray(0, count * 16);
    const colSlice = this.colorBuffer.subarray(0, count * 4);

    for (let idx = 0; idx < this.partMeshes.length; idx++) {
      const m = this.partMeshes[idx]!;
      m.isVisible = true;
      m.thinInstanceSetBuffer('matrix', matSlice, 16, false);
      if (idx === this.bodyMeshIndex) {
        m.thinInstanceSetBuffer('color', colSlice, 4, false);
      }
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    for (const m of this.partMeshes) {
      m.dispose(false, true);
    }
    this.partMeshes = [];
    this.fallbackMesh?.dispose();
    this.fallbackMat?.dispose();
  }

  private ensureBuffers(count: number): void {
    if (this.matrixBuffer.length < count * 16) {
      this.matrixBuffer = new Float32Array(count * 16);
      this.colorBuffer = new Float32Array(count * 4);
    }
  }

  private async loadSculptedSedanGlb(): Promise<void> {
    try {
      const container = await LoadAssetContainerAsync('./assets/vehicles/ambient_sedan.glb', this.scene);
      if (this.isDisposed) {
        container.dispose();
        return;
      }

      container.addAllToScene();
      const meshes: Mesh[] = [];
      for (const m of container.meshes) {
        if (m instanceof Mesh && m.getTotalVertices() > 0) {
          m.parent = null;
          m.position.set(0, 0, 0);
          m.rotationQuaternion = null;
          m.rotation.set(0, 0, 0);
          m.scaling.set(1, 1, 1);
          // Raw glTF CCW indices with positive-determinant ThinInstance matrices are CCW in LH space
          m.overrideMaterialSideOrientation = Material.CounterClockWiseSideOrientation;
          m.isPickable = false;
          m.isVisible = false;
          if (m.material instanceof PBRMaterial || m.material instanceof StandardMaterial) {
            if (m.material.name.includes('tram_headlights_night')) {
              this.lighting.registerNightEmissive({
                material: m.material,
                dayEmissiveColor: new Color3(0.35, 0.33, 0.24),
                nightEmissiveColor: new Color3(1.0, 0.96, 0.8),
              });
            } else if (m.material.name.includes('tram_taillights_night')) {
              this.lighting.registerNightEmissive({
                material: m.material,
                dayEmissiveColor: new Color3(0.25, 0.03, 0.02),
                nightEmissiveColor: new Color3(0.95, 0.12, 0.08),
              });
            } else if (m.material.name.includes('sedan_paint')) {
              this.bodyMeshIndex = meshes.length;
            }
          }
          meshes.push(m);
        }
      }

      // Clean up empty glTF __root__ helper node
      for (const rn of container.rootNodes) {
        if (!(rn instanceof Mesh) || rn.getTotalVertices() === 0) {
          rn.dispose();
        }
      }

      if (meshes.length > 0) {
        this.partMeshes = meshes;
        if (this.fallbackMesh) {
          this.fallbackMesh.isVisible = false;
        }
      }
    } catch (err) {
      console.warn('[RoadTrafficRenderer] Falling back to simple box cars:', err);
    }
  }
}
