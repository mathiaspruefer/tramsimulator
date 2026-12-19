import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { BostrabAspect, LiveTramSignalState } from '../track/tramSignalSystem';
import type { ElevationGrid } from '../world/elevationGrid';

export interface TramSignalRig {
  readonly signalCount: number;
  readonly syncSignals: (signals: readonly LiveTramSignalState[]) => void;
  readonly dispose: () => void;
}

function createBostrabAspectTexture(aspect: BostrabAspect, scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(`bostrab_tex_${aspect}`, 128, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Matte black BOStrab signal housing with thin white safety border
  ctx.fillStyle = '#0c0d10';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = aspect === 'F0' ? '#e63b2e' : '#3a3f46';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 120);

  ctx.lineCap = 'round';
  ctx.shadowBlur = 14;

  if (aspect === 'F0') {
    // Horizontal white bar (Halt / Stop) + crisp red corner indicator dot for instant isometric readability
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(22, 64);
    ctx.lineTo(106, 64);
    ctx.stroke();

    ctx.fillStyle = '#ff3828';
    ctx.shadowColor = '#ff3828';
    ctx.beginPath();
    ctx.arc(64, 24, 9, 0, Math.PI * 2);
    ctx.fill();
  } else if (aspect === 'F1') {
    // Vertical white bar (Fahrt geradeaus / Proceed straight)
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#c8f8ff';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(64, 20);
    ctx.lineTo(64, 108);
    ctx.stroke();
  } else if (aspect === 'F2') {
    // Diagonal left bar (\ — Fahrt nach links)
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#c8f8ff';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(28, 24);
    ctx.lineTo(100, 104);
    ctx.stroke();
  } else if (aspect === 'F3') {
    // Diagonal right bar (/ — Fahrt nach rechts)
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#c8f8ff';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(100, 24);
    ctx.lineTo(28, 104);
    ctx.stroke();
  } else {
    // F4: Glowing amber caution dot (Halt erwarten)
    ctx.fillStyle = '#ffbb28';
    ctx.shadowColor = '#ffaa14';
    ctx.beginPath();
    ctx.arc(64, 64, 26, 0, Math.PI * 2);
    ctx.fill();
  }

  tex.update();
  return tex;
}

/**
 * Renders Gera's full 3D trackside German BOStrab tram signaling network (`F0` / `F1` / `F2` /
 * `F3` / `F4`) using GPU ThinInstances (7 draw calls total for all signals across the city).
 * Each signal features a dark steel mast, black hooded housing, and a bright emissive aspect
 * face tilted slightly upward so aspects are readable from our 45° isometric camera.
 */
