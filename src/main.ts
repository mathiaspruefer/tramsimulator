import './style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { TramBellAudio } from './audio/tramBellAudio';
import { IsometricCameraController } from './camera/isometricCameraController';
import { DEFAULT_CAMERA_CONFIG, type IsometricCameraConfig } from './camera/isometricCameraState';
import { DEFAULT_RUNTIME_CONFIG, selectRenderBackend } from './core/engineConfig';
import {
  createInitialGameModeState,
  getManualDriveInput,
  setActiveGameMode,
  setManualServiceBrake,
  setManualThrottle,
  toggleEmergencyBrake,
  toggleGameMode,
  tryToggleDriverDirection,
  tryToggleManualDoors,
} from './gameModes/gameModeController';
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
import {
  createPrototypeTrip,
  getTripStatusSnapshot,
  updatePrototypeTrip,
} from './transit/prototypeTripController';
import { M1Hud } from './ui/m1Hud';
import {
  DEFAULT_PLACEHOLDER_TRAM_SPEC,
  createTramStateOnRoute,
  stepTramKinematics,
} from './vehicles/tramKinematics';
import { loadTramVisualInstance } from './vehicles/tramVisualController';

async function bootstrapM4App(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #render-canvas element in index.html.');
  }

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

  // Shared live simulation state powering both Network Management Mode and Driver Mode
  const startTimeSec = 8 * 3600 + 15 * 60;
  const simClock = createSimulationClock(startTimeSec);
  const tramState = createTramStateOnRoute(
    'tram_line1_proto_01',
    line1Route.segmentIds,
    DEFAULT_PLACEHOLDER_TRAM_SPEC,
    true,
  );
  const prototypeTrip = createPrototypeTrip(
    'trip_line1_proto_01',
    line1Route,
    trackGraph,
    startTimeSec,
    true,
  );
  const modeState = createInitialGameModeState('network');
  const bellAudio = new TramBellAudio();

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
    const activeSeg = trackGraph.getSegment(tramState.segmentId);
    const speedLimitMps = Math.min(
      tramState.spec.maxSpeedMps,
      activeSeg?.maxSpeedMps ?? tramState.spec.maxSpeedMps,
    );
    hud?.updateTramStatus({
      activeMode: modeState.activeMode,
      lineNumber: line1Route.lineNumber,
      speedKmh: tramState.speedMps * 3.6,
      speedLimitKmh: speedLimitMps * 3.6,
      throttleActive: modeState.manualThrottle > 0,
      brakeActive: modeState.manualServiceBrake > 0,
      emergencyBrakeActive: tramState.emergencyBrakeActive || modeState.manualEmergencyBrake,
      direction: tramState.direction,
      doorState: tramState.doorState,
      activeDoorSide: tramState.activeDoorSide,
      signalState: tramState.signalState,
      passengerCount: tramState.passengerCount,
      passengerCapacity: tramState.spec.passengerCapacity,
      simTimeFormatted: formatTimeOfDay(simClock.timeOfDaySeconds),
      simSpeed: getEffectiveSpeedMultiplier(simClock),
      isFollowingTram: followTramEnabled,
      trip: getTripStatusSnapshot(prototypeTrip, tramState, trackGraph),
    });
  };

  const toggleFollowTram = (): void => {
    followTramEnabled = !followTramEnabled;
    if (!followTramEnabled) {
      cameraController.setFollowTarget(null);
    }
    pushTramHud();
  };

  const triggerBell = (): void => {
    modeState.bellRingCount++;
    bellAudio.ring();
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
    onFocusStop: (x, z) => {
      followTramEnabled = false;
      cameraController.focusOnPosition(x, z);
      pushTramHud();
    },
    onToggleFollowTram: toggleFollowTram,
    onSetSimSpeed: (speed) => {
      setSimulationSpeed(simClock, speed);
      pushTramHud();
    },
    onSetGameMode: (nextMode) => {
      setActiveGameMode(modeState, nextMode, tramState, prototypeTrip);
      if (nextMode === 'driver') {
        followTramEnabled = true;
      }
      pushTramHud();
    },
    onDriverThrottleToggle: () => {
      setManualThrottle(modeState, modeState.manualThrottle > 0 ? 0 : 1);
      pushTramHud();
    },
    onDriverBrakeToggle: () => {
      setManualServiceBrake(modeState, modeState.manualServiceBrake > 0 ? 0 : 1);
      pushTramHud();
    },
    onDriverEmergencyBrake: () => {
      toggleEmergencyBrake(modeState, tramState);
      pushTramHud();
    },
    onDriverToggleDoors: () => {
      tryToggleManualDoors(tramState);
      pushTramHud();
    },
    onDriverToggleDirection: () => {
      tryToggleDriverDirection(tramState);
      pushTramHud();
    },
    onDriverBell: triggerBell,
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
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }

    if (event.code === 'KeyT' && modeState.activeMode === 'driver') {
      setManualThrottle(modeState, 1);
      pushTramHud();
      return;
    }
    if (event.code === 'KeyG' && modeState.activeMode === 'driver') {
      setManualServiceBrake(modeState, 1);
      pushTramHud();
      return;
    }

    if (event.repeat) {
      return;
    }

    switch (event.code) {
      case 'KeyN':
        lightingController.toggle();
        break;
      case 'KeyF':
        toggleFollowTram();
        break;
      case 'Space':
        event.preventDefault();
        toggleSimulationPaused(simClock);
        pushTramHud();
        break;
      case 'KeyM': {
        const next = toggleGameMode(modeState, tramState, prototypeTrip);
        if (next === 'driver') {
          followTramEnabled = true;
        }
        pushTramHud();
        break;
      }
      case 'KeyB':
        if (modeState.activeMode === 'driver') {
          toggleEmergencyBrake(modeState, tramState);
          pushTramHud();
        }
        break;
      case 'KeyO':
        if (modeState.activeMode === 'driver') {
          tryToggleManualDoors(tramState);
          pushTramHud();
        }
        break;
      case 'KeyV':
        if (modeState.activeMode === 'driver') {
          tryToggleDriverDirection(tramState);
          pushTramHud();
        }
        break;
      case 'KeyH':
        triggerBell();
        hud?.flashBellButton();
        break;
      default:
        break;
    }
  };

  const handleGlobalKeyUp = (event: KeyboardEvent): void => {
    if (modeState.activeMode !== 'driver') {
      return;
    }
    if (event.code === 'KeyT') {
      setManualThrottle(modeState, 0);
      pushTramHud();
    } else if (event.code === 'KeyG') {
      setManualServiceBrake(modeState, 0);
      pushTramHud();
    }
  };

  window.addEventListener('keydown', handleGlobalKeyDown);
  window.addEventListener('keyup', handleGlobalKeyUp);

  let telemetryAccumulatorSeconds = 0;

  engine.runRenderLoop(() => {
    const realDtSeconds = Math.min(0.1, engine.getDeltaTime() / 1000);
    const simDtSeconds = advanceSimulationClock(simClock, realDtSeconds);

    updatePrototypeTrip(
      prototypeTrip,
      tramState,
      trackGraph,
      simClock.timeOfDaySeconds,
      simDtSeconds,
    );

    const manualInput =
      modeState.activeMode === 'driver' ? getManualDriveInput(modeState) : undefined;
    const pose = stepTramKinematics(tramState, trackGraph, simDtSeconds, manualInput);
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
    window.removeEventListener('keyup', handleGlobalKeyUp);
    bellAudio.dispose();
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

bootstrapM4App().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  const telemetryEl = document.getElementById('hud-telemetry');
  if (telemetryEl) {
    telemetryEl.textContent = `Initialization error: ${message}`;
  }
  console.error('[GeraTramSimulator] M4 bootstrap failed:', error);
});
