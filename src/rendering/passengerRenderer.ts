import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { StationPassengerAgent } from '../transit/stationPassengerSimulation';
import type { ElevationGrid } from '../world/elevationGrid';

/**
 * 12 authentic European commuter coat & jacket RGB colors for visual variety.
 */
const COAT_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [0.18, 0.28, 0.46], // Navy coat
  [0.58, 0.2, 0.24], // Burgundy jacket
  [0.24, 0.36, 0.26], // Forest parka
  [0.76, 0.58, 0.22], // Mustard coat
  [0.32, 0.34, 0.38], // Charcoal blazer
  [0.72, 0.66, 0.56], // Camel trench
  [0.2, 0.44, 0.48], // Petrol teal jacket
  [0.64, 0.34, 0.2], // Rust autumn parka
  [0.44, 0.26, 0.44], // Plum coat
  [0.26, 0.42, 0.62], // Denim blue
  [0.82, 0.8, 0.76], // Cream sweater / jacket
  [0.42, 0.46, 0.32], // Olive field jacket
];

const SKIN_HEAD_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [0.88, 0.73, 0.62],
  [0.82, 0.65, 0.52],
  [0.92, 0.78, 0.68],
  [0.68, 0.5, 0.38],
  [0.76, 0.58, 0.46],
];

const PLATFORM_TOP_OFFSET_METERS = 0.52;
const RENDER_CULL_RADIUS_METERS = 340;
const MAX_VISIBLE_PASSENGERS = 360;

/**
 * High-performance GPU-instanced 3D pedestrian renderer for Gera tram stations:
 * Renders up to 360 animated commuters (waiting, yielding, exiting, boarding) in just
 * 5 total WebGL 2 ThinInstance draw calls (torso/coat, head, left leg, right leg, contact shadow)
 * with per-person coat/skin colors and smooth walking leg-swing & stride bob animation.
 */
export class PassengerRenderer {
  private readonly elevationGrid: ElevationGrid;
  private readonly torsoMesh: Mesh;
  private readonly headMesh: Mesh;
  private readonly leftLegMesh: Mesh;
  private readonly rightLegMesh: Mesh;
  private readonly shadowMesh: Mesh;

  private readonly torsoMat: StandardMaterial;
  private readonly headMat: StandardMaterial;
  private readonly legMat: StandardMaterial;
  private readonly shadowMat: StandardMaterial;

  private readonly torsoMatrices = new Float32Array(MAX_VISIBLE_PASSENGERS * 16);
  private readonly headMatrices = new Float32Array(MAX_VISIBLE_PASSENGERS * 16);
  private readonly leftLegMatrices = new Float32Array(MAX_VISIBLE_PASSENGERS * 16);
  private readonly rightLegMatrices = new Float32Array(MAX_VISIBLE_PASSENGERS * 16);
  private readonly shadowMatrices = new Float32Array(MAX_VISIBLE_PASSENGERS * 16);

  private readonly torsoColors = new Float32Array(MAX_VISIBLE_PASSENGERS * 4);
  private readonly headColors = new Float32Array(MAX_VISIBLE_PASSENGERS * 4);

  private readonly tmpMat = new Matrix();
  private readonly tmpQuat = new Quaternion();
  private readonly tmpScale = new Vector3();
  private readonly tmpPos = new Vector3();
  private readonly shadowRot = Quaternion.RotationAxis(Vector3.Right(), Math.PI / 2);

