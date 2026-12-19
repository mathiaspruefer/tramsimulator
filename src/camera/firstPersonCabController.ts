import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';

export interface FirstPersonLookState {
  /** Target yaw offset in radians relative to cab heading (unclamped full 360° look-back!) */
  targetYawRad: number;
  /** Target pitch offset in radians (clamped to -34°..+28°) */
  targetPitchRad: number;
  currentYawRad: number;
  currentPitchRad: number;
}

export interface FirstPersonCabUpdateInput {
  /** World X of the leading cab car-body center */
  readonly cabX: number;
  /** Ground local Y beneath the leading cab */
  readonly cabLocalY: number;
  /** World Z of the leading cab car-body center */
  readonly cabZ: number;
  /** Leading cab heading in radians (+Z = 0, +X = +PI/2) */
  readonly cabHeadingRad: number;
  /** Leading cab terrain pitch in radians (+ = climbing nose-up) */
  readonly cabPitchRad: number;
  /** Current tram speed in m/s (for subtle realistic rail sway) */
  readonly speedMps: number;
  /** Current master controller lever value in [-1..+1] (animates the 3D cockpit lever!) */
  readonly leverValue: number;
  /** True when emergency brake is latched */
  readonly emergencyBrakeActive: boolean;
  /** True when doors are open */
  readonly doorsOpen: boolean;
  /** Live passenger count aboard the player's tram (updates visible 3D passengers in salon!) */
  readonly passengerCount: number;
  /** Elapsed frame time in seconds */
  readonly deltaSeconds: number;
}

export const FP_MIN_PITCH_RAD = (-34 * Math.PI) / 180;
export const FP_MAX_PITCH_RAD = (28 * Math.PI) / 180;
export const FP_DEFAULT_PITCH_RAD = (-4.5 * Math.PI) / 180;

const RAIL_HEAD_HEIGHT_METERS = 0.3;
const CAB_EYE_FORWARD_OFFSET_METERS = 2.85;
const CAB_EYE_HEIGHT_ABOVE_RAIL_METERS = 2.18;

export function createInitialFirstPersonLookState(): FirstPersonLookState {
  return {
    targetYawRad: 0,
    targetPitchRad: FP_DEFAULT_PITCH_RAD,
    currentYawRad: 0,
    currentPitchRad: FP_DEFAULT_PITCH_RAD,
  };
}

export function applyFirstPersonLookDrag(
  state: FirstPersonLookState,
  deltaXPx: number,
  deltaYPx: number,
  sensitivityRadPerPx = 0.0046,
): void {
  // Natural grab-and-drag: dragging right pulls the scene right (yaw turns left),
  // dragging down pulls the view down (pitch tilts up), with full 360° look-back!
  state.targetYawRad -= deltaXPx * sensitivityRadPerPx;
  state.targetPitchRad = Math.max(
    FP_MIN_PITCH_RAD,
    Math.min(FP_MAX_PITCH_RAD, state.targetPitchRad + deltaYPx * sensitivityRadPerPx),
  );
}

