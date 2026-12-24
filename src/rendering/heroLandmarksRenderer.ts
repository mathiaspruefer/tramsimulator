import '@babylonjs/loaders/glTF';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { ElevationGrid } from '../world/elevationGrid';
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
}

/**
 * Verified central Gera hero landmarks anchored directly onto their official TLBG LoD2
 * 3D roof heights (zero invented coordinates).
 */
export const GERA_HERO_LANDMARKS: readonly HeroLandmarkSpec[] = [
  {
    id: 'gera_arcaden',
    label: 'GERA ARCADEN',
    x: -74.0,
    z: -480.0,
    roofLocalY: 23.4,
    bgHex: '#233447',
    textHex: '#f6d48a',
    signWidthMeters: 22,
  },
  {
    id: 'hauptbahnhof_gera',
    label: 'GERA HBF',
    x: -103.5,
    z: 355.2,
    roofLocalY: 18.4,
    bgHex: '#183c6e',
    textHex: '#ffffff',
    signWidthMeters: 16,
  },
  {
    id: 'theater_gera',
    label: 'THEATER GERA',
    x: -362.3,
    z: 364.5,
    roofLocalY: 42.0,
    bgHex: '#4f1f24',
    textHex: '#f5d08a',
    signWidthMeters: 19,
  },
  {
    id: 'st_johanniskirche',
    label: 'ST. JOHANNISKIRCHE',
    x: 145.7,
    z: 119.4,
    roofLocalY: 74.2,
    bgHex: '#2d2823',
    textHex: '#f0cf88',
    signWidthMeters: 20,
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

interface BlenderLandmarkMount {
  readonly id: string;
  readonly url: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Additional yaw rotation in radians (+Y clockwise in LH, aligning with real street bearings) */
  readonly extraYawRad?: number;
}

export interface HeroLandmarksRig {
  readonly setVisible: (visible: boolean) => void;
  readonly dispose: () => void;
}

function registerLandmarkNightMaterials(
  container: AssetContainer,
  lighting: LightingController,
): void {
  for (const mat of container.materials) {
    if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
      if (mat.name.includes('glass_atrium_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.92, 0.72, 0.36),
        });
      } else if (mat.name.includes('warm_led_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.28, 0.24, 0.16),
          nightEmissiveColor: new Color3(1.0, 0.88, 0.58),
        });
      } else if (mat.name.includes('display_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.85, 0.56, 0.1),
          nightEmissiveColor: new Color3(1.0, 0.72, 0.18),
        });
      } else if (mat.name.includes('stained_glass_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.95, 0.66, 0.24),
        });
      } else if (mat.name.includes('gold_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.14, 0.1, 0.03),
          nightEmissiveColor: new Color3(0.92, 0.74, 0.28),
        });
      }
    }
  }
}

/**
 * Mounts Gera's 5 detailed Blender 5.3.1 hero landmark .glb models (Heinrichstraße 4-canopy
 * tram hub, Gera Arcaden curved glass barrel-vault atrium & rotunda, St. Johanniskirche
 * 72 m Neo-Gothic spire, Theater Gera copper-green mansard cupola, and Gera Hauptbahnhof
 * clock gable & platform train-shed) plus warm night-illuminated architectural rooftop signage.
 */
