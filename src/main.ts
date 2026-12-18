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
import { createTrackNetworkRenderer } from './rendering/trackRenderer';
import {
  advanceSimulationClock,
  createSimulationClock,
  formatTimeOfDay,
  getEffectiveSpeedMultiplier,
  setSimulationSpeed,
  toggleSimulationPaused,
} from './simulation/simulationClock';
import { TrackGraph, type TrackNetworkDataset } from './track/trackGraph';
import { M1Hud } from './ui/m1Hud';
import {
  DEFAULT_PLACEHOLDER_TRAM_SPEC,
  createTramStateOnRoute,
  stepTramKinematics,
} from './vehicles/tramKinematics';
import { loadTramVisualInstance } from './vehicles/tramVisualController';

async function bootstrapM3App(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #render-canvas element in index.html.');
  }

  // Load verified central Gera M2 city dataset and M3 track network dataset in parallel
  const [cityRes, trackRes] = await Promise.all([
    fetch('./data/central_gera_m2.json'),
    fetch('./data/central_gera_tracks_m3.json'),
  ]);

  if (!cityRes.ok) {
    throw new Error(`Failed to fetch central Gera city dataset (HTTP ${cityRes.status}).`);
  }
  if (!trackRes.ok) {
    throw new Error(`Failed to fetch central Gera track dataset (HTTP ${trackRes.status}).`);
  }

  const dataset = validateCityDistrictDataset((await cityRes.json()) as unknown);
  const trackDataset = (await trackRes.json()) as TrackNetworkDataset;
  const trackGraph = new TrackGraph(trackDataset);

  const trackErrors = trackGraph.validate();
  if (trackErrors.length > 0) {
    throw new Error(`Track graph validation failed: ${trackErrors[0]}`);
  }

  const line1Route = trackGraph.getPrototypeRoute('proto_line1_central');
  if (!line1Route) {
    throw new Error('Missing proto_line1_central route in central_gera_tracks_m3.json.');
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
  let followTramEnabled = true;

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
      if (!snapshot.isFollowing && followTramEnabled) {
        followTramEnabled = false;
      }
    },
  );

  const cityRig = createGeraCityRenderer(scene, lightingController, dataset);
  const trackRig = createTrackNetworkRenderer(
    scene,
    lightingController,
    trackGraph,
    new Set(line1Route.segmentIds),
  );

  // Spawn first functional Blender .glb placeholder tram on verified Line 1 central corridor
  const simClock = createSimulationClock(8 * 3600 + 15 * 60);
  const tramState = createTramStateOnRoute(
    'tram_line1_proto_01',
    line1Route.segmentIds,
    DEFAULT_PLACEHOLDER_TRAM_SPEC,
    true,
  );
  const initialPose = stepTramKinematics(tramState, trackGraph, 0);

  const tramVisual = await loadTramVisualInstance(
    tramState.id,
    './assets/trams/placeholder_tram.glb',
    scene,
    lightingController,
  );
  tramVisual.setPose(initialPose);
  followTramEnabled = true;
  cameraController.setFollowTarget({ x: initialPose.x, z: initialPose.z });

  const metricsCollector = new RenderMetricsCollector(engine, scene);

  const pushTramHud = (): void => {
    hud?.updateTramStatus({
      lineNumber: line1Route.lineNumber,
      speedKmh: tramState.speedMps * 3.6,
      segmentId: tramState.segmentId,
      segmentIndex: tramState.routeSegmentIndex,
      totalSegments: tramState.routeSegmentIds.length,
      simTimeFormatted: formatTimeOfDay(simClock.timeOfDaySeconds),
      simSpeed: getEffectiveSpeedMultiplier(simClock),
      isFollowingTram: followTramEnabled,
    });
  };

  const toggleFollowTram = (): void => {
    followTramEnabled = !followTramEnabled;
    if (!followTramEnabled) {
      cameraController.setFollowTarget(null);
    }
    pushTramHud();
  };

  hud = new M1Hud({
    onRotateCCW: () => cameraController.rotateCounterClockwise(),
    onRotateCW: () => cameraController.rotateClockwise(),
    onSelectZoom: (index) => cameraController.setZoomPreset(index),
    onToggleLighting: () => lightingController.toggle(),
    onResetCamera: () => {
      followTramEnabled = false;
      cameraController.reset();
      pushTramHud();
    },
    onFocusLandmark: (landmark) => {
      followTramEnabled = false;
      cameraController.focusOnPosition(landmark.x, landmark.z);
      pushTramHud();
    },
    onToggleFollowTram: toggleFollowTram,
    onSetSimSpeed: (speed) => {
      setSimulationSpeed(simClock, speed);
      pushTramHud();
    },
  });

  hud.setDistrictInfo(
    dataset.attribution,
    dataset.stats.buildingCount,
    dataset.stats.roadCount,
    dataset.landmarks,
  );
  hud.updateCamera(cameraController.getSnapshot());
  hud.updateLighting(lightingController.getTargetMode());
  pushTramHud();

  const handleGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) {
      return;
    }
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (event.code === 'KeyN') {
      lightingController.toggle();
    } else if (event.code === 'KeyF') {
      toggleFollowTram();
    } else if (event.code === 'Space') {
      event.preventDefault();
      toggleSimulationPaused(simClock);
      pushTramHud();
    }
  };
  window.addEventListener('keydown', handleGlobalKeyDown);

  let telemetryAccumulatorSeconds = 0;

  engine.runRenderLoop(() => {
    const realDtSeconds = Math.min(0.1, engine.getDeltaTime() / 1000);
    const simDtSeconds = advanceSimulationClock(simClock, realDtSeconds);

    const pose = stepTramKinematics(tramState, trackGraph, simDtSeconds);
    tramVisual.setPose(pose);

    if (followTramEnabled) {
      cameraController.setFollowTarget({ x: pose.x, z: pose.z });
    }

    cameraController.update(realDtSeconds);
    lightingController.update(realDtSeconds);
    scene.render();

    telemetryAccumulatorSeconds += realDtSeconds;
    if (telemetryAccumulatorSeconds >= 0.2) {
      telemetryAccumulatorSeconds = 0;
      hud?.updateCamera(cameraController.getSnapshot());
      hud?.updateTelemetry(selectedBackend, metricsCollector.sample());
      pushTramHud();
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
    tramVisual.dispose();
    trackRig.dispose();
    cityRig.dispose();
    cameraController.dispose();
    lightingController.dispose();
    scene.dispose();
    engine.dispose();
  });
}

bootstrapM3App().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  const telemetryEl = document.getElementById('hud-telemetry');
  if (telemetryEl) {
    telemetryEl.textContent = `Initialization error: ${message}`;
  }
  console.error('[GeraTramSimulator] M3 bootstrap failed:', error);
});
