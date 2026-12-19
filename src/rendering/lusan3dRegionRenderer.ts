import '@babylonjs/loaders/glTF';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

export interface Lusan3dRegionBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface Lusan3dRegionMeta {
  readonly schemaVersion: 1;
  readonly name: string;
  readonly glbUrl: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly anchorZ: number;
  readonly bounds: Lusan3dRegionBounds;
  readonly focusX: number;
  readonly focusZ: number;
  readonly coveredTileKeys: readonly string[];
  readonly triangles: number;
  readonly verticalOffsetAppliedMeters: number;
}

export type Lusan3dLoadState = 'idle' | 'loading' | 'loaded' | 'error';

export interface Lusan3dRegionController {
  readonly isEnabled: () => boolean;
  readonly getLoadState: () => Lusan3dLoadState;
  readonly getMeta: () => Lusan3dRegionMeta | null;
  readonly setEnabled: (enabled: boolean) => Promise<Lusan3dRegionMeta | null>;
  readonly setNightBlend: (nightBlend: number) => void;
  readonly dispose: () => void;
}

/**
 * Lazy-loaded offline Google 3D Photogrammetry region renderer for Gera-Lusan
 * (exported from the user's Blosm Blender scene into public/assets/regions/gera_lusan_3d.glb).
 * Zero startup cost: fetches the GLB only when the user enables the "Lusan 3D" view option in Netzmodus.
 */
export function createLusan3dRegionController(
  scene: Scene,
  onStateChange?: (enabled: boolean, state: Lusan3dLoadState, meta: Lusan3dRegionMeta | null) => void,
): Lusan3dRegionController {
  let enabled = false;
  let loadState: Lusan3dLoadState = 'idle';
  let meta: Lusan3dRegionMeta | null = null;
  let container: AssetContainer | null = null;
  let anchor: TransformNode | null = null;
  let loadPromise: Promise<Lusan3dRegionMeta | null> | null = null;
  let nightBlend = 0;
  let isDisposed = false;
  const tunedPbrMats: PBRMaterial[] = [];
  const tunedStdMats: StandardMaterial[] = [];

  const applyNightTint = (): void => {
    // Photogrammetry textures carry baked daylight: keep natural neutral albedo by day,
    // and smoothly dim into atmospheric blue-grey twilight at night so trams & streetlamps pop!
    const dayLum = 1.0;
    const nightR = 0.26;
    const nightG = 0.30;
    const nightB = 0.42;
    const r = dayLum * (1 - nightBlend) + nightR * nightBlend;
    const g = dayLum * (1 - nightBlend) + nightG * nightBlend;
    const b = dayLum * (1 - nightBlend) + nightB * nightBlend;

    for (const mat of tunedPbrMats) {
      mat.albedoColor.set(r, g, b);
    }
    for (const mat of tunedStdMats) {
      mat.diffuseColor.set(r, g, b);
    }
  };

  const ensureLoaded = async (): Promise<Lusan3dRegionMeta | null> => {
    if (loadState === 'loaded' && meta) return meta;
    if (loadPromise) return loadPromise;

    loadState = 'loading';
    onStateChange?.(enabled, loadState, meta);

    loadPromise = (async () => {
      try {
        const metaRes = await fetch('./assets/regions/gera_lusan_3d_meta.json');
        if (!metaRes.ok) {
          throw new Error(`Lusan 3D Metadaten HTTP ${metaRes.status}`);
        }
        const loadedMeta = (await metaRes.json()) as Lusan3dRegionMeta;
        if (isDisposed) return null;
        meta = loadedMeta;

        const loadedContainer = await LoadAssetContainerAsync(loadedMeta.glbUrl, scene);
        if (isDisposed) {
          loadedContainer.dispose();
          return null;
        }

        loadedContainer.addAllToScene();
        const root = new TransformNode('gera_lusan_3d_photogrammetry_anchor', scene);
        root.position.set(loadedMeta.anchorX, loadedMeta.anchorY, loadedMeta.anchorZ);
        // Align glTF/Babylon __root__ (-X, +Y, -Z) to exact Local Gera (+East, +Up, +North)
        root.rotation.y = Math.PI;
        for (const rn of loadedContainer.rootNodes) {
          rn.parent = root;
        }

        for (const mat of loadedContainer.materials) {
          if (mat instanceof PBRMaterial) {
            // Photogrammetry textures carry real baked sunlight: unlit preserves full photographic contrast & color!
            mat.unlit = true;
            mat.metallic = 0;
            mat.roughness = 1.0;
            mat.backFaceCulling = true;
            tunedPbrMats.push(mat);
          } else if (mat instanceof StandardMaterial) {
            mat.disableLighting = true;
            mat.specularColor = Color3.Black();
            tunedStdMats.push(mat);
          }
        }
        for (const m of loadedContainer.meshes) {
          m.isPickable = false;
          m.receiveShadows = false;
          m.freezeWorldMatrix();
        }

        container = loadedContainer;
        anchor = root;
        applyNightTint();
        anchor.setEnabled(enabled);

        loadState = 'loaded';
        onStateChange?.(enabled, loadState, meta);
        return meta;
      } catch (err) {
        console.error('[Lusan3D] Failed loading Lusan 3D photogrammetry patch:', err);
        loadState = 'error';
        enabled = false;
        onStateChange?.(false, loadState, meta);
        return null;
      } finally {
        loadPromise = null;
      }
    })();

    return loadPromise;
  };

  return {
    isEnabled: () => enabled,
    getLoadState: () => loadState,
    getMeta: () => meta,
    setEnabled: async (nextEnabled: boolean): Promise<Lusan3dRegionMeta | null> => {
      if (isDisposed) return null;
      enabled = nextEnabled;
      if (nextEnabled) {
        onStateChange?.(true, loadState === 'loaded' ? 'loaded' : 'loading', meta);
        const loadedMeta = await ensureLoaded();
        if (anchor) {
          anchor.setEnabled(enabled && loadState === 'loaded');
        }
        return loadedMeta;
      }
      if (anchor) {
        anchor.setEnabled(false);
      }
      onStateChange?.(false, loadState, meta);
      return meta;
    },
    setNightBlend: (blend: number) => {
      const clamped = Math.max(0, Math.min(1, blend));
      if (Math.abs(clamped - nightBlend) < 0.004) return;
      nightBlend = clamped;
      applyNightTint();
    },
    dispose: () => {
      isDisposed = true;
      tunedPbrMats.length = 0;
      tunedStdMats.length = 0;
      container?.dispose();
      anchor?.dispose();
      container = null;
      anchor = null;
    },
  };
}
