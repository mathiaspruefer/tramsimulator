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
  /** Target yaw offset in radians relative to cab heading (clamped to ±118°) */
  targetYawRad: number;
  /** Target pitch offset in radians (clamped to -28°..+22°) */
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
  /** Elapsed frame time in seconds */
  readonly deltaSeconds: number;
}

export const FP_MAX_YAW_RAD = (118 * Math.PI) / 180;
export const FP_MIN_PITCH_RAD = (-28 * Math.PI) / 180;
export const FP_MAX_PITCH_RAD = (22 * Math.PI) / 180;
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
  state.targetYawRad = Math.max(
    -FP_MAX_YAW_RAD,
    Math.min(FP_MAX_YAW_RAD, state.targetYawRad + deltaXPx * sensitivityRadPerPx),
  );
  state.targetPitchRad = Math.max(
    FP_MIN_PITCH_RAD,
    Math.min(FP_MAX_PITCH_RAD, state.targetPitchRad - deltaYPx * sensitivityRadPerPx),
  );
}

export function recenterFirstPersonLook(state: FirstPersonLookState): void {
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
  private readonly cabMaterials: StandardMaterial[] = [];
  private readonly cabMeshes: Mesh[] = [];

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
    const { leverPivot, dashScreenMat, lampDoorMat, lampBrakeMat } = this.buildDriverBoothInterior();
    this.leverPivot = leverPivot;
    this.dashScreenMat = dashScreenMat;
    this.lampDoorMat = lampDoorMat;
    this.lampBrakeMat = lampBrakeMat;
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
    // Side cab rear pillars (visible when turning head left/right inside booth!)
    addPart('fp_pillar_bl', [0.1, 1.44, 0.14], [-1.08, 0.04, -0.45], pillarMat);
    addPart('fp_pillar_br', [0.1, 1.44, 0.14], [1.08, 0.04, -0.45], pillarMat);
    addPart('fp_back_bulkhead', [2.2, 1.6, 0.08], [0, -0.05, -0.68], consoleMat);
    // Subtle parked twin windshield wiper blades at bottom of glass
    addPart('fp_wiper_l', [0.58, 0.022, 0.022], [-0.36, -0.46, 1.24], pillarMat, [0, 0, 0.06]);
    addPart('fp_wiper_r', [0.58, 0.022, 0.022], [0.36, -0.46, 1.24], pillarMat, [0, 0, -0.06]);

    // 5. Exterior Left & Right Rearview Wing Mirrors (visible through side windows!)
    for (const sx of [-1, 1]) {
      addPart(`fp_mir_arm_${sx}`, [0.26, 0.03, 0.03], [sx * 1.18, 0.14, 0.96], pillarMat);
      addPart(`fp_mir_box_${sx}`, [0.06, 0.32, 0.14], [sx * 1.32, 0.04, 0.94], pillarMat);
      addPart(`fp_mir_gl_${sx}`, [0.02, 0.28, 0.12], [sx * 1.3, 0.04, 0.87], mirrorGlassMat);
    }

    return { leverPivot, dashScreenMat, lampDoorMat, lampBrakeMat };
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
