import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingController } from './lightingController';

export interface HeroLandmarkSpec {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Exact verified TLBG LoD2 roof top localY in meters */
  readonly roofLocalY: number;
  readonly bgHex: string;
  readonly textHex: string;
  readonly signWidthMeters: number;
  readonly hasSpireFinial?: boolean;
  readonly hasSkylights?: boolean;
}

/**
 * Verified central Gera hero landmarks anchored directly onto their official TLBG LoD2
 * 3D roof heights (zero invented coordinates).
 */
export const GERA_HERO_LANDMARKS: readonly HeroLandmarkSpec[] = [
  {
    id: 'gera_arcaden',
    label: 'GERA ARCADEN',
    x: -145.0,
    z: -461.0,
    roofLocalY: 11.1,
    bgHex: '#233447',
    textHex: '#f6d48a',
    signWidthMeters: 22,
    hasSkylights: true,
  },
  {
    id: 'hauptbahnhof_gera',
    label: 'GERA HBF',
    x: -103.5,
    z: 355.2,
    roofLocalY: 12.6,
    bgHex: '#183c6e',
    textHex: '#ffffff',
    signWidthMeters: 16,
  },
  {
    id: 'theater_gera',
    label: 'THEATER GERA',
    x: -362.3,
    z: 364.5,
    roofLocalY: 24.5,
    bgHex: '#4f1f24',
    textHex: '#f5d08a',
    signWidthMeters: 19,
  },
  {
    id: 'st_johanniskirche',
    label: 'ST. JOHANNISKIRCHE',
    x: 145.7,
    z: 119.4,
    roofLocalY: 71.8,
    bgHex: '#2d2823',
    textHex: '#f0cf88',
    signWidthMeters: 20,
    hasSpireFinial: true,
  },
  {
    id: 'kuk_gera',
    label: 'KuK GERA',
    x: 138.2,
    z: -232.2,
    roofLocalY: 22.1,
    bgHex: '#2b323b',
    textHex: '#e9c882',
    signWidthMeters: 15,
  },
];

export interface HeroLandmarksRig {
  readonly dispose: () => void;
}

/**
 * Mounts original architectural rooftop signage, skylight lantern accents (Gera Arcaden),
 * a gilded spire finial (St. Johanniskirche), and warm night illumination onto Gera's
 * 5 verified TLBG LoD2 hero landmarks.
 */
export function createHeroLandmarksRenderer(
  scene: Scene,
  lighting: LightingController,
): HeroLandmarksRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];
  const textures: DynamicTexture[] = [];

  const frameMat = new StandardMaterial('hero_landmark_frame_mat', scene);
  frameMat.diffuseColor = new Color3(0.24, 0.22, 0.2);
  frameMat.specularColor = new Color3(0.35, 0.32, 0.25);
  materials.push(frameMat);

  const goldMat = new StandardMaterial('hero_landmark_gold_mat', scene);
  goldMat.diffuseColor = new Color3(0.92, 0.74, 0.28);
  goldMat.specularColor = new Color3(0.65, 0.55, 0.3);
  lighting.registerNightEmissive({
    material: goldMat,
    dayEmissiveColor: new Color3(0.15, 0.11, 0.03),
    nightEmissiveColor: new Color3(0.95, 0.76, 0.32),
  });
  materials.push(goldMat);

  const skylightMat = new StandardMaterial('hero_landmark_skylight_mat', scene);
  skylightMat.diffuseColor = new Color3(0.55, 0.72, 0.82);
  skylightMat.specularColor = new Color3(0.5, 0.55, 0.6);
  lighting.registerNightEmissive({
    material: skylightMat,
    dayEmissiveColor: new Color3(0.08, 0.12, 0.14),
    nightEmissiveColor: new Color3(0.85, 0.74, 0.48),
  });
  materials.push(skylightMat);

  for (const lm of GERA_HERO_LANDMARKS) {
    // 1. Crisp architectural horizontal rooftop sign plaque (readable cleanly in isometric view!)
    const tex = new DynamicTexture(`hero_sign_tex_${lm.id}`, { width: 512, height: 128 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = lm.bgHex;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#d8b46d';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = lm.textHex;
    ctx.font = 'bold 44px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lm.label, 256, 66);
    tex.update();
    textures.push(tex);

    const signMat = new StandardMaterial(`hero_sign_mat_${lm.id}`, scene);
    signMat.diffuseTexture = tex;
    signMat.specularColor = new Color3(0.1, 0.1, 0.1);
    lighting.registerNightEmissive({
      material: signMat,
      dayEmissiveColor: new Color3(0.22, 0.22, 0.22),
      nightEmissiveColor: new Color3(0.92, 0.86, 0.74),
    });
    materials.push(signMat);

    // Subtle rooftop plinth + angled display sign mounted cleanly above the real LoD2 roof
    const signY = lm.hasSpireFinial ? lm.roofLocalY + 2.8 : lm.roofLocalY + 1.4;
    const signDepth = lm.signWidthMeters * 0.26;

    const signBox = CreateBox(
      `hero_sign_${lm.id}`,
      { width: lm.signWidthMeters, height: 0.45, depth: signDepth },
      scene,
    );
    signBox.position.set(lm.x, signY, lm.z);
    signBox.material = signMat;
    signBox.isPickable = false;
    signBox.freezeWorldMatrix();
    meshes.push(signBox);

    if (lm.hasSkylights) {
      // Gera Arcaden rooftop glass atrium skylight strips (matching the real mall's skylight gallery!)
      for (const offset of [-18, 18]) {
        const lantern = CreateBox(
          `hero_skylight_${lm.id}_${offset}`,
          { width: 22, height: 1.5, depth: 5.2 },
          scene,
        );
        lantern.position.set(lm.x + offset * 0.7, lm.roofLocalY + 0.7, lm.z + offset * 0.55);
        lantern.rotation.y = 0.48;
        lantern.material = skylightMat;
        lantern.isPickable = false;
        lantern.freezeWorldMatrix();
        meshes.push(lantern);
      }
    }

    if (lm.hasSpireFinial) {
      // St. Johanniskirche gilded spire finial & cross
      const orb = CreateSphere(`hero_spire_orb_${lm.id}`, { diameter: 1.4, segments: 8 }, scene);
      orb.position.set(lm.x, lm.roofLocalY + 0.6, lm.z);
      orb.material = goldMat;
      orb.isPickable = false;
      orb.freezeWorldMatrix();
      meshes.push(orb);

      const mast = CreateCylinder(
        `hero_spire_mast_${lm.id}`,
        { height: 4.2, diameter: 0.26, tessellation: 6 },
        scene,
      );
      mast.position.set(lm.x, lm.roofLocalY + 2.6, lm.z);
      mast.material = goldMat;
      mast.isPickable = false;
      mast.freezeWorldMatrix();
      meshes.push(mast);
    }
  }

  return {
    dispose: () => {
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
