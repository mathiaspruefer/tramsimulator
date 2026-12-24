import './style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { TramSoundEngine } from './audio/tramSoundEngine';
import { FirstPersonCabController } from './camera/firstPersonCabController';
import { IsometricCameraController } from './camera/isometricCameraController';
import { DEFAULT_CAMERA_CONFIG, type IsometricCameraConfig } from './camera/isometricCameraState';
import { DEFAULT_RUNTIME_CONFIG, selectRenderBackend } from './core/engineConfig';
import {
  createInitialGameModeState,
  getManualDriveInput,
  setActiveGameMode,
  setManualServiceBrake,
  setManualThrottle,
  setMasterControllerLever,
  toggleEmergencyBrake,
  toggleGameMode,
  tryToggleDriverDirection,
  tryToggleManualDoors,
} from './gameModes/gameModeController';
import { validateTileManifest } from './geoImport/tileManifestSchema';
import { createCatenaryRenderer } from './rendering/catenaryRenderer';
import { CityTileStreamer } from './rendering/cityTileStreamer';
import {
  createGeraEnvironmentRenderer,
  validateGeraDbRailDataset,
  validateGeraTreesDataset,
  validateGeraWaterDataset,
} from './rendering/geraEnvironmentRenderer';
import {
  GoogleMaps3dOverlay,
  validateGoogleMaps3dApiKey,
} from './rendering/googleMaps3dOverlay';
import { GoogleNightLightsCompositor } from './rendering/googleNightLightsCompositor';
import { GoogleMapsTileService } from './rendering/googleMapsTileService';
import { createHeroLandmarksRenderer } from './rendering/heroLandmarksRenderer';
import { LightingController } from './rendering/lightingController';
import { createLusan3dRegionController } from './rendering/lusan3dRegionRenderer';
import { PassengerRenderer } from './rendering/passengerRenderer';
import { RenderMetricsCollector } from './rendering/renderMetrics';
import { RoadTrafficRenderer } from './rendering/roadTrafficRenderer';
import { createStreetLampRenderer } from './rendering/streetLampRenderer';
import { type LineHighlightFilter, createTrackNetworkRenderer } from './rendering/trackRenderer';
import { createTramSignalRenderer } from './rendering/tramSignalRenderer';
import { DEFAULT_SAVE_SLOT_ID, IndexedDbSaveStore } from './saveLoad/indexedDbStore';
import { type SaveGameSnapshotV1, type UserSettingsV1 } from './saveLoad/saveGameSchema';
import {
  advanceSimulationClock,
  createSimulationClock,
  formatTimeOfDay,
  getEffectiveSpeedMultiplier,
  setSimulationSpeed,
  toggleSimulationPaused,
} from './simulation/simulationClock';
import { TrackGraph, type TrackNetworkDataset } from './track/trackGraph';
import { RoadTrafficSimulation } from './traffic/roadTrafficSimulation';
import { FleetManager } from './transit/fleetManager';
import { type ServiceDayType, computeAutoLightingMode } from './transit/serviceCalendar';
import { M1Hud } from './ui/m1Hud';
import { getTramModelDefinition } from './vehicles/tramCatalog';
import {
  type TramVisualInstance,
  createTramVisualPool,
} from './vehicles/tramVisualController';
import {
  DEFAULT_TILE_STREAMING_CONFIG,
  isWithinVisualRange,
} from './world/tileStreamingPolicy';
import { ElevationGrid, validateElevationDataset } from './world/elevationGrid';
import {
  createCorridorDetailsRenderer,
  validateGeraCorridorHedgesDataset,
} from './rendering/corridorDetailsRenderer';
import { createSorgeUnderpassRenderer } from './rendering/sorgeUnderpassRenderer';
import {
  type WeatherHolidayMode,
  createWeatherAndHolidayRenderer,
} from './rendering/weatherAndHolidayRenderer';
import {
  TrackCorridorClearanceIndex,
  TrackProximityIndex,
} from './world/trackClearance';

