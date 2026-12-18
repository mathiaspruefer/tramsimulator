import '@babylonjs/loaders/glTF';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingController } from '../rendering/lightingController';
import type { TrackPose } from '../track/trackGraph';

export interface TramVisualInstance {
  readonly id: string;
  readonly setPose: (pose: TrackPose) => void;
  readonly dispose: () => void;
}

const RAIL_HEAD_HEIGHT_METERS = 0.2;

/**
 * Loads the Blender-authored placeholder tram .glb and binds it cleanly onto
 * a rail-locked TransformNode with night-emissive interior/headlight support.
 */
export async function loadTramVisualInstance(
  id: string,
  glbUrl: string,
  scene: Scene,
  lighting: LightingController,
): Promise<TramVisualInstance> {
  const root = new TransformNode(`tram_visual_${id}`, scene);
  const result = await ImportMeshAsync(glbUrl, scene);

  const loadedMeshes: AbstractMesh[] = result.meshes;
  const registeredMaterials = new Set<string>();

  for (const mesh of loadedMeshes) {
    if (!mesh.parent) {
      mesh.parent = root;
    }

    if (mesh.getTotalVertices() > 0) {
      mesh.receiveShadows = true;
      lighting.registerShadowCaster(mesh, false);
    }

    const mat = mesh.material;
    if (mat && !registeredMaterials.has(mat.name)) {
      registeredMaterials.add(mat.name);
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
  }

  return {
    id,
    setPose: (pose: TrackPose) => {
      root.position.set(pose.x, RAIL_HEAD_HEIGHT_METERS, pose.z);
      root.rotation.y = pose.headingRad;
    },
    dispose: () => {
      for (const mesh of loadedMeshes) {
        mesh.dispose(false, true);
      }
      root.dispose();
    },
  };
}