export function createTramSignalRenderer(
  scene: Scene,
  initialSignals: readonly LiveTramSignalState[],
  elevationGrid: ElevationGrid,
): TramSignalRig {
  const count = initialSignals.length;

  const mastMat = new StandardMaterial('bostrab_mast_mat', scene);
  mastMat.diffuseColor = new Color3(0.24, 0.26, 0.29);
  mastMat.specularColor = new Color3(0.18, 0.18, 0.2);

  const housingMat = new StandardMaterial('bostrab_housing_mat', scene);
  housingMat.diffuseColor = new Color3(0.08, 0.09, 0.11);
  housingMat.specularColor = new Color3(0.12, 0.12, 0.14);

  const MAST_H = 3.8;
  const mastMesh = CreateCylinder(
    'gera_bostrab_signal_masts',
    { height: MAST_H, diameterTop: 0.14, diameterBottom: 0.18, tessellation: 6 },
    scene,
  );
  mastMesh.material = mastMat;
  mastMesh.isPickable = false;

  const housingMesh = CreateBox(
    'gera_bostrab_signal_housings',
    { width: 0.92, height: 0.98, depth: 0.42 },
    scene,
  );
  housingMesh.material = housingMat;
  housingMesh.isPickable = false;

  const aspects: readonly BostrabAspect[] = ['F0', 'F1', 'F2', 'F3', 'F4'];
  const aspectMeshes = new Map<BostrabAspect, Mesh>();
  const aspectMats: StandardMaterial[] = [];
  const aspectTexs: DynamicTexture[] = [];

  for (const asp of aspects) {
    const tex = createBostrabAspectTexture(asp, scene);
    const mat = new StandardMaterial(`bostrab_face_mat_${asp}`, scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = Color3.Black();
    mat.useEmissiveAsIllumination = true;
    mat.disableLighting = true;
    mat.backFaceCulling = false;

    // Dual-visibility square aspect face (0.86 m x 0.86 m) clearly readable at Street & District zooms
    const face = CreatePlane(`gera_bostrab_face_${asp}`, { size: 0.86 }, scene);
    face.material = mat;
    face.isPickable = false;
    face.isVisible = false;

    aspectMeshes.set(asp, face);
    aspectMats.push(mat);
    aspectTexs.push(tex);
  }

  // Precompute static mast/housing/face transforms for every signal post
  const faceTransformByIndex: Matrix[] = [];
  const unitScale = new Vector3(1, 1, 1);

  if (count > 0) {
    const mastBuf = new Float32Array(count * 16);
    const housingBuf = new Float32Array(count * 16);

    for (let i = 0; i < count; i++) {
      const post = initialSignals[i]!.post;
      const groundY = elevationGrid.sampleLocalY(post.x, post.z);
      // Face oncoming trams (trackHeadingRad + PI) tilted 26° upward for crisp 45° isometric visibility
      const faceYaw = post.trackHeadingRad + Math.PI;
      const mastRot = Quaternion.RotationYawPitchRoll(faceYaw, 0, 0);
      const faceRot = Quaternion.RotationYawPitchRoll(faceYaw, -0.44, 0);

      Matrix.Compose(unitScale, mastRot, new Vector3(post.x, groundY + MAST_H * 0.5, post.z)).copyToArray(
        mastBuf,
        i * 16,
      );
      Matrix.Compose(unitScale, mastRot, new Vector3(post.x, groundY + MAST_H + 0.15, post.z)).copyToArray(
        housingBuf,
        i * 16,
      );

      // Offset slightly in front of housing toward approaching tram
      const fwdX = -Math.sin(post.trackHeadingRad) * 0.26;
      const fwdZ = -Math.cos(post.trackHeadingRad) * 0.26;
      faceTransformByIndex.push(
        Matrix.Compose(
          unitScale,
          faceRot,
          new Vector3(post.x + fwdX, groundY + MAST_H + 0.24, post.z + fwdZ),
        ),
      );
    }

    mastMesh.thinInstanceSetBuffer('matrix', mastBuf, 16, true);
    housingMesh.thinInstanceSetBuffer('matrix', housingBuf, 16, true);
    mastMesh.alwaysSelectAsActiveMesh = true;
    housingMesh.alwaysSelectAsActiveMesh = true;
  } else {
    mastMesh.isVisible = false;
    housingMesh.isVisible = false;
  }

  let lastSignature = '';

  const syncSignals = (signals: readonly LiveTramSignalState[]): void => {
    if (count === 0) return;
    let sig = '';
    for (let i = 0; i < signals.length; i++) {
      sig += signals[i]!.aspect;
    }
    if (sig === lastSignature) return;
    lastSignature = sig;

    const buckets: Record<BostrabAspect, number[]> = {
      F0: [],
      F1: [],
      F2: [],
      F3: [],
      F4: [],
    };

    for (let i = 0; i < signals.length && i < faceTransformByIndex.length; i++) {
      const m = faceTransformByIndex[i]!;
      const arr = buckets[signals[i]!.aspect];
      for (let k = 0; k < 16; k++) arr.push(m.m[k]!);
    }

    for (const asp of aspects) {
      const mesh = aspectMeshes.get(asp)!;
      const arr = buckets[asp];
      if (arr.length > 0) {
        mesh.isVisible = true;
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.thinInstanceSetBuffer('matrix', new Float32Array(arr), 16, false);
      } else {
        mesh.isVisible = false;
      }
    }
  };

  syncSignals(initialSignals);

  return {
    signalCount: count,
    syncSignals,
    dispose: () => {
      mastMesh.dispose();
      housingMesh.dispose();
      mastMat.dispose();
      housingMat.dispose();
      for (const m of aspectMeshes.values()) m.dispose();
      for (const mat of aspectMats) mat.dispose();
      for (const tex of aspectTexs) tex.dispose();
    },
  };
}