async function bootstrapApp(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #render-canvas element in index.html.');
  }
  const google3dHost = document.getElementById('google-maps-3d-host');
  if (!(google3dHost instanceof HTMLElement)) {
    throw new Error('Missing #google-maps-3d-host element in index.html.');
  }

  const saveStore = new IndexedDbSaveStore();

  const [manifestRes, trackRes, elevationRes, waterRes, treesRes, dbRailRes, hedgesRes, loadedSettings] =
    await Promise.all([
      fetch('./data/gera_tile_manifest.json'),
      fetch('./data/gera_tracks_m5.json'),
      fetch('./data/gera_elevation_m8.json'),
      fetch('./data/gera_water_m17.json').catch(() => null),
      fetch('./data/gera_trees_m17.json').catch(() => null),
      fetch('./data/gera_db_rail_m17.json').catch(() => null),
      fetch('./data/gera_corridor_hedges.json').catch(() => null),
      saveStore.loadSettings(),
    ]);

  if (!manifestRes.ok) {
    throw new Error(`Failed to fetch Gera tile manifest (HTTP ${manifestRes.status}).`);
  }
  if (!trackRes.ok) {
    throw new Error(`Failed to fetch full Gera track dataset (HTTP ${trackRes.status}).`);
  }
  if (!elevationRes.ok) {
    throw new Error(`Failed to fetch Gera elevation grid (HTTP ${elevationRes.status}).`);
  }

  const tileManifest = validateTileManifest((await manifestRes.json()) as unknown);
  const trackDataset = (await trackRes.json()) as TrackNetworkDataset;
  const elevationGrid = new ElevationGrid(validateElevationDataset((await elevationRes.json()) as unknown));
  const waterData =
    waterRes && waterRes.ok ? validateGeraWaterDataset((await waterRes.json()) as unknown) : null;
  const treesData =
    treesRes && treesRes.ok ? validateGeraTreesDataset((await treesRes.json()) as unknown) : null;
  const dbRailData =
    dbRailRes && dbRailRes.ok ? validateGeraDbRailDataset((await dbRailRes.json()) as unknown) : null;
  const hedgesData =
    hedgesRes && hedgesRes.ok
      ? validateGeraCorridorHedgesDataset((await hedgesRes.json()) as unknown)
      : null;
  const trackGraph = new TrackGraph(trackDataset);

  const trackErrors = trackGraph.validate();
  if (trackErrors.length > 0) {
    throw new Error(`Full Gera track graph validation failed: ${trackErrors[0]}`);
  }

  let userSettings: UserSettingsV1 = loadedSettings;

  const webGpuSupported = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const selectedBackend = selectRenderBackend(
    webGpuSupported,
    userSettings.preferWebGpu || DEFAULT_RUNTIME_CONFIG.allowOptionalWebGpu,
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
  let serviceDayType: ServiceDayType = 'weekday';

  let tileStreamer: CityTileStreamer | null = null;

  const lightingController = new LightingController(scene, 'day', (mode) => {
    hud?.updateLighting(mode);
    tileStreamer?.setNightStreetlampsVisible(mode === 'night');
  });

  // Allow dragging and panning across the entire municipal Gera map (not only inner track bounds)
  const cameraConfig: IsometricCameraConfig = {
    ...DEFAULT_CAMERA_CONFIG,
    bounds: tileManifest.bounds,
  };

  const cameraController = new IsometricCameraController(
    scene,
    engine,
    canvas,
    cameraConfig,
    (snapshot) => {
      hud?.updateCamera(snapshot);
      tileStreamer?.setZoomIndex(snapshot.zoomIndex, snapshot.targetX, snapshot.targetZ);
      if (!snapshot.isFollowing && followTramEnabled) {
        followTramEnabled = false;
      }
    },
    (x, z) => elevationGrid.sampleLocalY(x, z),
  );
  const firstPersonCab = new FirstPersonCabController(scene, canvas);
  let firstPersonActive = false;
  let driverLightsOn = true;
  let driverWipersOn = false;
  let weatherMode: WeatherHolidayMode = 'clear';

  const googleMapsService = new GoogleMapsTileService((snap) => {
    if (userSettings.groundImageryMode === 'google_live') {
      hud?.setGroundLayerStatus(snap.message, snap.attributionText);
    }
    tileStreamer?.refreshSatelliteOverlays();
  });

  const getEnvGoogleMapsKey = (): string =>
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();

  const getEffectiveGoogleMapsKey = (): string =>
    userSettings.googleMapsApiKeyOverride.trim() ||
    (hud?.getGoogleMapsKeyInputValue() ?? '').trim() ||
    getEnvGoogleMapsKey();

  const applyGroundImageryMode = (): void => {
    tileStreamer?.setGroundImageryMode(userSettings.groundImageryMode);
    if (userSettings.groundImageryMode === 'google_live') {
      void googleMapsService.configure(true, getEffectiveGoogleMapsKey());
    } else if (userSettings.groundImageryMode === 'ortho') {
      void googleMapsService.configure(false, '');
      const orthoCount = tileManifest.orthoStats?.orthoTileCount ?? 0;
      hud?.setGroundLayerStatus(
        `Offizielle TLBG-Luftbilder DOP20 aktiv (${orthoCount} Kacheln, © GDI-Th CC BY 4.0).`,
        'DOP20 Luftbild © GDI-Th',
      );
    } else {
      void googleMapsService.configure(false, '');
      hud?.setGroundLayerStatus('Stilisiertes klassisches RTS-Gelände aktiv.', '');
    }
  };

  const trackClearance = new TrackCorridorClearanceIndex();
  const tramCorridorProximity = new TrackProximityIndex(100);
  for (const seg of trackGraph.getAllSegments()) {
    trackClearance.addFlatPolyline(seg.points, 8.5, 1);
    tramCorridorProximity.addFlatPolyline(seg.points, 1);
  }
  if (dbRailData) {
    for (const line of dbRailData.lines) {
      trackClearance.addFlatPolyline(line, 10.0, dbRailData.quantScale);
    }
  }

  const trafficSim = new RoadTrafficSimulation(userSettings.qualityPreset === 'balanced' ? 24 : 48);
  tileStreamer = new CityTileStreamer(
    scene,
    lightingController,
    tileManifest,
    trafficSim,
    elevationGrid,
    DEFAULT_TILE_STREAMING_CONFIG,
    googleMapsService,
    trackClearance,
  );
  const initialCamSnap = cameraController.getSnapshot();
  tileStreamer.setZoomIndex(initialCamSnap.zoomIndex, initialCamSnap.targetX, initialCamSnap.targetZ);
  if (userSettings.qualityPreset === 'balanced') {
    tileStreamer.setQualityPreset('balanced', initialCamSnap.targetX, initialCamSnap.targetZ);
  }
  tileStreamer.setGroundImageryMode(userSettings.groundImageryMode);
  tileStreamer.setNightLightIntensity(userSettings.nightLightIntensity);
  const trafficRenderer = new RoadTrafficRenderer(scene, lightingController, elevationGrid, 48);
  const trackRig = createTrackNetworkRenderer(scene, lightingController, trackGraph, elevationGrid);
  const catenaryRig = createCatenaryRenderer(scene, lightingController, trackGraph, elevationGrid);
  const streetLampRig = createStreetLampRenderer(scene, trackGraph, elevationGrid);
  const heroLandmarksRig = createHeroLandmarksRenderer(scene, lightingController, elevationGrid);
  const sorgeUnderpassRig = createSorgeUnderpassRenderer(scene, lightingController, elevationGrid);
  const weatherHolidayRig = createWeatherAndHolidayRenderer(scene, trackGraph, elevationGrid);
  const environmentRig = createGeraEnvironmentRenderer(
    scene,
    lightingController,
    elevationGrid,
    waterData,
    treesData,
    dbRailData,
    trackClearance,
    tramCorridorProximity,
  );
  const corridorDetailsRig = createCorridorDetailsRenderer(
    scene,
    trackGraph,
    elevationGrid,
    trackClearance,
    hedgesData,
  );
  const lusan3dRegion = createLusan3dRegionController(scene, (enabled, state, meta) => {
    hud?.updateLusan3dState(enabled, state);
    if (enabled && state === 'loaded' && meta) {
      if (google3dOverlay.isActive()) {
        void google3dOverlay.setActive(false, '', 0, 0, 3, 0);
      }
      tileStreamer?.setSuppressedBuildingTileKeys(meta.coveredTileKeys);
      environmentRig.setExcludedTreeBounds(meta.bounds);
      corridorDetailsRig.setExcludedBounds(meta.bounds);
      followTramEnabled = false;
      cameraController.setZoomPreset(2); // Stadtübersicht (160 m) showing the whole Lusan 3D corridor!
      cameraController.focusOnPosition(meta.focusX, meta.focusZ);
      tileStreamer?.updateAroundCamera(meta.focusX, meta.focusZ, true);
      hud?.showToast('Lusan 3D-Ansicht aktiv (Google-Photogrammetrie via Blosm, lokal ohne API-Kosten)');
    } else if (!enabled) {
      tileStreamer?.setSuppressedBuildingTileKeys([]);
      environmentRig.setExcludedTreeBounds(null);
      corridorDetailsRig.setExcludedBounds(null);
      if (state === 'loaded') {
        hud?.showToast('Lusan 3D-Ansicht deaktiviert — Standard-LoD2-Stadtmodell aktiv');
      }
    }
  });
  const google3dOverlay = new GoogleMaps3dOverlay(
    google3dHost,
    trackGraph,
    elevationGrid,
    (status) => {
      hud?.updateGoogle3dStatus(status);
      cameraController.setInputActive(!firstPersonActive && !status.active);
      if (status.active && !status.loading) {
        hud?.showToast(status.message);
      } else if (!status.active && status.error) {
        console.warn('[Google3D Maps JS]', status.error);
        hud?.showToast(status.message);
      }
    },
    () => {
      if (followTramEnabled) {
        followTramEnabled = false;
        cameraController.setFollowTarget(null);
      }
    },
  );
  const googleNightLights = new GoogleNightLightsCompositor(
    engine,
    canvas,
    elevationGrid,
    tileManifest.tiles,
    trackGraph,
  );
  const passengerRenderer = new PassengerRenderer(scene, elevationGrid);
  streetLampRig.setNightBlend(lightingController.getNightBlend());
  trafficRenderer.setNightBlend(lightingController.getNightBlend());
  environmentRig.setNightBlend(lightingController.getNightBlend());
  sorgeUnderpassRig.setNightBlend(lightingController.getNightBlend());
  lusan3dRegion.setNightBlend(lightingController.getNightBlend());
  google3dOverlay.setNightBlend(lightingController.getNightBlend());
  firstPersonCab.setNightBlend(lightingController.getNightBlend());
  passengerRenderer.setNightBlend(lightingController.getNightBlend());

  const startTimeSec = 8 * 3600 + 15 * 60;
  const simClock = createSimulationClock(startTimeSec);
  const fleet = new FleetManager(trackGraph, startTimeSec, undefined, elevationGrid, serviceDayType);
  const tramSignalRig = createTramSignalRenderer(scene, fleet.signals.getAllSignals(), elevationGrid);
  const modeState = createInitialGameModeState('network');
  const soundEngine = new TramSoundEngine();
  soundEngine.setEnabled(userSettings.audioEnabled);

  const visualPool = await createTramVisualPool(scene, lightingController);
  visualPool.setNightBlend(lightingController.getNightBlend());
  const tramVisuals = new Map<string, TramVisualInstance>();
  for (const unit of fleet.units) {
    const badgeLabel = unit.isPeakReinforcement ? `${unit.lineNumber}E` : unit.lineNumber;
    const visual = visualPool.spawnTram(unit.id, unit.lineColor, badgeLabel, unit.modelId);
    visual.setArticulatedPose(
      unit.articulatedPose,
      unit.doorOpenProgress,
      unit.tram.activeDoorSide,
      unit.tram.direction,
    );
    visual.setVisible(unit.inService);
    tramVisuals.set(unit.id, visual);
  }

  const initialSelected = fleet.getSelectedUnit();
  followTramEnabled = true;
  cameraController.setFollowTarget({
    x: initialSelected.lastPose.x,
    z: initialSelected.lastPose.z,
  });
  tileStreamer.updateAroundCamera(initialSelected.lastPose.x, initialSelected.lastPose.z, true);

  const metricsCollector = new RenderMetricsCollector(engine, scene);
  let lastSelectedDoorState = initialSelected.tram.doorState;
  let lastSelectedAudioTramId = initialSelected.id;
  let lastSelectedSpeedMps = initialSelected.tram.speedMps;
  let lastSelectedHeadingRad = initialSelected.lastPose.headingRad;
  let lastLeverNotch = 0;

  const refreshSaveStatusText = async (): Promise<void> => {
    try {
      const existing = await saveStore.loadGame(DEFAULT_SAVE_SLOT_ID);
      if (existing) {
        const tag =
          existing.serviceDayType === 'saturday'
            ? 'Samstag'
            : existing.serviceDayType === 'sunday'
              ? 'Sonntag'
              : 'Werktag';
        hud?.setSaveStatusText(
          `Spielstand gefunden • Zeit ${formatTimeOfDay(existing.simTimeOfDaySeconds)} (${tag}) • Gespeichert ${new Date(existing.savedAtIso).toLocaleString('de-DE')}`,
        );
      } else {
        hud?.setSaveStatusText('Noch kein lokaler Spielstand vorhanden. Klicken Sie auf „Jetzt speichern“.');
      }
    } catch {
      hud?.setSaveStatusText('IndexedDB in diesem Browser nicht verfügbar.');
    }
  };

  const pushTramHud = (): void => {
    const selected = fleet.getSelectedUnit();
    const camSnap = cameraController.getSnapshot();
    const activeSeg = trackGraph.getSegment(selected.tram.segmentId);
    const speedLimitMps = Math.min(
      selected.tram.spec.maxSpeedMps,
      activeSeg?.maxSpeedMps ?? selected.tram.spec.maxSpeedMps,
    );

    const tramCullMeters = Math.max(1650, camSnap.zoomPreset.halfHeightMeters * 3.0);
    let visibleTramsCount = 0;
    for (const u of fleet.units) {
      if (
        u.inService &&
        isWithinVisualRange(u.lastPose.x, u.lastPose.z, camSnap.targetX, camSnap.targetZ, tramCullMeters)
      ) {
        visibleTramsCount++;
      }
    }

    const doorPlatformSide = fleet.stationPassengers.getPlatformSideForTram(
      selected.lastPose.x,
      selected.lastPose.z,
      selected.lastPose.headingRad,
    );

    hud?.updateTramStatus({
      activeMode: modeState.activeMode,
      selectedTramId: selected.id,
      selectedTramName: selected.displayName,
      selectedModelId: selected.modelId,
      lineNumber: selected.lineNumber,
      speedKmh: selected.tram.speedMps * 3.6,
      speedLimitKmh: speedLimitMps * 3.6,
      elevationMetersNhn: selected.currentElevationMetersNhn,
      gradePercent: selected.currentGradePercent,
      cameraGroundElevationNhn: elevationGrid.sampleElevationMetersNhn(
        camSnap.targetX,
        camSnap.targetZ,
      ),
      throttleActive: modeState.manualThrottle > 0,
      brakeActive: modeState.manualServiceBrake > 0,
      leverValue: modeState.manualThrottle - modeState.manualServiceBrake,
      emergencyBrakeActive: selected.tram.emergencyBrakeActive || modeState.manualEmergencyBrake,
      direction: selected.tram.direction,
      doorState: selected.tram.doorState,
      activeDoorSide: selected.tram.activeDoorSide,
      isAtPlatformForDoors: doorPlatformSide !== null,
      boardingPhase: fleet.stationPassengers.getTramExchangePhase(selected.id),
      signalState: selected.tram.signalState,
      aheadSignal: selected.aheadSignal,
      spadWarningActive: selected.spadWarningActive,
      collidedWithDisplayName: selected.collidedWithDisplayName,
      isFirstPersonCab: firstPersonActive,
      tramLightsOn: driverLightsOn,
      tramWipersOn: driverWipersOn,
      weatherMode,
      isNightMode: lightingController.getTargetMode() === 'night',
      passengerCount: selected.tram.passengerCount,
      passengerCapacity: selected.tram.spec.passengerCapacity,
      simTimeFormatted: formatTimeOfDay(simClock.timeOfDaySeconds),
      simTimeOfDaySeconds: simClock.timeOfDaySeconds,
      simSpeed: getEffectiveSpeedMultiplier(simClock),
      serviceDayType,
      isFollowingTram: followTramEnabled,
      highlightedLine,
      reservedBlocksCount: fleet.reservations.getAllReservedBlockCount(),
      tileStats: tileStreamer?.getStats() ?? {
        loadedLod3Count: 0,
        loadedLod2Count: 0,
        loadedLod2MeshCount: 0,
        loadedOrthoCount: 0,
        pendingFetchCount: 0,
        totalManifestTiles: 0,
        totalDisposedCount: 0,
      },
      activeTrafficCars: trafficSim.cars.length,
      activeTramsCount: fleet.getActiveUnitCount(),
      visibleTramsCount,
      fleet: fleet.units.map((u) => {
        const snap = fleet.getTripSnapshot(u);
        const nextStop = snap.stops[snap.nextStopIndex];
        return {
          id: u.id,
          displayName: u.displayName,
          lineNumber: u.lineNumber,
          lineColor: u.lineColor,
          routeName: u.route.name,
          modelId: u.modelId,
          isPeakReinforcement: u.isPeakReinforcement,
          inService: u.inService,
          speedKmh: u.tram.speedMps * 3.6,
          nextStopName: snap.nextStopName,
          plannedArrivalSeconds: nextStop?.plannedArrivalSeconds ?? simClock.timeOfDaySeconds,
          passengerCount: u.tram.passengerCount,
          passengerCapacity: u.tram.spec.passengerCapacity,
          isManual: u.tram.operatingMode === 'manual',
          isBlocked: u.blockedByTramId !== null || u.tram.signalState === 'signal_red',
          delaySeconds: snap.delaySeconds,
        };
      }),
      trip: fleet.getTripSnapshot(selected),
    });
  };

  const setFirstPersonCabMode = (enabled: boolean): void => {
    const next = enabled && modeState.activeMode === 'driver';
    if (next === firstPersonActive) return;
    firstPersonActive = next;
    firstPersonCab.setActive(next);
    trackRig.setFirstPersonMode(next);
    tileStreamer?.setFirstPersonMode(next);
    trafficRenderer.setVisible(!next);
    cameraController.setInputActive(!next);

    const sel = fleet.getSelectedUnit();
    for (const [tid, vis] of tramVisuals.entries()) {
      vis.setLeadingCabHidden(next && tid === sel.id);
    }
    if (next) {
      if (google3dOverlay.isActive()) {
        void google3dOverlay.setActive(false, '', 0, 0, 3, 0);
      }
      const lead = sel.articulatedPose.modulePoses[0] ?? sel.lastPose;
      tileStreamer?.updateAroundCamera(lead.x, lead.z, true, lead.headingRad);
      hud?.showToast('Führerstand aktiv (Google 3D pausiert) — Maus ziehen zum Umschauen, Doppelklick/R zum Zentrieren, C für Außenansicht');
    } else {
      followTramEnabled = true;
      cameraController.jumpAndFollowTarget({ x: sel.lastPose.x, z: sel.lastPose.z });
      tileStreamer?.updateAroundCamera(sel.lastPose.x, sel.lastPose.z, true, null);
      hud?.showToast('Außenansicht aktiv');
    }
    pushTramHud();
  };

  const toggleFollowTram = (): void => {
    followTramEnabled = !followTramEnabled;
    if (!followTramEnabled) {
      cameraController.setFollowTarget(null);
    } else {
      const sel = fleet.getSelectedUnit();
      cameraController.jumpAndFollowTarget({ x: sel.lastPose.x, z: sel.lastPose.z });
      tileStreamer?.updateAroundCamera(sel.lastPose.x, sel.lastPose.z, true);
    }
    pushTramHud();
  };

  const toggleGoogle3d = (): void => {
    if (google3dOverlay.isActive()) {
      void google3dOverlay.setActive(false, '', 0, 0, 3, 0);
      hud?.showToast('Google 3D Live-Ansicht deaktiviert — lokales Gera-LoD2-Stadtmodell aktiv');
      return;
    }
    const apiKey = getEffectiveGoogleMapsKey();
    if (!apiKey) {
      hud?.openSettingsModal();
      hud?.showToast('Bitte zuerst den Google-Maps-API-Schlüssel in den Einstellungen eintragen.');
      return;
    }
    if (firstPersonActive) {
      setFirstPersonCabMode(false);
    }
    const sel = fleet.getSelectedUnit();
    if (lusan3dRegion.isEnabled()) {
      void lusan3dRegion.setEnabled(false);
    }
    const camSnap = cameraController.getSnapshot();
    const focusX = modeState.activeMode === 'driver' ? sel.lastPose.x : camSnap.targetX;
    const focusZ = modeState.activeMode === 'driver' ? sel.lastPose.z : camSnap.targetZ;
    if (modeState.activeMode === 'driver') {
      followTramEnabled = true;
    }
    hud?.showToast('Aktiviere Google 3D Live-Ansicht (Maps JavaScript API)...');
    void google3dOverlay.setActive(
      true,
      apiKey,
      focusX,
      focusZ,
      camSnap.zoomIndex,
      camSnap.orientationDeg,
    );
  };

  const toggleAudio = (): void => {
    const next = !userSettings.audioEnabled;
    userSettings = { ...userSettings, audioEnabled: next };
    soundEngine.setEnabled(next);
    hud?.updateAudioEnabled(next);
    void saveStore.saveSettings(userSettings);
    hud?.showToast(next ? 'Ton aktiviert (U)' : 'Ton stummgeschaltet (U)');
  };

  const toggleDriverLights = (): void => {
    driverLightsOn = !driverLightsOn;
    const sel = fleet.getSelectedUnit();
    tramVisuals.get(sel.id)?.setLightsEnabled(driverLightsOn);
    google3dOverlay.setTramLightsOverride(sel.id, driverLightsOn);
    soundEngine.playCabSwitchClick(false);
    hud?.showToast(
      driverLightsOn
        ? 'Scheinwerfer & Fahrgastraumbeleuchtung EIN'
        : 'Scheinwerfer & Fahrgastraumbeleuchtung AUS',
    );
    pushTramHud();
  };

  const toggleDriverWipers = (): void => {
    driverWipersOn = !driverWipersOn;
    soundEngine.playCabSwitchClick(false);
    hud?.showToast(driverWipersOn ? 'Scheibenwischer EIN (X)' : 'Scheibenwischer AUS (X)');
    pushTramHud();
  };

  const setWeatherHolidayMode = (next: WeatherHolidayMode): void => {
    weatherMode = weatherMode === next ? 'clear' : next;
    weatherHolidayRig.setMode(weatherMode);
    if (weatherMode === 'rain') {
      hud?.showToast('Regenmodus aktiviert — Scheibenwischer (X) im Führerstand nutzbar!');
    } else if (weatherMode === 'christmas') {
      hud?.showToast('Frohe Weihnachten! Schneefall, Lichterketten & Weihnachtsbäume aktiv.');
    } else {
      hud?.showToast('Wettermodus: Klar');
    }
    pushTramHud();
  };

  const triggerBell = (): void => {
    modeState.bellRingCount++;
    soundEngine.ring(fleet.getSelectedUnit().modelId);
  };

  const selectTramById = (tramId: string): void => {
    const prev = fleet.getSelectedUnit();
    if (prev.id === tramId) {
      followTramEnabled = true;
      cameraController.jumpAndFollowTarget({ x: prev.lastPose.x, z: prev.lastPose.z });
      tileStreamer?.updateAroundCamera(prev.lastPose.x, prev.lastPose.z, true);
      if (google3dOverlay.isActive()) {
        google3dOverlay.focusLocalPosition(prev.lastPose.x, prev.lastPose.z);
      }
      pushTramHud();
      return;
    }
    if (modeState.activeMode === 'driver') {
      setFirstPersonCabMode(false);
      tramVisuals.get(prev.id)?.setLightsEnabled(true);
      google3dOverlay.setTramLightsOverride(prev.id, null);
      setActiveGameMode(modeState, 'network', prev.tram, prev.trip);
    }
    const next = fleet.selectTram(tramId);
    if (next) {
      followTramEnabled = true;
      lastSelectedDoorState = next.tram.doorState;
      cameraController.jumpAndFollowTarget({ x: next.lastPose.x, z: next.lastPose.z });
      tileStreamer?.updateAroundCamera(next.lastPose.x, next.lastPose.z, true);
      if (google3dOverlay.isActive()) {
        google3dOverlay.focusLocalPosition(next.lastPose.x, next.lastPose.z);
      }
    }
    pushTramHud();
  };

  const handleSaveGame = async (): Promise<void> => {
    try {
      const camSnap = cameraController.getSnapshot();
      const snapshot: SaveGameSnapshotV1 = {
        schemaVersion: 1,
        slotId: DEFAULT_SAVE_SLOT_ID,
        savedAtIso: new Date().toISOString(),
        simTimeOfDaySeconds: simClock.timeOfDaySeconds,
        elapsedSimSeconds: simClock.elapsedSimSeconds,
        speedMultiplier: simClock.speedMultiplier,
        paused: simClock.paused,
        serviceDayType,
        lightingMode: lightingController.getTargetMode(),
        highlightedLine,
        selectedTramId: fleet.selectedTramId,
        cameraTargetX: camSnap.targetX,
        cameraTargetZ: camSnap.targetZ,
        cameraOrientationDeg: camSnap.orientationDeg,
        cameraZoomIndex: camSnap.zoomIndex,
        trams: fleet.captureTramSaveStates(),
      };
      await saveStore.saveGame(snapshot);
      await refreshSaveStatusText();
      hud?.showToast(`Spielstand in IndexedDB gespeichert (Zeit ${formatTimeOfDay(simClock.timeOfDaySeconds)})`);
    } catch (err) {
      hud?.showToast(`Speichern fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleLoadGame = async (): Promise<void> => {
    try {
      const saved = await saveStore.loadGame(DEFAULT_SAVE_SLOT_ID);
      if (!saved) {
        hud?.showToast('Kein lokaler Spielstand gefunden.');
        return;
      }

      simClock.timeOfDaySeconds = saved.simTimeOfDaySeconds;
      simClock.elapsedSimSeconds = saved.elapsedSimSeconds;
      simClock.speedMultiplier = saved.speedMultiplier;
      simClock.paused = saved.paused;
      serviceDayType = saved.serviceDayType;
      highlightedLine = saved.highlightedLine;
      trackRig.setHighlightedLine(highlightedLine);
      lightingController.setMode(saved.lightingMode);

      fleet.restoreTramSaveStates(saved.trams);
      fleet.selectTram(saved.selectedTramId);

      cameraController.setOrientation(saved.cameraOrientationDeg);
      cameraController.setZoomPreset(saved.cameraZoomIndex);
      followTramEnabled = false;
      cameraController.focusOnPosition(saved.cameraTargetX, saved.cameraTargetZ);
      tileStreamer?.updateAroundCamera(saved.cameraTargetX, saved.cameraTargetZ, true);

      for (const unit of fleet.units) {
        tramVisuals
          .get(unit.id)
          ?.setArticulatedPose(
            unit.articulatedPose,
            unit.doorOpenProgress,
            unit.tram.activeDoorSide,
          );
      }

      pushTramHud();
      hud?.closeModals();
      hud?.showToast(`Spielstand geladen (Zeit ${formatTimeOfDay(saved.simTimeOfDaySeconds)})`);
    } catch (err) {
      hud?.showToast(`Laden fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteSave = async (): Promise<void> => {
    try {
      await saveStore.deleteSave(DEFAULT_SAVE_SLOT_ID);
      await refreshSaveStatusText();
      hud?.showToast('Lokaler Spielstand gelöscht.');
    } catch (err) {
      hud?.showToast(`Löschen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  hud = new M1Hud({
    onRotateCCW: () => {
      cameraController.rotateCounterClockwise();
      if (google3dOverlay.isActive()) {
        google3dOverlay.setHeadingOrientation(cameraController.getSnapshot().orientationDeg);
      }
    },
    onRotateCW: () => {
      cameraController.rotateClockwise();
      if (google3dOverlay.isActive()) {
        google3dOverlay.setHeadingOrientation(cameraController.getSnapshot().orientationDeg);
      }
    },
    onSelectZoom: (index) => {
      cameraController.setZoomPreset(index);
      if (google3dOverlay.isActive()) {
        google3dOverlay.setZoomPreset(index);
      }
    },
    onToggleLighting: () => {
      lightingController.toggle();
    },
    onToggleRainMode: () => setWeatherHolidayMode('rain'),
    onToggleChristmasMode: () => setWeatherHolidayMode('christmas'),
    onToggleAudio: toggleAudio,
    onToggleGoogle3d: toggleGoogle3d,
    onResetCamera: () => {
      followTramEnabled = false;
      cameraController.reset();
      if (google3dOverlay.isActive()) {
        const snap = cameraController.getSnapshot();
        google3dOverlay.focusLocalPosition(snap.targetX, snap.targetZ, snap.zoomIndex, snap.orientationDeg);
      }
      pushTramHud();
    },
    onFocusDistrict: (district) => {
      followTramEnabled = false;
      cameraController.focusOnPosition(district.x, district.z);
      tileStreamer?.updateAroundCamera(district.x, district.z, true);
      if (google3dOverlay.isActive()) {
        google3dOverlay.focusLocalPosition(district.x, district.z);
      }
      pushTramHud();
    },
    onFocusStop: (x, z) => {
      followTramEnabled = false;
      cameraController.focusOnPosition(x, z);
      tileStreamer?.updateAroundCamera(x, z, true);
      if (google3dOverlay.isActive()) {
        google3dOverlay.focusLocalPosition(x, z);
      }
      pushTramHud();
    },
    onSelectTram: selectTramById,
    onSelectLineHighlight: (filter) => {
      highlightedLine = filter;
      trackRig.setHighlightedLine(filter);
      google3dOverlay.setHighlightedLine(filter);
      pushTramHud();
    },
    onToggleLusan3d: () => {
      const next = !lusan3dRegion.isEnabled();
      if (next) {
        hud?.showToast('Lade Lusan 3D-Photogrammetrie...');
      }
      void lusan3dRegion.setEnabled(next);
    },
    onToggleFollowTram: toggleFollowTram,
    onSetSimSpeed: (speed) => {
      if (speed === 0) {
        toggleSimulationPaused(simClock);
      } else {
        setSimulationSpeed(simClock, speed);
      }
      pushTramHud();
    },
    onSetGameMode: (nextMode) => {
      const selected = fleet.getSelectedUnit();
      if (nextMode !== 'driver') {
        setFirstPersonCabMode(false);
        tramVisuals.get(selected.id)?.setLightsEnabled(true);
        google3dOverlay.setTramLightsOverride(selected.id, null);
      }
      setActiveGameMode(modeState, nextMode, selected.tram, selected.trip);
      if (nextMode === 'driver') {
        tramVisuals.get(selected.id)?.setLightsEnabled(driverLightsOn);
        google3dOverlay.setTramLightsOverride(selected.id, driverLightsOn);
        followTramEnabled = true;
        cameraController.jumpAndFollowTarget({ x: selected.lastPose.x, z: selected.lastPose.z });
        tileStreamer?.updateAroundCamera(selected.lastPose.x, selected.lastPose.z, true);
        if (google3dOverlay.isActive()) {
          google3dOverlay.focusLocalPosition(selected.lastPose.x, selected.lastPose.z);
        }
      }
      pushTramHud();
    },
    onSetServiceDayType: (dayType) => {
      serviceDayType = dayType;
      fleet.step(simClock.timeOfDaySeconds, 0, undefined, serviceDayType);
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
    onDriverLeverChange: (leverValue) => {
      const selUnit = fleet.getSelectedUnit();
      // If Emergency Brake (or SPAD) was latched, moving lever to 0 (or clicking 0 COAST) at standstill releases it cleanly!
      if (selUnit.tram.emergencyBrakeActive || modeState.manualEmergencyBrake) {
        if (selUnit.tram.speedMps <= 0.05 && leverValue >= -0.05) {
          toggleEmergencyBrake(modeState, selUnit.tram);
          selUnit.spadWarningActive = false;
          hud?.showToast('Notbremse gelöst — abfahrbereit');
        } else {
          hud?.showToast('NOTBREMSE aktiv — bis 0 km/h warten, dann NOT-AUS (B) oder 0 ROLLEN drücken');
          pushTramHud();
          return;
        }
      }
      if (leverValue > 0.08 && selUnit.tram.doorState !== 'closed') {
        hud?.showToast('Bitte zuerst die Türen schließen (O)');
      }
      setMasterControllerLever(modeState, leverValue);
      const notch = Math.round(leverValue * 4);
      if (notch !== lastLeverNotch) {
        lastLeverNotch = notch;
        soundEngine.playCabSwitchClick(notch === 0);
      }
      pushTramHud();
    },
    onDriverEmergencyBrake: () => {
      toggleEmergencyBrake(modeState, fleet.getSelectedUnit().tram);
      soundEngine.playCabSwitchClick(true);
      pushTramHud();
    },
    onDriverToggleDoors: () => {
      const selUnit = fleet.getSelectedUnit();
      const selTram = selUnit.tram;
      const platSide = fleet.stationPassengers.getPlatformSideForTram(
        selUnit.lastPose.x,
        selUnit.lastPose.z,
        selUnit.lastPose.headingRad,
      );
      if (tryToggleManualDoors(selTram, platSide)) {
        if (selTram.doorState === 'open') {
          soundEngine.playDoorOpen();
        } else {
          soundEngine.playDoorClose();
        }
        lastSelectedDoorState = selTram.doorState;
      } else if (selTram.speedMps > 0.1) {
        hud?.showToast('Türen können nur im Stillstand (0 km/h) geöffnet werden.');
      } else if (selTram.doorState === 'closed' && platSide === null) {
        hud?.showToast('Türen können nur am Bahnsteig geöffnet werden!');
      }
      pushTramHud();
    },
    onDriverToggleDirection: () => {
      if (tryToggleDriverDirection(fleet.getSelectedUnit().tram)) {
        soundEngine.playCabSwitchClick(true);
      }
      pushTramHud();
    },
    onDriverToggleLights: toggleDriverLights,
    onDriverToggleWipers: toggleDriverWipers,
    onDriverToggleCabView: () => {
      setFirstPersonCabMode(!firstPersonActive);
    },
    onDriverBell: triggerBell,
    onChangeTramModel: (modelId) => {
      const selected = fleet.getSelectedUnit();
      const updated = fleet.setUnitModel(selected.id, modelId);
      if (updated) {
        const vis = tramVisuals.get(updated.id);
        vis?.setModel(updated.modelId);
        vis?.setArticulatedPose(
          updated.articulatedPose,
          updated.doorOpenProgress,
          updated.tram.activeDoorSide,
        );
        const def = getTramModelDefinition(updated.modelId);
        hud?.showToast(`${updated.displayName} gewechselt auf ${def.displayName}`);
      }
      pushTramHud();
    },
    onSaveGame: () => void handleSaveGame(),
    onLoadGame: () => void handleLoadGame(),
    onDeleteSave: () => void handleDeleteSave(),
    onChangeSettings: (partial) => {
      userSettings = { ...userSettings, ...partial };
      soundEngine.setEnabled(userSettings.audioEnabled);
      hud?.updateAudioEnabled(userSettings.audioEnabled);
      const camSnap = cameraController.getSnapshot();
      tileStreamer?.setQualityPreset(userSettings.qualityPreset, camSnap.targetX, camSnap.targetZ);
      tileStreamer?.setNightLightIntensity(userSettings.nightLightIntensity);
      if (
        partial.groundImageryMode !== undefined ||
        partial.googleMapsApiKeyOverride !== undefined
      ) {
        applyGroundImageryMode();
        if (partial.googleMapsApiKeyOverride !== undefined && google3dOverlay.isActive()) {
          void google3dOverlay.setActive(
            true,
            getEffectiveGoogleMapsKey(),
            camSnap.targetX,
            camSnap.targetZ,
            camSnap.zoomIndex,
            camSnap.orientationDeg,
          );
        }
      }
      void saveStore.saveSettings(userSettings);
      const groundLabel =
        userSettings.groundImageryMode === 'ortho'
          ? 'DOP20-Luftbild'
          : userSettings.groundImageryMode === 'google_live'
            ? 'Google Satellit'
            : 'RTS-Gelände';
      hud?.showToast(`Einstellungen gespeichert (${groundLabel})`);
    },
    onValidateGoogleMapsKey: () => {
      const liveInput = (hud?.getGoogleMapsKeyInputValue() ?? '').trim();
      if (liveInput && liveInput !== userSettings.googleMapsApiKeyOverride) {
        userSettings = { ...userSettings, googleMapsApiKeyOverride: liveInput };
        void saveStore.saveSettings(userSettings);
      }
      const keyToTest = getEffectiveGoogleMapsKey();
      hud?.setGoogleMapsKeyValidationState(
        'checking',
        'Prüfe Google-Maps-API-Schlüssel für Maps JavaScript API 3D...',
      );
      void validateGoogleMaps3dApiKey(keyToTest).then((res) => {
        hud?.setGoogleMapsKeyValidationState(res.valid ? 'valid' : 'error', res.message);
        hud?.showToast(res.message);
      });
    },
  });

  hud.syncSettingsInputs(userSettings);
  hud.setCityInfo(
    `© GDI-Th TLBG LoD2 & DOP20 (CC BY 4.0) • © OpenStreetMap-Mitwirkende (ODbL 1.0) • Höhen: Mapzen/Tilezen`,
    tileManifest.lod2Stats?.totalLod2Buildings ?? tileManifest.stats.totalBuildings,
    tileManifest.stats.totalRoads,
    tileManifest.stats.tileCount,
    tileManifest.districts,
  );
  applyGroundImageryMode();
  hud.updateCamera(cameraController.getSnapshot());
  hud.updateLighting(lightingController.getTargetMode());
  pushTramHud();
  void refreshSaveStatusText();

  const handleGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }

    if (event.code === 'Escape') {
      hud?.closeModals();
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
      case 'KeyU':
        toggleAudio();
        break;
      case 'KeyP':
        toggleGoogle3d();
        break;
      case 'KeyL':
        hud?.toggleTimetableModal();
        pushTramHud();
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
        if (next !== 'driver') {
          setFirstPersonCabMode(false);
          tramVisuals.get(selected.id)?.setLightsEnabled(true);
          google3dOverlay.setTramLightsOverride(selected.id, null);
        } else {
          tramVisuals.get(selected.id)?.setLightsEnabled(driverLightsOn);
          google3dOverlay.setTramLightsOverride(selected.id, driverLightsOn);
          followTramEnabled = true;
          cameraController.jumpAndFollowTarget({ x: selected.lastPose.x, z: selected.lastPose.z });
          tileStreamer?.updateAroundCamera(selected.lastPose.x, selected.lastPose.z, true);
          if (google3dOverlay.isActive()) {
            google3dOverlay.focusLocalPosition(selected.lastPose.x, selected.lastPose.z);
          }
        }
        pushTramHud();
        break;
      }
      case 'KeyC':
        if (modeState.activeMode === 'driver') {
          setFirstPersonCabMode(!firstPersonActive);
        }
        break;
      case 'KeyK':
        if (modeState.activeMode === 'driver') {
          toggleDriverLights();
        }
        break;
      case 'KeyX':
        if (modeState.activeMode === 'driver') {
          toggleDriverWipers();
        }
        break;
      case 'KeyB':
        if (modeState.activeMode === 'driver') {
          toggleEmergencyBrake(modeState, selected.tram);
          soundEngine.playCabSwitchClick(true);
          pushTramHud();
        }
        break;
      case 'KeyO':
        if (modeState.activeMode === 'driver') {
          const platSide = fleet.stationPassengers.getPlatformSideForTram(
            selected.lastPose.x,
            selected.lastPose.z,
            selected.lastPose.headingRad,
          );
          if (tryToggleManualDoors(selected.tram, platSide)) {
            if (selected.tram.doorState === 'open') {
              soundEngine.playDoorOpen();
            } else {
              soundEngine.playDoorClose();
            }
            lastSelectedDoorState = selected.tram.doorState;
          } else if (selected.tram.speedMps > 0.1) {
            hud?.showToast('Türen können nur im Stillstand (0 km/h) geöffnet werden.');
          } else if (selected.tram.doorState === 'closed' && platSide === null) {
            hud?.showToast('Türen können nur am Bahnsteig geöffnet werden!');
          }
          pushTramHud();
        }
        break;
      case 'KeyV':
        if (modeState.activeMode === 'driver') {
          if (tryToggleDriverDirection(selected.tram)) {
            soundEngine.playCabSwitchClick(true);
          }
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
    fleet.step(simClock.timeOfDaySeconds, simDtSeconds, manualInput, serviceDayType);
    tramSignalRig.syncSignals(fleet.signals.getAllSignals());
    trafficSim.step(simDtSeconds);

    if (userSettings.autoDayNight) {
      const autoMode = computeAutoLightingMode(simClock.timeOfDaySeconds);
      if (autoMode !== lightingController.getTargetMode()) {
        lightingController.setMode(autoMode);
      }
    }

    const selected = fleet.getSelectedUnit();
    if (selected.lastCollisionEvent) {
      const ev = selected.lastCollisionEvent;
      soundEngine.playCollisionImpact(ev.impactSpeedMps);
      const kmh = Math.round(ev.impactSpeedMps * 3.6);
      hud?.showToast(
        ev.hardImpact
          ? `KOLLISION mit ${ev.otherDisplayName} (${kmh} km/h)! Rückwärts fahren (V) oder auf Freigabe warten.`
          : `Pufferkontakt mit ${ev.otherDisplayName} — Gleis voraus belegt.`,
      );
      pushTramHud();
    }
    if (selected.tram.doorState !== lastSelectedDoorState) {
      if (selected.tram.doorState === 'opening' || selected.tram.doorState === 'open') {
        if (lastSelectedDoorState === 'closed' || lastSelectedDoorState === 'closing') {
          soundEngine.playDoorOpen();
        }
      } else if (selected.tram.doorState === 'closing' || selected.tram.doorState === 'closed') {
        if (lastSelectedDoorState === 'open' || lastSelectedDoorState === 'opening') {
          soundEngine.playDoorClose();
        }
      }
      lastSelectedDoorState = selected.tram.doorState;
    }

    // Continuous realistic tram acoustics (traction inverter, regen brake, rail rumble/clack, flange squeal, E-brake)
    let selectedAccelMps2 = 0;
    let selectedYawRate = 0;
    if (selected.id === lastSelectedAudioTramId && simDtSeconds > 0.0005) {
      selectedAccelMps2 = (selected.tram.speedMps - lastSelectedSpeedMps) / simDtSeconds;
      let dHeading = selected.lastPose.headingRad - lastSelectedHeadingRad;
      while (dHeading > Math.PI) dHeading -= Math.PI * 2;
      while (dHeading < -Math.PI) dHeading += Math.PI * 2;
      selectedYawRate = Math.abs(dHeading) / simDtSeconds;
    }
    lastSelectedAudioTramId = selected.id;
    lastSelectedSpeedMps = selected.tram.speedMps;
    lastSelectedHeadingRad = selected.lastPose.headingRad;

    soundEngine.updateContinuous({
      speedMps: selected.tram.speedMps,
      accelMps2: selectedAccelMps2,
      yawRateRadPerSec: selectedYawRate,
      modelId: selected.modelId,
      emergencyBrakeActive: selected.tram.emergencyBrakeActive,
      doorsNotClosed: selected.tram.doorState !== 'closed',
      isDriverMode: modeState.activeMode === 'driver',
      simSpeedMultiplier: getEffectiveSpeedMultiplier(simClock),
      distanceDeltaMeters: selected.tram.speedMps * simDtSeconds,
    });

    const google3dActive = google3dOverlay.isActive();
    lightingController.update(realDtSeconds);
    const nightBlend = lightingController.getNightBlend();

    if (google3dActive) {
      // Give <gmp-map-3d> 100% of CPU & GPU budget — skip hidden Babylon.js visual updates & WebGL rendering!
      google3dOverlay.setNightBlend(nightBlend);
      google3dOverlay.syncFleet(fleet.units, selected.id, followTramEnabled, realDtSeconds);
      // At night, composite ONLY our LoD2 lit windows (minimal Babylon scene) onto Google 3D
      googleNightLights.update({
        enabled: true,
        nightBlend,
        camera: google3dOverlay.getCameraSnapshot(),
        userInteracting: google3dOverlay.isUserInteracting(),
        cameraDrivenByApp: google3dOverlay.isCameraDrivenByApp(),
        units: fleet.units,
        getModulePose: (id, idx) => google3dOverlay.getModuleSmoothPose(id, idx),
        intensityMultiplier: userSettings.nightLightIntensity,
      });
    } else {
      if (googleNightLights.isCompositing()) {
        googleNightLights.update({
          enabled: false,
          nightBlend,
          camera: null,
          userInteracting: false,
          cameraDrivenByApp: false,
        });
      }
      if (firstPersonActive) {
        const leadPose = selected.articulatedPose.modulePoses[0];
        const cabX = leadPose?.x ?? selected.lastPose.x;
        const cabZ = leadPose?.z ?? selected.lastPose.z;
        const cabLocalY = leadPose?.localY ?? selected.currentLocalY;
        const cabHeading = leadPose?.headingRad ?? selected.lastPose.headingRad;
        const cabPitch = leadPose?.pitchRad ?? selected.currentPitchRad;

        const tripSnap = fleet.getTripSnapshot(selected);
        firstPersonCab.update({
          cabX,
          cabLocalY,
          cabZ,
          cabHeadingRad: cabHeading,
          cabPitchRad: cabPitch,
          speedMps: selected.tram.speedMps,
          leverValue: modeState.manualThrottle - modeState.manualServiceBrake,
          emergencyBrakeActive: selected.tram.emergencyBrakeActive || modeState.manualEmergencyBrake,
          doorsOpen: selected.tram.doorState !== 'closed',
          doorOpenProgress: selected.doorOpenProgress,
          activeDoorSide: selected.tram.activeDoorSide,
          lightsOn: driverLightsOn,
          wipersOn: driverWipersOn,
          weatherMode,
          passengerCount: selected.tram.passengerCount,
          lineNumber: selected.lineNumber,
          nextStopName: tripSnap.nextStopName,
          deltaSeconds: realDtSeconds,
        });

        // Keep immediate 3x3 LOD 3 neighborhood rock-solid + stream outer horizon along tram heading
        // (decoupled from head free-look so turning 360° inside the booth never pops tiles!)
        tileStreamer?.updateAroundCamera(cabX, cabZ, false, cabHeading);
        lightingController.setShadowFocus(cabX, cabZ, cabLocalY);
      } else {
        if (followTramEnabled) {
          cameraController.setFollowTarget({ x: selected.lastPose.x, z: selected.lastPose.z });
        }
        cameraController.update(realDtSeconds);
        const camSnap = cameraController.getSnapshot();
        tileStreamer?.updateAroundCamera(camSnap.targetX, camSnap.targetZ, false, null);
        const camGroundY = elevationGrid.sampleLocalY(camSnap.targetX, camSnap.targetZ);
        lightingController.setShadowFocus(camSnap.targetX, camSnap.targetZ, camGroundY);
      }

      const camSnapInner = cameraController.getSnapshot();
      const viewX = firstPersonActive ? selected.lastPose.x : camSnapInner.targetX;
      const viewZ = firstPersonActive ? selected.lastPose.z : camSnapInner.targetZ;

      const tramCullMeters = firstPersonActive
        ? 920
        : Math.max(1650, camSnapInner.zoomPreset.halfHeightMeters * 3.0);
      for (const unit of fleet.units) {
        const vis = tramVisuals.get(unit.id);
        if (!vis) continue;
        const inRange =
          unit.inService &&
          isWithinVisualRange(
            unit.lastPose.x,
            unit.lastPose.z,
            viewX,
            viewZ,
            tramCullMeters,
          );
        vis.setVisible(inRange);
        vis.setLeadingCabHidden(firstPersonActive && unit.id === selected.id);
        if (inRange) {
          vis.setArticulatedPose(
            unit.articulatedPose,
            unit.doorOpenProgress,
            unit.tram.activeDoorSide,
            unit.tram.direction,
          );
        }
      }

      trafficRenderer.syncCars(trafficSim.cars);
      environmentRig.updateCameraAndWater(viewX, viewZ, realDtSeconds);
      corridorDetailsRig.updateCamera(viewX, viewZ);
      const viewY = firstPersonActive
        ? selected.currentLocalY + 2.5
        : elevationGrid.sampleLocalY(viewX, viewZ) + 10;
      weatherHolidayRig.update(viewX, viewY, viewZ, realDtSeconds, nightBlend);
      passengerRenderer.syncPassengers(
        fleet.stationPassengers.passengers,
        viewX,
        viewZ,
      );
      tileStreamer?.setNightBlend(nightBlend);
      streetLampRig.setNightBlend(nightBlend);
      visualPool.setNightBlend(nightBlend);
      trafficRenderer.setNightBlend(nightBlend);
      environmentRig.setNightBlend(nightBlend);
      sorgeUnderpassRig.setNightBlend(nightBlend);
      lusan3dRegion.setNightBlend(nightBlend);
      firstPersonCab.setNightBlend(nightBlend);
      passengerRenderer.setNightBlend(nightBlend);
      scene.render();
    }

    const camSnap = cameraController.getSnapshot();

    telemetryAccumulatorSeconds += realDtSeconds;
    if (telemetryAccumulatorSeconds >= 0.25) {
      telemetryAccumulatorSeconds = 0;
      hud?.updateCamera(camSnap);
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
    soundEngine.dispose();
    hud?.dispose();
    metricsCollector.dispose();
    passengerRenderer.dispose();
    trafficRenderer.dispose();
    tileStreamer?.dispose();
    googleMapsService.dispose();
    visualPool.dispose();
    environmentRig.dispose();
    corridorDetailsRig.dispose();
    lusan3dRegion.dispose();
    google3dOverlay.dispose();
    googleNightLights.dispose();
    heroLandmarksRig.dispose();
    sorgeUnderpassRig.dispose();
    weatherHolidayRig.dispose();
    tramSignalRig.dispose();
    streetLampRig.dispose();
    catenaryRig.dispose();
    trackRig.dispose();
    firstPersonCab.dispose();
    cameraController.dispose();
    lightingController.dispose();
    scene.dispose();
    engine.dispose();
  });
}

bootstrapApp().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  const telemetryEl = document.getElementById('hud-telemetry');
  if (telemetryEl) {
    telemetryEl.textContent = `Initialization error: ${message}`;
  }
  console.error('[GeraTramSimulator] Bootstrap failed:', error);
});
