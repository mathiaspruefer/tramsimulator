import '@babylonjs/loaders/glTF';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingController } from '../rendering/lightingController';
import type { TrackPose } from '../track/trackGraph';

export interface TramVisualInstance {
  readonly id: string;
  readonly setPose: (pose: TrackPose, localY?: number, pitchRad?: number) => void;
  readonly setVisible: (visible: boolean) => void;
  readonly dispose: () => void;
}

export interface TramVisualPool {
  readonly spawnTram: (id: string, lineColorHex: string) => TramVisualInstance;
  readonly dispose: () => void;
}

const RAIL_HEAD_HEIGHT_METERS = 0.3;

/**
 * Loads the Blender-authored placeholder tram .glb ONCE into a shared Babylon AssetContainer
 * and instantiates lightweight multi-tram visuals with per-line GVB livery accent colors
 * and shared night-emissive interior/headlight illumination.
 */
export async function createTramVisualPool(
  glbUrl: string,
  scene: Scene,
  lighting: LightingController,
): Promise<TramVisualPool> {
  const container: AssetContainer = await LoadAssetContainerAsync(glbUrl, scene);
  const perLineLiveryMaterials = new Map<string, PBRMaterial>();
  const instances: TramVisualInstance[] = [];

  // Register shared night-emissive materials once on the container template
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
          dayEmissiveColor: new Color3(0.35, 0.33, 0.25),
          nightEmissiveColor: new Color3(1.0, 0.96, 0.8),
        });
      } else if (mat.name.includes('tram_taillights_night')) {
        lighting.registerNightEmissive({
          material: mat,
          dayEmissiveColor: new Color3(0.2, 0.03, 0.02),
          nightEmissiveColor: new Color3(0.95, 0.14, 0.1),
        });
      }
    }
  }

  const getLineAccentMaterial = (hexColor: string, sourceMat: PBRMaterial): PBRMaterial => {
    const existing = perLineLiveryMaterials.get(hexColor);
    if (existing) {
      return existing;
    }
    const cloned = sourceMat.clone(`tram_livery_${hexColor}`);
    cloned.albedoColor = Color3.FromHexString(hexColor);
    perLineLiveryMaterials.set(hexColor, cloned);
    return cloned;
  };

  return {
    spawnTram: (id: string, lineColorHex: string): TramVisualInstance => {
      const root = new TransformNode(`tram_visual_${id}`, scene);
      const instantiated = container.instantiateModelsToScene(
        (sourceName) => `${id}_${sourceName}`,
        false,
      );

      for (const rootNode of instantiated.rootNodes) {
        rootNode.parent = root;
        for (const childMesh of rootNode.getChildMeshes(false)) {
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

      let currentlyVisible = true;
      const instance: TramVisualInstance = {
        id,
        setPose: (pose: TrackPose, localY = 0, pitchRad = 0) => {
          root.position.set(pose.x, localY + RAIL_HEAD_HEIGHT_METERS, pose.z);
          root.rotation.set(-pitchRad, pose.headingRad, 0);
        },
        setVisible: (visible: boolean) => {
          if (visible === currentlyVisible) return;
          currentlyVisible = visible;
          root.setEnabled(visible);
        },
        dispose: () => {
          instantiated.dispose();
          root.dispose();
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
      container.dispose();
    },
  };
}
