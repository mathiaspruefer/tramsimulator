import '@babylonjs/loaders/glTF';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingController } from '../rendering/lightingController';
import type { ArticulatedSectionPose, ArticulatedTramPose } from './tramArticulation';

export interface TramVisualInstance {
  readonly id: string;
  readonly setArticulatedPose: (
    pose: ArticulatedTramPose,
    doorOpenProgress: number,
    activeDoorSide: 'right' | 'left' | 'both' | null,
  ) => void;
  readonly setVisible: (visible: boolean) => void;
  readonly dispose: () => void;
}

export interface TramVisualPool {
  readonly spawnTram: (
    id: string,
    lineColorHex: string,
    lineBadgeLabel: string,
  ) => TramVisualInstance;
  readonly dispose: () => void;
}

export interface ArticulatedTramAssetUrls {
  readonly endCarGlb: string;
  readonly centerCarGlb: string;
  readonly bellowsGlb: string;
}

export const DEFAULT_ARTICULATED_TRAM_URLS: ArticulatedTramAssetUrls = {
  endCarGlb: './assets/trams/gera_tram_end_car.glb',
  centerCarGlb: './assets/trams/gera_tram_center_car.glb',
  bellowsGlb: './assets/trams/gera_tram_bellows.glb',
};

const RAIL_HEAD_HEIGHT_METERS = 0.3;

interface DoorNodeBinding {
  readonly node: TransformNode | AbstractMesh;
  readonly basePos: Vector3;
  readonly sideSign: 1 | -1;
}

function registerContainerNightEmissives(
  container: AssetContainer,
  lighting: LightingController,
): void {
  for (const mat of container.materials) {
    if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
      if (mat.name.includes('tram_windows_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.95, 0.76, 0.38),
        });
      } else if (mat.name.includes('tram_headlights_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.45, 0.42, 0.32),
          nightEmissiveColor: new Color3(1.0, 0.96, 0.8),
        });
      } else if (mat.name.includes('tram_taillights_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.24, 0.04, 0.03),
          nightEmissiveColor: new Color3(0.95, 0.14, 0.1),
        });
      } else if (mat.name.includes('tram_dest_display_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.92, 0.62, 0.12),
          nightEmissiveColor: new Color3(1.0, 0.78, 0.22),
        });
      }
    }
  }
}

function applySectionPose(node: TransformNode, pose: ArticulatedSectionPose): void {
  node.position.set(pose.x, pose.localY + RAIL_HEAD_HEIGHT_METERS, pose.z);
  node.rotation.set(-pose.pitchRad, pose.headingRad, 0);
}

/**
 * Loads the 3 modular Blender-authored Gera articulated tram .glb parts ONCE into shared
 * Babylon AssetContainers and instantiates multi-section bending trams with per-line GVB
 * livery colors, animated sliding passenger doors, glowing destination bars, and crisp
 * isometric line-number roof badges.
 */
