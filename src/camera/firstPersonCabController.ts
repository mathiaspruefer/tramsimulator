import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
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
  /** True when doors are open or moving */
  readonly doorsOpen: boolean;
  /** Smooth 0..1 door opening progress for animated interior plug-sliding doors */
  readonly doorOpenProgress: number;
  /** Active boarding side for interior door animation */
  readonly activeDoorSide: 'right' | 'left' | 'both' | null;
  /** Driver headlight & interior cabin lighting switch state */
  readonly lightsOn: boolean;
  /** Working windshield wipers switch state */
  readonly wipersOn?: boolean;
  /** Active weather mode for windshield raindrops / snowflakes */
  readonly weatherMode?: 'clear' | 'rain' | 'christmas';
  /** Live passenger count aboard the player's tram (updates visible 3D passengers in salon!) */
  readonly passengerCount: number;
  /** Line label (e.g. '1', '2', '3') for the live overhead FIS passenger display */
  readonly lineNumber: string;
  /** Next stop name for the live overhead FIS passenger display */
  readonly nextStopName: string;
  /** Elapsed frame time in seconds */
  readonly deltaSeconds: number;
}

export const FP_MIN_PITCH_RAD = (-34 * Math.PI) / 180;
export const FP_MAX_PITCH_RAD = (28 * Math.PI) / 180;
export const FP_DEFAULT_PITCH_RAD = (-4.5 * Math.PI) / 180;

const RAIL_HEAD_HEIGHT_METERS = 0.3;
const CAB_EYE_FORWARD_OFFSET_METERS = 2.85;
const CAB_EYE_HEIGHT_ABOVE_RAIL_METERS = 2.18;

interface InteriorDoorLeaf {
  readonly root: TransformNode;
  readonly side: 'right' | 'left';
  readonly sideSign: 1 | -1;
  readonly slideSign: 1 | -1;
  readonly baseX: number;
  readonly baseZ: number;
}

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
  let wrapped = (((state.currentYawRad + Math.PI) % twoPi) + twoPi) % twoPi - Math.PI;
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
 * - Natural non-inverted grab-drag full 360° free-look + shortest-path double-click/R recenter
 * - Blender-baked PBR textured 3D driver's booth & 16.5 m illuminated passenger salon
 * - Live animated plug-sliding passenger doors (Schwenkschiebetüren) along both sides
 * - Working driver Lights toggle controlling forward headlight beam, ceiling LEDs & dashboard backlighting
 * - Dynamic 3D clothed & textured passengers synced to live passengerCount + live FIS next-stop screen
 */
export class FirstPersonCabController {
  public readonly camera: FreeCamera;
  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly lookState: FirstPersonLookState = createInitialFirstPersonLookState();

  private readonly cabRoot: TransformNode;
  private readonly leverPivot: TransformNode;
  private readonly wiperPivotL: TransformNode;
  private readonly wiperPivotR: TransformNode;
  private readonly windshieldWeatherMesh: Mesh;
  private readonly windshieldWeatherTex: DynamicTexture;
  private readonly skyDome: Mesh;
  private readonly skyDayTex: DynamicTexture;
  private readonly skyNightTex: DynamicTexture;
  private readonly skyMat: StandardMaterial;
  private readonly dashScreenMat: StandardMaterial;
  private readonly gaugeFaceMat: StandardMaterial;
  private readonly lampDoorMat: StandardMaterial;
  private readonly lampBrakeMat: StandardMaterial;
  private readonly doorWarnLedMat: StandardMaterial;
  private readonly salonLightMat: StandardMaterial;
  private readonly salonWallMat: StandardMaterial;
  private readonly salonCeilingMat: StandardMaterial;
  private readonly salonFloorMat: StandardMaterial;
  private readonly headlightBeamMesh: Mesh;
  private readonly headlightBeamMat: StandardMaterial;
  private readonly fisTex: DynamicTexture;
  private readonly fisMat: StandardMaterial;
  private readonly interiorDoorLeaves: InteriorDoorLeaf[] = [];
  private readonly passengerSlots: Array<{
    readonly root: TransformNode;
    readonly isStanding: boolean;
    readonly phaseOffset: number;
  }> = [];
  private readonly cabMaterials: StandardMaterial[] = [];
  private readonly cabTextures: Array<Texture | DynamicTexture> = [];
  private readonly cabMeshes: Mesh[] = [];

  private active = false;
  private nightBlend = 0;
  private lightsOn = true;
  private isDragging = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private railSwayPhase = 0;
  private wiperPhase = 0;
  private wiperSweep01 = 0;
  private windshieldWeatherAccum = 0;
  private windshieldDropTimer = 0;
  private lastWeatherMode: 'clear' | 'rain' | 'christmas' = 'clear';
  private lastVisiblePassengerSlots = -1;
  private lastDoorAnimSig = '';
  private lastDoorSide: 'right' | 'left' | 'both' = 'right';
  private lastFisText = '';
  private poseInitialized = false;
  private smoothedCabX = 0;
  private smoothedCabY = 0;
  private smoothedCabZ = 0;
  private smoothedCabHeadingRad = 0;
  private smoothedCabPitchRad = 0;

  public constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.scene = scene;
    this.canvas = canvas;

    this.camera = new FreeCamera('gera_first_person_cab_camera', Vector3.Zero(), scene);
    this.camera.mode = Camera.PERSPECTIVE_CAMERA;
    this.camera.fov = 1.06; // ~61° vertical panoramic cab view
    // 0.22..850 m gives ~3.9x higher 24-bit Z-buffer precision than 0.08..1200 m (eliminates interior/track flicker!)
    this.camera.minZ = 0.22;
    this.camera.maxZ = 850;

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