  public constructor(scene: Scene, elevationGrid: ElevationGrid) {
    this.elevationGrid = elevationGrid;

    this.torsoMat = new StandardMaterial('gera_pax_torso_mat', scene);
    this.torsoMat.diffuseColor = Color3.White();
    this.torsoMat.specularColor = new Color3(0.08, 0.08, 0.08);

    this.headMat = new StandardMaterial('gera_pax_head_mat', scene);
    this.headMat.diffuseColor = Color3.White();
    this.headMat.specularColor = new Color3(0.06, 0.06, 0.06);

    this.legMat = new StandardMaterial('gera_pax_leg_mat', scene);
    this.legMat.diffuseColor = new Color3(0.18, 0.2, 0.24);
    this.legMat.specularColor = new Color3(0.04, 0.04, 0.04);

    this.shadowMat = new StandardMaterial('gera_pax_shadow_mat', scene);
    this.shadowMat.diffuseColor = new Color3(0.04, 0.05, 0.07);
    this.shadowMat.disableLighting = true;
    this.shadowMat.alpha = 0.28;

    this.torsoMesh = CreateBox(
      'gera_pax_torsos',
      { width: 0.44, height: 0.62, depth: 0.26 },
      scene,
    );
    this.torsoMesh.material = this.torsoMat;
    this.torsoMesh.thinInstanceRegisterAttribute('color', 4);

    this.headMesh = CreateSphere(
      'gera_pax_heads',
      { diameter: 0.29, segments: 6 },
      scene,
    );
    this.headMesh.material = this.headMat;
    this.headMesh.thinInstanceRegisterAttribute('color', 4);

    this.leftLegMesh = CreateBox(
      'gera_pax_legs_l',
      { width: 0.15, height: 0.72, depth: 0.17 },
      scene,
    );
    this.leftLegMesh.material = this.legMat;

    this.rightLegMesh = CreateBox(
      'gera_pax_legs_r',
      { width: 0.15, height: 0.72, depth: 0.17 },
      scene,
    );
    this.rightLegMesh.material = this.legMat;

    this.shadowMesh = CreateDisc(
      'gera_pax_shadows',
      { radius: 0.32, tessellation: 10 },
      scene,
    );
    this.shadowMesh.material = this.shadowMat;

    for (const m of [
      this.torsoMesh,
      this.headMesh,
      this.leftLegMesh,
      this.rightLegMesh,
      this.shadowMesh,
    ]) {
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      m.isVisible = false;
    }
  }

  public setNightBlend(nightBlend: number): void {
    const t = Math.max(0, Math.min(1, nightBlend));
    // Gentle warm station-lamp rim visibility at night so commuters never turn pitch black
    this.torsoMat.emissiveColor.set(0.14 * t, 0.12 * t, 0.09 * t);
    this.headMat.emissiveColor.set(0.16 * t, 0.13 * t, 0.1 * t);
    this.legMat.emissiveColor.set(0.06 * t, 0.05 * t, 0.05 * t);
  }

  public syncPassengers(
    passengers: readonly StationPassengerAgent[],
    cameraTargetX: number,
    cameraTargetZ: number,
  ): void {
    const cullSq = RENDER_CULL_RADIUS_METERS * RENDER_CULL_RADIUS_METERS;
    let visibleCount = 0;

    for (let i = 0; i < passengers.length && visibleCount < MAX_VISIBLE_PASSENGERS; i++) {
      const p = passengers[i]!;
      const dx = p.x - cameraTargetX;
      const dz = p.z - cameraTargetZ;
      if (dx * dx + dz * dz > cullSq) continue;

      const groundY =
        this.elevationGrid.sampleLocalY(p.x, p.z) +
        p.platformSurfaceFactor * PLATFORM_TOP_OFFSET_METERS;
      const s = p.heightScale;

      const sinYaw = Math.sin(p.facingRad);
      const cosYaw = Math.cos(p.facingRad);
      // Right vector for left/right leg hip offset
      const rightX = cosYaw;
      const rightZ = -sinYaw;

      const swing = p.isMoving ? Math.sin(p.walkPhase) * 0.42 : 0;
      const strideBob = p.isMoving ? Math.abs(Math.sin(p.walkPhase)) * 0.055 * s : 0;

      const mOff = visibleCount * 16;
      const cOff = visibleCount * 4;

      // 1. Torso / Coat
      Quaternion.FromEulerAnglesToRef(0, p.facingRad, 0, this.tmpQuat);
      this.tmpScale.set(s, s, s);
      this.tmpPos.set(p.x, groundY + 1.04 * s + strideBob, p.z);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.torsoMatrices, mOff);

      const coat = COAT_PALETTE[p.coatColorIndex % COAT_PALETTE.length]!;
      this.torsoColors[cOff] = coat[0];
      this.torsoColors[cOff + 1] = coat[1];
      this.torsoColors[cOff + 2] = coat[2];
      this.torsoColors[cOff + 3] = 1.0;

      // 2. Head
      this.tmpPos.set(p.x, groundY + 1.54 * s + strideBob, p.z);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.headMatrices, mOff);

