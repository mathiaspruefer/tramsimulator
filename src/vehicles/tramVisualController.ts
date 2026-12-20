import '@babylonjs/loaders/glTF';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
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
      } else if (mat.name.includes('tram_door_vestibule_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.52, 0.46, 0.34),
          nightEmissiveColor: new Color3(1.0, 0.88, 0.56),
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
  const badgeMaterials = new Map<string, { mat: StandardMaterial; tex: DynamicTexture }>();
  const instances: TramVisualInstance[] = [];

  const contactShadowMat = new StandardMaterial('tram_static_contact_shadow_mat', scene);
  contactShadowMat.diffuseColor = new Color3(0.04, 0.05, 0.07);
  contactShadowMat.disableLighting = true;
  contactShadowMat.alpha = 0.34;

  // Shared working twin-headlight V-shaped widening beam & rear red taillight fan textures/materials
  // CreateGround: v=0 (canvas y=256) is NEAR bumper/lamp emitter; v=1 (canvas y=0) is FAR ahead!
  const headlightBeamTex = new DynamicTexture('tram_headlight_beam_tex', { width: 128, height: 256 }, scene, false);
  headlightBeamTex.hasAlpha = true;
  {
    const ctx = headlightBeamTex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 256);
    // Twin narrow pinpoints at exact lamp spacing (y=254) widening smoothly into soft overlapping cones ahead (y=6)
    for (const cx of [46, 82]) {
      for (let layer = 0; layer < 8; layer++) {
        const spread = 0.45 + (layer / 7) * 0.65;
        const nearW = 2.8 * spread;
        const farW = 46 * spread;
        const grad = ctx.createLinearGradient(0, 256, 0, 4);
        const peakAlpha = layer < 3 ? 0.24 : 0.12;
        grad.addColorStop(0, `rgba(255, 252, 232, ${peakAlpha})`);
        grad.addColorStop(0.28, `rgba(255, 244, 205, ${peakAlpha * 0.78})`);
        grad.addColorStop(0.68, `rgba(255, 232, 175, ${peakAlpha * 0.42})`);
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
    // Narrow red emitters at rear bumper (y=128 -> v=0) widening smoothly behind the tram (y=4 -> v=1)
    for (const cx of [44, 84]) {
      for (let layer = 0; layer < 6; layer++) {
        const spread = 0.45 + (layer / 5) * 0.65;
        const nearW = 3.2 * spread;
        const farW = 36 * spread;
        const grad = ctx.createLinearGradient(0, 128, 0, 4);
        const peakAlpha = layer < 2 ? 0.34 : 0.16;
        grad.addColorStop(0, `rgba(255, 42, 30, ${peakAlpha})`);
        grad.addColorStop(0.45, `rgba(255, 26, 20, ${peakAlpha * 0.6})`);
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
      let leadingCabHidden = false;
      let lightsEnabled = true;
      let lastDoorSignature = '';
      let lastDoorSide: 'right' | 'left' | 'both' = 'right';
      let currentDirection: 'forward' | 'backward' = 'forward';
      let forwardHeadlightMeshes: Mesh[] = [];
      let forwardTaillightMeshes: Mesh[] = [];
      let reverseHeadlightMeshes: Mesh[] = [];
      let reverseTaillightMeshes: Mesh[] = [];

      const syncDirectionLights = (): void => {
        const isFwd = currentDirection === 'forward';
        for (const m of forwardHeadlightMeshes) m.isVisible = lightsEnabled && isFwd;
        for (const m of forwardTaillightMeshes) m.isVisible = lightsEnabled && isFwd;
        for (const m of reverseHeadlightMeshes) m.isVisible = lightsEnabled && !isFwd;
        for (const m of reverseTaillightMeshes) m.isVisible = lightsEnabled && !isFwd;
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

          // Mount working directional front headlight beams & rear red taillight glows on end cabs
          const isLeadingEnd = modIdx === 0;
          const isTrailingEnd = modIdx === def.modules.length - 1;
          if (isLeadingEnd || isTrailingEnd) {
            const halfLen = (mod.shadowLengthMeters ?? 8.8) * 0.5 + 0.12;
            const outSign = isLeadingEnd ? 1 : mod.flipOrientation ? 1 : -1;
            const outYaw = outSign > 0 ? 0 : Math.PI;

            const beam = CreateGround(
              `tram_${id}_hl_beam_${modIdx}`,
              { width: 4.6, height: 17.5, subdivisions: 1 },
              scene,
            );
            beam.position.set(0, 0.24, outSign * (halfLen + 8.6));
            beam.rotation.y = outYaw;
            beam.material = headlightBeamMat;
            beam.parent = secRoot;
            beam.isPickable = false;
            extraMeshes.push(beam);

            const tailGlow = CreateGround(
              `tram_${id}_tl_glow_${modIdx}`,
              { width: 4.4, height: 7.4, subdivisions: 1 },
              scene,
            );
            tailGlow.position.set(0, 0.24, outSign * (halfLen + 3.4));
            tailGlow.rotation.y = outYaw;
            tailGlow.material = taillightGlowMat;
            tailGlow.parent = secRoot;
            tailGlow.isPickable = false;
            extraMeshes.push(tailGlow);

            for (const lx of [-0.74, 0.74]) {
              const hlLens = CreateBox(
                `tram_${id}_hl_lens_${modIdx}_${lx}`,
                { width: 0.36, height: 0.22, depth: 0.16 },
                scene,
              );
              hlLens.position.set(lx, 0.94, outSign * (halfLen + 0.04));
              hlLens.material = frontLensMat;
              hlLens.parent = secRoot;
              hlLens.isPickable = false;
              extraMeshes.push(hlLens);

              const tlLens = CreateBox(
                `tram_${id}_tl_lens_${modIdx}_${lx}`,
                { width: 0.36, height: 0.22, depth: 0.16 },
                scene,
              );
              tlLens.position.set(lx, 0.94, outSign * (halfLen + 0.04));
              tlLens.material = rearLensMat;
              tlLens.parent = secRoot;
              tlLens.isPickable = false;
              extraMeshes.push(tlLens);

              if (isLeadingEnd) {
                forwardHeadlightMeshes.push(hlLens);
                reverseTaillightMeshes.push(tlLens);
              } else {
                forwardTaillightMeshes.push(tlLens);
                reverseHeadlightMeshes.push(hlLens);
              }
            }

            if (isLeadingEnd) {
              forwardHeadlightMeshes.push(beam);
              reverseTaillightMeshes.push(tailGlow);
            } else {
              forwardTaillightMeshes.push(tailGlow);
              reverseHeadlightMeshes.push(beam);
            }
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
      headlightBeamMat.alpha = 0.05 + t * 0.44;
      taillightGlowMat.alpha = 0.08 + t * 0.42;
      frontLensMat.emissiveColor.set(0.85 + 0.15 * t, 0.84 + 0.14 * t, 0.72 + 0.2 * t);
      rearLensMat.emissiveColor.set(0.82 + 0.18 * t, 0.1 + 0.08 * t, 0.06 + 0.06 * t);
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