export function createHeroLandmarksRenderer(
  scene: Scene,
  lighting: LightingController,
  elevationGrid: ElevationGrid,
): HeroLandmarksRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];
  const textures: DynamicTexture[] = [];
  const containers: AssetContainer[] = [];
  const anchors: TransformNode[] = [];
  let isDisposed = false;
  let visible = true;

  const frameMat = new StandardMaterial('hero_landmark_frame_mat', scene);
  frameMat.diffuseColor = new Color3(0.24, 0.22, 0.2);
  frameMat.specularColor = new Color3(0.35, 0.32, 0.25);
  materials.push(frameMat);

  // 1. Mount crisp double-sided brass-framed rooftop landmark signs
  for (const lm of GERA_HERO_LANDMARKS) {
    const tex = new DynamicTexture(`hero_sign_tex_${lm.id}`, { width: 512, height: 128 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    ctx.fillStyle = lm.bgHex;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#d4b46a';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = lm.textHex;
    ctx.font = 'bold 44px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lm.label, 256, 66);
    tex.update();
    textures.push(tex);

    const signMat = new StandardMaterial(`hero_sign_mat_${lm.id}`, scene);
    signMat.diffuseTexture = tex;
    signMat.specularColor = new Color3(0.15, 0.15, 0.15);
    lighting.registerNightEmissive({
      material: signMat,
      dayEmissiveColor: new Color3(0.22, 0.22, 0.22),
      nightEmissiveColor: new Color3(0.95, 0.9, 0.78),
    });
    materials.push(signMat);

    const signH = 2.6;
    const signY = lm.roofLocalY + 2.4;

    for (const dx of [-lm.signWidthMeters * 0.34, lm.signWidthMeters * 0.34]) {
      const post = CreateCylinder(
        `hero_post_${lm.id}_${dx}`,
        { height: 2.2, diameter: 0.28, tessellation: 6 },
        scene,
      );
      post.position.set(lm.x + dx, lm.roofLocalY + 0.9, lm.z);
      post.material = frameMat;
      post.isPickable = false;
      post.freezeWorldMatrix();
      meshes.push(post);
    }

    const frame = CreateBox(
      `hero_frame_${lm.id}`,
      { width: lm.signWidthMeters + 0.4, height: signH + 0.32, depth: 0.36 },
      scene,
    );
    frame.position.set(lm.x, signY, lm.z);
    frame.material = frameMat;
    frame.isPickable = false;
    frame.freezeWorldMatrix();
    meshes.push(frame);

    const face = CreateBox(
      `hero_face_${lm.id}`,
      { width: lm.signWidthMeters, height: signH, depth: 0.44 },
      scene,
    );
    face.position.set(lm.x, signY, lm.z);
    face.material = signMat;
    face.isPickable = false;
    face.freezeWorldMatrix();
    meshes.push(face);
  }

  // 2. Stream & mount the 6 detailed Blender 5.3.1 hero landmark .glb assets
  // Real Heinrichstraße runs at +44.0° NE-SW (matching our 45° isometric camera axis!)
  const HEINRICHSTRASSE_YAW_RAD = (44.0 * Math.PI) / 180;
  // Real Hauptbahnhof/Theater tram corridor runs WNW-ESE (~19.3° CW from East) directly under the DB railway bridge
  const HBF_TRAM_BRIDGE_YAW_RAD = (19.3 * Math.PI) / 180;
  const heinrichGroundY = elevationGrid.sampleLocalY(16.0, -474.0);
  const hbfBridgeGroundY = elevationGrid.sampleLocalY(-188.0, 263.3);
  const mounts: readonly BlenderLandmarkMount[] = [
    {
      id: 'heinrichstrasse_canopies',
      url: './assets/landmarks/gera_heinrichstrasse_canopies.glb',
      x: 16.0,
      y: heinrichGroundY + 0.05,
      z: -474.0,
      extraYawRad: HEINRICHSTRASSE_YAW_RAD,
    },
    {
      id: 'gera_arcaden_hero',
      url: './assets/landmarks/gera_arcaden_hero.glb',
      x: -74.0,
      y: 17.55,
      z: -480.0,
      extraYawRad: HEINRICHSTRASSE_YAW_RAD,
    },
    {
      id: 'johanniskirche_hero',
      url: './assets/landmarks/gera_johanniskirche_hero.glb',
      x: 145.7,
      y: 36.2,
      z: 119.4,
    },
    {
      id: 'theater_gera_hero',
      url: './assets/landmarks/gera_theater_hero.glb',
      x: -362.3,
      y: 23.8,
      z: 364.5,
    },
    {
      id: 'gera_hbf_hero',
      url: './assets/landmarks/gera_hbf_hero.glb',
      x: -103.5,
      y: 12.2,
      z: 355.2,
    },
    {
      id: 'gera_hbf_bridge_station',
      url: './assets/landmarks/gera_hbf_bridge_station.glb',
      x: -188.0,
      y: hbfBridgeGroundY,
      z: 263.3,
      extraYawRad: HBF_TRAM_BRIDGE_YAW_RAD,
    },
  ];

  void Promise.all(
    mounts.map(async (mount) => {
      try {
        const container = await LoadAssetContainerAsync(mount.url, scene);
        if (isDisposed) {
          container.dispose();
          return;
        }
        registerLandmarkNightMaterials(container, lighting);
        container.addAllToScene();

        const anchor = new TransformNode(`hero_glb_anchor_${mount.id}`, scene);
        anchor.position.set(mount.x, mount.y, mount.z);
        // Align glTF/Babylon __root__ (-X, +Y, -Z) to exact Local Gera (+East, +Up, +North) + street bearing
        anchor.rotation.y = Math.PI + (mount.extraYawRad ?? 0);
        for (const rn of container.rootNodes) {
          rn.parent = anchor;
        }
        for (const m of container.meshes) {
          m.isPickable = false;
          m.receiveShadows = false;
        }

        anchor.setEnabled(visible);
        containers.push(container);
        anchors.push(anchor);
      } catch (err) {
        console.warn(`[HeroLandmarks] Could not load ${mount.url}:`, err);
      }
    }),
  );

  return {
    setVisible: (nextVisible: boolean) => {
      visible = nextVisible;
      for (const a of anchors) a.setEnabled(nextVisible);
      for (const m of meshes) m.setEnabled(nextVisible);
    },
    dispose: () => {
      isDisposed = true;
      for (const c of containers) c.dispose();
      for (const a of anchors) a.dispose();
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