      const skin = SKIN_HEAD_PALETTE[p.skinToneIndex % SKIN_HEAD_PALETTE.length]!;
      this.headColors[cOff] = skin[0];
      this.headColors[cOff + 1] = skin[1];
      this.headColors[cOff + 2] = skin[2];
      this.headColors[cOff + 3] = 1.0;

      // 3. Left Leg (swings forward/back while walking)
      const hipOffset = 0.115 * s;
      const legCenterY = groundY + 0.36 * s;
      const swingFwdL = Math.sin(swing) * 0.14 * s;
      Quaternion.FromEulerAnglesToRef(swing, p.facingRad, 0, this.tmpQuat);
      this.tmpPos.set(
        p.x - rightX * hipOffset + sinYaw * swingFwdL,
        legCenterY,
        p.z - rightZ * hipOffset + cosYaw * swingFwdL,
      );
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.leftLegMatrices, mOff);

      // 4. Right Leg (opposite phase)
      const swingFwdR = Math.sin(-swing) * 0.14 * s;
      Quaternion.FromEulerAnglesToRef(-swing, p.facingRad, 0, this.tmpQuat);
      this.tmpPos.set(
        p.x + rightX * hipOffset + sinYaw * swingFwdR,
        legCenterY,
        p.z + rightZ * hipOffset + cosYaw * swingFwdR,
      );
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.rightLegMatrices, mOff);

      // 5. Grounded Contact Shadow
      this.tmpScale.set(s, s, s);
      this.tmpPos.set(p.x, groundY + 0.025, p.z);
      Matrix.ComposeToRef(this.tmpScale, this.shadowRot, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.shadowMatrices, mOff);

      visibleCount++;
    }

    const show = visibleCount > 0;
    this.torsoMesh.isVisible = show;
    this.headMesh.isVisible = show;
    this.leftLegMesh.isVisible = show;
    this.rightLegMesh.isVisible = show;
    this.shadowMesh.isVisible = show;

    if (show) {
      this.torsoMesh.thinInstanceSetBuffer(
        'matrix',
        this.torsoMatrices.subarray(0, visibleCount * 16),
        16,
        false,
      );
      this.torsoMesh.thinInstanceSetBuffer(
        'color',
        this.torsoColors.subarray(0, visibleCount * 4),
        4,
        false,
      );

      this.headMesh.thinInstanceSetBuffer(
        'matrix',
        this.headMatrices.subarray(0, visibleCount * 16),
        16,
        false,
      );
      this.headMesh.thinInstanceSetBuffer(
        'color',
        this.headColors.subarray(0, visibleCount * 4),
        4,
        false,
      );

      this.leftLegMesh.thinInstanceSetBuffer(
        'matrix',
        this.leftLegMatrices.subarray(0, visibleCount * 16),
        16,
        false,
      );
      this.rightLegMesh.thinInstanceSetBuffer(
        'matrix',
        this.rightLegMatrices.subarray(0, visibleCount * 16),
        16,
        false,
      );
      this.shadowMesh.thinInstanceSetBuffer(
        'matrix',
        this.shadowMatrices.subarray(0, visibleCount * 16),
        16,
        false,
      );
    }
  }

  public dispose(): void {
    this.torsoMesh.dispose();
    this.headMesh.dispose();
    this.leftLegMesh.dispose();
    this.rightLegMesh.dispose();
    this.shadowMesh.dispose();
    this.torsoMat.dispose();
    this.headMat.dispose();
    this.legMat.dispose();
    this.shadowMat.dispose();
  }
}
