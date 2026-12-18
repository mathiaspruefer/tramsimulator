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
import { type LineHighlightFilter, createTrackNetworkRenderer } from './rendering/trackRenderer';
import {
  advanceSimulationClock,
  createSimulationClock,
  formatTimeOfDay,
  getEffectiveSpeedMultiplier,
  setSimulationSpeed,
  toggleSimulationPaused,
} from './simulation/simulationClock';
import { TrackGraph, type TrackNetworkDataset } from './track/trackGraph';
import { FleetManager } from './transit/fleetManager';
import { M1Hud } from './ui/m1Hud';
import {
  type TramVisualInstance,
  createTramVisualPool,
} from './vehicles/tramVisualController';

async function bootstrapM5App(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #render-canvas element in index.html.');
  }

  // Load verified central Gera city geometry + complete Gera Lines 1, 2 & 3 track network
  const [cityRes, trackRes] = await Promise.all([
    fetch('./data/central_gera_m2.json'),
    fetch('./data/gera_tracks_m5.json'),
  ]);

  if (!cityRes.ok) {
    throw new Error(`Failed to fetch central Gera city dataset (HTTP ${cityRes.status}).`);
  }
  if (!trackRes.ok) {
    throw new Error(`Failed to fetch full Gera track dataset (HTTP ${trackRes.status}).`);
  }

  const dataset = validateCityDistrictDataset((await cityRes.json()) as unknown);
  const trackDataset = (await trackRes.json()) as TrackNetworkDataset;
  const trackGraph = new TrackGraph(trackDataset);

  const trackErrors = trackGraph.validate();
  if (trackErrors.length > 0) {
    throw new Error(`Full Gera track graph validation failed: ${trackErrors[0]}`);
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
  let highlightedLine: LineHighlightFilter = 'all';

  const lightingController = new LightingController(scene, 'day', (mode) => {
    hud?.updateLighting(mode);
  });

  const cameraConfig: IsometricCameraConfig = {
    ...DEFAULT_CAMERA_CONFIG,
    bounds: trackDataset.bounds ?? dataset.bounds,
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
  const trackRig = createTrackNetworkRenderer(scene, lightingController, trackGraph);

  // Shared live multi-tram fleet simulation across Gera Lines 1, 2, and 3
  const startTimeSec = 8 * 3600 + 15 * 60;
  const simClock = createSimulationClock(startTimeSec);
  const fleet = new FleetManager(trackGraph, startTimeSec);
  const modeState = createInitialGameModeState('network');
  const bellAudio = new TramBellAudio();

  // Load shared .glb AssetContainer once and spawn 6 multi-line trams with GVB line colors
  const visualPool = await createTramVisualPool(
    './assets/trams/placeholder_tram.glb',
    scene,
    lightingController,
  );
  const tramVisuals = new Map<string, TramVisualInstance>();
  for (const unit of fleet.units) {
    const visual = visualPool.spawnTram(unit.id, unit.lineColor);
    visual.setPose(unit.lastPose);
    tramVisuals.set(unit.id, visual);
  }

  const initialSelected = fleet.getSelectedUnit();
  followTramEnabled = true;
  cameraController.setFollowTarget({
    x: initialSelected.lastPose.x,
    z: initialSelected.lastPose.z,
  });

  const metricsCollector = new RenderMetricsCollector(engine, scene);

  const pushTramHud = (): void => {
    const selected = fleet.getSelectedUnit();
    const activeSeg = trackGraph.getSegment(selected.tram.segmentId);
    const speedLimitMps = Math.min(
      selected.tram.spec.maxSpeedMps,
      activeSeg?.maxSpeedMps ?? selected.tram.spec.maxSpeedMps,
    );

    hud?.updateTramStatus({
      activeMode: modeState.activeMode,
      selectedTramId: selected.id,
      selectedTramName: selected.displayName,
      lineNumber: selected.lineNumber,
      speedKmh: selected.tram.speedMps * 3.6,
      speedLimitKmh: speedLimitMps * 3.6,
      throttleActive: modeState.manualThrottle > 0,
      brakeActive: modeState.manualServiceBrake > 0,
      emergencyBrakeActive: selected.tram.emergencyBrakeActive || modeState.manualEmergencyBrake,
      direction: selected.tram.direction,
      doorState: selected.tram.doorState,
      activeDoorSide: selected.tram.activeDoorSide,
      signalState: selected.tram.signalState,
      passengerCount: selected.tram.passengerCount,
      passengerCapacity: selected.tram.spec.passengerCapacity,
      simTimeFormatted: formatTimeOfDay(simClock.timeOfDaySeconds),
      simSpeed: getEffectiveSpeedMultiplier(simClock),
      isFollowingTram: followTramEnabled,
      highlightedLine,
      reservedBlocksCount: fleet.reservations.getAllReservedBlockCount(),
      fleet: fleet.units.map((u) => {
        const snap = fleet.getTripSnapshot(u);
        return {
          id: u.id,
          displayName: u.displayName,
          lineNumber: u.lineNumber,
          lineColor: u.lineColor,
          speedKmh: u.tram.speedMps * 3.6,
          nextStopName: snap.nextStopName,
          isManual: u.tram.operatingMode === 'manual',
          isBlocked: u.blockedByTramId !== null || u.tram.signalState === 'signal_red',
          delaySeconds: snap.delaySeconds,
        };
      }),
      trip: fleet.getTripSnapshot(selected),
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

  const selectTramById = (tramId: string): void => {
    const prev = fleet.getSelectedUnit();
    if (prev.id === tramId) {
      followTramEnabled = true;
      pushTramHud();
      return;
    }
    // Hand previous tram cleanly back to automatic service before selecting another tram
    if (modeState.activeMode === 'driver') {
      setActiveGameMode(modeState, 'network', prev.tram, prev.trip);
    }
    const next = fleet.selectTram(tramId);
    if (next) {
      followTramEnabled = true;
      cameraController.setFollowTarget({ x: next.lastPose.x, z: next.lastPose.z });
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
    onFocusStop: (x, z) => {
      followTramEnabled = false;
      cameraController.focusOnPosition(x, z);
      pushTramHud();
    },
    onSelectTram: selectTramById,
    onSelectLineHighlight: (filter) => {
      highlightedLine = filter;
      trackRig.setHighlightedLine(filter);
      pushTramHud();
    },
    onToggleFollowTram: toggleFollowTram,
    onSetSimSpeed: (speed) => {
      setSimulationSpeed(simClock, speed);
      pushTramHud();
    },
    onSetGameMode: (nextMode) => {
      const selected = fleet.getSelectedUnit();
      setActiveGameMode(modeState, nextMode, selected.tram, selected.trip);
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
      toggleEmergencyBrake(modeState, fleet.getSelectedUnit().tram);
      pushTramHud();
    },
    onDriverToggleDoors: () => {
      tryToggleManualDoors(fleet.getSelectedUnit().tram);
      pushTramHud();
    },
    onDriverToggleDirection: () => {
      tryToggleDriverDirection(fleet.getSelectedUnit().tram);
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

    if (event.repeat) return;

    const selected = fleet.getSelectedUnit();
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
        const next = toggleGameMode(modeState, selected.tram, selected.trip);
        if (next === 'driver') followTramEnabled = true;
        pushTramHud();
        break;
      }
      case 'KeyB':
        if (modeState.activeMode === 'driver') {
          toggleEmergencyBrake(modeState, selected.tram);
          pushTramHud();
        }
        break;
      case 'KeyO':
        if (modeState.activeMode === 'driver') {
          tryToggleManualDoors(selected.tram);
          pushTramHud();
        }
        break;
      case 'KeyV':
        if (modeState.activeMode === 'driver') {
          tryToggleDriverDirection(selected.tram);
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
    if (modeState.activeMode !== 'driver') return;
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

    const manualInput =
      modeState.activeMode === 'driver' ? getManualDriveInput(modeState) : undefined;
    fleet.step(simClock.timeOfDaySeconds, simDtSeconds, manualInput);

    for (const unit of fleet.units) {
      tramVisuals.get(unit.id)?.setPose(unit.lastPose);
    }

    if (followTramEnabled) {
      const selected = fleet.getSelectedUnit();
      cameraController.setFollowTarget({ x: selected.lastPose.x, z: selected.lastPose.z });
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
    visualPool.dispose();
    trackRig.dispose();
    cityRig.dispose();
    cameraController.dispose();
    lightingController.dispose();
    scene.dispose();
    engine.dispose();
  });
}

bootstrapM5App().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  const telemetryEl = document.getElementById('hud-telemetry');
  if (telemetryEl) {
    telemetryEl.textContent = `Initialization error: ${message}`;
  }
  console.error('[GeraTramSimulator] M5 bootstrap failed:', error);
});
