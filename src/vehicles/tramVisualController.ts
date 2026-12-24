import '@babylonjs/loaders/glTF';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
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
    direction?: 'forward' | 'backward',
  ) => void;
  readonly setVisible: (visible: boolean) => void;
  readonly setLeadingCabHidden: (hidden: boolean) => void;
  readonly setLightsEnabled: (enabled: boolean) => void;
  readonly dispose: () => void;
}

export interface TramVisualPool {
  readonly spawnTram: (
    id: string,
    lineColorHex: string,
    lineBadgeLabel: string,
    modelId: GeraTramModelId,
  ) => TramVisualInstance;
  readonly setNightBlend: (nightBlend: number) => void;
  readonly dispose: () => void;
}

const RAIL_HEAD_HEIGHT_METERS = 0.3;

interface DoorNodeBinding {
  readonly node: TransformNode;
  readonly basePos: Vector3;
  readonly sideSign: 1 | -1;
  readonly slideSign: 1 | -1;
}

interface MountedSection {
  readonly root: TransformNode;
  readonly rightDoors: DoorNodeBinding[];
  readonly leftDoors: DoorNodeBinding[];
  readonly extraMeshes: Mesh[];
  readonly dispose: () => void;
}

function isInteriorIlluminatedMaterialName(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.includes('tram_interior_light_night') ||
    n.includes('tram_interior_wall') ||
    n.includes('tram_interior_ceiling') ||
    n.includes('tram_interior_floor') ||
    n.includes('tram_seat_') ||
    n.includes('hist_gotha_seat') ||
    n.includes('hist_wood_bench') ||
    n.includes('tram_grabpole_yellow') ||
    n.includes('tram_door_step') ||
    n.includes('tram_door_vestibule_night') ||
    n.includes('tram_pax_') ||
    n.includes('tram_driver_uniform') ||
    n.includes('tram_cab_desk')
  );
}

function computeInteriorBounceColor(mat: PBRMaterial | StandardMaterial, scale: number, warmFloor: number): Color3 {
  const base = mat instanceof PBRMaterial ? mat.albedoColor : mat.diffuseColor;
  if (!base) {
    return new Color3(warmFloor, warmFloor * 0.88, warmFloor * 0.64);
  }
  return new Color3(
    Math.min(1.4, Math.max(warmFloor, base.r * scale + warmFloor * 0.55)),
    Math.min(1.3, Math.max(warmFloor * 0.88, base.g * scale + warmFloor * 0.48)),
    Math.min(1.15, Math.max(warmFloor * 0.65, base.b * scale + warmFloor * 0.34)),
  );
}

function registerContainerNightEmissives(
  container: AssetContainer,
  lighting: LightingController,
): void {
  for (const mat of container.materials) {
    if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
      if (mat instanceof PBRMaterial) {
        // Prevent sky IBL from washing out tram paint, roofs & stripes while keeping subtle sheen
        mat.environmentIntensity = 0.22;
        mat.directIntensity = 1.1;
      }
      const lower = mat.name.toLowerCase();
      if (lower.includes('tram_windows_night')) {
        // Crystal-clear glazing so illuminated seats, grab poles & passengers pop clearly at night
        mat.alpha = 0.12;
        mat.backFaceCulling = false;
        mat.disableDepthWrite = true;
        if (mat instanceof PBRMaterial) {
          mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
          mat.roughness = 0.08;
          mat.metallic = 0.05;
          mat.environmentIntensity = 0.22;
          mat.albedoColor = new Color3(0.02, 0.04, 0.06);
        }
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.05, 0.045, 0.03),
        });
      } else if (lower.includes('tram_interior_light_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.35, 0.32, 0.25),
          nightEmissiveColor: new Color3(1.8, 1.65, 1.25),
        });
      } else if (lower.includes('tram_interior_wall') || lower.includes('tram_interior_ceiling')) {
        // Bright warm interior cabin bounce lighting at night so the whole interior reads clearly from 3rd-person
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.95, 0.84, 0.58),
        });
      } else if (lower.includes('tram_interior_floor')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.42, 0.37, 0.27),
        });
      } else if (
        lower.includes('tram_seat_') ||
        lower.includes('hist_gotha_seat') ||
        lower.includes('hist_wood_bench')
      ) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: computeInteriorBounceColor(mat, 1.1, 0.28),
        });
      } else if (lower.includes('tram_grabpole_yellow')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.95, 0.72, 0.18),
        });
      } else if (lower.includes('tram_door_step')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: new Color3(0.82, 0.58, 0.18),
        });
      } else if (
        lower.includes('tram_pax_') ||
        lower.includes('tram_driver_uniform') ||
        lower.includes('tram_cab_desk')
      ) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: Color3.Black(),
          nightEmissiveColor: computeInteriorBounceColor(mat, 0.95, 0.22),
        });
      } else if (lower.includes('tram_cab_screen_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.18, 0.42, 0.56),
          nightEmissiveColor: new Color3(0.48, 0.85, 1.0),
        });
      } else if (lower.includes('tram_headlights_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.45, 0.42, 0.32),
          nightEmissiveColor: new Color3(1.15, 1.1, 0.9),
        });
      } else if (lower.includes('tram_taillights_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.24, 0.04, 0.03),
          nightEmissiveColor: new Color3(1.1, 0.16, 0.12),
        });
      } else if (lower.includes('tram_dest_display_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.92, 0.62, 0.12),
          nightEmissiveColor: new Color3(1.0, 0.78, 0.22),
        });
      } else if (lower.includes('tram_door_vestibule_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.52, 0.46, 0.34),
          nightEmissiveColor: new Color3(1.35, 1.18, 0.78),
        });
      }
    }
  }
}

