import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrafficCarAgent } from '../traffic/roadTrafficSimulation';
import type { ElevationGrid } from '../world/elevationGrid';
import type { LightingController } from './lightingController';

const CAR_PALETTE_RGBA: readonly [number, number, number, number][] = [
  [0.72, 0.24, 0.2, 1], // Muted crimson
  [0.24, 0.36, 0.52, 1], // Slate blue
  [0.78, 0.76, 0.7, 1], // Warm silver-ivory
  [0.25, 0.27, 0.29, 1], // Charcoal
  [0.34, 0.45, 0.34, 1], // Classic forest green
  [0.76, 0.58, 0.28, 1], // Warm ochre
];

/**
 * Renders all active ambient road vehicles in ONE single WebGL 2 draw call
 * using Babylon.js ThinInstance matrices and per-instance colors.
 */
export class RoadTrafficRenderer {
  private readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private readonly elevationGrid: ElevationGrid;
  private matrixBuffer: Float32Array;
  private colorBuffer: Float32Array;
  private readonly scaleVec = new Vector3(1, 1, 1);

  public constructor(
    scene: Scene,
    lighting: LightingController,
    elevationGrid: ElevationGrid,
    maxCars = 48,
  ) {
    this.elevationGrid = elevationGrid;
    this.mesh = CreateBox('gera_ambient_cars_instanced', { width: 1.75, height: 1.35, depth: 4.1 }, scene);
    this.material = new StandardMaterial('gera_ambient_cars_mat', scene);
    this.material.diffuseColor = Color3.White();
    this.material.specularColor = new Color3(0.25, 0.25, 0.25);
    lighting.registerNightEmissive({
      material: this.material,
      dayEmissiveColor: Color3.Black(),
      nightEmissiveColor: new Color3(0.22, 0.2, 0.16),
    });

    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.isVisible = false;

    this.matrixBuffer = new Float32Array(maxCars * 16);
    this.colorBuffer = new Float32Array(maxCars * 4);
  }

  public syncCars(cars: readonly TrafficCarAgent[]): void {
    const count = cars.length;
    if (count === 0) {
      this.mesh.isVisible = false;
      return;
    }

    if (this.matrixBuffer.length < count * 16) {
      this.matrixBuffer = new Float32Array(count * 16);
      this.colorBuffer = new Float32Array(count * 4);
    }

    for (let i = 0; i < count; i++) {
      const car = cars[i]!;
      const slope = this.elevationGrid.sampleSlopeAlongHeading(car.x, car.z, car.headingRad, 2.0);
      const rot = Quaternion.RotationYawPitchRoll(car.headingRad, -slope.pitchRad, 0);
      const m = Matrix.Compose(this.scaleVec, rot, new Vector3(car.x, slope.localYMeters + 0.88, car.z));
      m.copyToArray(this.matrixBuffer, i * 16);

      const rgba = CAR_PALETTE_RGBA[car.colorIndex % CAR_PALETTE_RGBA.length]!;
      this.colorBuffer[i * 4] = rgba[0];
      this.colorBuffer[i * 4 + 1] = rgba[1];
      this.colorBuffer[i * 4 + 2] = rgba[2];
      this.colorBuffer[i * 4 + 3] = rgba[3];
    }

    this.mesh.isVisible = true;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrixBuffer.subarray(0, count * 16), 16, false);
    this.mesh.thinInstanceSetBuffer('color', this.colorBuffer.subarray(0, count * 4), 4, false);
  }

  public dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}
