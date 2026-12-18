import './style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import {
  DEFAULT_RUNTIME_CONFIG,
  computeOrthographicBounds,
  selectRenderBackend,
} from './core/engineConfig';

function setHudStatus(message: string): void {
  const statusEl = document.getElementById('hud-status');
  if (statusEl) {
    statusEl.textContent = message;
  }
}

function bootstrapM0Scene(): void {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #render-canvas element in index.html.');
  }

  const webGpuSupported = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const selectedBackend = selectRenderBackend(
    webGpuSupported,
    DEFAULT_RUNTIME_CONFIG.allowOptionalWebGpu,
  );

  // M0 uses WebGL 2 Engine directly as the mandatory baseline renderer.
  const engine = new Engine(canvas, true, {
    antialias: true,
    preserveDrawingBuffer: false,
    stencil: true,
  });

  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.14, 0.16, 0.19, 1);

  // [Placeholder] Minimal M0 fixed orthographic camera (~45 deg tilt); full 4-rotation / 3-zoom controller is M1.
  const camera = new FreeCamera('m0_ortho_camera', new Vector3(-60, 85, -60), scene);
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.setTarget(Vector3.Zero());

  const applyOrthoBounds = (): void => {
    const width = Math.max(1, engine.getRenderWidth());
    const height = Math.max(1, engine.getRenderHeight());
    const bounds = computeOrthographicBounds(width, height, 45);
    camera.orthoLeft = bounds.left;
    camera.orthoRight = bounds.right;
    camera.orthoTop = bounds.top;
    camera.orthoBottom = bounds.bottom;
  };
  applyOrthoBounds();

  const light = new HemisphericLight('m0_ambient_light', new Vector3(0.4, 1, 0.2), scene);
  light.intensity = 0.95;

  // [Placeholder] 100 m x 100 m reference ground plane for M0 smoke verification only (no Gera geography yet).
  const ground = CreateGround('m0_placeholder_ground', { width: 100, height: 100, subdivisions: 10 }, scene);
  const groundMaterial = new StandardMaterial('m0_placeholder_ground_mat', scene);
  groundMaterial.diffuseColor = new Color3(0.42, 0.45, 0.39);
  groundMaterial.specularColor = new Color3(0.05, 0.05, 0.05);
  groundMaterial.wireframe = false;
  ground.material = groundMaterial;

  setHudStatus(
    `M0 Foundation • Backend: ${selectedBackend.toUpperCase()} (WebGL ${engine.webGLVersion}) • Placeholder ground only`,
  );

  engine.runRenderLoop(() => {
    scene.render();
  });

  const onResize = (): void => {
    engine.resize();
    applyOrthoBounds();
  };
  window.addEventListener('resize', onResize);

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('resize', onResize);
    scene.dispose();
    engine.dispose();
  });
}

try {
  bootstrapM0Scene();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  setHudStatus(`Initialization error: ${message}`);
  console.error('[GeraTramSimulator] M0 bootstrap failed:', error);
}
