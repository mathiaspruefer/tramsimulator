import './style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { IsometricCameraController } from './camera/isometricCameraController';
import { DEFAULT_CAMERA_CONFIG, type IsometricCameraConfig } from './camera/isometricCameraState';
import { DEFAULT_RUNTIME_CONFIG, selectRenderBackend } from './core/engineConfig';
import { validateCityDistrictDataset } from './geoImport/cityDataSchema';
import { createGeraCityRenderer } from './rendering/geraCityRenderer';
import { LightingController } from './rendering/lightingController';
import { RenderMetricsCollector } from './rendering/renderMetrics';
import { M1Hud } from './ui/m1Hud';

async function bootstrapM2App(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #render-canvas element in index.html.');
  }

  // Load and validate the verified M2 central Gera static JSON dataset
  const response = await fetch('./data/central_gera_m2.json');
  if (!response.ok) {
    throw new Error(`Failed to fetch central Gera dataset (HTTP ${response.status}).`);
  }
  const rawJson: unknown = await response.json();
  const dataset = validateCityDistrictDataset(rawJson);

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

  const cameraConfig: IsometricCameraConfig = {
    ...DEFAULT_CAMERA_CONFIG,
    bounds: dataset.bounds,
  };

  const cameraController = new IsometricCameraController(
    scene,
    engine,
    canvas,
    cameraConfig,
    (snapshot) => {
      hud?.updateCamera(snapshot);
    },
  );

  const cityRig = createGeraCityRenderer(scene, lightingController, dataset);
  const metricsCollector = new RenderMetricsCollector(engine, scene);

  hud = new M1Hud({
    onRotateCCW: () => cameraController.rotateCounterClockwise(),
    onRotateCW: () => cameraController.rotateClockwise(),
    onSelectZoom: (index) => cameraController.setZoomPreset(index),
    onToggleLighting: () => lightingController.toggle(),
    onResetCamera: () => cameraController.reset(),
    onFocusLandmark: (landmark) => cameraController.focusOnPosition(landmark.x, landmark.z),
  });

  hud.setDistrictInfo(
    dataset.attribution,
    dataset.stats.buildingCount,
    dataset.stats.roadCount,
    dataset.landmarks,
  );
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
    cityRig.dispose();
    cameraController.dispose();
    lightingController.dispose();
    scene.dispose();
    engine.dispose();
  });
}

bootstrapM2App().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  const telemetryEl = document.getElementById('hud-telemetry');
  if (telemetryEl) {
    telemetryEl.textContent = `Initialization error: ${message}`;
  }
  console.error('[GeraTramSimulator] M2 bootstrap failed:', error);
});