function shortestAngleDeltaRad(current: number, target: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function applySectionPose(node: TransformNode, pose: ArticulatedSectionPose): void {
  const targetY = pose.localY + RAIL_HEAD_HEIGHT_METERS;
  const distSq =
    (pose.x - node.position.x) * (pose.x - node.position.x) +
    (pose.z - node.position.z) * (pose.z - node.position.z);

  if (distSq > 225 || (node.position.x === 0 && node.position.z === 0 && node.rotation.y === 0)) {
    node.position.set(pose.x, targetY, pose.z);
    node.rotation.set(-pose.pitchRad, pose.headingRad, 0);
    return;
  }

  // Smooth hydraulic articulated yaw & pitch damping so every car bends fluidly like a chain in curves
  node.position.set(pose.x, targetY, pose.z);
  node.rotation.x += (-pose.pitchRad - node.rotation.x) * 0.25;
  node.rotation.y += shortestAngleDeltaRad(node.rotation.y, pose.headingRad) * 0.24;
  node.rotation.z = 0;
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
  const darkInteriorMaterials = new Map<number, Material>();
  const badgeMaterials = new Map<string, { mat: StandardMaterial; tex: DynamicTexture }>();
  const instances: TramVisualInstance[] = [];

  const getDarkInteriorMaterial = (sourceMat: PBRMaterial | StandardMaterial): Material => {
    const existing = darkInteriorMaterials.get(sourceMat.uniqueId);
    if (existing) return existing;
    const cloned = sourceMat.clone(`tram_dark_${sourceMat.uniqueId}`);
    if (cloned instanceof PBRMaterial || cloned instanceof StandardMaterial) {
      cloned.emissiveColor = Color3.Black();
    }
    darkInteriorMaterials.set(sourceMat.uniqueId, cloned);
    return cloned;
  };

  const contactShadowMat = new StandardMaterial('tram_static_contact_shadow_mat', scene);
  contactShadowMat.diffuseColor = new Color3(0.04, 0.05, 0.07);
  contactShadowMat.disableLighting = true;
  contactShadowMat.alpha = 0.34;

  // Shared per-socket single-cone headlight beam & red taillight textures
  // CreateGround: v=0 (canvas y=256) is NEAR socket apex (0, 0, 0); v=1 (canvas y=0) is FAR ahead on rails!
  const headlightBeamTex = new DynamicTexture('tram_headlight_beam_tex', { width: 128, height: 256 }, scene, false);
  headlightBeamTex.hasAlpha = true;
  {
    const ctx = headlightBeamTex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 256);
    const cx = 64;
    for (let layer = 0; layer < 6; layer++) {
      const spread = 0.40 + (layer / 5) * 0.68;
      const nearW = 4.2 * spread;
      const farW = 56 * spread;
      const grad = ctx.createLinearGradient(0, 256, 0, 4);
      const peakAlpha = layer < 3 ? 0.48 : 0.22;
      grad.addColorStop(0, `rgba(255, 252, 232, ${peakAlpha})`);
      grad.addColorStop(0.32, `rgba(255, 242, 200, ${peakAlpha * 0.66})`);
      grad.addColorStop(1, 'rgba(255, 224, 155, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx - nearW, 256);
      ctx.lineTo(cx + nearW, 256);
      ctx.lineTo(cx + farW, 4);
      ctx.lineTo(cx - farW, 4);
      ctx.closePath();
      ctx.fill();
    }
    headlightBeamTex.update(true);
  }
  const headlightBeamMat = new StandardMaterial('tram_headlight_beam_mat', scene);
  headlightBeamMat.diffuseTexture = headlightBeamTex;
  headlightBeamMat.emissiveTexture = headlightBeamTex;
  headlightBeamMat.emissiveColor = new Color3(1.0, 0.98, 0.88);
  headlightBeamMat.diffuseColor = Color3.Black();
  headlightBeamMat.specularColor = Color3.Black();
  headlightBeamMat.disableLighting = true;
  headlightBeamMat.useAlphaFromDiffuseTexture = true;
  headlightBeamMat.alphaMode = Constants.ALPHA_ADD;
  headlightBeamMat.alpha = 0.14;
  headlightBeamMat.backFaceCulling = false;
  headlightBeamMat.disableDepthWrite = true;

  const taillightGlowTex = new DynamicTexture('tram_taillight_glow_tex', { width: 128, height: 128 }, scene, false);
  taillightGlowTex.hasAlpha = true;
  {
    const ctx = taillightGlowTex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 128);
    const cx = 64;
    for (let layer = 0; layer < 5; layer++) {
      const spread = 0.42 + (layer / 4) * 0.66;
      const nearW = 5.0 * spread;
      const farW = 48 * spread;
      const grad = ctx.createLinearGradient(0, 128, 0, 4);
      const peakAlpha = layer < 2 ? 0.56 : 0.25;
      grad.addColorStop(0, `rgba(255, 48, 34, ${peakAlpha})`);
      grad.addColorStop(0.45, `rgba(255, 26, 20, ${peakAlpha * 0.56})`);
      grad.addColorStop(1, 'rgba(255, 18, 14, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx - nearW, 128);
      ctx.lineTo(cx + nearW, 128);
      ctx.lineTo(cx + farW, 4);
      ctx.lineTo(cx - farW, 4);
      ctx.closePath();
      ctx.fill();
    }
    taillightGlowTex.update(true);
  }
  const taillightGlowMat = new StandardMaterial('tram_taillight_glow_mat', scene);
  taillightGlowMat.diffuseTexture = taillightGlowTex;
  taillightGlowMat.emissiveTexture = taillightGlowTex;
  taillightGlowMat.emissiveColor = new Color3(1.0, 0.18, 0.14);
  taillightGlowMat.diffuseColor = Color3.Black();
  taillightGlowMat.specularColor = Color3.Black();
  taillightGlowMat.disableLighting = true;
  taillightGlowMat.useAlphaFromDiffuseTexture = true;
  taillightGlowMat.alphaMode = Constants.ALPHA_ADD;
  taillightGlowMat.alpha = 0.22;
  taillightGlowMat.backFaceCulling = false;
  taillightGlowMat.disableDepthWrite = true;

  const frontLensMat = new StandardMaterial('tram_active_front_lens_mat', scene);
  frontLensMat.diffuseColor = new Color3(1.0, 0.98, 0.88);
  frontLensMat.emissiveColor = new Color3(0.92, 0.9, 0.78);
  frontLensMat.disableLighting = true;

  const rearLensMat = new StandardMaterial('tram_active_rear_lens_mat', scene);
  rearLensMat.diffuseColor = new Color3(1.0, 0.14, 0.1);
  rearLensMat.emissiveColor = new Color3(0.95, 0.12, 0.08);
  rearLensMat.disableLighting = true;

  let currentNightBlend = 0;

  const getLineAccentMaterial = (hexColor: string, sourceMat: PBRMaterial): PBRMaterial => {
    const cacheKey = `${sourceMat.uniqueId}_${hexColor}`;
    const existing = perLineLiveryMaterials.get(cacheKey);
    if (existing) {
      return existing;
    }
    const cloned = sourceMat.clone(`tram_livery_${hexColor}_${sourceMat.uniqueId}`);
    // PBRMaterial albedoColor expects linear space; match vivid roof badge saturation!
    cloned.albedoColor = Color3.FromHexString(hexColor).toLinearSpace();
    cloned.environmentIntensity = 0.18;
    cloned.directIntensity = 1.15;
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
      let leadingCabHidden = false;
      let lightsEnabled = true;
      let lastDoorSignature = '';
      let lastDoorSide: 'right' | 'left' | 'both' = 'right';
      let currentDirection: 'forward' | 'backward' = 'forward';
      let forwardHeadlightMeshes: Mesh[] = [];
      let forwardTaillightMeshes: Mesh[] = [];
      let reverseHeadlightMeshes: Mesh[] = [];
      let reverseTaillightMeshes: Mesh[] = [];
      let interiorLightBindings: Array<{ mesh: { material: Material | null }; litMat: Material; darkMat: Material }> = [];

      const syncDirectionLights = (): void => {
        const isFwd = currentDirection === 'forward';
        for (const m of forwardHeadlightMeshes) m.isVisible = lightsEnabled && isFwd;
        for (const m of forwardTaillightMeshes) m.isVisible = lightsEnabled && isFwd;
        for (const m of reverseHeadlightMeshes) m.isVisible = lightsEnabled && !isFwd;
        for (const m of reverseTaillightMeshes) m.isVisible = lightsEnabled && !isFwd;
        for (const binding of interiorLightBindings) {
          binding.mesh.material = lightsEnabled ? binding.litMat : binding.darkMat;
        }
      };

      const clearMountedSections = (): void => {
        for (const sec of mountedSections) {
          sec.dispose();
        }
        mountedSections = [];
        allRightDoors = [];
        allLeftDoors = [];
        forwardHeadlightMeshes = [];
        forwardTaillightMeshes = [];
        reverseHeadlightMeshes = [];
        reverseTaillightMeshes = [];
        interiorLightBindings = [];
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

          const boundDoorNodes = new Set<number>();
          const registerDoorNode = (node: TransformNode): void => {
            if (boundDoorNodes.has(node.uniqueId)) return;
            const lower = node.name.toLowerCase();
            if (!lower.includes('door_leaf_')) return;
            boundDoorNodes.add(node.uniqueId);

            // Compute actual physical side in secRoot local space (immune to glTF handedness flips!)
            secRoot.computeWorldMatrix(true);
            node.computeWorldMatrix(true);
            const absX = node.getAbsolutePosition().x;
            const isPhysicalRight = absX >= 0;
            // For flipped trailing cab sections, secRoot itself is rotated 180° around Y during animation
            const targetList = mod.flipOrientation
              ? isPhysicalRight
                ? leftDoors
                : rightDoors
              : isPhysicalRight
                ? rightDoors
                : leftDoors;

            // Pop strictly outward away from tram centerline (x = 0) in node's local parent space
            const sideSign: 1 | -1 = node.position.x >= 0 ? 1 : -1;
            // In glTF child space, _f sits at smaller Z (more negative) and _r at larger Z -> slide apart!
            const slideSign: 1 | -1 = lower.includes('_f') ? -1 : 1;
            targetList.push({
              node,
              basePos: node.position.clone(),
              sideSign,
              slideSign,
            });
          };

          for (const rn of inst.rootNodes) {
            rn.parent = secRoot;
            for (const desc of rn.getDescendants(false)) {
              if (
                desc instanceof TransformNode &&
                desc.name.toLowerCase().includes('door_leaf_') &&
                !desc.name.toLowerCase().includes('_primitive')
              ) {
                registerDoorNode(desc);
              }
            }
            for (const childMesh of rn.getChildMeshes(false)) {
              if (childMesh.material instanceof PBRMaterial || childMesh.material instanceof StandardMaterial) {
                if (childMesh.material.name.includes('tram_windows_night')) {
                  childMesh.alphaIndex = 10;
                } else if (
                  childMesh.material instanceof PBRMaterial &&
                  childMesh.material.name.includes('tram_livery_orange')
                ) {
                  childMesh.material = getLineAccentMaterial(lineColorHex, childMesh.material);
                } else if (isInteriorIlluminatedMaterialName(childMesh.material.name)) {
                  interiorLightBindings.push({
                    mesh: childMesh,
                    litMat: childMesh.material,
                    darkMat: getDarkInteriorMaterial(childMesh.material),
                  });
                }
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

          // Mount illuminated lamp sockets + pitched socket-origin beams matching exact GLB coordinates
          const isLeadingEnd = modIdx === 0;
          const isTrailingEnd = modIdx === def.modules.length - 1;
          if (isLeadingEnd || isTrailingEnd) {
            interface SocketRigSpec {
              hlXs: readonly number[];
              hlY: number;
              hlZ: number;
              hlR: number;
              tlXs: readonly number[];
              tlY: number;
              tlZ: number;
              tlR: number;
            }
            const socketSpecs: Record<string, SocketRigSpec> = {
              tina_end: { hlXs: [-0.82, 0.82], hlY: 0.86, hlZ: 4.61, hlR: 0.16, tlXs: [-0.94, 0.94], tlY: 1.08, tlZ: 4.56, tlR: 0.11 },
              ngt8g_end: { hlXs: [-0.78, 0.78], hlY: 0.86, hlZ: 4.80, hlR: 0.15, tlXs: [-0.90, 0.90], tlY: 1.08, tlZ: 4.75, tlR: 0.10 },
              tatra_end: { hlXs: [-0.68, 0.68], hlY: 0.96, hlZ: 4.33, hlR: 0.145, tlXs: [-0.85, 0.85], tlY: 1.16, tlZ: 4.31, tlR: 0.10 },
              tatra_rear: { hlXs: [-0.68, 0.68], hlY: 0.96, hlZ: 4.33, hlR: 0.145, tlXs: [-0.85, 0.85], tlY: 1.16, tlZ: 4.31, tlR: 0.10 },
              gotha_tw16: { hlXs: [0], hlY: 1.18, hlZ: 5.54, hlR: 0.135, tlXs: [-0.64, 0.64], tlY: 1.20, tlZ: 5.49, tlR: 0.08 },
              gotha_bw: { hlXs: [0], hlY: 1.18, hlZ: 5.54, hlR: 0.135, tlXs: [-0.64, 0.64], tlY: 1.20, tlZ: 5.49, tlR: 0.08 },
              tw12: { hlXs: [0], hlY: 1.20, hlZ: 5.09, hlR: 0.135, tlXs: [-0.64, 0.64], tlY: 1.22, tlZ: 5.04, tlR: 0.08 },
              tw29: { hlXs: [0], hlY: 1.22, hlZ: 4.42, hlR: 0.135, tlXs: [-0.64, 0.64], tlY: 1.24, tlZ: 4.37, tlR: 0.08 },
            };
            const sp = socketSpecs[mod.assetKey] ?? {
              hlXs: [-0.74, 0.74],
              hlY: 0.90,
              hlZ: (mod.shadowLengthMeters ?? 8.8) * 0.5 + 0.12,
              hlR: 0.14,
              tlXs: [-0.80, 0.80],
              tlY: 1.08,
              tlZ: (mod.shadowLengthMeters ?? 8.8) * 0.5 + 0.10,
              tlR: 0.10,
            };
            const outSign: 1 | -1 = isLeadingEnd ? 1 : mod.flipOrientation ? 1 : -1;
            const isSingleCar = isLeadingEnd && isTrailingEnd;

            const mountSocket = (
              tag: string,
              x: number,
              y: number,
              z: number,
              radius: number,
              dirSign: 1 | -1,
              isHeadlight: boolean,
              list: Mesh[],
            ): void => {
              const beamLen = isHeadlight ? 21.5 : 9.5;
              const beamWidth = isHeadlight ? 3.2 : 2.4;
              const pitchDown = Math.atan2(y - 0.04, beamLen);

              const lens = CreateCylinder(
                `tram_${id}_${modIdx}_${tag}_lens`,
                { height: 0.05, diameter: radius * 2, tessellation: 14 },
                scene,
              );
              lens.position.set(x, y, dirSign * (z + 0.025));
              lens.rotation.x = Math.PI / 2;
              lens.material = isHeadlight ? frontLensMat : rearLensMat;
              lens.parent = secRoot;
              lens.isPickable = false;
              extraMeshes.push(lens);
              list.push(lens);

              const pivot = new TransformNode(`tram_${id}_${modIdx}_${tag}_piv`, scene);
              pivot.parent = secRoot;
              pivot.position.set(x, y, dirSign * (z + 0.02));
              pivot.rotation.y = dirSign > 0 ? 0 : Math.PI;
              pivot.rotation.x = pitchDown;

              const beam = CreateGround(
                `tram_${id}_${modIdx}_${tag}_beam`,
                { width: beamWidth, height: beamLen, subdivisions: 1 },
                scene,
              );
              beam.parent = pivot;
              beam.position.set(0, 0, beamLen * 0.5);
              beam.material = isHeadlight ? headlightBeamMat : taillightGlowMat;
              beam.isPickable = false;
              extraMeshes.push(beam);
              list.push(beam);
            };

            sp.hlXs.forEach((hx, i) => {
              mountSocket(
                `hl_${i}`,
                hx,
                sp.hlY,
                sp.hlZ,
                sp.hlR,
                outSign,
                true,
                isLeadingEnd ? forwardHeadlightMeshes : reverseHeadlightMeshes,
              );
            });
            const tlDir: 1 | -1 = isSingleCar ? -1 : outSign;
            sp.tlXs.forEach((tx, i) => {
              mountSocket(
                `tl_${i}`,
                tx,
                sp.tlY,
                sp.tlZ,
                sp.tlR,
                tlDir,
                false,
                isSingleCar ? forwardHeadlightMeshes : isLeadingEnd ? reverseTaillightMeshes : forwardTaillightMeshes,
              );
            });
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

        syncDirectionLights();
        groupRoot.setEnabled(currentlyVisible);
        for (const sec of mountedSections) {
          sec.root.setEnabled(!leadingCabHidden);
        }
      };

      const applyDoorSlide = (doors: readonly DoorNodeBinding[], openRatio: number): void => {
        const popOut = 0.16 * Math.sin(Math.min(1, openRatio * 2.2) * (Math.PI / 2));
        const slideZ = 0.78 * openRatio;
        for (const d of doors) {
          d.node.position.x = d.basePos.x + d.sideSign * popOut;
          d.node.position.z = d.basePos.z + d.slideSign * slideZ;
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
          direction: 'forward' | 'backward' = 'forward',
        ) => {
          if (direction !== currentDirection) {
            currentDirection = direction;
            syncDirectionLights();
          }
          const count = Math.min(mountedSections.length, pose.modulePoses.length);
          for (let i = 0; i < count; i++) {
            applySectionPose(mountedSections[i]!.root, pose.modulePoses[i]!);
          }

          if (activeDoorSide !== null) {
            lastDoorSide = activeDoorSide;
          }
          const effectiveSide = doorOpenProgress > 0.001 ? lastDoorSide : activeDoorSide;
          const rightOpen =
            effectiveSide === 'right' || effectiveSide === 'both' ? doorOpenProgress : 0;
          const leftOpen =
            effectiveSide === 'left' || effectiveSide === 'both' ? doorOpenProgress : 0;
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
        setLeadingCabHidden: (hidden: boolean) => {
          if (hidden === leadingCabHidden) return;
          leadingCabHidden = hidden;
          for (const sec of mountedSections) {
            sec.root.setEnabled(!hidden);
          }
        },
        setLightsEnabled: (enabled: boolean) => {
          if (enabled === lightsEnabled) return;
          lightsEnabled = enabled;
          syncDirectionLights();
        },
        dispose: () => {
          clearMountedSections();
          groupRoot.dispose();
        },
      };

      instances.push(instance);
      return instance;
    },
    setNightBlend: (blend: number) => {
      const t = Math.max(0, Math.min(1, blend));
      if (Math.abs(t - currentNightBlend) < 0.002) return;
      currentNightBlend = t;
      headlightBeamMat.alpha = 0.09 + t * 0.64;
      taillightGlowMat.alpha = 0.12 + t * 0.60;
      frontLensMat.emissiveColor.set(0.88 + 0.12 * t, 0.86 + 0.14 * t, 0.74 + 0.22 * t);
      rearLensMat.emissiveColor.set(0.86 + 0.14 * t, 0.12 + 0.08 * t, 0.08 + 0.06 * t);
    },
    dispose: () => {
      for (const inst of instances) inst.dispose();
      instances.length = 0;
      for (const mat of perLineLiveryMaterials.values()) mat.dispose();
      perLineLiveryMaterials.clear();
      for (const mat of darkInteriorMaterials.values()) mat.dispose();
      darkInteriorMaterials.clear();
      for (const entry of badgeMaterials.values()) {
        entry.mat.dispose();
        entry.tex.dispose();
      }
      badgeMaterials.clear();
      contactShadowMat.dispose();
      headlightBeamMat.dispose();
      headlightBeamTex.dispose();
      taillightGlowMat.dispose();
      taillightGlowTex.dispose();
      frontLensMat.dispose();
      rearLensMat.dispose();
      for (const c of containers.values()) c.dispose();
      containers.clear();
    },
  };
}