    // Build 3D Driver's Booth + Textured Passenger Salon + Animated Sliding Doors + Headlight Beam
    this.cabRoot = new TransformNode('gera_fp_cab_root', scene);
    const built = this.buildDriverBoothInterior();
    this.leverPivot = built.leverPivot;
    this.wiperPivotL = built.wiperPivotL;
    this.wiperPivotR = built.wiperPivotR;
    this.windshieldWeatherMesh = built.windshieldWeatherMesh;
    this.windshieldWeatherTex = built.windshieldWeatherTex;
    this.dashScreenMat = built.dashScreenMat;
    this.gaugeFaceMat = built.gaugeFaceMat;
    this.lampDoorMat = built.lampDoorMat;
    this.lampBrakeMat = built.lampBrakeMat;
    this.doorWarnLedMat = built.doorWarnLedMat;
    this.salonLightMat = built.salonLightMat;
    this.salonWallMat = built.salonWallMat;
    this.salonCeilingMat = built.salonCeilingMat;
    this.salonFloorMat = built.salonFloorMat;
    this.headlightBeamMesh = built.headlightBeamMesh;
    this.headlightBeamMat = built.headlightBeamMat;
    this.fisTex = built.fisTex;
    this.fisMat = built.fisMat;
    this.redrawFisDisplay('1', 'Heinrichstraße');
    this.syncInteriorLighting();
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
      this.poseInitialized = false;
      recenterFirstPersonLook(this.lookState);
      this.lookState.currentYawRad = 0;
      this.lookState.currentPitchRad = FP_DEFAULT_PITCH_RAD;
      this.scene.activeCamera = this.camera;
      this.applyHorizonFog();
      this.syncInteriorLighting();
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
    this.syncInteriorLighting();
    if (this.active) {
      this.applyHorizonFog();
    }
  }

  public update(input: FirstPersonCabUpdateInput): void {
    if (!this.active) return;

    stepFirstPersonLookSmoothing(this.lookState, input.deltaSeconds);

    if (input.lightsOn !== this.lightsOn) {
      this.lightsOn = input.lightsOn;
      this.syncInteriorLighting();
    }

    // Advance gentle phase for standing passenger sway only; keep the cab & camera rock-solid (zero artificial wobble!)
    if (input.speedMps > 0.25) {
      this.railSwayPhase += input.deltaSeconds * (2.2 + input.speedMps * 0.35);
    }

    // Smooth frame-rate-independent curve damping on cab heading, pitch & position
    const dt = Math.max(0, Math.min(0.1, input.deltaSeconds));
    const jumpedFar =
      !this.poseInitialized ||
      Math.hypot(input.cabX - this.smoothedCabX, input.cabZ - this.smoothedCabZ) > 12;
    if (jumpedFar) {
      this.smoothedCabX = input.cabX;
      this.smoothedCabY = input.cabLocalY;
      this.smoothedCabZ = input.cabZ;
      this.smoothedCabHeadingRad = input.cabHeadingRad;
      this.smoothedCabPitchRad = input.cabPitchRad;
      this.poseInitialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-26 * dt);
      const angAlpha = 1 - Math.exp(-12 * dt);
      this.smoothedCabX += (input.cabX - this.smoothedCabX) * posAlpha;
      this.smoothedCabY += (input.cabLocalY - this.smoothedCabY) * posAlpha;
      this.smoothedCabZ += (input.cabZ - this.smoothedCabZ) * posAlpha;

      // Shortest-arc angular interpolation for smooth curve yaw
      let dYaw = input.cabHeadingRad - this.smoothedCabHeadingRad;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.smoothedCabHeadingRad += dYaw * angAlpha;
      this.smoothedCabPitchRad += (input.cabPitchRad - this.smoothedCabPitchRad) * angAlpha;
    }

    // Position the 3D booth & salon right on the smoothed rail-locked cab pose (zero roll wobble!)
    const fx = Math.sin(this.smoothedCabHeadingRad);
    const fz = Math.cos(this.smoothedCabHeadingRad);
    const eyeX = this.smoothedCabX + fx * CAB_EYE_FORWARD_OFFSET_METERS;
    const eyeZ = this.smoothedCabZ + fz * CAB_EYE_FORWARD_OFFSET_METERS;
    const eyeY =
      this.smoothedCabY + RAIL_HEAD_HEIGHT_METERS + CAB_EYE_HEIGHT_ABOVE_RAIL_METERS;

    this.cabRoot.position.set(eyeX, eyeY, eyeZ);
    this.cabRoot.rotation.set(-this.smoothedCabPitchRad, this.smoothedCabHeadingRad, 0);

    // Animate physical 3D Sollwertgeber lever & cockpit LEDs inside the booth
    const effectiveLever = input.emergencyBrakeActive ? -1 : input.leverValue;
    this.leverPivot.rotation.x = effectiveLever * 0.52;

    // Animate working windshield wipers (smooth continuous sweep when ON, auto-park when OFF)
    const wipersOn = Boolean(input.wipersOn);
    if (wipersOn) {
      this.wiperPhase = (this.wiperPhase + dt * 4.4) % (Math.PI * 2);
      this.wiperSweep01 = 0.5 - 0.5 * Math.cos(this.wiperPhase);
    } else if (this.wiperSweep01 > 0.004) {
      this.wiperSweep01 = Math.max(0, this.wiperSweep01 - dt * 2.4);
      this.wiperPhase = Math.acos(1 - 2 * this.wiperSweep01);
    } else {
      this.wiperSweep01 = 0;
      this.wiperPhase = 0;
    }
    // Left wiper sweeps from parked (+1.48 rad) across windshield to (-0.52 rad); right mirrors
    this.wiperPivotL.rotation.z = 1.48 - this.wiperSweep01 * 1.98;
    this.wiperPivotR.rotation.z = -1.48 + this.wiperSweep01 * 1.98;

    // Update windshield raindrops / snowflakes overlay in Rain or Christmas mode
    const weatherMode = input.weatherMode ?? 'clear';
    if (weatherMode !== this.lastWeatherMode) {
      this.lastWeatherMode = weatherMode;
      this.windshieldWeatherAccum = 0;
      this.windshieldWeatherMesh.isVisible = weatherMode !== 'clear';
      if (weatherMode !== 'clear') {
        this.redrawWindshieldWeather(weatherMode, wipersOn);
      }
    }
    if (weatherMode !== 'clear') {
      this.windshieldDropTimer += dt;
      if (this.windshieldDropTimer >= 0.09) {
        this.windshieldDropTimer = 0;
        this.windshieldWeatherAccum = Math.min(1, this.windshieldWeatherAccum + 0.08);
        this.redrawWindshieldWeather(weatherMode, wipersOn);
      }
    }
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
    const doorWarnGlow = input.doorsOpen ? 1.0 : 0.06;
    this.doorWarnLedMat.emissiveColor.set(
      0.98 * doorWarnGlow,
      0.56 * doorWarnGlow,
      0.08 * doorWarnGlow,
    );

    // Animate interior plug-sliding passenger doors (Schwenkschiebetüren), remembering side during closing slide!
    if (input.activeDoorSide !== null) {
      this.lastDoorSide = input.activeDoorSide;
    }
    const effectiveSide = input.doorOpenProgress > 0.001 ? this.lastDoorSide : input.activeDoorSide;
    const rightOpen =
      effectiveSide === 'right' || effectiveSide === 'both'
        ? Math.max(0, Math.min(1, input.doorOpenProgress))
        : 0;
    const leftOpen =
      effectiveSide === 'left' || effectiveSide === 'both'
        ? Math.max(0, Math.min(1, input.doorOpenProgress))
        : 0;
    const doorSig = `${Math.round(rightOpen * 200)}_${Math.round(leftOpen * 200)}`;
    if (doorSig !== this.lastDoorAnimSig) {
      this.lastDoorAnimSig = doorSig;
      for (const leaf of this.interiorDoorLeaves) {
        const prog = leaf.side === 'right' ? rightOpen : leftOpen;
        const popOut = 0.12 * Math.sin(Math.min(1, prog * 2.1) * (Math.PI / 2));
        const slide = 0.66 * prog;
        leaf.root.position.x = leaf.baseX + leaf.sideSign * popOut;
        leaf.root.position.z = leaf.baseZ + leaf.slideSign * slide;
      }
    }

    // Update live overhead FIS Next-Stop Display when stop or line changes
    this.redrawFisDisplay(input.lineNumber, input.nextStopName);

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
    const worldYaw = this.smoothedCabHeadingRad + this.lookState.currentYawRad;
    const worldPitch = this.smoothedCabPitchRad + this.lookState.currentPitchRad;
    const cosPitch = Math.cos(worldPitch);
    const lookDirX = Math.sin(worldYaw) * cosPitch;
    const lookDirY = Math.sin(worldPitch);
    const lookDirZ = Math.cos(worldYaw) * cosPitch;

    this.camera.setTarget(
      new Vector3(eyeX + lookDirX * 15, eyeY + lookDirY * 15, eyeZ + lookDirZ * 15),
    );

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
    for (const tex of this.cabTextures) tex.dispose();
    this.skyDome.dispose();
    this.skyMat.dispose();
    this.skyDayTex.dispose();
    this.skyNightTex.dispose();
    this.cabRoot.dispose();
    this.camera.dispose();
  }

  private syncInteriorLighting(): void {
    const lit = this.lightsOn;
    const nb = this.nightBlend;

    // 1. Forward headlight ground beam cone visible straight out the windshield!
    this.headlightBeamMesh.isVisible = lit;
    this.headlightBeamMat.alpha = lit ? 0.14 + nb * 0.54 : 0;

    // 2. Twin salon ceiling LED light strips & cabin interior fill warmth
    const ledBoost = lit ? 0.78 + nb * 0.22 : 0.04;
    this.salonLightMat.emissiveColor.set(0.98 * ledBoost, 0.94 * ledBoost, 0.82 * ledBoost);

    const interiorFill = lit ? 0.22 + nb * 0.26 : 0.02;
    this.salonWallMat.emissiveColor.set(interiorFill, interiorFill * 0.98, interiorFill * 0.92);
    this.salonCeilingMat.emissiveColor.set(
      interiorFill * 1.15,
      interiorFill * 1.12,
      interiorFill * 1.02,
    );
    this.salonFloorMat.emissiveColor.set(
      interiorFill * 0.45,
      interiorFill * 0.45,
      interiorFill * 0.42,
    );

    // 3. Dashboard gauges, IBIS & overhead FIS display backlighting
    const dashGlow = lit ? 0.82 + nb * 0.18 : 0.14;
    this.gaugeFaceMat.emissiveColor.set(dashGlow, dashGlow, dashGlow);
    this.dashScreenMat.emissiveColor.set(0.92 * dashGlow, 0.68 * dashGlow, 0.18 * dashGlow);
    this.fisMat.emissiveColor.set(dashGlow, dashGlow, dashGlow);
  }

  private redrawFisDisplay(lineNumber: string, nextStopName: string): void {
    const cleanStop = nextStopName.trim() || 'Heinrichstraße';
    const sig = `${lineNumber}:${cleanStop}`;
    if (sig === this.lastFisText) return;
    this.lastFisText = sig;

    const ctx = this.fisTex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = '#0e1116';
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = '#313946';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 506, 90);

    // Line pill badge
    ctx.fillStyle = lineNumber === '2' ? '#fbba00' : lineNumber === '3' ? '#ef1c29' : '#f78a21';
    ctx.fillRect(14, 16, 72, 64);
    ctx.fillStyle = lineNumber === '2' ? '#14120e' : '#ffffff';
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`L${lineNumber}`, 50, 50);

    // Amber LED dot-matrix German next-stop readout
    ctx.fillStyle = '#ffbc38';
    ctx.textAlign = 'left';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('NÄCHSTER HALT:', 102, 30);
    ctx.font = 'bold 31px system-ui, sans-serif';
    ctx.fillStyle = '#ffd573';
    ctx.fillText(cleanStop.slice(0, 22), 102, 66);

    this.fisTex.update(true);
  }

  private applyHorizonFog(): void {
    this.scene.fogMode = Scene.FOGMODE_EXP2;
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

  private createPassengerHeadTexture(
    name: string,
    skinHex: string,
    hairHex: string,
    eyeHex: string,
  ): DynamicTexture {
    // High-res 256x256 right-side-up head texture (update(false) prevents upside-down Y flip on UV spheres!)
    const tex = new DynamicTexture(name, { width: 256, height: 256 }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    // Softly shaded skin base
    const skinGrad = ctx.createLinearGradient(0, 0, 0, 256);
    skinGrad.addColorStop(0.0, skinHex);
    skinGrad.addColorStop(0.8, skinHex);
    skinGrad.addColorStop(1.0, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = skinHex;
    ctx.fillRect(0, 0, 256, 256);

    // Hair across top & back of head (canvas y=0 = TOP of sphere with invertY=false!)
    ctx.fillStyle = hairHex;
    ctx.fillRect(0, 0, 256, 86);
    ctx.fillRect(0, 74, 68, 126);
    ctx.fillRect(188, 74, 68, 126);
    // Natural curved front hairline bangs
    ctx.beginPath();
    ctx.ellipse(128, 78, 66, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    // Subtle hair highlights
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 6; x < 256; x += 12) {
      ctx.fillRect(x, 4, 4, 78);
    }

    // Soft rosy cheek shading
    for (const cx of [102, 154]) {
      const cg = ctx.createRadialGradient(cx, 152, 2, cx, 152, 18);
      cg.addColorStop(0, 'rgba(195, 95, 85, 0.22)');
      cg.addColorStop(1, 'rgba(195, 95, 85, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(cx, 152, 18, 0, Math.PI * 2);
      ctx.fill();
    }

    // Natural arched eyebrows
    ctx.strokeStyle = hairHex;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(96, 114);
    ctx.quadraticCurveTo(108, 108, 118, 113);
    ctx.moveTo(138, 113);
    ctx.quadraticCurveTo(148, 108, 160, 114);
    ctx.stroke();

    // Soft eyes with sclera, colored iris & pupil
    for (const ex of [108, 148]) {
      ctx.fillStyle = '#f8f6f2';
      ctx.beginPath();
      ctx.ellipse(ex, 129, 9, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = eyeHex;
      ctx.beginPath();
      ctx.arc(ex, 129, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#121214';
      ctx.beginPath();
      ctx.arc(ex, 129, 2.0, 0, Math.PI * 2);
      ctx.fill();
      // Tiny eye catchlight
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + 1.5, 127.5, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle nose bridge & gentle smile
    ctx.fillStyle = 'rgba(95, 52, 38, 0.20)';
    ctx.beginPath();
    ctx.ellipse(128, 148, 5, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(138, 66, 58, 0.65)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(116, 170);
    ctx.quadraticCurveTo(128, 178, 140, 170);
    ctx.stroke();

    // invertY = false so canvas top (hair) maps to the TOP of the UV sphere!
    tex.update(false);
    this.cabTextures.push(tex);
    return tex;
  }

  private buildDriverBoothInterior(): {
    leverPivot: TransformNode;
    dashScreenMat: StandardMaterial;
    gaugeFaceMat: StandardMaterial;
    lampDoorMat: StandardMaterial;
    lampBrakeMat: StandardMaterial;
    doorWarnLedMat: StandardMaterial;
    salonLightMat: StandardMaterial;
    salonWallMat: StandardMaterial;
    salonCeilingMat: StandardMaterial;
    salonFloorMat: StandardMaterial;
    headlightBeamMesh: Mesh;
    headlightBeamMat: StandardMaterial;
    fisTex: DynamicTexture;
    fisMat: StandardMaterial;
    wiperPivotL: TransformNode;
    wiperPivotR: TransformNode;
    windshieldWeatherMesh: Mesh;
    windshieldWeatherTex: DynamicTexture;
  } {
    const loadTex = (url: string, uScale = 1, vScale = 1): Texture => {
      const t = new Texture(url, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.WRAP_ADDRESSMODE;
      t.uScale = uScale;
      t.vScale = vScale;
      t.anisotropicFilteringLevel = 16;
      this.cabTextures.push(t);
      return t;
    };

    const makeCabMat = (name: string, diff: Color3, emissive = Color3.Black()): StandardMaterial => {
      const mat = new StandardMaterial(name, this.scene);
      mat.diffuseColor = diff;
      mat.emissiveColor = emissive;
      mat.specularColor = new Color3(0.18, 0.2, 0.22);
      mat.fogEnabled = false;
      this.cabMaterials.push(mat);
      return mat;
    };

    const makePbrCabMat = (
      name: string,
      albedoUrl: string,
      normalUrl: string,
      uScale: number,
      vScale: number,
      tint: Color3,
      emissive = Color3.Black(),
      bumpLevel = 0.68,
    ): StandardMaterial => {
      const mat = makeCabMat(name, tint, emissive);
      mat.diffuseTexture = loadTex(albedoUrl, uScale, vScale);
      mat.bumpTexture = loadTex(normalUrl, uScale, vScale);
      mat.bumpTexture.level = bumpLevel;
      return mat;
    };

    const consoleMat = makePbrCabMat(
      'fp_console_dark',
      './assets/textures/fp/cab_console_albedo.jpg',
      './assets/textures/fp/cab_console_normal.jpg',
      1.6,
      1.2,
      new Color3(0.95, 0.96, 0.98),
      new Color3(0.03, 0.035, 0.04),
      0.55,
    );
    const pillarMat = makeCabMat('fp_pillar_anthracite', new Color3(0.1, 0.11, 0.13), new Color3(0.02, 0.02, 0.025));
    const trimMetalMat = makeCabMat('fp_trim_steel', new Color3(0.56, 0.60, 0.64), new Color3(0.06, 0.065, 0.07));
    const visorMat = makeCabMat('fp_sun_visor', new Color3(0.08, 0.1, 0.12));
    visorMat.alpha = 0.72;
    const mirrorGlassMat = makeCabMat('fp_mirror_glass', new Color3(0.55, 0.64, 0.72), new Color3(0.14, 0.17, 0.2));
    const dashScreenMat = makeCabMat('fp_ibis_screen', new Color3(0.18, 0.14, 0.05), new Color3(0.92, 0.68, 0.18));
    const lampDoorMat = makeCabMat('fp_lamp_door', new Color3(0.2, 0.2, 0.2), new Color3(0.1, 0.45, 0.18));
    const lampBrakeMat = makeCabMat('fp_lamp_brake', new Color3(0.2, 0.1, 0.1), new Color3(0.12, 0.08, 0.06));
    const doorWarnLedMat = makeCabMat('fp_door_warn_led', new Color3(0.25, 0.18, 0.06), new Color3(0.06, 0.03, 0.01));
    const ebrakeMat = makeCabMat('fp_ebrake_red', new Color3(0.86, 0.14, 0.12), new Color3(0.24, 0.04, 0.03));

    const gaugeFaceMat = makeCabMat('fp_gauge_face', Color3.White(), Color3.White());
    const gaugeTex = loadTex('./assets/textures/fp/cab_gauges_albedo.jpg', 1, 1);
    gaugeFaceMat.diffuseTexture = gaugeTex;
    gaugeFaceMat.emissiveTexture = gaugeTex;

    const addPart = (
      name: string,
      size: [number, number, number],
      pos: [number, number, number],
      mat: StandardMaterial,
      rot: [number, number, number] = [0, 0, 0],
      parent: TransformNode = this.cabRoot,
    ): Mesh => {
      const m = CreateBox(name, { width: size[0], height: size[1], depth: size[2] }, this.scene);
      m.position.set(pos[0], pos[1], pos[2]);
      m.rotation.set(rot[0], rot[1], rot[2]);
      m.material = mat;
      m.parent = parent;
      m.isPickable = false;
      this.cabMeshes.push(m);
      return m;
    };

    // 1. Textured Driver's Console Desk (Fahrerpult) & Front Apron
    addPart('fp_desk_main', [2.16, 0.36, 0.66], [0, -0.72, 0.88], consoleMat, [0.18, 0, 0]);
    addPart('fp_desk_lip', [2.2, 0.09, 0.12], [0, -0.54, 1.18], pillarMat);
    addPart('fp_side_console_l', [0.34, 0.32, 0.95], [-0.94, -0.76, 0.42], consoleMat);
    addPart('fp_side_console_r', [0.32, 0.32, 0.95], [0.95, -0.76, 0.42], consoleMat);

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

    // 3. Backlit 3D Speedometer/Pressure Gauge Cluster, IBIS display, pilot LEDs & red Not-Aus mushroom
    addPart('fp_tacho_hood', [0.48, 0.18, 0.22], [0.0, -0.49, 0.92], pillarMat, [0.24, 0, 0]);
    addPart('fp_tacho_dials', [0.42, 0.13, 0.015], [0.0, -0.49, 0.805], gaugeFaceMat, [0.24, 0, 0]);
    addPart('fp_ibis_bezel', [0.31, 0.14, 0.03], [0.42, -0.5, 0.89], pillarMat, [0.45, -0.22, 0]);
    addPart('fp_ibis_glow', [0.27, 0.10, 0.015], [0.415, -0.5, 0.872], dashScreenMat, [0.45, -0.22, 0]);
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
    // Side cab rear pillars + glass cab partition
    addPart('fp_pillar_bl', [0.09, 1.48, 0.11], [-1.08, 0.02, -0.58], pillarMat);
    addPart('fp_pillar_br', [0.09, 1.48, 0.11], [1.08, 0.02, -0.58], pillarMat);
    addPart('fp_cab_part_low', [1.46, 0.96, 0.06], [-0.32, -1.14, -0.62], consoleMat);
    addPart('fp_cab_part_post', [0.06, 2.34, 0.06], [0.42, -0.44, -0.62], trimMetalMat);
    const partitionGlassMat = makeCabMat('fp_cab_part_glass', new Color3(0.45, 0.56, 0.66), new Color3(0.06, 0.08, 0.1));
    partitionGlassMat.alpha = 0.14;
    addPart('fp_cab_part_glass_pane', [1.42, 1.15, 0.02], [-0.32, -0.06, -0.62], partitionGlassMat);

    // Working dual windshield wipers mounted on the sloped windshield plane (-0.16 rad pitch)
    const windshieldFrame = new TransformNode('fp_windshield_frame', this.scene);
    windshieldFrame.parent = this.cabRoot;
    windshieldFrame.position.set(0, -0.49, 1.24);
    windshieldFrame.rotation.x = -0.16;

    const buildWiperPivot = (name: string, xPos: number, initAngle: number): TransformNode => {
      const pivot = new TransformNode(name, this.scene);
      pivot.parent = windshieldFrame;
      pivot.position.set(xPos, 0, 0);
      pivot.rotation.z = initAngle;
      // Pivot hub cap
      addPart(`${name}_hub`, [0.055, 0.055, 0.04], [0, 0, 0], pillarMat, [0, 0, 0], pivot);
      // Wiper arm extending upward along local +Y
      addPart(`${name}_arm`, [0.026, 0.58, 0.024], [0, 0.29, 0.01], pillarMat, [0, 0, 0], pivot);
      // Rubber wiper blade bar mounted near the upper arm
      addPart(`${name}_blade`, [0.036, 0.56, 0.02], [0, 0.58, -0.005], pillarMat, [0, 0, 0], pivot);
      return pivot;
    };
    const wiperPivotL = buildWiperPivot('fp_wiper_l', -0.42, 1.48);
    const wiperPivotR = buildWiperPivot('fp_wiper_r', 0.42, -1.48);

    // Translucent windshield raindrop / snowflake glass overlay (visible only in Rain / Christmas mode)
    const windshieldWeatherTex = new DynamicTexture(
      'fp_windshield_weather_tex',
      { width: 256, height: 128 },
      this.scene,
      false,
    );
    windshieldWeatherTex.hasAlpha = true;
    this.cabTextures.push(windshieldWeatherTex);
    const windshieldWeatherMat = new StandardMaterial('fp_windshield_weather_mat', this.scene);
    windshieldWeatherMat.diffuseTexture = windshieldWeatherTex;
    windshieldWeatherMat.emissiveTexture = windshieldWeatherTex;
    windshieldWeatherMat.emissiveColor = new Color3(0.75, 0.82, 0.92);
    windshieldWeatherMat.diffuseColor = Color3.White();
    windshieldWeatherMat.specularColor = Color3.Black();
    windshieldWeatherMat.disableLighting = true;
    windshieldWeatherMat.useAlphaFromDiffuseTexture = true;
    windshieldWeatherMat.backFaceCulling = false;
    windshieldWeatherMat.disableDepthWrite = true;
    this.cabMaterials.push(windshieldWeatherMat);

    const windshieldWeatherMesh = CreateBox(
      'fp_windshield_weather_pane',
      { width: 2.02, height: 1.12, depth: 0.004 },
      this.scene,
    );
    windshieldWeatherMesh.parent = windshieldFrame;
    windshieldWeatherMesh.position.set(0, 0.56, -0.025);
    windshieldWeatherMesh.material = windshieldWeatherMat;
    windshieldWeatherMesh.isPickable = false;
    windshieldWeatherMesh.isVisible = false;
    this.cabMeshes.push(windshieldWeatherMesh);

    // 5. Static Exterior Left & Right Rearview Wing Mirrors (baked static reflection, zero render-target cost!)
    const staticMirrorTex = new DynamicTexture('fp_static_mirror_tex', { width: 128, height: 256 }, this.scene, true);
    {
      const mctx = staticMirrorTex.getContext() as unknown as CanvasRenderingContext2D;
      const skyG = mctx.createLinearGradient(0, 0, 0, 128);
      skyG.addColorStop(0, '#5a8ec2');
      skyG.addColorStop(1, '#c5daec');
      mctx.fillStyle = skyG;
      mctx.fillRect(0, 0, 128, 128);
      // Receding asphalt street & sidewalk reflection in lower half
      const rdG = mctx.createLinearGradient(0, 128, 0, 256);
      rdG.addColorStop(0, '#6c737c');
      rdG.addColorStop(1, '#2c3138');
      mctx.fillStyle = rdG;
      mctx.fillRect(0, 128, 128, 128);
      // Subtle receding tram flank & roofline silhouette along inner mirror edge
      mctx.fillStyle = '#d4d0c8';
      mctx.fillRect(0, 72, 24, 184);
      mctx.fillStyle = '#e88a24';
      mctx.fillRect(0, 148, 24, 24);
      mctx.fillStyle = '#222b36';
      mctx.fillRect(4, 88, 16, 48);
      // Soft diagonal glass sheen & slim bezel border
      mctx.fillStyle = 'rgba(255,255,255,0.16)';
      mctx.beginPath();
      mctx.moveTo(22, 0);
      mctx.lineTo(54, 0);
      mctx.lineTo(128, 170);
      mctx.lineTo(96, 170);
      mctx.closePath();
      mctx.fill();
      mctx.strokeStyle = '#181c22';
      mctx.lineWidth = 6;
      mctx.strokeRect(3, 3, 122, 250);
      staticMirrorTex.update(true);
    }
    this.cabTextures.push(staticMirrorTex);
    mirrorGlassMat.diffuseTexture = staticMirrorTex;
    mirrorGlassMat.diffuseColor = Color3.White();
    mirrorGlassMat.emissiveTexture = staticMirrorTex;
    mirrorGlassMat.emissiveColor = new Color3(0.22, 0.24, 0.28);

    for (const sx of [-1, 1]) {
      addPart(`fp_mir_arm_${sx}`, [0.24, 0.03, 0.03], [sx * 1.17, 0.14, 0.96], pillarMat);
      addPart(`fp_mir_box_${sx}`, [0.16, 0.34, 0.06], [sx * 1.32, 0.04, 0.95], pillarMat, [0, sx * -0.22, 0]);
      addPart(`fp_mir_gl_${sx}`, [0.14, 0.30, 0.02], [sx * 1.31, 0.04, 0.915], mirrorGlassMat, [0, sx * -0.22, 0]);
    }

    // 5b. Working Forward Headlight Ground Projection Beam (toggled by Licht K button!)
    const beamTex = new DynamicTexture('fp_hl_beam_tex', { width: 128, height: 256 }, this.scene, false);
    beamTex.hasAlpha = true;
    {
      const ctx = beamTex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 128, 256);
      for (const cx of [44, 84]) {
        for (let layer = 0; layer < 8; layer++) {
          const spread = 0.42 + (layer / 7) * 0.7;
          const nearW = 2.4 * spread;
          const farW = 54 * spread;
          const grad = ctx.createLinearGradient(0, 256, 0, 4);
          const peakAlpha = layer < 3 ? 0.26 : 0.14;
          grad.addColorStop(0, `rgba(255, 250, 224, ${peakAlpha})`);
          grad.addColorStop(0.35, `rgba(255, 240, 195, ${peakAlpha * 0.8})`);
          grad.addColorStop(0.75, `rgba(255, 226, 160, ${peakAlpha * 0.45})`);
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
      beamTex.update(true);
    }
    this.cabTextures.push(beamTex);
    const headlightBeamMat = makeCabMat('fp_hl_beam_mat', Color3.Black(), new Color3(1.0, 0.96, 0.84));
    headlightBeamMat.diffuseTexture = beamTex;
    headlightBeamMat.emissiveTexture = beamTex;
    headlightBeamMat.disableLighting = true;
    headlightBeamMat.useAlphaFromDiffuseTexture = true;
    headlightBeamMat.alphaMode = Constants.ALPHA_ADD;
    headlightBeamMat.alpha = 0.25;
    headlightBeamMat.backFaceCulling = false;
    headlightBeamMat.disableDepthWrite = true;
    const headlightBeamMesh = CreateGround(
      'fp_headlight_beam',
      { width: 6.2, height: 22.0, subdivisions: 1 },
      this.scene,
    );
    headlightBeamMesh.position.set(0, -1.96, 12.6);
    headlightBeamMesh.material = headlightBeamMat;
    headlightBeamMesh.parent = this.cabRoot;
    headlightBeamMesh.isPickable = false;
    this.cabMeshes.push(headlightBeamMesh);

    // 6. Blender PBR-Textured 16.5 m Tram Passenger Salon (Fahrgastraum) with Animated Sliding Doors!
    const salonFloorMat = makePbrCabMat(
      'fp_salon_floor',
      './assets/textures/fp/cab_floor_albedo.jpg',
      './assets/textures/fp/cab_floor_normal.jpg',
      2.2,
      14.0,
      new Color3(0.95, 0.96, 0.98),
      new Color3(0.08, 0.08, 0.085),
      0.72,
    );
    const salonWallMat = makePbrCabMat(
      'fp_salon_wall',
      './assets/textures/fp/cab_wall_panel_albedo.jpg',
      './assets/textures/fp/cab_wall_panel_normal.jpg',
      6.0,
      1.2,
      new Color3(0.96, 0.97, 0.96),
      new Color3(0.18, 0.18, 0.17),
      0.55,
    );
    const salonCeilingMat = makePbrCabMat(
      'fp_salon_ceiling',
      './assets/textures/fp/cab_wall_panel_albedo.jpg',
      './assets/textures/fp/cab_wall_panel_normal.jpg',
      2.0,
      7.0,
      new Color3(0.98, 0.98, 0.96),
      new Color3(0.24, 0.24, 0.22),
      0.38,
    );
    const salonLightMat = makeCabMat('fp_salon_led', new Color3(0.98, 0.96, 0.88), new Color3(0.82, 0.78, 0.68));
    const gvbYellowMat = makeCabMat('fp_gvb_pole_yellow', new Color3(0.96, 0.74, 0.08), new Color3(0.18, 0.13, 0.02));
    const gvbSeatBlueMat = makePbrCabMat(
      'fp_gvb_seat_blue',
      './assets/textures/fp/cab_seat_fabric_albedo.jpg',
      './assets/textures/fp/cab_seat_fabric_normal.jpg',
      1.3,
      1.3,
      new Color3(0.98, 0.99, 1.0),
      new Color3(0.06, 0.1, 0.18),
      0.8,
    );
    const gvbSeatShellMat = makeCabMat('fp_gvb_seat_shell', new Color3(0.32, 0.35, 0.39), new Color3(0.05, 0.055, 0.06));
    const bellowsMat = makeCabMat('fp_salon_bellows', new Color3(0.16, 0.17, 0.19), new Color3(0.03, 0.03, 0.035));
    const doorPanelMat = makePbrCabMat(
      'fp_door_leaf_panel',
      './assets/textures/fp/cab_wall_panel_albedo.jpg',
      './assets/textures/fp/cab_wall_panel_normal.jpg',
      1.0,
      1.0,
      new Color3(0.84, 0.86, 0.88),
      new Color3(0.12, 0.12, 0.12),
      0.5,
    );
    const doorGlassMat = makeCabMat('fp_door_leaf_glass', new Color3(0.42, 0.56, 0.68), new Color3(0.06, 0.09, 0.12));
    doorGlassMat.alpha = 0.22;
    const doorStepYellowMat = makeCabMat('fp_door_step_yellow', new Color3(0.94, 0.74, 0.12), new Color3(0.22, 0.16, 0.02));
    const doorBtnMat = makeCabMat('fp_door_btn_green', new Color3(0.14, 0.82, 0.34), new Color3(0.18, 0.78, 0.32));

    // Continuous speckled anti-slip floor spanning ALL THE WAY under the driver's booth (+1.35 m) to rear bulkhead (-16.85 m)!
    addPart('fp_salon_floor_mesh', [2.26, 0.08, 18.2], [0, -1.64, -7.75], salonFloorMat);
    // Driver's rubber footwell mat, deadman's pedal (Totmannpedal) & lower cab side aprons (zero void under driver!)
    addPart('fp_cab_foot_mat', [1.44, 0.02, 1.38], [0, -1.59, 0.18], pillarMat);
    addPart('fp_cab_pedal', [0.16, 0.04, 0.28], [-0.14, -1.56, 0.62], trimMetalMat, [0.22, 0, 0]);
    addPart('fp_cab_apron_l', [0.09, 0.96, 1.92], [-1.11, -1.16, 0.34], consoleMat);
    addPart('fp_cab_apron_r', [0.09, 0.96, 1.92], [1.11, -1.16, 0.34], consoleMat);
    addPart('fp_cab_front_kick', [2.20, 0.88, 0.12], [0, -1.18, 1.24], consoleMat);
    // Salon ceiling meets fp_roof_cap cleanly at z = -0.70 (zero overlapping Z-fighting!)
    addPart('fp_salon_ceiling_mesh', [2.24, 0.08, 16.12], [0, 0.76, -8.76], salonCeilingMat);
    addPart('fp_salon_led_l', [0.16, 0.03, 15.6], [-0.46, 0.705, -8.76], salonLightMat);
    addPart('fp_salon_led_r', [0.16, 0.03, 15.6], [0.46, 0.705, -8.76], salonLightMat);

    // Doorway centers along the salon (each 1.48 m wide open portal!)
    const doorBaysZ = [-1.42, -5.65, -11.95];
    const doorHalfW = 0.74;
    // Solid lower wall spans between the 3 open doorways (z from -0.62 back to -16.82)
    const wallSpansZ: Array<[number, number]> = [
      [-2.16, -4.91],
      [-6.39, -11.21],
      [-12.69, -16.82],
    ];

    for (const sx of [-1, 1] as const) {
      const side: 'right' | 'left' = sx > 0 ? 'right' : 'left';
      // Continuous upper cantrail header above windows & doors
      addPart(`fp_salon_top_${sx}`, [0.11, 0.28, 16.2], [sx * 1.12, 0.6, -8.72], salonWallMat);
      // Segmented lower wainscot panels leaving genuine open doorways!
      for (let wIdx = 0; wIdx < wallSpansZ.length; wIdx++) {
        const [zMax, zMin] = wallSpansZ[wIdx]!;
        const len = Math.abs(zMax - zMin);
        const zMid = (zMax + zMin) * 0.5;
        addPart(`fp_salon_low_${sx}_${wIdx}`, [0.09, 0.96, len], [sx * 1.12, -1.16, zMid], salonWallMat);
      }
      // Door jamb pillars & intermediate window mullions (slightly proud of 0.09 m walls -> zero Z-fighting!)
      const pillarZs = [-2.16, -3.55, -4.91, -6.39, -9.2, -11.21, -12.69, -14.75, -16.75];
      for (let pIdx = 0; pIdx < pillarZs.length; pIdx++) {
        const pz = pillarZs[pIdx]!;
        addPart(`fp_salon_mull_${sx}_${pIdx}`, [0.115, 2.34, 0.11], [sx * 1.12, -0.44, pz], pillarMat);
      }

      // Build 3 animated bi-parting plug-sliding doors (Schwenkschiebetüren) per side!
      for (let dIdx = 0; dIdx < doorBaysZ.length; dIdx++) {
        const dz = doorBaysZ[dIdx]!;
        // Yellow tactile threshold safety strip cleanly above floor top (-1.60) to prevent Z-fighting
        addPart(`fp_door_step_${sx}_${dIdx}`, [0.22, 0.02, 1.44], [sx * 1.0, -1.586, dz], doorStepYellowMat);
        addPart(`fp_door_warn_${sx}_${dIdx}`, [0.06, 0.05, 0.34], [sx * 1.05, 0.56, dz], doorWarnLedMat);

        for (const slideSign of [-1, 1] as const) {
          const leafRoot = new TransformNode(`fp_door_leaf_${side}_${dIdx}_${slideSign}`, this.scene);
          leafRoot.parent = this.cabRoot;
          const baseX = sx * 1.11;
          const baseZ = dz + slideSign * (doorHalfW * 0.5);
          leafRoot.position.set(baseX, -0.46, baseZ);

          // Lower painted aluminum door panel + upper translucent glass door window + dark frame + interior yellow bar
          addPart('panel', [0.06, 0.94, 0.72], [0, -0.66, 0], doorPanelMat, [0, 0, 0], leafRoot);
          addPart('glass', [0.025, 1.14, 0.64], [0, 0.38, 0], doorGlassMat, [0, 0, 0], leafRoot);
          addPart('frame_t', [0.06, 0.08, 0.72], [0, 0.96, 0], pillarMat, [0, 0, 0], leafRoot);
          addPart('frame_s1', [0.06, 2.12, 0.05], [0, -0.06, -0.34], pillarMat, [0, 0, 0], leafRoot);
          addPart('frame_s2', [0.06, 2.12, 0.05], [0, -0.06, 0.34], pillarMat, [0, 0, 0], leafRoot);
          // Interior horizontal yellow grab handle & glowing green door release button
          addPart('grab', [0.04, 0.04, 0.48], [-sx * 0.06, -0.14, 0], gvbYellowMat, [0, 0, 0], leafRoot);
          addPart('btn', [0.03, 0.07, 0.07], [-sx * 0.05, -0.26, -slideSign * 0.2], doorBtnMat, [0, 0, 0], leafRoot);

          this.interiorDoorLeaves.push({
            root: leafRoot,
            side,
            sideSign: sx,
            slideSign,
            baseX,
            baseZ,
          });
        }
      }

      // Overhead continuous yellow passenger grab rail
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

    // Rear bulkhead frame at z = -16.8 m with open rear window
    addPart('fp_rear_low', [2.24, 1.02, 0.12], [0, -1.12, -16.8], salonWallMat);
    addPart('fp_rear_top', [2.24, 0.34, 0.12], [0, 0.58, -16.8], salonWallMat);
    addPart('fp_rear_pil_l', [0.22, 1.26, 0.12], [-1.02, -0.14, -16.8], pillarMat);
    addPart('fp_rear_pil_r', [0.22, 1.26, 0.12], [1.02, -0.14, -16.8], pillarMat);

    // Live DynamicTexture Overhead Passenger Information Display (FIS: Nächster Halt)
    const fisTex = new DynamicTexture('fp_salon_fis_tex', { width: 512, height: 96 }, this.scene, true);
    this.cabTextures.push(fisTex);
    const fisMat = makeCabMat('fp_salon_fis_mat', Color3.White(), Color3.White());
    fisMat.diffuseTexture = fisTex;
    fisMat.emissiveTexture = fisTex;
    addPart('fp_fis_box', [0.92, 0.22, 0.08], [0, 0.46, -2.35], pillarMat);
    // Face oriented toward the cab (+Z) so driver looking back reads it cleanly!
    addPart('fp_fis_face', [0.86, 0.16, 0.02], [0, 0.46, -2.30], fisMat, [0, Math.PI, 0]);

    // Yellow vertical grab poles (Haltestangen) flanking doors & aisle
    const poleCoords: Array<[number, number]> = [
      [-0.46, -2.18],
      [0.46, -2.18],
      [-0.46, -4.88],
      [0.46, -4.88],
      [-0.46, -6.42],
      [0.46, -6.42],
      [-0.46, -9.8],
      [0.46, -9.8],
      [-0.46, -11.18],
      [0.46, -11.18],
      [-0.46, -12.72],
      [0.46, -12.72],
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

    // Authentic GVB Patterned Royal-Blue Seats cleanly positioned between the 3 open door bays!
    interface SeatAnchor {
      readonly x: number;
      readonly z: number;
      readonly facingDir: 1 | -1;
    }
    const seatAnchors: SeatAnchor[] = [];
    const seatRowsZ = [-2.75, -4.15, -6.95, -9.65, -10.75, -13.35, -14.55, -15.75];
    for (let r = 0; r < seatRowsZ.length; r++) {
      const rz = seatRowsZ[r]!;
      const facingDir: 1 | -1 = r % 2 === 0 ? 1 : -1;
      for (const sx of [-1, 1]) {
        const seatX = sx * 0.78;
        seatAnchors.push({ x: seatX, z: rz, facingDir });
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

    // 7. Live 3D Textured Clothed Passengers (woven Blender coat/denim PBR + painted face/hair textures + bags/shoes!)
    const coatColors = [
      new Color3(0.28, 0.44, 0.68), // Denim navy
      new Color3(0.76, 0.26, 0.24), // Burgundy wool coat
      new Color3(0.30, 0.52, 0.36), // Olive parka
      new Color3(0.86, 0.64, 0.26), // Mustard jacket
      new Color3(0.42, 0.42, 0.46), // Charcoal blazer
      new Color3(0.68, 0.44, 0.56), // Plum cardigan
      new Color3(0.86, 0.84, 0.78), // Cream trenchcoat
      new Color3(0.24, 0.56, 0.60), // Teal anorak
    ];
    const coatMats = coatColors.map((c, idx) =>
      makePbrCabMat(
        `fp_pax_coat_${idx}`,
        './assets/textures/fp/pax_coat_fabric_albedo.jpg',
        './assets/textures/fp/pax_coat_fabric_normal.jpg',
        1.4,
        1.4,
        c,
        c.scale(0.14),
        0.72,
      ),
    );
    const pantsMat = makePbrCabMat(
      'fp_pax_pants',
      './assets/textures/fp/pax_denim_fabric_albedo.jpg',
      './assets/textures/fp/pax_denim_fabric_normal.jpg',
      1.6,
      1.6,
      new Color3(0.95, 0.96, 1.0),
      new Color3(0.04, 0.05, 0.07),
      0.75,
    );
    const shoeMat = makeCabMat('fp_pax_shoes', new Color3(0.14, 0.13, 0.12), new Color3(0.02, 0.02, 0.02));
    const bagMat = makeCabMat('fp_pax_bag', new Color3(0.32, 0.22, 0.15), new Color3(0.05, 0.035, 0.025));

    const headProfiles: Array<[string, string, string]> = [
      ['#e2b89a', '#2b211a', '#2a3d4f'],
      ['#d4a282', '#6b472b', '#3b2d1f'],
      ['#e9c4a6', '#a8844c', '#3d5e7a'],
      ['#b07d5c', '#1c1816', '#261e1a'],
    ];
    const headMats = headProfiles.map(([skin, hair, eye], idx) => {
      const m = makeCabMat(`fp_pax_head_mat_${idx}`, Color3.White(), new Color3(0.12, 0.1, 0.08));
      m.diffuseTexture = this.createPassengerHeadTexture(`fp_pax_head_tex_${idx}`, skin, hair, eye);
      return m;
    });
    const skinNeckMat = makeCabMat('fp_pax_neck', new Color3(0.82, 0.64, 0.52), new Color3(0.1, 0.08, 0.06));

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
      const headMat = headMats[idx % headMats.length]!;

      const addLimb = (
        suffix: string,
        h: number,
        dTop: number,
        dBot: number,
        pos: [number, number, number],
        mat: StandardMaterial,
        rot: [number, number, number] = [0, 0, 0],
        scaleX = 1,
        scaleZ = 1,
      ): void => {
        const m = CreateCylinder(
          `fp_pax_${idx}_${suffix}`,
          { height: h, diameterTop: dTop, diameterBottom: dBot, tessellation: 12 },
          this.scene,
        );
        m.position.set(pos[0], pos[1], pos[2]);
        m.rotation.set(rot[0], rot[1], rot[2]);
        m.scaling.set(scaleX, 1, scaleZ);
        m.material = mat;
        m.parent = pRoot;
        m.isPickable = false;
        this.cabMeshes.push(m);
      };

      const addRound = (
        suffix: string,
        diam: number,
        pos: [number, number, number],
        scale: [number, number, number],
        mat: StandardMaterial,
      ): void => {
        const m = CreateSphere(`fp_pax_${idx}_${suffix}`, { diameter: diam, segments: 12 }, this.scene);
        m.position.set(pos[0], pos[1], pos[2]);
        m.scaling.set(scale[0], scale[1], scale[2]);
        m.material = mat;
        m.parent = pRoot;
        m.isPickable = false;
        this.cabMeshes.push(m);
      };

      const head = CreateSphere(`fp_pax_${idx}_head`, { diameter: 0.23, segments: 16 }, this.scene);
      head.scaling.set(0.94, 1.06, 0.98);
      head.rotation.y = Math.PI / 2;
      head.material = headMat;
      head.parent = pRoot;
      head.isPickable = false;
      this.cabMeshes.push(head);

      const neck = CreateCylinder(
        `fp_pax_${idx}_neck`,
        { height: 0.1, diameterTop: 0.088, diameterBottom: 0.10, tessellation: 10 },
        this.scene,
      );
      neck.material = skinNeckMat;
      neck.parent = pRoot;
      neck.isPickable = false;
      this.cabMeshes.push(neck);

      if (isStanding) {
        addRound('shoe_l', 0.12, [-0.085, 0.045, 0.04], [0.85, 0.68, 1.75], shoeMat);
        addRound('shoe_r', 0.12, [0.085, 0.045, 0.04], [0.85, 0.68, 1.75], shoeMat);
        addLimb('leg_l', 0.78, 0.145, 0.11, [-0.085, 0.45, 0], pantsMat);
        addLimb('leg_r', 0.78, 0.145, 0.11, [0.085, 0.45, 0], pantsMat);
        addRound('hips', 0.28, [0, 0.84, 0], [1.18, 0.65, 0.78], pantsMat);
        addLimb('torso', 0.52, 0.34, 0.28, [0, 1.12, 0], coatMat, [0, 0, 0], 1.12, 0.68);
        addRound('shoulders', 0.26, [0, 1.35, 0], [1.62, 0.56, 0.84], coatMat);
        addLimb('arm_l', 0.46, 0.105, 0.082, [-0.22, 1.10, 0.03], coatMat, [-0.14, 0, 0.08]);
        addLimb('arm_r', 0.46, 0.105, 0.082, [0.22, 1.18, 0.10], coatMat, [-0.52, 0, -0.08]);
        addRound('hand_l', 0.075, [-0.24, 0.87, 0.06], [0.9, 1.1, 0.9], skinNeckMat);
        addRound('hand_r', 0.075, [0.24, 0.98, 0.22], [0.9, 1.1, 0.9], skinNeckMat);
        if (idx % 2 === 0) {
          addRound('backpack', 0.30, [0, 1.13, -0.16], [0.95, 1.25, 0.52], bagMat);
        }
        neck.position.set(0, 1.43, 0.0);
        head.position.set(0, 1.56, 0.01);
      } else {
        addRound('shoe_l', 0.11, [-0.085, 0.045, 0.32], [0.85, 0.68, 1.7], shoeMat);
        addRound('shoe_r', 0.11, [0.085, 0.045, 0.32], [0.85, 0.68, 1.7], shoeMat);
        addLimb('thigh_l', 0.38, 0.145, 0.125, [-0.085, 0.54, 0.12], pantsMat, [Math.PI / 2, 0, 0]);
        addLimb('thigh_r', 0.38, 0.145, 0.125, [0.085, 0.54, 0.12], pantsMat, [Math.PI / 2, 0, 0]);
        addLimb('shin_l', 0.44, 0.12, 0.095, [-0.085, 0.28, 0.29], pantsMat);
        addLimb('shin_r', 0.44, 0.12, 0.095, [0.085, 0.28, 0.29], pantsMat);
        addLimb('torso', 0.50, 0.33, 0.28, [0, 0.86, -0.04], coatMat, [0, 0, 0], 1.10, 0.68);
        addRound('shoulders', 0.25, [0, 1.09, -0.04], [1.58, 0.54, 0.82], coatMat);
        addLimb('arm_l', 0.38, 0.10, 0.08, [-0.21, 0.85, 0.03], coatMat, [-0.36, 0, 0.08]);
        addLimb('arm_r', 0.38, 0.10, 0.08, [0.21, 0.85, 0.03], coatMat, [-0.36, 0, -0.08]);
        addRound('hand_l', 0.07, [-0.19, 0.68, 0.11], [0.9, 1.0, 1.1], skinNeckMat);
        addRound('hand_r', 0.07, [0.19, 0.68, 0.11], [0.9, 1.0, 1.1], skinNeckMat);
        if (idx % 3 === 1) {
          addRound('lap_bag', 0.24, [0, 0.68, 0.14], [1.1, 0.72, 0.62], bagMat);
        }
        neck.position.set(0, 1.17, -0.02);
        head.position.set(0, 1.30, -0.02);
      }

      pRoot.setEnabled(false);
      this.passengerSlots.push({ root: pRoot, isStanding, phaseOffset: idx * 1.37 });
    };

    const seatOrder = [0, 3, 1, 5, 2, 7, 4, 9, 6, 11, 8, 13, 10, 15, 12, 14];
    const standingSpots: Array<[number, number, number]> = [
      [0.24, -2.55, Math.PI * 0.85],
      [-0.22, -4.65, -Math.PI * 0.4],
      [0.26, -6.55, Math.PI * 0.6],
      [-0.24, -9.45, Math.PI * 0.35],
      [0.22, -12.65, -Math.PI * 0.75],
      [-0.25, -14.95, Math.PI * 0.5],
      [0.05, -3.55, Math.PI],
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

    return {
      leverPivot,
      wiperPivotL,
      wiperPivotR,
      windshieldWeatherMesh,
      windshieldWeatherTex,
      dashScreenMat,
      gaugeFaceMat,
      lampDoorMat,
      lampBrakeMat,
      doorWarnLedMat,
      salonLightMat,
      salonWallMat,
      salonCeilingMat,
      salonFloorMat,
      headlightBeamMesh,
      headlightBeamMat,
      fisTex,
      fisMat,
    };
  }

  private redrawWindshieldWeather(mode: 'rain' | 'christmas', wipersOn: boolean): void {
    const ctx = this.windshieldWeatherTex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 128);

    const tSeed = Math.floor(performance.now() * 0.012);
    const baseCount = mode === 'rain' ? 95 : 70;
    const count = Math.round(baseCount * (0.35 + 0.65 * this.windshieldWeatherAccum));
    for (let i = 0; i < count; i++) {
      const h1 = Math.sin((i + tSeed * 0.37) * 127.1 + 311.7) * 43758.5453;
      const h2 = Math.sin((i * 1.9 + tSeed * 0.21) * 269.5 + 183.3) * 43758.5453;
      const x = (h1 - Math.floor(h1)) * 256;
      const y = (h2 - Math.floor(h2)) * 128;

      if (mode === 'rain') {
        ctx.fillStyle = 'rgba(205, 226, 248, 0.42)';
        ctx.fillRect(x, y, 2, 7 + (i % 6));
      } else {
        ctx.fillStyle = 'rgba(242, 248, 255, 0.52)';
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + (i % 3) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // When wipers are active, carve two crisp wiped fan-arcs right across the driver's field of view!
    if (wipersOn) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
      for (const cx of [76, 180]) {
        ctx.beginPath();
        ctx.moveTo(cx, 128);
        ctx.arc(cx, 128, 108, Math.PI * 1.08, Math.PI * 1.92);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    this.windshieldWeatherTex.update(false);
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
