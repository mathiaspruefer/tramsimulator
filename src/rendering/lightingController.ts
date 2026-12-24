import { Constants } from '@babylonjs/core/Engines/constants';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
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

function createProceduralSkyEnvironmentTexture(scene: Scene): RawCubeTexture {
  // Tiny 16x16 per-face procedural sky/horizon/ground cube map (0 kB network, instant startup)
  // giving every PBRMaterial (trams, street cars, rails, glass, alloy) crisp reflections
  // comparable to Google Maps 3D's atmospheric IBL!
  const size = 16;
  const sunDir = new Vector3(0.55, 0.72, 0.35).normalize();

  const buildFace = (
    mapDir: (u: number, v: number) => Vector3,
  ): Uint8Array => {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = ((y + 0.5) / size) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const u = ((x + 0.5) / size) * 2 - 1;
        const d = mapDir(u, v).normalize();
        const dy = d.y;

        let r: number;
        let g: number;
        let b: number;
        if (dy >= 0) {
          // Crisp sky blue zenith blending down to bright European sunlit horizon
          const t = Math.pow(dy, 0.65);
          r = 216 * (1 - t) + 86 * t;
          g = 224 * (1 - t) + 148 * t;
          b = 236 * (1 - t) + 218 * t;
          const sunDot = Math.max(0, Vector3.Dot(d, sunDir));
          const sunGlow = Math.pow(sunDot, 22) * 110;
          r += sunGlow;
          g += sunGlow * 0.94;
          b += sunGlow * 0.80;
        } else {
          // Muted warm-slate urban ground bounce for strong metallic horizon contrast
          const t = Math.pow(-dy, 0.7);
          r = 96 * (1 - t) + 42 * t;
          g = 94 * (1 - t) + 45 * t;
          b = 90 * (1 - t) + 50 * t;
        }

        const idx = (y * size + x) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round(r)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        data[idx + 3] = 255;
      }
    }
    return data;
  };

  // Standard cube face directions: +X, -X, +Y, -Y, +Z, -Z
  const faces = [
    buildFace((u, v) => new Vector3(1, -v, -u)),
    buildFace((u, v) => new Vector3(-1, -v, u)),
    buildFace((u, v) => new Vector3(u, 1, v)),
    buildFace((u, v) => new Vector3(u, -1, -v)),
    buildFace((u, v) => new Vector3(u, -v, 1)),
    buildFace((u, v) => new Vector3(-u, -v, -1)),
  ];

  const cubeTex = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  cubeTex.gammaSpace = true;
  return cubeTex;
}

export class LightingController {
  private readonly scene: Scene;
  private readonly state: LightingState;
  private readonly sunLight: DirectionalLight;
  private readonly ambientLight: HemisphericLight;
  private readonly envTexture: RawCubeTexture;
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

    // Pure static directional + hemispheric lighting (zero flickering dynamic shadow maps!)
    this.sunLight = new DirectionalLight('sun_moon_directional', new Vector3(-0.55, -0.78, -0.3), scene);
    this.sunLight.position = new Vector3(240, 340, 130);
    this.sunLight.shadowEnabled = false;

    this.ambientLight = new HemisphericLight('sky_ground_ambient', new Vector3(0, 1, 0), scene);

    // Orthographic isometric camera sits 2,400 m away — distance fog would blanket the entire
    // scene in ~30% grey haze! Keep fog disabled here (FirstPersonCabController enables it in 1st-person).
    this.scene.fogMode = Scene.FOGMODE_NONE;

    // Enable atmospheric PBR IBL reflections + ACES Filmic Tone Mapping so trams & cars
    // look just as crisp, rich, and glossy in Babylon.js as in Google Maps 3D view!
    this.envTexture = createProceduralSkyEnvironmentTexture(scene);
    this.scene.environmentTexture = this.envTexture;
    this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
    this.scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.scene.imageProcessingConfiguration.contrast = 1.24;
    this.scene.imageProcessingConfiguration.exposure = 0.94;

    this.applyCurrentLighting();
    this.onModeChange?.(this.state.targetMode);
  }

  public getTargetMode(): LightingMode {
    return this.state.targetMode;
  }

  public getNightBlend(): number {
    return this.state.nightBlend;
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

  public registerShadowCaster(_mesh: AbstractMesh, _includeDescendants = true): void {
    // Dynamic shadow maps disabled in M13 in favor of flicker-free static shadows & baked AO.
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
    this.sunLight.dispose();
    this.ambientLight.dispose();
    if (this.scene.environmentTexture === this.envTexture) {
      this.scene.environmentTexture = null;
    }
    this.envTexture.dispose();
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
    // Keep subtle specular sheen without washing out PBR trams/cars under Directional + Hemispheric lights
    this.scene.environmentIntensity = 0.18 * (1 - this.state.nightBlend) + 0.12 * this.state.nightBlend;

    this.applyEmissiveTargets(preset.nightEmissiveFactor);
  }

  private applyEmissiveTargets(factor: number): void {
    for (const target of this.emissiveTargets) {
      const dayColor = target.dayEmissiveColor ?? Color3.BlackReadOnly;
      target.material.emissiveColor = Color3.Lerp(dayColor, target.nightEmissiveColor, factor);
    }
  }
}