export function recenterFirstPersonLook(state: FirstPersonLookState): void {
  // Wrap current yaw into (-PI, PI] so recentering always takes the shortest turn back to 0°
  const twoPi = Math.PI * 2;
  let wrapped = ((state.currentYawRad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  if (wrapped <= -Math.PI) wrapped += twoPi;
  state.currentYawRad = wrapped;
  state.targetYawRad = 0;
  state.targetPitchRad = FP_DEFAULT_PITCH_RAD;
}

export function stepFirstPersonLookSmoothing(
  state: FirstPersonLookState,
  deltaSeconds: number,
): void {
  const dt = Math.max(0, Math.min(0.1, deltaSeconds));
  const alpha = 1 - Math.exp(-16 * dt);
  state.currentYawRad += (state.targetYawRad - state.currentYawRad) * alpha;
  state.currentPitchRad += (state.targetPitchRad - state.currentPitchRad) * alpha;
}

/**
 * First-Person Tram Driver Cab Controller (Führerstand-Ansicht):
 * - Perspective camera seated inside the leading cab at authentic driver eye height
 * - Smooth mouse drag free-look (±118° yaw, -28°..+22° pitch) + double-click/R recenter
 * - Dedicated 3D interior driver's booth (dashboard desk, animated 3D Sollwertgeber lever,
 *   glowing IBIS & pilot LEDs, windshield A-pillars, sun visor, wipers, exterior wing mirrors)
 * - Atmospheric horizon sky dome & distance fog active ONLY in First-Person Mode so
 *   forward-only tile streaming looks seamless and believable at 60 FPS!
 */
export class FirstPersonCabController {
  public readonly camera: FreeCamera;
  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly lookState: FirstPersonLookState = createInitialFirstPersonLookState();

  private readonly cabRoot: TransformNode;
  private readonly leverPivot: TransformNode;
  private readonly skyDome: Mesh;
  private readonly skyDayTex: DynamicTexture;
  private readonly skyNightTex: DynamicTexture;
  private readonly skyMat: StandardMaterial;
  private readonly dashScreenMat: StandardMaterial;
  private readonly lampDoorMat: StandardMaterial;
  private readonly lampBrakeMat: StandardMaterial;
  private readonly salonLightMat: StandardMaterial;
  private readonly passengerSlots: Array<{
    readonly root: TransformNode;
    readonly isStanding: boolean;
    readonly phaseOffset: number;
  }> = [];
  private readonly cabMaterials: StandardMaterial[] = [];
  private readonly cabMeshes: Mesh[] = [];
  private lastVisiblePassengerSlots = -1;

  private active = false;
  private nightBlend = 0;
  private isDragging = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private railSwayPhase = 0;

  public constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.scene = scene;
    this.canvas = canvas;

    this.camera = new FreeCamera('gera_first_person_cab_camera', Vector3.Zero(), scene);
    this.camera.mode = Camera.PERSPECTIVE_CAMERA;
    this.camera.fov = 1.06; // ~61° vertical panoramic cab view
    this.camera.minZ = 0.08;
    this.camera.maxZ = 1200;

    // Build Sky Dome (visible ONLY in First-Person Mode)
    this.skyDayTex = this.createSkyGradientTexture('gera_fp_sky_day', false);
    this.skyNightTex = this.createSkyGradientTexture('gera_fp_sky_night', true);
    this.skyMat = new StandardMaterial('gera_fp_sky_mat', scene);
    this.skyMat.emissiveTexture = this.skyDayTex;
    this.skyMat.emissiveColor = Color3.Black();
    this.skyMat.diffuseColor = Color3.Black();
    this.skyMat.specularColor = Color3.Black();
    this.skyMat.disableLighting = true;
    this.skyMat.backFaceCulling = false;
    this.skyMat.fogEnabled = false;

    this.skyDome = CreateSphere(
      'gera_fp_sky_dome',
      { diameter: 1500, segments: 20, sideOrientation: Mesh.BACKSIDE },
      scene,
    );
    this.skyDome.material = this.skyMat;
    this.skyDome.isPickable = false;
    this.skyDome.isVisible = false;

    // Build 3D Driver's Booth Interior (Führerstand)
    this.cabRoot = new TransformNode('gera_fp_cab_root', scene);
    const { leverPivot, dashScreenMat, lampDoorMat, lampBrakeMat, salonLightMat } =
      this.buildDriverBoothInterior();
    this.leverPivot = leverPivot;
    this.dashScreenMat = dashScreenMat;
    this.lampDoorMat = lampDoorMat;
    this.lampBrakeMat = lampBrakeMat;
    this.salonLightMat = salonLightMat;
    this.cabRoot.setEnabled(false);

    this.attachInputListeners();
  }

  public isActive(): boolean {
    return this.active;
  }

  public setActive(nextActive: boolean): void {
    if (this.active === nextActive) return;
    this.active = nextActive;
    this.isDragging = false;
    this.activePointerId = null;

    this.cabRoot.setEnabled(nextActive);
    this.skyDome.isVisible = nextActive;

    if (nextActive) {
      recenterFirstPersonLook(this.lookState);
      this.lookState.currentYawRad = 0;
      this.lookState.currentPitchRad = FP_DEFAULT_PITCH_RAD;
      this.scene.activeCamera = this.camera;
      this.applyHorizonFog();
    } else {
      this.scene.fogMode = Scene.FOGMODE_NONE;
    }
  }

  public recenterLook(): void {
    recenterFirstPersonLook(this.lookState);
  }

  public getLookYawOffsetRad(): number {
    return this.lookState.currentYawRad;
  }

  public setNightBlend(nightBlend: number): void {
    this.nightBlend = Math.max(0, Math.min(1, nightBlend));
    this.skyMat.emissiveTexture = this.nightBlend > 0.45 ? this.skyNightTex : this.skyDayTex;
    this.dashScreenMat.emissiveColor.set(
      0.85 + 0.15 * this.nightBlend,
      0.62 + 0.14 * this.nightBlend,
      0.16 + 0.08 * this.nightBlend,
    );
    this.salonLightMat.emissiveColor.set(
      0.72 + 0.26 * this.nightBlend,
      0.70 + 0.22 * this.nightBlend,
      0.62 + 0.14 * this.nightBlend,
    );
    if (this.active) {
      this.applyHorizonFog();
    }
  }

  public update(input: FirstPersonCabUpdateInput): void {
    if (!this.active) return;

    stepFirstPersonLookSmoothing(this.lookState, input.deltaSeconds);

    // Subtle realistic steel-rail suspension micro-sway when moving
    if (input.speedMps > 0.25) {
      this.railSwayPhase += input.deltaSeconds * (2.6 + input.speedMps * 0.48);
    }
    const swayAmp = Math.min(1, input.speedMps / 10) * 0.008;
    const swayY = Math.sin(this.railSwayPhase * 2.1) * swayAmp;
    const swayRoll = Math.sin(this.railSwayPhase) * swayAmp * 0.55;

    // Position the 3D booth right on the leading cab's exact rail-locked pose
    const fx = Math.sin(input.cabHeadingRad);
    const fz = Math.cos(input.cabHeadingRad);
    const eyeX = input.cabX + fx * CAB_EYE_FORWARD_OFFSET_METERS;
    const eyeZ = input.cabZ + fz * CAB_EYE_FORWARD_OFFSET_METERS;
    const eyeY =
      input.cabLocalY + RAIL_HEAD_HEIGHT_METERS + CAB_EYE_HEIGHT_ABOVE_RAIL_METERS + swayY;

    this.cabRoot.position.set(eyeX, eyeY, eyeZ);
    this.cabRoot.rotation.set(-input.cabPitchRad, input.cabHeadingRad, swayRoll);

    // Animate physical 3D Sollwertgeber lever & cockpit LEDs inside the booth
    const effectiveLever = input.emergencyBrakeActive ? -1 : input.leverValue;
    this.leverPivot.rotation.x = effectiveLever * 0.52;
    this.lampDoorMat.emissiveColor.set(
      input.doorsOpen ? 0.98 : 0.1,
      input.doorsOpen ? 0.68 : 0.45,
      input.doorsOpen ? 0.12 : 0.18,
    );
    this.lampBrakeMat.emissiveColor.set(
      input.emergencyBrakeActive ? 1.0 : effectiveLever < -0.05 ? 0.92 : 0.12,
      input.emergencyBrakeActive ? 0.14 : effectiveLever < -0.05 ? 0.54 : 0.08,
      0.06,
    );

    // Sync visible 3D passengers in the rear salon with live tram passengerCount
    const desiredVisible =
      input.passengerCount <= 0
        ? 0
        : Math.min(this.passengerSlots.length, Math.max(2, Math.round(input.passengerCount * 0.45)));
    if (desiredVisible !== this.lastVisiblePassengerSlots) {
      this.lastVisiblePassengerSlots = desiredVisible;
      for (let i = 0; i < this.passengerSlots.length; i++) {
        this.passengerSlots[i]!.root.setEnabled(i < desiredVisible);
      }
    }
    // Subtle natural standing passenger sway while the tram rolls
    if (input.speedMps > 0.3) {
      const standSway = Math.min(0.045, input.speedMps * 0.004);
      for (let i = 0; i < desiredVisible; i++) {
        const slot = this.passengerSlots[i]!;
        if (slot.isStanding) {
          slot.root.rotation.z = Math.sin(this.railSwayPhase * 0.9 + slot.phaseOffset) * standSway;
        }
      }
    }

    // Position perspective camera inside driver's eye + apply free-look yaw & pitch
    this.camera.position.set(eyeX, eyeY, eyeZ);
    const worldYaw = input.cabHeadingRad + this.lookState.currentYawRad;
    const worldPitch = input.cabPitchRad + this.lookState.currentPitchRad;
    const cosPitch = Math.cos(worldPitch);
    const lookDirX = Math.sin(worldYaw) * cosPitch;
    const lookDirY = Math.sin(worldPitch);
    const lookDirZ = Math.cos(worldYaw) * cosPitch;

    this.camera.setTarget(new Vector3(eyeX + lookDirX * 15, eyeY + lookDirY * 15, eyeZ + lookDirZ * 15));

    // Keep sky dome centered around driver
    this.skyDome.position.set(eyeX, eyeY - 40, eyeZ);
  }

  public dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('dblclick', this.handleDoubleClick);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('blur', this.handleWindowBlur);

    for (const m of this.cabMeshes) m.dispose();
    for (const mat of this.cabMaterials) mat.dispose();
    this.skyDome.dispose();
    this.skyMat.dispose();
    this.skyDayTex.dispose();
    this.skyNightTex.dispose();
    this.cabRoot.dispose();
    this.camera.dispose();
  }

  private applyHorizonFog(): void {
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    // Soft realistic horizon perspective fog so forward-only tile streaming blends cleanly ~500–750 m ahead
    this.scene.fogDensity = 0.00175 + this.nightBlend * 0.00055;
    const r = 0.75 * (1 - this.nightBlend) + 0.05 * this.nightBlend;
    const g = 0.83 * (1 - this.nightBlend) + 0.08 * this.nightBlend;
    const b = 0.91 * (1 - this.nightBlend) + 0.14 * this.nightBlend;
    this.scene.fogColor = new Color3(r, g, b);
  }

  private createSkyGradientTexture(name: string, isNight: boolean): DynamicTexture {
    const tex = new DynamicTexture(name, { width: 512, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    if (isNight) {
      grad.addColorStop(0.0, '#040917');
      grad.addColorStop(0.36, '#0b1830');
      grad.addColorStop(0.5, '#192a46');
      grad.addColorStop(0.58, '#0c1322');
      grad.addColorStop(1.0, '#070b14');
    } else {
      grad.addColorStop(0.0, '#2a64a6');
      grad.addColorStop(0.26, '#5694cf');
      grad.addColorStop(0.45, '#9ec4e4');
      grad.addColorStop(0.52, '#cfe2f0');
      grad.addColorStop(0.62, '#a7bac9');
      grad.addColorStop(1.0, '#7c8f9e');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    if (isNight) {
      // Subtle night stars in upper hemisphere
      ctx.fillStyle = 'rgba(225, 238, 255, 0.72)';
      for (let i = 0; i < 90; i++) {
        const sx = (i * 73 + 19) % 512;
        const sy = (i * 37 + 11) % 108;
        const r = i % 5 === 0 ? 1.3 : 0.8;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Soft wispy daytime clouds above the horizon
      for (let i = 0; i < 18; i++) {
        const cx = ((i * 89 + 34) % 480) + 16;
        const cy = 54 + ((i * 29) % 54);
        const rx = 28 + ((i * 17) % 34);
        const ry = 7 + ((i * 7) % 9);
        const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
        cg.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
        cg.addColorStop(0.6, 'rgba(242, 248, 255, 0.16)');
        cg.addColorStop(1, 'rgba(242, 248, 255, 0.0)');
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1, ry / rx);
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    tex.update(true);
    return tex;
  }

  private buildDriverBoothInterior(): {
    leverPivot: TransformNode;
    dashScreenMat: StandardMaterial;
    lampDoorMat: StandardMaterial;
    lampBrakeMat: StandardMaterial;
    salonLightMat: StandardMaterial;
  } {
    const makeCabMat = (name: string, diff: Color3, emissive = Color3.Black()): StandardMaterial => {
      const mat = new StandardMaterial(name, this.scene);
      mat.diffuseColor = diff;
      mat.emissiveColor = emissive;
      mat.specularColor = new Color3(0.18, 0.2, 0.22);
      mat.fogEnabled = false;
      this.cabMaterials.push(mat);
      return mat;
    };

    const consoleMat = makeCabMat('fp_console_dark', new Color3(0.14, 0.16, 0.19), new Color3(0.03, 0.035, 0.04));
    const pillarMat = makeCabMat('fp_pillar_anthracite', new Color3(0.1, 0.11, 0.13), new Color3(0.02, 0.02, 0.025));
    const trimMetalMat = makeCabMat('fp_trim_steel', new Color3(0.48, 0.52, 0.56), new Color3(0.05, 0.055, 0.06));
    const visorMat = makeCabMat('fp_sun_visor', new Color3(0.08, 0.1, 0.12));
    visorMat.alpha = 0.72;
    const mirrorGlassMat = makeCabMat('fp_mirror_glass', new Color3(0.55, 0.64, 0.72), new Color3(0.14, 0.17, 0.2));
    const dashScreenMat = makeCabMat('fp_ibis_screen', new Color3(0.18, 0.14, 0.05), new Color3(0.92, 0.68, 0.18));
    const lampDoorMat = makeCabMat('fp_lamp_door', new Color3(0.2, 0.2, 0.2), new Color3(0.1, 0.45, 0.18));
    const lampBrakeMat = makeCabMat('fp_lamp_brake', new Color3(0.2, 0.1, 0.1), new Color3(0.12, 0.08, 0.06));
    const ebrakeMat = makeCabMat('fp_ebrake_red', new Color3(0.86, 0.14, 0.12), new Color3(0.24, 0.04, 0.03));

    const addPart = (
      name: string,
      dims: [number, number, number],
      pos: [number, number, number],
      mat: StandardMaterial,
      rot: [number, number, number] = [0, 0, 0],
      parent: TransformNode = this.cabRoot,
    ): Mesh => {
      const m = CreateBox(name, { width: dims[0], height: dims[1], depth: dims[2] }, this.scene);
      m.position.set(pos[0], pos[1], pos[2]);
      m.rotation.set(rot[0], rot[1], rot[2]);
      m.material = mat;
      m.parent = parent;
      m.isPickable = false;
      this.cabMeshes.push(m);
      return m;
    };

    // 1. Main angled German tram dashboard desk (Fahrerpult) below windshield
    addPart('fp_desk_main', [2.16, 0.24, 0.62], [0, -0.68, 0.88], consoleMat, [0.18, 0, 0]);
    addPart('fp_desk_lip', [2.18, 0.06, 0.12], [0, -0.54, 1.16], pillarMat);
    addPart('fp_desk_lower', [2.12, 0.56, 0.42], [0, -1.04, 0.94], pillarMat);
    // Side console armrests (left & right inside booth)
    addPart('fp_side_l', [0.22, 0.24, 1.15], [-0.98, -0.66, 0.28], consoleMat);
    addPart('fp_side_r', [0.22, 0.24, 1.15], [0.98, -0.66, 0.28], consoleMat);

    // 2. Physical 3D Master Controller Lever (Sollwertgeber) on left desk
    addPart('fp_lever_slot', [0.1, 0.03, 0.28], [-0.52, -0.53, 0.78], pillarMat, [0.18, 0, 0]);
    const leverPivot = new TransformNode('fp_lever_pivot', this.scene);
    leverPivot.parent = this.cabRoot;
    leverPivot.position.set(-0.52, -0.56, 0.78);
    const stalk = CreateCylinder('fp_lever_stalk', { height: 0.22, diameter: 0.022, tessellation: 8 }, this.scene);
    stalk.position.set(0, 0.11, 0);
    stalk.material = trimMetalMat;
    stalk.parent = leverPivot;
    stalk.isPickable = false;
    this.cabMeshes.push(stalk);
    const handle = CreateCylinder(
      'fp_lever_handle',
      { height: 0.14, diameter: 0.042, tessellation: 10 },
      this.scene,
    );
    handle.position.set(0, 0.22, 0);
    handle.rotation.z = Math.PI / 2;
    handle.material = pillarMat;
    handle.parent = leverPivot;
    handle.isPickable = false;
    this.cabMeshes.push(handle);

    // 3. Glowing dashboard IBIS display, speedometer cowl, pilot LEDs & red Not-Aus mushroom
    addPart('fp_tacho_hood', [0.42, 0.16, 0.22], [0.0, -0.49, 0.92], pillarMat, [0.28, 0, 0]);
    addPart('fp_ibis_glow', [0.28, 0.11, 0.02], [0.42, -0.5, 0.88], dashScreenMat, [0.45, -0.22, 0]);
    addPart('fp_led_door', [0.07, 0.03, 0.04], [-0.14, -0.54, 0.83], lampDoorMat, [0.18, 0, 0]);
    addPart('fp_led_brake', [0.07, 0.03, 0.04], [-0.04, -0.54, 0.83], lampBrakeMat, [0.18, 0, 0]);
    const ebrakeCap = CreateCylinder('fp_ebrake_cap', { height: 0.05, diameter: 0.085, tessellation: 12 }, this.scene);
    ebrakeCap.position.set(0.68, -0.53, 0.78);
    ebrakeCap.material = ebrakeMat;
    ebrakeCap.parent = this.cabRoot;
    ebrakeCap.isPickable = false;
    this.cabMeshes.push(ebrakeCap);

    // 4. Panoramic Windshield A-Pillars, Roof Header, Sun Visor & Parked Wiper Blades
    addPart('fp_pillar_fl', [0.09, 1.38, 0.11], [-1.06, 0.04, 1.12], pillarMat, [-0.16, 0, 0]);
    addPart('fp_pillar_fr', [0.09, 1.38, 0.11], [1.06, 0.04, 1.12], pillarMat, [-0.16, 0, 0]);
    addPart('fp_roof_header', [2.22, 0.24, 0.45], [0, 0.68, 0.94], pillarMat);
    addPart('fp_roof_cap', [2.22, 0.08, 1.65], [0, 0.76, 0.12], consoleMat);
    addPart('fp_sun_visor', [0.96, 0.16, 0.02], [0, 0.52, 1.02], visorMat, [0.22, 0, 0]);
    // Side cab rear pillars + glass cab partition (unobstructed view all the way back into the passenger salon!)
    addPart('fp_pillar_bl', [0.09, 1.48, 0.11], [-1.08, 0.02, -0.58], pillarMat);
    addPart('fp_pillar_br', [0.09, 1.48, 0.11], [1.08, 0.02, -0.58], pillarMat);
    // Half-height cab partition behind driver's seat + slim glass door frame (leaving upper salon completely visible!)
    addPart('fp_cab_part_low', [1.46, 0.96, 0.06], [-0.32, -1.14, -0.62], consoleMat);
    addPart('fp_cab_part_post', [0.06, 2.34, 0.06], [0.42, -0.44, -0.62], trimMetalMat);
    const partitionGlassMat = makeCabMat('fp_cab_part_glass', new Color3(0.45, 0.56, 0.66), new Color3(0.06, 0.08, 0.1));
    partitionGlassMat.alpha = 0.14;
    addPart('fp_cab_part_glass_pane', [1.42, 1.15, 0.02], [-0.32, -0.06, -0.62], partitionGlassMat);
    // Subtle parked twin windshield wiper blades at bottom of glass
    addPart('fp_wiper_l', [0.58, 0.022, 0.022], [-0.36, -0.46, 1.24], pillarMat, [0, 0, 0.06]);
    addPart('fp_wiper_r', [0.58, 0.022, 0.022], [0.36, -0.46, 1.24], pillarMat, [0, 0, -0.06]);

    // 5. Exterior Left & Right Rearview Wing Mirrors (visible through side windows!)
    for (const sx of [-1, 1]) {
      addPart(`fp_mir_arm_${sx}`, [0.26, 0.03, 0.03], [sx * 1.18, 0.14, 0.96], pillarMat);
      addPart(`fp_mir_box_${sx}`, [0.06, 0.32, 0.14], [sx * 1.32, 0.04, 0.94], pillarMat);
      addPart(`fp_mir_gl_${sx}`, [0.02, 0.28, 0.12], [sx * 1.3, 0.04, 0.87], mirrorGlassMat);
    }

    // 6. Full 16.5 m Illuminated 3D Tram Passenger Salon (Fahrgastraum) visible when looking 180° back!
    const salonFloorMat = makeCabMat('fp_salon_floor', new Color3(0.24, 0.26, 0.29), new Color3(0.05, 0.055, 0.06));
    const salonWallMat = makeCabMat('fp_salon_wall', new Color3(0.84, 0.85, 0.83), new Color3(0.14, 0.14, 0.14));
    const salonCeilingMat = makeCabMat('fp_salon_ceiling', new Color3(0.9, 0.91, 0.89), new Color3(0.2, 0.2, 0.19));
    const salonLightMat = makeCabMat('fp_salon_led', new Color3(0.98, 0.96, 0.88), new Color3(0.75, 0.72, 0.62));
    const gvbYellowMat = makeCabMat('fp_gvb_pole_yellow', new Color3(0.96, 0.74, 0.08), new Color3(0.18, 0.13, 0.02));
    const gvbSeatBlueMat = makeCabMat('fp_gvb_seat_blue', new Color3(0.12, 0.29, 0.56), new Color3(0.04, 0.08, 0.15));
    const gvbSeatShellMat = makeCabMat('fp_gvb_seat_shell', new Color3(0.32, 0.35, 0.39), new Color3(0.05, 0.055, 0.06));
    const bellowsMat = makeCabMat('fp_salon_bellows', new Color3(0.16, 0.17, 0.19), new Color3(0.03, 0.03, 0.035));
    const fisScreenMat = makeCabMat('fp_salon_fis', new Color3(0.08, 0.1, 0.14), new Color3(0.85, 0.58, 0.14));

    // Continuous low-floor aisle + ceiling + twin LED light strips (-0.65 m back to -16.8 m)
    addPart('fp_salon_floor_mesh', [2.26, 0.08, 16.2], [0, -1.64, -8.72], salonFloorMat);
    addPart('fp_salon_ceiling_mesh', [2.24, 0.08, 16.2], [0, 0.76, -8.72], salonCeilingMat);
    addPart('fp_salon_led_l', [0.16, 0.03, 15.6], [-0.46, 0.71, -8.72], salonLightMat);
    addPart('fp_salon_led_r', [0.16, 0.03, 15.6], [0.46, 0.71, -8.72], salonLightMat);

    // Side walls with genuine open panoramic window cutouts so Gera scrolls past outside!
    for (const sx of [-1, 1]) {
      // Lower wainscot panel below windows + upper cantrail above windows
      addPart(`fp_salon_low_${sx}`, [0.09, 0.96, 16.2], [sx * 1.12, -1.16, -8.72], salonWallMat);
      addPart(`fp_salon_top_${sx}`, [0.11, 0.28, 16.2], [sx * 1.12, 0.60, -8.72], salonWallMat);
      // Slim vertical window mullions every ~2.0 m
      for (let z = -2.2; z >= -16.4; z -= 2.02) {
        addPart(`fp_salon_mull_${sx}_${z.toFixed(1)}`, [0.08, 1.24, 0.13], [sx * 1.12, -0.14, z], pillarMat);
      }
      // Overhead continuous yellow passenger grab rail running down both sides of the aisle
      const topRail = CreateCylinder(
        `fp_salon_overrail_${sx}`,
        { height: 15.4, diameter: 0.036, tessellation: 8 },
        this.scene,
      );
      topRail.position.set(sx * 0.44, 0.44, -8.7);
      topRail.rotation.x = Math.PI / 2;
      topRail.material = gvbYellowMat;
      topRail.parent = this.cabRoot;
      topRail.isPickable = false;
      this.cabMeshes.push(topRail);
    }

    // Articulation bellows (Faltenbalg) framing the mid-car joint at z = -8.2 m
    for (let r = 0; r < 4; r++) {
      const bz = -7.75 - r * 0.32;
      addPart(`fp_bellows_l_${r}`, [0.18, 2.34, 0.14], [-1.05, -0.44, bz], bellowsMat);
      addPart(`fp_bellows_r_${r}`, [0.18, 2.34, 0.14], [1.05, -0.44, bz], bellowsMat);
      addPart(`fp_bellows_t_${r}`, [2.22, 0.16, 0.14], [0, 0.66, bz], bellowsMat);
    }

    // Rear bulkhead frame at z = -16.8 m with open rear window so the street behind recedes cleanly!
    addPart('fp_rear_low', [2.24, 1.02, 0.12], [0, -1.12, -16.8], salonWallMat);
    addPart('fp_rear_top', [2.24, 0.34, 0.12], [0, 0.58, -16.8], salonWallMat);
    addPart('fp_rear_pil_l', [0.22, 1.26, 0.12], [-1.02, -0.14, -16.8], pillarMat);
    addPart('fp_rear_pil_r', [0.22, 1.26, 0.12], [1.02, -0.14, -16.8], pillarMat);

    // Overhead interior Passenger Information Display (FIS: Nächster Halt) suspended near front of salon
    addPart('fp_fis_box', [0.84, 0.22, 0.08], [0, 0.46, -2.35], pillarMat);
    addPart('fp_fis_face', [0.76, 0.14, 0.02], [0, 0.46, -2.30], fisScreenMat);

    // Yellow vertical grab poles (Haltestangen) along the center aisle & door vestibules
    const poleCoords: Array<[number, number]> = [
      [-0.46, -1.45],
      [0.46, -1.45],
      [-0.46, -4.6],
      [0.46, -4.6],
      [-0.46, -6.9],
      [0.46, -6.9],
      [-0.46, -9.8],
      [0.46, -9.8],
      [-0.46, -12.9],
      [0.46, -12.9],
      [-0.46, -15.4],
      [0.46, -15.4],
    ];
    for (let i = 0; i < poleCoords.length; i++) {
      const [px, pz] = poleCoords[i]!;
      const pole = CreateCylinder(
        `fp_salon_pole_${i}`,
        { height: 2.32, diameter: 0.04, tessellation: 8 },
        this.scene,
      );
      pole.position.set(px, -0.44, pz);
      pole.material = gvbYellowMat;
      pole.parent = this.cabRoot;
      pole.isPickable = false;
      this.cabMeshes.push(pole);
    }

    // Authentic GVB Royal-Blue Tram Seats along left & right walls
    interface SeatAnchor {
      readonly x: number;
      readonly z: number;
      readonly facingDir: 1 | -1; // +1 faces forward (+Z), -1 faces rear (-Z)
    }
    const seatAnchors: SeatAnchor[] = [];
    const seatRowsZ = [-1.9, -3.15, -4.95, -6.15, -10.1, -11.35, -13.1, -14.35, -15.65];
    for (let r = 0; r < seatRowsZ.length; r++) {
      const rz = seatRowsZ[r]!;
      const facingDir: 1 | -1 = r % 2 === 0 ? 1 : -1;
      for (const sx of [-1, 1]) {
        const seatX = sx * 0.78;
        seatAnchors.push({ x: seatX, z: rz, facingDir });
        // Pedestal, blue cushion, angled backrest
        addPart(`fp_seat_ped_${r}_${sx}`, [0.12, 0.42, 0.14], [seatX, -1.39, rz], gvbSeatShellMat);
        addPart(`fp_seat_cush_${r}_${sx}`, [0.46, 0.09, 0.44], [seatX, -1.14, rz], gvbSeatBlueMat);
        addPart(
          `fp_seat_back_${r}_${sx}`,
          [0.46, 0.56, 0.08],
          [seatX, -0.84, rz - facingDir * 0.2],
          gvbSeatBlueMat,
          [-facingDir * 0.14, 0, 0],
        );
        addPart(
          `fp_seat_shell_${r}_${sx}`,
          [0.47, 0.54, 0.03],
          [seatX, -0.84, rz - facingDir * 0.24],
          gvbSeatShellMat,
          [-facingDir * 0.14, 0, 0],
        );
      }
    }

    // 7. Live 3D Passengers inside the Salon (16 seated + 8 standing = 24 slots synced to passengerCount!)
    const coatColors = [
      new Color3(0.22, 0.34, 0.54), // Denim navy
      new Color3(0.68, 0.22, 0.2),  // Burgundy coat
      new Color3(0.24, 0.44, 0.3),  // Olive parka
      new Color3(0.76, 0.56, 0.22), // Mustard jacket
      new Color3(0.32, 0.32, 0.36), // Charcoal blazer
      new Color3(0.58, 0.38, 0.48), // Plum cardigan
      new Color3(0.78, 0.76, 0.72), // Cream coat
      new Color3(0.18, 0.48, 0.52), // Teal jacket
    ];
    const coatMats = coatColors.map((c, idx) =>
      makeCabMat(`fp_pax_coat_${idx}`, c, c.scale(0.16)),
    );
    const pantsMat = makeCabMat('fp_pax_pants', new Color3(0.16, 0.18, 0.24), new Color3(0.03, 0.035, 0.045));
    const skinMats = [
      makeCabMat('fp_pax_skin_0', new Color3(0.88, 0.72, 0.6), new Color3(0.12, 0.09, 0.07)),
      makeCabMat('fp_pax_skin_1', new Color3(0.76, 0.58, 0.45), new Color3(0.1, 0.075, 0.06)),
      makeCabMat('fp_pax_skin_2', new Color3(0.56, 0.39, 0.29), new Color3(0.08, 0.055, 0.04)),
    ];
    const hairMats = [
      makeCabMat('fp_pax_hair_0', new Color3(0.15, 0.12, 0.1), new Color3(0.02, 0.015, 0.01)),
      makeCabMat('fp_pax_hair_1', new Color3(0.45, 0.3, 0.18), new Color3(0.05, 0.035, 0.02)),
      makeCabMat('fp_pax_hair_2', new Color3(0.68, 0.56, 0.34), new Color3(0.08, 0.065, 0.04)),
    ];

    const addSalonPassenger = (
      idx: number,
      x: number,
      z: number,
      yaw: number,
      isStanding: boolean,
    ): void => {
      const pRoot = new TransformNode(`fp_pax_slot_${idx}`, this.scene);
      pRoot.parent = this.cabRoot;
      pRoot.position.set(x, -1.6, z);
      pRoot.rotation.y = yaw;

      const coatMat = coatMats[idx % coatMats.length]!;
      const skinMat = skinMats[idx % skinMats.length]!;
      const hairMat = hairMats[(idx * 2) % hairMats.length]!;

      const addPBox = (
        suffix: string,
        sz: [number, number, number],
        pos: [number, number, number],
        mat: StandardMaterial,
      ): void => {
        const m = CreateBox(
          `fp_pax_${idx}_${suffix}`,
          { width: sz[0], height: sz[1], depth: sz[2] },
          this.scene,
        );
        m.position.set(pos[0], pos[1], pos[2]);
        m.material = mat;
        m.parent = pRoot;
        m.isPickable = false;
        this.cabMeshes.push(m);
      };

      const head = CreateSphere(`fp_pax_${idx}_head`, { diameter: 0.23, segments: 8 }, this.scene);
      const hair = CreateSphere(`fp_pax_${idx}_hair`, { diameter: 0.245, segments: 8 }, this.scene);
      head.material = skinMat;
      hair.material = hairMat;
      head.parent = pRoot;
      hair.parent = pRoot;
      head.isPickable = false;
      hair.isPickable = false;
      this.cabMeshes.push(head, hair);

      if (isStanding) {
        // Standing commuter (~1.72 m tall) holding grab pole
        addPBox('legs', [0.28, 0.82, 0.18], [0, 0.41, 0], pantsMat);
        addPBox('torso', [0.36, 0.56, 0.22], [0, 1.1, 0], coatMat);
        addPBox('arm_l', [0.1, 0.46, 0.1], [-0.23, 1.06, 0.05], coatMat);
        addPBox('arm_r', [0.1, 0.46, 0.1], [0.23, 1.18, 0.12], coatMat);
        head.position.set(0, 1.52, 0.01);
        hair.position.set(0, 1.56, -0.02);
      } else {
        // Seated commuter on GVB blue bench
        addPBox('thighs', [0.3, 0.14, 0.4], [0, 0.54, 0.12], pantsMat);
        addPBox('shins', [0.26, 0.44, 0.14], [0, 0.24, 0.28], pantsMat);
        addPBox('torso', [0.35, 0.54, 0.22], [0, 0.86, -0.04], coatMat);
        addPBox('arm_l', [0.09, 0.36, 0.1], [-0.22, 0.78, 0.04], coatMat);
        addPBox('arm_r', [0.09, 0.36, 0.1], [0.22, 0.78, 0.04], coatMat);
        head.position.set(0, 1.26, -0.02);
        hair.position.set(0, 1.30, -0.05);
      }

      pRoot.setEnabled(false);
      this.passengerSlots.push({ root: pRoot, isStanding, phaseOffset: idx * 1.37 });
    };

    // Interleave seated & standing passengers from front to rear so even small loads (10–20 pax) look lively!
    const seatOrder = [0, 3, 1, 5, 2, 7, 4, 9, 6, 11, 8, 13, 10, 15, 12, 14];
    const standingSpots: Array<[number, number, number]> = [
      [0.24, -2.45, Math.PI * 0.85],
      [-0.22, -4.15, -Math.PI * 0.4],
      [0.26, -6.75, Math.PI * 0.6],
      [-0.24, -9.45, Math.PI * 0.35],
      [0.22, -12.45, -Math.PI * 0.75],
      [-0.25, -14.95, Math.PI * 0.5],
      [0.05, -3.75, Math.PI],
      [-0.08, -10.8, 0.2],
    ];
    let slotIdx = 0;
    for (let i = 0; i < seatOrder.length; i++) {
      const a = seatAnchors[seatOrder[i]!]!;
      addSalonPassenger(slotIdx++, a.x, a.z, a.facingDir > 0 ? 0 : Math.PI, false);
      if (i % 2 === 1 && standingSpots.length > 0) {
        const sp = standingSpots.shift()!;
        addSalonPassenger(slotIdx++, sp[0], sp[1], sp[2], true);
      }
    }
    while (standingSpots.length > 0) {
      const sp = standingSpots.shift()!;
      addSalonPassenger(slotIdx++, sp[0], sp[1], sp[2], true);
    }

    return { leverPivot, dashScreenMat, lampDoorMat, lampBrakeMat, salonLightMat };
  }

  private attachInputListeners(): void {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('dblclick', this.handleDoubleClick);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.active) return;
    if (event.button === 0 || event.button === 2) {
      this.isDragging = true;
      this.activePointerId = event.pointerId;
      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;
      this.canvas.style.cursor = 'grabbing';
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {
        // ignore in synthetic tests
      }
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.active || !this.isDragging) return;
    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    applyFirstPersonLookDrag(this.lookState, dx, dy);
  };

  private readonly handlePointerUp = (): void => {
    if (!this.isDragging) return;
    if (this.activePointerId !== null) {
      try {
        this.canvas.releasePointerCapture(this.activePointerId);
      } catch {
        // ignore
      }
      this.activePointerId = null;
    }
    this.isDragging = false;
    this.canvas.style.cursor = 'grab';
  };

  private readonly handleDoubleClick = (): void => {
    if (!this.active) return;
    this.recenterLook();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (event.code === 'KeyR') {
      this.recenterLook();
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.isDragging = false;
    this.activePointerId = null;
  };
}
