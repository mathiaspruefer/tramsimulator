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
import {
  type GeraTramModelId,
  TRAM_MODULE_GLB_URLS,
  type TramModuleAssetKey,
  getTramModelDefinition,
} from './tramCatalog';

export interface TramVisualInstance {
  readonly id: string;
  readonly getModelId: () => GeraTramModelId;
  readonly setModel: (modelId: GeraTramModelId) => void;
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
    modelId: GeraTramModelId,
  ) => TramVisualInstance;
  readonly dispose: () => void;
}

const RAIL_HEAD_HEIGHT_METERS = 0.3;

interface DoorNodeBinding {
  readonly node: AbstractMesh;
  readonly basePos: Vector3;
  readonly sideSign: 1 | -1;
}

interface MountedSection {
  readonly root: TransformNode;
  readonly rightDoors: DoorNodeBinding[];
  readonly leftDoors: DoorNodeBinding[];
  readonly extraMeshes: Mesh[];
  readonly dispose: () => void;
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
 * Loads all modular Blender-authored real Gera tram model .glb assets ONCE into shared
 * Babylon AssetContainers (Stadler TINA 44m, NGT8G 28m, Tatra KTNF8 27m, KT4D Double 38m),
 * supporting live model hot-swapping in Driver Mode, animated sliding doors, roof line
 * badges, and flicker-free static contact shadows.
 */
export async function createTramVisualPool(
  scene: Scene,
  lighting: LightingController,
): Promise<TramVisualPool> {
  const assetKeys = Object.keys(TRAM_MODULE_GLB_URLS) as TramModuleAssetKey[];
  const loadedEntries = await Promise.all(
    assetKeys.map(async (key) => {
      const container = await LoadAssetContainerAsync(TRAM_MODULE_GLB_URLS[key], scene);
      registerContainerNightEmissives(container, lighting);
      return [key, container] as const;
    }),
  );
  const containers = new Map<TramModuleAssetKey, AssetContainer>(loadedEntries);

  const perLineLiveryMaterials = new Map<string, PBRMaterial>();
  const badgeMaterials = new Map<string, { mat: StandardMaterial; tex: DynamicTexture }>();
  const instances: TramVisualInstance[] = [];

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
    spawnTram: (
      id: string,
      lineColorHex: string,
      lineBadgeLabel: string,
      initialModelId: GeraTramModelId,
    ): TramVisualInstance => {
      const groupRoot = new TransformNode(`tram_art_group_${id}`, scene);
      let currentModelId: GeraTramModelId = initialModelId;
      let mountedSections: MountedSection[] = [];
      let allRightDoors: DoorNodeBinding[] = [];
      let allLeftDoors: DoorNodeBinding[] = [];
      let currentlyVisible = true;
      let lastDoorSignature = '';

      const clearMountedSections = (): void => {
        for (const sec of mountedSections) {
          sec.dispose();
        }
        mountedSections = [];
        allRightDoors = [];
        allLeftDoors = [];
        lastDoorSignature = '';
      };

      const mountModel = (modelId: GeraTramModelId): void => {
        clearMountedSections();
        currentModelId = modelId;
        const def = getTramModelDefinition(modelId);

        def.modules.forEach((mod, modIdx) => {
          const container = containers.get(mod.assetKey);
          if (!container) return;

          const secRoot = new TransformNode(`tram_${id}_${modelId}_m${modIdx}`, scene);
          secRoot.parent = groupRoot;
          const inst = container.instantiateModelsToScene(
            (sourceName) => `${id}_${modelId}_m${modIdx}_${sourceName}`,
            false,
          );

          const rightDoors: DoorNodeBinding[] = [];
          const leftDoors: DoorNodeBinding[] = [];
          const extraMeshes: Mesh[] = [];

          for (const rn of inst.rootNodes) {
            rn.parent = secRoot;
            for (const childMesh of rn.getChildMeshes(false)) {
              const lower = childMesh.name.toLowerCase();
              if (lower.includes('door_leaf_right')) {
                const targetList = mod.flipOrientation ? leftDoors : rightDoors;
                targetList.push({ node: childMesh, basePos: childMesh.position.clone(), sideSign: 1 });
              } else if (lower.includes('door_leaf_left')) {
                const targetList = mod.flipOrientation ? rightDoors : leftDoors;
                targetList.push({ node: childMesh, basePos: childMesh.position.clone(), sideSign: -1 });
              }

              if (
                childMesh.material instanceof PBRMaterial &&
                childMesh.material.name.includes('tram_livery_orange')
              ) {
                childMesh.material = getLineAccentMaterial(lineColorHex, childMesh.material);
              }
            }
          }

          if (mod.mountRoofBadge) {
            const roofBadge = CreateBox(
              `tram_${id}_roof_badge_${modIdx}`,
              { width: 1.4, height: 0.08, depth: 1.4 },
              scene,
            );
            roofBadge.position.set(0, 3.54, 1.8);
            roofBadge.material = getRoofBadgeMaterial(lineBadgeLabel, lineColorHex);
            roofBadge.parent = secRoot;
            roofBadge.isPickable = false;
            extraMeshes.push(roofBadge);
          }

          if (mod.isCarBody && mod.shadowLengthMeters) {
            const shadow = CreateBox(
              `tram_${id}_sh_${modIdx}`,
              { width: 2.58, height: 0.03, depth: mod.shadowLengthMeters },
              scene,
            );
            shadow.position.set(0, 0.03, 0.15);
            shadow.material = contactShadowMat;
            shadow.parent = secRoot;
            shadow.isPickable = false;
            extraMeshes.push(shadow);
          }

          allRightDoors.push(...rightDoors);
          allLeftDoors.push(...leftDoors);

          mountedSections.push({
            root: secRoot,
            rightDoors,
            leftDoors,
            extraMeshes,
            dispose: () => {
              for (const m of extraMeshes) m.dispose();
              inst.dispose();
              secRoot.dispose();
            },
          });
        });

        groupRoot.setEnabled(currentlyVisible);
      };

      const applyDoorSlide = (doors: readonly DoorNodeBinding[], openRatio: number): void => {
        const popOut = 0.08 * Math.sin(Math.min(1, openRatio * 2) * (Math.PI / 2));
        const slideZ = 0.92 * openRatio;
        for (const d of doors) {
          d.node.position.x = d.basePos.x + d.sideSign * popOut;
          d.node.position.z = d.basePos.z + slideZ;
        }
      };

      mountModel(initialModelId);

      const instance: TramVisualInstance = {
        id,
        getModelId: () => currentModelId,
        setModel: (modelId: GeraTramModelId) => {
          if (modelId === currentModelId) return;
          mountModel(modelId);
        },
        setArticulatedPose: (
          pose: ArticulatedTramPose,
          doorOpenProgress: number,
          activeDoorSide: 'right' | 'left' | 'both' | null,
        ) => {
          const count = Math.min(mountedSections.length, pose.modulePoses.length);
          for (let i = 0; i < count; i++) {
            applySectionPose(mountedSections[i]!.root, pose.modulePoses[i]!);
          }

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
          clearMountedSections();
          groupRoot.dispose();
        },
      };

      instances.push(instance);
      return instance;
    },
    dispose: () => {
      for (const inst of instances) inst.dispose();
      instances.length = 0;
      for (const mat of perLineLiveryMaterials.values()) mat.dispose();
      perLineLiveryMaterials.clear();
      for (const entry of badgeMaterials.values()) {
        entry.mat.dispose();
        entry.tex.dispose();
      }
      badgeMaterials.clear();
      contactShadowMat.dispose();
      for (const c of containers.values()) c.dispose();
      containers.clear();
    },
  };
}
