import './style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { IsometricCameraController } from './camera/isometricCameraController';
import { DEFAULT_CAMERA_CONFIG } from './camera/isometricCameraState';
import { DEFAULT_RUNTIME_CONFIG, selectRenderBackend } from './core/engineConfig';
import { LightingController } from './rendering/lightingController';
import { createPlaceholderGroundRig } from './rendering/placeholderGround';
import { RenderMetricsCollector } from './rendering/renderMetrics';
import { M1Hud } from './ui/m1Hud';

function bootstrapM1App(): void {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #render-canvas element in index.html.');
  }

  const webGpuSupported = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const selectedBackend = selectRenderBackend(
    webGpuSupported,
    DEFAULT_RUNTIME_CONFIG.allowOptionalWebGpu,
  );

  // WebGL 2 is the mandatory baseline rendering engine.
  const engine = new Engine(canvas, true, {
    antialias: true,
    preserveDrawingBuffer: false,
    stencil: true,
  });

  const scene = new Scene(engine);

  let hud: M1Hud | null = null;

  const lightingController = new LightingController(scene, 'day', (mode) => {
    hud?.updateLighting(mode);
  });

  const cameraController = new IsometricCameraController(
    scene,
    engine,
    canvas,
    DEFAULT_CAMERA_CONFIG,
    (snapshot) => {
      hud?.updateCamera(snapshot);
    },
  );

  const groundRig = createPlaceholderGroundRig(
    scene,
    lightingController,
    DEFAULT_RUNTIME_CONFIG.defaultTileSizeMeters,
  );

  const metricsCollector = new RenderMetricsCollector(engine, scene);

  hud = new M1Hud({
    onRotateCCW: () => cameraController.rotateCounterClockwise(),
    onRotateCW: () => cameraController.rotateClockwise(),
    onSelectZoom: (index) => cameraController.setZoomPreset(index),
    onToggleLighting: () => lightingController.toggle(),
    onResetCamera: () => cameraController.reset(),
  });

  hud.updateCamera(cameraController.getSnapshot());
  hud.updateLighting(lightingController.getTargetMode());

  const handleGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) {
      return;
    }
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (event.code === 'KeyN') {
      lightingController.toggle();
    }
  };
  window.addEventListener('keydown', handleGlobalKeyDown);

  let telemetryAccumulatorSeconds = 0;

  engine.runRenderLoop(() => {
    const dtSeconds = Math.min(0.1, engine.getDeltaTime() / 1000);
    cameraController.update(dtSeconds);
    lightingController.update(dtSeconds);
    scene.render();

    telemetryAccumulatorSeconds += dtSeconds;
    if (telemetryAccumulatorSeconds >= 0.25) {
      telemetryAccumulatorSeconds = 0;
      hud?.updateCamera(cameraController.getSnapshot());
      hud?.updateTelemetry(selectedBackend, metricsCollector.sample());
    }
  });

  const onResize = (): void => {
    engine.resize();
    cameraController.handleResize();
  };
  window.addEventListener('resize', onResize);

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', handleGlobalKeyDown);
    hud?.dispose();
    metricsCollector.dispose();
    groundRig.dispose();
    cameraController.dispose();
    lightingController.dispose();
    scene.dispose();
    engine.dispose();
  });
}

try {
  bootstrapM1App();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const telemetryEl = document.getElementById('hud-telemetry');
  if (telemetryEl) {
    telemetryEl.textContent = `Initialization error: ${message}`;
  }
  console.error('[GeraTramSimulator] M1 bootstrap failed:', error);
}
