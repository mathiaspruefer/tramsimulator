import '@babylonjs/loaders/glTF';
import { Constants } from '@babylonjs/core/Engines/constants';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrafficCarAgent } from '../traffic/roadTrafficSimulation';
import type { ElevationGrid } from '../world/elevationGrid';
import type { LightingController } from './lightingController';

const CAR_PALETTE_RGBA: readonly [number, number, number, number][] = [
  [0.72, 0.20, 0.16, 1], // Crimson red
  [0.18, 0.32, 0.52, 1], // Deep metallic blue
  [0.86, 0.85, 0.82, 1], // Pearl silver-ivory
  [0.22, 0.24, 0.27, 1], // Anthracite graphite
  [0.22, 0.38, 0.27, 1], // Forest emerald
  [0.78, 0.60, 0.26, 1], // Warm champagne-gold
  [0.64, 0.30, 0.16, 1], // Metallic copper
  [0.14, 0.17, 0.24, 1], // Midnight navy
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
  private readonly headlightBeamMesh: Mesh;
  private readonly headlightBeamMat: StandardMaterial;
  private readonly headlightBeamTex: DynamicTexture;
  private readonly taillightGlowMesh: Mesh;
  private readonly taillightGlowMat: StandardMaterial;
  private readonly taillightGlowTex: DynamicTexture;
  private matrixBuffer: Float32Array;
  private frontBeamMatrixBuffer: Float32Array;
  private rearGlowMatrixBuffer: Float32Array;
  private colorBuffer: Float32Array;
  private readonly scaleVec = new Vector3(1, 1, 1);
  // Positive-determinant 180° Y rotation aligns glTF (-Z forward) to Babylon (+Z forward) without inverting winding
  private readonly gltfForwardMat = Matrix.RotationY(Math.PI);
  // Near edge of 12 m beam sits flush at front bumper (+2.31 m); near edge of 4 m glow sits flush at rear bumper (-2.39 m)
  private readonly frontBeamLocalOffset = Matrix.Translation(0, 0.24, 8.31);
  private readonly rearGlowLocalOffset = Matrix.Translation(0, 0.22, -4.39);
  private nightBlend = 0;
  private visible = true;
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
    this.frontBeamMatrixBuffer = new Float32Array(maxCars * 16);
    this.rearGlowMatrixBuffer = new Float32Array(maxCars * 16);
    this.colorBuffer = new Float32Array(maxCars * 4);

    // Lightweight immediate fallback while ambient_sedan.glb streams (~22 kB)
    this.fallbackMesh = CreateBox('gera_ambient_cars_fallback', { width: 1.84, height: 1.35, depth: 4.65 }, scene);
    this.fallbackMat = new StandardMaterial('gera_ambient_cars_fallback_mat', scene);
    this.fallbackMat.diffuseColor = Color3.White();
    this.fallbackMesh.material = this.fallbackMat;
    this.fallbackMesh.isPickable = false;
    this.fallbackMesh.alwaysSelectAsActiveMesh = true;
    this.fallbackMesh.isVisible = false;

    // 2 ThinInstance draw calls for working V-shaped widening front headlight beams & rear red taillight cones on all 48 street cars
    // CreateGround: v=0 (canvas y=256) = -Z (near front bumper); v=1 (canvas y=0) = +Z (far down road ahead!)
    this.headlightBeamTex = new DynamicTexture('car_hl_beam_tex', { width: 128, height: 256 }, scene, false);
    this.headlightBeamTex.hasAlpha = true;
    {
      const ctx = this.headlightBeamTex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 128, 256);
      for (const cx of [48, 80]) {
        for (let layer = 0; layer < 8; layer++) {
          const spread = 0.42 + (layer / 7) * 0.68;
          const nearW = 2.0 * spread;
          const farW = 54 * spread;
          const grad = ctx.createLinearGradient(0, 256, 0, 4);
          const peakAlpha = layer < 3 ? 0.24 : 0.13;
          grad.addColorStop(0, `rgba(255, 250, 224, ${peakAlpha})`);
          grad.addColorStop(0.35, `rgba(255, 240, 195, ${peakAlpha * 0.82})`);
          grad.addColorStop(0.75, `rgba(255, 226, 160, ${peakAlpha * 0.48})`);
          grad.addColorStop(1, 'rgba(255, 215, 140, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(cx - nearW, 256);
          ctx.lineTo(cx + nearW, 256);
          ctx.lineTo(cx + farW, 4);
          ctx.lineTo(cx - farW, 4);
          ctx.closePath();
          ctx.fill();
        }
      }
      this.headlightBeamTex.update(true);
    }
    this.headlightBeamMat = new StandardMaterial('car_hl_beam_mat', scene);
    this.headlightBeamMat.diffuseTexture = this.headlightBeamTex;
    this.headlightBeamMat.emissiveTexture = this.headlightBeamTex;
    this.headlightBeamMat.emissiveColor = new Color3(1.0, 0.96, 0.84);
    this.headlightBeamMat.diffuseColor = Color3.Black();
    this.headlightBeamMat.specularColor = Color3.Black();
    this.headlightBeamMat.disableLighting = true;
    this.headlightBeamMat.useAlphaFromDiffuseTexture = true;
    this.headlightBeamMat.alphaMode = Constants.ALPHA_ADD;
    this.headlightBeamMat.alpha = 0;
    this.headlightBeamMat.backFaceCulling = false;
    this.headlightBeamMat.disableDepthWrite = true;

    this.headlightBeamMesh = CreateGround(
      'gera_ambient_car_headlight_beams',
      { width: 4.8, height: 12.0, subdivisions: 1 },
      scene,
    );
    this.headlightBeamMesh.material = this.headlightBeamMat;
    this.headlightBeamMesh.isPickable = false;
    this.headlightBeamMesh.alwaysSelectAsActiveMesh = true;
    this.headlightBeamMesh.isVisible = false;

    // Rear taillight glow: rearGlowLocalOffset sits at -Z, so +Z (v=1 -> canvas y=0) is NEAR rear bumper and -Z (v=0 -> canvas y=128) is FAR behind!
    this.taillightGlowTex = new DynamicTexture('car_tl_glow_tex', { width: 128, height: 128 }, scene, false);
    this.taillightGlowTex.hasAlpha = true;
    {
      const ctx = this.taillightGlowTex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 128, 128);
      for (const cx of [44, 84]) {
        for (let layer = 0; layer < 6; layer++) {
          const spread = 0.45 + (layer / 5) * 0.65;
          const nearW = 2.8 * spread;
          const farW = 34 * spread;
          const grad = ctx.createLinearGradient(0, 0, 0, 124);
          const peakAlpha = layer < 2 ? 0.34 : 0.16;
          grad.addColorStop(0, `rgba(255, 38, 28, ${peakAlpha})`);
          grad.addColorStop(0.45, `rgba(255, 24, 18, ${peakAlpha * 0.58})`);
          grad.addColorStop(1, 'rgba(255, 16, 12, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(cx - nearW, 0);
          ctx.lineTo(cx + nearW, 0);
          ctx.lineTo(cx + farW, 124);
          ctx.lineTo(cx - farW, 124);
          ctx.closePath();
          ctx.fill();
        }
      }
      this.taillightGlowTex.update(true);
    }
    this.taillightGlowMat = new StandardMaterial('car_tl_glow_mat', scene);
    this.taillightGlowMat.diffuseTexture = this.taillightGlowTex;
    this.taillightGlowMat.emissiveTexture = this.taillightGlowTex;
    this.taillightGlowMat.emissiveColor = new Color3(1.0, 0.16, 0.12);
    this.taillightGlowMat.diffuseColor = Color3.Black();
    this.taillightGlowMat.specularColor = Color3.Black();
    this.taillightGlowMat.disableLighting = true;
    this.taillightGlowMat.useAlphaFromDiffuseTexture = true;
    this.taillightGlowMat.alphaMode = Constants.ALPHA_ADD;
    this.taillightGlowMat.alpha = 0;
    this.taillightGlowMat.backFaceCulling = false;
    this.taillightGlowMat.disableDepthWrite = true;

    this.taillightGlowMesh = CreateGround(
      'gera_ambient_car_taillight_glows',
      { width: 2.8, height: 4.0, subdivisions: 1 },
      scene,
    );
    this.taillightGlowMesh.material = this.taillightGlowMat;
    this.taillightGlowMesh.isPickable = false;
    this.taillightGlowMesh.alwaysSelectAsActiveMesh = true;
    this.taillightGlowMesh.isVisible = false;

    void this.loadSculptedSedanGlb();
  }

  public setNightBlend(blend: number): void {
    const t = Math.max(0, Math.min(1, blend));
    if (Math.abs(t - this.nightBlend) < 0.002) return;
    this.nightBlend = t;
    this.headlightBeamMat.alpha = 0.03 + t * 0.4;
    this.taillightGlowMat.alpha = 0.05 + t * 0.38;
  }

  public setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) {
      if (this.fallbackMesh) this.fallbackMesh.isVisible = false;
      for (const m of this.partMeshes) m.isVisible = false;
      this.headlightBeamMesh.isVisible = false;
      this.taillightGlowMesh.isVisible = false;
    }
  }

  public syncCars(cars: readonly TrafficCarAgent[]): void {
    if (this.isDisposed) return;
    if (!this.visible) {
      if (this.fallbackMesh) this.fallbackMesh.isVisible = false;
      for (const m of this.partMeshes) m.isVisible = false;
      this.headlightBeamMesh.isVisible = false;
      this.taillightGlowMesh.isVisible = false;
      return;
    }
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
      this.headlightBeamMesh.isVisible = false;
      this.taillightGlowMesh.isVisible = false;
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
      this.frontBeamLocalOffset.multiply(worldMat).copyToArray(this.frontBeamMatrixBuffer, i * 16);
      this.rearGlowLocalOffset.multiply(worldMat).copyToArray(this.rearGlowMatrixBuffer, i * 16);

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

    const showBeams = this.nightBlend > 0.03;
    this.headlightBeamMesh.isVisible = showBeams;
    this.taillightGlowMesh.isVisible = showBeams;
    if (showBeams) {
      this.headlightBeamMesh.thinInstanceSetBuffer(
        'matrix',
        this.frontBeamMatrixBuffer.subarray(0, count * 16),
        16,
        false,
      );
      this.taillightGlowMesh.thinInstanceSetBuffer(
        'matrix',
        this.rearGlowMatrixBuffer.subarray(0, count * 16),
        16,
        false,
      );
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
    this.headlightBeamMesh.dispose();
    this.headlightBeamMat.dispose();
    this.headlightBeamTex.dispose();
    this.taillightGlowMesh.dispose();
    this.taillightGlowMat.dispose();
    this.taillightGlowTex.dispose();
  }

  private ensureBuffers(count: number): void {
    if (this.matrixBuffer.length < count * 16) {
      this.matrixBuffer = new Float32Array(count * 16);
      this.frontBeamMatrixBuffer = new Float32Array(count * 16);
      this.rearGlowMatrixBuffer = new Float32Array(count * 16);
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
      const glassMeshes: Mesh[] = [];
      let bodyMesh: Mesh | null = null;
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
          m.alwaysSelectAsActiveMesh = true;
          m.isVisible = false;
          let isGlass = false;
          if (m.material instanceof PBRMaterial || m.material instanceof StandardMaterial) {
            const matName = m.material.name;
            if (matName.includes('tram_headlights_night')) {
              this.lighting.registerNightEmissive({
                material: m.material,
                dayEmissiveColor: new Color3(0.35, 0.33, 0.24),
                nightEmissiveColor: new Color3(1.0, 0.96, 0.8),
              });
            } else if (matName.includes('tram_taillights_night')) {
              this.lighting.registerNightEmissive({
                material: m.material,
                dayEmissiveColor: new Color3(0.25, 0.03, 0.02),
                nightEmissiveColor: new Color3(0.95, 0.12, 0.08),
              });
            } else if (matName.includes('sedan_interior_screen')) {
              this.lighting.registerNightEmissive({
                material: m.material,
                dayEmissiveColor: new Color3(0.18, 0.42, 0.56),
                nightEmissiveColor: new Color3(0.45, 0.82, 1.0),
              });
            } else if (matName.includes('sedan_glass') || matName.includes('sedan_sunroof')) {
              isGlass = true;
              const isSunroof = matName.includes('sedan_sunroof');
              m.material.alpha = isSunroof ? 0.42 : 0.20;
              m.material.backFaceCulling = false;
              m.material.disableDepthWrite = true;
              if (m.material instanceof PBRMaterial) {
                m.material.transparencyMode = Material.MATERIAL_ALPHABLEND;
                m.material.roughness = 0.08;
                m.material.metallic = 0.05;
                m.material.environmentIntensity = 0.22;
                m.material.albedoColor = new Color3(0.02, 0.04, 0.06);
              }
              m.renderingGroupId = 0;
              m.alphaIndex = 10;
            } else if (matName.includes('sedan_paint')) {
              bodyMesh = m;
            }
          }
          if (isGlass) {
            glassMeshes.push(m);
          } else {
            meshes.push(m);
          }
        }
      }

      // Append transparent glazing AFTER opaque body & interior parts so interiors render cleanly through glass
      const orderedMeshes = [...meshes, ...glassMeshes];
      this.bodyMeshIndex = bodyMesh ? orderedMeshes.indexOf(bodyMesh) : -1;

      // Clean up empty glTF __root__ helper node
      for (const rn of container.rootNodes) {
        if (!(rn instanceof Mesh) || rn.getTotalVertices() === 0) {
          rn.dispose();
        }
      }

      if (orderedMeshes.length > 0) {
        this.partMeshes = orderedMeshes;
        if (this.fallbackMesh) {
          this.fallbackMesh.isVisible = false;
        }
      }
    } catch (err) {
      console.warn('[RoadTrafficRenderer] Falling back to simple box cars:', err);
    }
  }
}
