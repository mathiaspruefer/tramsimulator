import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Scene } from '@babylonjs/core/scene';
import {
  type LightingMode,
  type LightingState,
  createInitialLightingState,
  sampleBlendedLighting,
  setLightingMode,
  stepLightingTransition,
  toggleLightingMode,
} from './lightingState';

export interface EmissiveMaterialLike {
  emissiveColor: Color3;
}

export interface NightEmissiveTarget {
  readonly material: EmissiveMaterialLike;
  readonly nightEmissiveColor: Color3;
  readonly dayEmissiveColor?: Color3;
}

export class LightingController {
  private readonly scene: Scene;
  private readonly state: LightingState;
  private readonly sunLight: DirectionalLight;
  private readonly ambientLight: HemisphericLight;
  private readonly shadowGenerator: ShadowGenerator;
  private readonly emissiveTargets: NightEmissiveTarget[] = [];
  private readonly onModeChange?: (mode: LightingMode) => void;
  private focusX = 0;
  private focusY = 0;
  private focusZ = 0;

  public constructor(
    scene: Scene,
    initialMode: LightingMode = 'day',
    onModeChange?: (mode: LightingMode) => void,
  ) {
    this.scene = scene;
    this.state = createInitialLightingState(initialMode);
    this.onModeChange = onModeChange;

    this.sunLight = new DirectionalLight('sun_moon_directional', new Vector3(-0.55, -0.78, -0.3), scene);
    this.sunLight.position = new Vector3(240, 340, 130);
    this.sunLight.shadowMinZ = 20;
    this.sunLight.shadowMaxZ = 1200;
    this.sunLight.autoCalcShadowZBounds = true;

    this.ambientLight = new HemisphericLight('sky_ground_ambient', new Vector3(0, 1, 0), scene);

    this.shadowGenerator = new ShadowGenerator(2048, this.sunLight);
    this.shadowGenerator.usePercentageCloserFiltering = true;
    this.shadowGenerator.bias = 0.0008;
    this.shadowGenerator.normalBias = 0.02;

    this.scene.fogMode = Scene.FOGMODE_EXP2;

    this.applyCurrentLighting();
    this.onModeChange?.(this.state.targetMode);
  }

  public getTargetMode(): LightingMode {
    return this.state.targetMode;
  }

  public toggle(): LightingMode {
    const next = toggleLightingMode(this.state);
    this.onModeChange?.(next);
    return next;
  }

  public setMode(mode: LightingMode): void {
    setLightingMode(this.state, mode);
    this.onModeChange?.(mode);
  }

  public registerShadowCaster(mesh: AbstractMesh, includeDescendants = true): void {
    this.shadowGenerator.addShadowCaster(mesh, includeDescendants);
  }

  public registerNightEmissive(target: NightEmissiveTarget): void {
    this.emissiveTargets.push(target);
    this.applyEmissiveTargets(sampleBlendedLighting(this.state.nightBlend).nightEmissiveFactor);
  }

  public setShadowFocus(xMeters: number, zMeters: number, yMeters = 0): void {
    if (
      Math.hypot(xMeters - this.focusX, zMeters - this.focusZ) < 40 &&
      Math.abs(yMeters - this.focusY) < 8
    ) {
      return;
    }
    this.focusX = xMeters;
    this.focusY = yMeters;
    this.focusZ = zMeters;
    const dir = this.sunLight.direction;
    this.sunLight.position.set(
      this.focusX - dir.x * 420,
      this.focusY - dir.y * 420,
      this.focusZ - dir.z * 420,
    );
  }

  public update(deltaSeconds: number): void {
    const previousBlend = this.state.nightBlend;
    stepLightingTransition(this.state, Math.min(0.1, Math.max(0, deltaSeconds)));
    if (this.state.nightBlend !== previousBlend) {
      this.applyCurrentLighting();
    }
  }

  public dispose(): void {
    this.emissiveTargets.length = 0;
    this.shadowGenerator.dispose();
    this.sunLight.dispose();
    this.ambientLight.dispose();
  }

  private applyCurrentLighting(): void {
    const preset = sampleBlendedLighting(this.state.nightBlend);

    this.scene.clearColor = new Color4(
      preset.clearColor.r,
      preset.clearColor.g,
      preset.clearColor.b,
      1,
    );

    const dir = new Vector3(
      preset.sunDirection.x,
      preset.sunDirection.y,
      preset.sunDirection.z,
    ).normalize();
    this.sunLight.direction.copyFrom(dir);
    this.sunLight.position.set(
      this.focusX - dir.x * 420,
      this.focusY - dir.y * 420,
      this.focusZ - dir.z * 420,
    );
    this.sunLight.diffuse.set(preset.sunColor.r, preset.sunColor.g, preset.sunColor.b);
    this.sunLight.specular.set(
      preset.sunColor.r * 0.35,
      preset.sunColor.g * 0.35,
      preset.sunColor.b * 0.35,
    );
    this.sunLight.intensity = preset.sunIntensity;

    this.ambientLight.diffuse.set(
      preset.ambientSkyColor.r,
      preset.ambientSkyColor.g,
      preset.ambientSkyColor.b,
    );
    this.ambientLight.groundColor.set(
      preset.ambientGroundColor.r,
      preset.ambientGroundColor.g,
      preset.ambientGroundColor.b,
    );
    this.ambientLight.intensity = preset.ambientIntensity;

    this.scene.fogColor = new Color3(preset.fogColor.r, preset.fogColor.g, preset.fogColor.b);
    this.scene.fogDensity = preset.fogDensity;

    this.applyEmissiveTargets(preset.nightEmissiveFactor);
  }

  private applyEmissiveTargets(factor: number): void {
    for (const target of this.emissiveTargets) {
      const dayColor = target.dayEmissiveColor ?? Color3.BlackReadOnly;
      target.material.emissiveColor = Color3.Lerp(dayColor, target.nightEmissiveColor, factor);
    }
  }
}