export async function createTramVisualPool(
  urls: ArticulatedTramAssetUrls = DEFAULT_ARTICULATED_TRAM_URLS,
  scene: Scene,
  lighting: LightingController,
): Promise<TramVisualPool> {
  const [endContainer, centerContainer, bellowsContainer] = await Promise.all([
    LoadAssetContainerAsync(urls.endCarGlb, scene),
    LoadAssetContainerAsync(urls.centerCarGlb, scene),
    LoadAssetContainerAsync(urls.bellowsGlb, scene),
  ]);

  registerContainerNightEmissives(endContainer, lighting);
  registerContainerNightEmissives(centerContainer, lighting);
  registerContainerNightEmissives(bellowsContainer, lighting);

  const perLineLiveryMaterials = new Map<string, PBRMaterial>();
  const badgeMaterials = new Map<string, { mat: StandardMaterial; tex: DynamicTexture }>();
  const instances: TramVisualInstance[] = [];

  // Shared flicker-free static contact shadow material placed softly under each tram car
  const contactShadowMat = new StandardMaterial('tram_static_contact_shadow_mat', scene);
  contactShadowMat.diffuseColor = new Color3(0.04, 0.05, 0.07);
  contactShadowMat.disableLighting = true;
  contactShadowMat.alpha = 0.34;

  const getLineAccentMaterial = (hexColor: string, sourceMat: PBRMaterial): PBRMaterial => {
    const cacheKey = `${sourceMat.uniqueId}_${hexColor}`;
    const existing = perLineLiveryMaterials.get(cacheKey);
    if (existing) {
      return existing;
    }
    const cloned = sourceMat.clone(`tram_livery_${hexColor}_${sourceMat.uniqueId}`);
    cloned.albedoColor = Color3.FromHexString(hexColor);
    perLineLiveryMaterials.set(cacheKey, cloned);
    return cloned;
  };

  const getRoofBadgeMaterial = (label: string, hexColor: string): StandardMaterial => {
    const key = `${label}_${hexColor}`;
    const existing = badgeMaterials.get(key);
    if (existing) return existing.mat;

    const tex = new DynamicTexture(`tram_roof_badge_tex_${label}`, 128, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = hexColor;
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#1b1a18';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 120, 120);
    ctx.fillStyle = hexColor.toLowerCase() === '#fbba00' ? '#1c1812' : '#ffffff';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 64, 68);
    tex.update();

    const mat = new StandardMaterial(`tram_roof_badge_mat_${label}`, scene);
    mat.diffuseTexture = tex;
    mat.specularColor = Color3.Black();
    lighting.registerNightEmissive({
      material: mat,
      dayEmissiveColor: new Color3(0.18, 0.18, 0.18),
      nightEmissiveColor: new Color3(0.85, 0.85, 0.85),
    });
    badgeMaterials.set(key, { mat, tex });
    return mat;
  };

  return {
    spawnTram: (id: string, lineColorHex: string, lineBadgeLabel: string): TramVisualInstance => {
      const groupRoot = new TransformNode(`tram_art_group_${id}`, scene);

      const mountSection = (
        container: AssetContainer,
        suffix: string,
        invertDoorSides = false,
      ): {
        readonly root: TransformNode;
        readonly rightDoors: DoorNodeBinding[];
        readonly leftDoors: DoorNodeBinding[];
        readonly dispose: () => void;
      } => {
        const secRoot = new TransformNode(`tram_${id}_${suffix}`, scene);
        secRoot.parent = groupRoot;
        const inst = container.instantiateModelsToScene(
          (sourceName) => `${id}_${suffix}_${sourceName}`,
          false,
        );

        const rightDoors: DoorNodeBinding[] = [];
        const leftDoors: DoorNodeBinding[] = [];

        for (const rn of inst.rootNodes) {
          rn.parent = secRoot;
          for (const childMesh of rn.getChildMeshes(false)) {
            const lower = childMesh.name.toLowerCase();
            if (lower.includes('door_leaf_right')) {
              const targetList = invertDoorSides ? leftDoors : rightDoors;
              targetList.push({ node: childMesh, basePos: childMesh.position.clone(), sideSign: 1 });
            } else if (lower.includes('door_leaf_left')) {
              const targetList = invertDoorSides ? rightDoors : leftDoors;
              targetList.push({ node: childMesh, basePos: childMesh.position.clone(), sideSign: -1 });
            }

            if (childMesh.getTotalVertices() > 0) {
              childMesh.receiveShadows = true;
              lighting.registerShadowCaster(childMesh, false);
            }
            if (
              childMesh.material instanceof PBRMaterial &&
              childMesh.material.name.includes('tram_livery_orange')
            ) {
              childMesh.material = getLineAccentMaterial(lineColorHex, childMesh.material);
            }
          }
        }

        return {
          root: secRoot,
          rightDoors,
          leftDoors,
          dispose: () => {
            inst.dispose();
            secRoot.dispose();
          },
        };
      };

      const frontSec = mountSection(endContainer, 'front', false);
      const frontBellowsSec = mountSection(bellowsContainer, 'fbellows', false);
      const centerSec = mountSection(centerContainer, 'center', false);
      const rearBellowsSec = mountSection(bellowsContainer, 'rbellows', false);
      // Rear end car is rotated 180 deg (+PI), so its local left door faces the tram's RIGHT side!
      const rearSec = mountSection(endContainer, 'rear', true);

      // Crisp GVB line badge mounted cleanly on front roof fairing for instant isometric readability
      const roofBadge: Mesh = CreateBox(
        `tram_${id}_roof_badge`,
        { width: 1.35, height: 0.08, depth: 1.35 },
        scene,
      );
      roofBadge.position.set(0, 3.49, 1.5);
      roofBadge.material = getRoofBadgeMaterial(lineBadgeLabel, lineColorHex);
      roofBadge.parent = frontSec.root;
      roofBadge.isPickable = false;

      // Soft flicker-free static contact shadows grounding each articulated section onto the rails
      const makeCarShadow = (name: string, parent: TransformNode, depth: number, zOff: number): Mesh => {
        const s = CreateBox(name, { width: 2.55, height: 0.03, depth }, scene);
        s.position.set(0, 0.03, zOff);
        s.material = contactShadowMat;
        s.parent = parent;
        s.isPickable = false;
        return s;
      };
      const carShadows: Mesh[] = [
        makeCarShadow(`tram_${id}_sh_front`, frontSec.root, 7.6, 0.3),
        makeCarShadow(`tram_${id}_sh_center`, centerSec.root, 6.7, 0),
        makeCarShadow(`tram_${id}_sh_rear`, rearSec.root, 7.6, 0.3),
      ];

      const allRightDoors: DoorNodeBinding[] = [
        ...frontSec.rightDoors,
        ...centerSec.rightDoors,
        ...rearSec.rightDoors,
      ];
      const allLeftDoors: DoorNodeBinding[] = [
        ...frontSec.leftDoors,
        ...centerSec.leftDoors,
        ...rearSec.leftDoors,
      ];

      let currentlyVisible = true;
      let lastDoorSignature = '';

      const applyDoorSlide = (
        doors: readonly DoorNodeBinding[],
        openRatio: number,
      ): void => {
        const popOut = 0.08 * Math.sin(Math.min(1, openRatio * 2) * (Math.PI / 2));
        const slideZ = 0.92 * openRatio;
        for (const d of doors) {
          d.node.position.x = d.basePos.x + d.sideSign * popOut;
          d.node.position.z = d.basePos.z + slideZ;
        }
      };

      const instance: TramVisualInstance = {
        id,
        setArticulatedPose: (
          pose: ArticulatedTramPose,
          doorOpenProgress: number,
          activeDoorSide: 'right' | 'left' | 'both' | null,
        ) => {
          applySectionPose(frontSec.root, pose.frontCar);
          applySectionPose(frontBellowsSec.root, pose.frontBellows);
          applySectionPose(centerSec.root, pose.centerCar);
          applySectionPose(rearBellowsSec.root, pose.rearBellows);
          applySectionPose(rearSec.root, pose.rearCar);

          const rightOpen =
            activeDoorSide === 'right' || activeDoorSide === 'both' ? doorOpenProgress : 0;
          const leftOpen =
            activeDoorSide === 'left' || activeDoorSide === 'both' ? doorOpenProgress : 0;
          const sig = `${Math.round(rightOpen * 100)}_${Math.round(leftOpen * 100)}`;
          if (sig !== lastDoorSignature) {
            lastDoorSignature = sig;
            applyDoorSlide(allRightDoors, rightOpen);
            applyDoorSlide(allLeftDoors, leftOpen);
          }
        },
        setVisible: (visible: boolean) => {
          if (visible === currentlyVisible) return;
          currentlyVisible = visible;
          groupRoot.setEnabled(visible);
        },
        dispose: () => {
          roofBadge.dispose();
          for (const s of carShadows) s.dispose();
          frontSec.dispose();
          frontBellowsSec.dispose();
          centerSec.dispose();
          rearBellowsSec.dispose();
          rearSec.dispose();
          groupRoot.dispose();
        },
      };

      instances.push(instance);
      return instance;
    },
    dispose: () => {
      for (const inst of instances) {
        inst.dispose();
      }
      instances.length = 0;
      for (const mat of perLineLiveryMaterials.values()) {
        mat.dispose();
      }
      perLineLiveryMaterials.clear();
      for (const entry of badgeMaterials.values()) {
        entry.mat.dispose();
        entry.tex.dispose();
      }
      badgeMaterials.clear();
      contactShadowMat.dispose();
      endContainer.dispose();
      centerContainer.dispose();
      bellowsContainer.dispose();
    },
  };
}
