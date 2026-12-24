import type { CameraSnapshot } from '../camera/isometricCameraController';
import type { RenderBackend } from '../core/engineConfig';
import type { ActiveGameMode } from '../gameModes/gameModeController';
import type { GeraDistrictPin } from '../geoImport/tileManifestSchema';
import type { TileStreamingStats } from '../rendering/cityTileStreamer';
import type { GoogleMaps3dOverlayStatus } from '../rendering/googleMaps3dOverlay';
import type { LightingMode } from '../rendering/lightingState';
import type { RenderTelemetrySnapshot } from '../rendering/renderMetrics';
import type { LineHighlightFilter } from '../rendering/trackRenderer';
import type { GroundImageryMode, QualityPreset, UserSettingsV1 } from '../saveLoad/saveGameSchema';
import { type SimulationSpeedMultiplier, formatTimeOfDay } from '../simulation/simulationClock';
import type { CabSignalLookahead } from '../track/tramSignalSystem';
import type { TripStatusSnapshot } from '../transit/prototypeTripController';
import type { TramBoardingExchangePhase } from '../transit/stationPassengerSimulation';
import {
  type ServiceDayType,
  getPassengerDemandMultiplier,
  isPeakReinforcementWindow,
} from '../transit/serviceCalendar';
import type { TramDoorState, TramSignalState } from '../vehicles/tramKinematics';
import { type GeraTramModelId, getTramModelDefinition } from '../vehicles/tramCatalog';

export interface FleetItemSummary {
  readonly id: string;
  readonly displayName: string;
  readonly lineNumber: string;
  readonly lineColor: string;
  readonly routeName: string;
  readonly modelId: GeraTramModelId;
  readonly isPeakReinforcement: boolean;
  readonly inService: boolean;
  readonly speedKmh: number;
  readonly nextStopName: string;
  readonly plannedArrivalSeconds: number;
  readonly passengerCount: number;
  readonly passengerCapacity: number;
  readonly isManual: boolean;
  readonly isBlocked: boolean;
  readonly delaySeconds: number;
}

export interface TramHudStatus {
  readonly activeMode: ActiveGameMode;
  readonly selectedTramId: string;
  readonly selectedTramName: string;
  readonly selectedModelId: GeraTramModelId;
  readonly lineNumber: string;
  readonly speedKmh: number;
  readonly speedLimitKmh: number;
  readonly elevationMetersNhn: number;
  readonly gradePercent: number;
  readonly cameraGroundElevationNhn: number;
  readonly throttleActive: boolean;
  readonly brakeActive: boolean;
  readonly leverValue: number;
  readonly emergencyBrakeActive: boolean;
  readonly direction: 'forward' | 'backward';
  readonly doorState: TramDoorState;
  readonly activeDoorSide: 'right' | 'left' | 'both' | null;
  readonly isAtPlatformForDoors: boolean;
  readonly boardingPhase: TramBoardingExchangePhase;
  readonly signalState: TramSignalState;
  readonly aheadSignal: CabSignalLookahead;
  readonly spadWarningActive: boolean;
  readonly collidedWithDisplayName: string | null;
  readonly isFirstPersonCab: boolean;
  readonly tramLightsOn: boolean;
  readonly tramWipersOn: boolean;
  readonly weatherMode: 'clear' | 'rain' | 'christmas';
  readonly isNightMode: boolean;
  readonly passengerCount: number;
  readonly passengerCapacity: number;
  readonly simTimeFormatted: string;
  readonly simTimeOfDaySeconds: number;
  readonly simSpeed: SimulationSpeedMultiplier;
  readonly serviceDayType: ServiceDayType;
  readonly isFollowingTram: boolean;
  readonly highlightedLine: LineHighlightFilter;
  readonly reservedBlocksCount: number;
  readonly tileStats: TileStreamingStats;
  readonly activeTrafficCars: number;
  readonly activeTramsCount: number;
  readonly visibleTramsCount: number;
  readonly fleet: readonly FleetItemSummary[];
  readonly trip: TripStatusSnapshot;
}

export interface M1HudCallbacks {
  readonly onRotateCCW: () => void;
  readonly onRotateCW: () => void;
  readonly onSelectZoom: (zoomIndex: number) => void;
  readonly onToggleLighting: () => void;
  readonly onToggleRainMode: () => void;
  readonly onToggleChristmasMode: () => void;
  readonly onToggleAudio: () => void;
  readonly onToggleGoogle3d: () => void;
  readonly onResetCamera: () => void;
  readonly onFocusDistrict: (district: GeraDistrictPin) => void;
  readonly onFocusStop: (x: number, z: number) => void;
  readonly onSelectTram: (tramId: string) => void;
  readonly onSelectLineHighlight: (filter: LineHighlightFilter) => void;
  readonly onToggleLusan3d: () => void;
  readonly onToggleFollowTram: () => void;
  readonly onSetSimSpeed: (speed: SimulationSpeedMultiplier) => void;
  readonly onSetGameMode: (mode: ActiveGameMode) => void;
  readonly onSetServiceDayType: (dayType: ServiceDayType) => void;
  readonly onDriverThrottleToggle: () => void;
  readonly onDriverBrakeToggle: () => void;
  readonly onDriverLeverChange: (leverValue: number) => void;
  readonly onDriverEmergencyBrake: () => void;
  readonly onDriverToggleDoors: () => void;
  readonly onDriverToggleDirection: () => void;
  readonly onDriverToggleLights: () => void;
  readonly onDriverToggleWipers: () => void;
  readonly onDriverToggleCabView: () => void;
  readonly onDriverBell: () => void;
  readonly onChangeTramModel: (modelId: GeraTramModelId) => void;
  readonly onSaveGame: () => void;
  readonly onLoadGame: () => void;
  readonly onDeleteSave: () => void;
  readonly onChangeSettings: (next: Partial<UserSettingsV1>) => void;
  readonly onValidateGoogleMapsKey: () => void;
}

function formatSignalLabel(signal: TramSignalState): string {
  switch (signal) {
    case 'clear':
      return 'FREI';
    case 'stop_approaching':
      return 'HALTESTELLE VORAUS';
    case 'signal_red':
      return 'HALT (BLOCK BELEGT)';
    case 'door_interlock':
      return 'TÜRSPERRE';
    case 'emergency_brake':
      return 'NOTBREMSUNG';
    case 'collision':
      return 'KOLLISION!';
    case 'terminus_stop':
      return 'ENDHALTESTELLE';
  }
}

function formatDoorStateGerman(doorState: TramDoorState): string {
  switch (doorState) {
    case 'closed':
      return 'GESCHLOSSEN';
    case 'opening':
      return 'ÖFFNET';
    case 'open':
      return 'OFFEN';
    case 'closing':
      return 'SCHLIESST';
  }
}

function formatDoorSideGerman(side: 'right' | 'left' | 'both' | null): string {
  if (side === 'right') return ' (R)';
  if (side === 'left') return ' (L)';
  if (side === 'both') return ' (L+R)';
  return '';
}

function formatServiceDayGerman(dayType: ServiceDayType): string {
  if (dayType === 'saturday') return 'Samstag';
  if (dayType === 'sunday') return 'Sonntag';
  return 'Werktag';
}

function describeSvgArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const sx = cx + r * Math.cos(toRad(startDeg));
  const sy = cy + r * Math.sin(toRad(startDeg));
  const ex = cx + r * Math.cos(toRad(endDeg));
  const ey = cy + r * Math.sin(toRad(endDeg));
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}

function formatDelayLabel(delaySeconds: number): string {
  if (Math.abs(delaySeconds) < 10) {
    return 'Pünktlich';
  }
  const sign = delaySeconds > 0 ? '+' : '-';
  return `${sign}${Math.abs(delaySeconds)} s`;
}

export class M1Hud {
  private readonly hudTopEl: HTMLElement | null;
  private readonly hudTopDetailsEl: HTMLElement | null;
  private readonly hudCompactClockEl: HTMLElement | null;
  private readonly toggleAppInfoBtn: HTMLButtonElement | null;
  private readonly modePanelEl: HTMLElement | null;
  private readonly orientationEl: HTMLElement | null;
  private readonly coordsEl: HTMLElement | null;
  private readonly toastEl: HTMLElement | null;
  private readonly lightingBtn: HTMLButtonElement | null;
  private readonly rainModeBtn: HTMLButtonElement | null;
  private readonly christmasModeBtn: HTMLButtonElement | null;
  private readonly audioToggleBtn: HTMLButtonElement | null;
  private readonly google3dBtn: HTMLButtonElement | null;
  private readonly followTramBtn: HTMLButtonElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly attributionEl: HTMLElement | null;
  private readonly simClockEl: HTMLElement | null;
  private readonly landmarksContainer: HTMLElement | null;

  private readonly tabNetworkBtn: HTMLButtonElement | null;
  private readonly tabDriverBtn: HTMLButtonElement | null;
  private readonly networkViewEl: HTMLElement | null;
  private readonly driverViewEl: HTMLElement | null;

  private readonly netFleetListEl: HTMLElement | null;
  private readonly netStopListEl: HTMLElement | null;
  private readonly netRouteHeadingEl: HTMLElement | null;
  private readonly netLusan3dBtn: HTMLButtonElement | null;
  private readonly lineFilterButtons: ReadonlyMap<LineHighlightFilter, HTMLButtonElement>;

  private readonly drvHeaderEl: HTMLElement | null;
  private readonly drvModelSelectEl: HTMLSelectElement | null;
  private readonly netModelSelectEl: HTMLSelectElement | null;
  private readonly settingsModelSelectEl: HTMLSelectElement | null;
  private readonly drvSpeedEl: HTMLElement | null;
  private readonly drvLimitEl: HTMLElement | null;
  private readonly drvNextStopEl: HTMLElement | null;
  private readonly drvSignalEl: HTMLElement | null;
  private readonly drvDoorsEl: HTMLElement | null;
  private readonly drvPassengersEl: HTMLElement | null;
  private readonly drvDelayEl: HTMLElement | null;
  private readonly drvDirEl: HTMLElement | null;
  private readonly drvElevationEl: HTMLElement | null;
  private readonly drvGradeEl: HTMLElement | null;

  private readonly drvThrottleBtn: HTMLButtonElement | null;
  private readonly drvBrakeBtn: HTMLButtonElement | null;
  private readonly drvEBrakeBtn: HTMLButtonElement | null;
  private readonly drvDoorsBtn: HTMLButtonElement | null;
  private readonly drvDirBtn: HTMLButtonElement | null;
  private readonly drvLightsBtn: HTMLButtonElement | null;
  private readonly drvWipersBtn: HTMLButtonElement | null;
  private readonly drvCabViewBtn: HTMLButtonElement | null;
  private readonly drvBellBtn: HTMLButtonElement | null;

  // M16 Realistic Driver Console (Fahrerpult) instruments
  private readonly drvLeverTrackEl: HTMLElement | null;
  private readonly drvLeverHandleEl: HTMLElement | null;
  private readonly drvLeverFillEl: HTMLElement | null;
  private readonly drvLeverReadoutEl: HTMLElement | null;
  private readonly drvSpeedNeedleEl: SVGGElement | null;
  private readonly drvGaugeLimitArcEl: SVGPathElement | null;
  private readonly drvPowerNeedleEl: SVGGElement | null;
  private readonly drvBostrabBoxEl: HTMLElement | null;
  private readonly drvBostrabDistEl: HTMLElement | null;
  private readonly drvBostrabReqEl: HTMLElement | null;
  private readonly bostrabAspectEls: ReadonlyMap<string, SVGElement>;
  private readonly lampFahrtEl: HTMLElement | null;
  private readonly lampDoorsEl: HTMLElement | null;
  private readonly lampHaltEl: HTMLElement | null;
  private readonly lampBrakeEl: HTMLElement | null;
  private readonly lampLightEl: HTMLElement | null;

  private readonly timetableModalEl: HTMLElement | null;
  private readonly timetableBodyEl: HTMLElement | null;
  private readonly demandReadoutEl: HTMLElement | null;
  private readonly calButtons: ReadonlyMap<ServiceDayType, HTMLButtonElement>;

  private readonly settingsModalEl: HTMLElement | null;
  private readonly saveStatusEl: HTMLElement | null;
  private readonly qualitySelectEl: HTMLSelectElement | null;
  private readonly groundModeSelectEl: HTMLSelectElement | null;
  private readonly audioCheckboxEl: HTMLInputElement | null;
  private readonly autoDayNightCheckboxEl: HTMLInputElement | null;
  private readonly nightIntensityRangeEl: HTMLInputElement | null;
  private readonly nightIntensityLabelEl: HTMLElement | null;
  private readonly gmapsKeyInputEl: HTMLInputElement | null;
  private readonly gmapsValidateBtn: HTMLButtonElement | null;
  private readonly gmapsStatusEl: HTMLElement | null;
  private baseAttributionText = '';
  private google3dErrorResetTimer: number | null = null;

  private readonly zoomButtons: readonly HTMLButtonElement[];
  private readonly speedButtons: ReadonlyMap<SimulationSpeedMultiplier, HTMLButtonElement>;
  private readonly callbacks: M1HudCallbacks;
  private readonly cleanupFns: Array<() => void> = [];
  private lastStopsSignature = '';
  private readonly fleetRowEls = new Map<
    string,
    { btn: HTMLButtonElement; badge: HTMLSpanElement; text: HTMLSpanElement }
  >();

  public constructor(callbacks: M1HudCallbacks) {
    this.callbacks = callbacks;
    this.hudTopEl = document.getElementById('hud-top');
    this.hudTopDetailsEl = document.getElementById('hud-top-details');
    this.hudCompactClockEl = document.getElementById('hud-compact-clock');
    this.toggleAppInfoBtn = document.getElementById('btn-toggle-app-info') as HTMLButtonElement | null;
    this.modePanelEl = document.getElementById('hud-mode-panel');
    this.orientationEl = document.getElementById('hud-orientation');
    this.coordsEl = document.getElementById('hud-coords');
    this.toastEl = document.getElementById('hud-toast');
    this.lightingBtn = document.getElementById('btn-lighting') as HTMLButtonElement | null;
    this.rainModeBtn = document.getElementById('btn-rain-mode') as HTMLButtonElement | null;
    this.christmasModeBtn = document.getElementById('btn-christmas-mode') as HTMLButtonElement | null;
    this.audioToggleBtn = document.getElementById('btn-audio-toggle') as HTMLButtonElement | null;
    this.google3dBtn = document.getElementById('btn-google-3d') as HTMLButtonElement | null;
    this.followTramBtn = document.getElementById('btn-follow-tram') as HTMLButtonElement | null;
    this.telemetryEl = document.getElementById('hud-telemetry');
    this.attributionEl = document.getElementById('hud-attribution');
    this.simClockEl = document.getElementById('hud-sim-clock');
    this.landmarksContainer = document.getElementById('hud-landmarks');

    this.tabNetworkBtn = document.getElementById('btn-mode-network') as HTMLButtonElement | null;
    this.tabDriverBtn = document.getElementById('btn-mode-driver') as HTMLButtonElement | null;
    this.networkViewEl = document.getElementById('panel-network-view');
    this.driverViewEl = document.getElementById('panel-driver-view');

    this.netFleetListEl = document.getElementById('net-fleet-list');
    this.netStopListEl = document.getElementById('net-stop-list');
    this.netRouteHeadingEl = document.getElementById('net-route-heading');
    this.netLusan3dBtn = document.getElementById('btn-net-lusan-3d') as HTMLButtonElement | null;

    this.drvHeaderEl = document.getElementById('drv-tram-header');
    this.drvModelSelectEl = document.getElementById('sel-drv-tram-model') as HTMLSelectElement | null;
    this.netModelSelectEl = document.getElementById('sel-net-tram-model') as HTMLSelectElement | null;
    this.settingsModelSelectEl = document.getElementById('sel-settings-tram-model') as HTMLSelectElement | null;
    this.drvSpeedEl = document.getElementById('drv-speed');
    this.drvLimitEl = document.getElementById('drv-limit');
    this.drvNextStopEl = document.getElementById('drv-next-stop');
    this.drvSignalEl = document.getElementById('drv-signal');
    this.drvDoorsEl = document.getElementById('drv-doors');
    this.drvPassengersEl = document.getElementById('drv-passengers');
    this.drvDelayEl = document.getElementById('drv-delay');
    this.drvDirEl = document.getElementById('drv-dir');
    this.drvElevationEl = document.getElementById('drv-elevation');
    this.drvGradeEl = document.getElementById('drv-grade');

    this.drvThrottleBtn = document.getElementById('btn-drv-throttle') as HTMLButtonElement | null;
    this.drvBrakeBtn = document.getElementById('btn-drv-brake') as HTMLButtonElement | null;
    this.drvEBrakeBtn = document.getElementById('btn-drv-ebrake') as HTMLButtonElement | null;
    this.drvDoorsBtn = document.getElementById('btn-drv-doors') as HTMLButtonElement | null;
    this.drvDirBtn = document.getElementById('btn-drv-dir') as HTMLButtonElement | null;
    this.drvLightsBtn = document.getElementById('btn-drv-lights') as HTMLButtonElement | null;
    this.drvWipersBtn = document.getElementById('btn-drv-wipers') as HTMLButtonElement | null;
    this.drvCabViewBtn = document.getElementById('btn-drv-cabview') as HTMLButtonElement | null;
    this.drvBellBtn = document.getElementById('btn-drv-bell') as HTMLButtonElement | null;

    this.drvLeverTrackEl = document.getElementById('drv-lever-track');
    this.drvLeverHandleEl = document.getElementById('drv-lever-handle');
    this.drvLeverFillEl = document.getElementById('drv-lever-fill');
    this.drvLeverReadoutEl = document.getElementById('drv-lever-readout');
    this.drvSpeedNeedleEl = document.getElementById('drv-speed-needle') as SVGGElement | null;
    this.drvGaugeLimitArcEl = document.getElementById('drv-gauge-limit-arc') as SVGPathElement | null;
    this.drvPowerNeedleEl = document.getElementById('drv-power-needle') as SVGGElement | null;
    this.drvBostrabBoxEl = document.getElementById('drv-bostrab-box');
    this.drvBostrabDistEl = document.getElementById('drv-bostrab-dist');
    this.drvBostrabReqEl = document.getElementById('drv-bostrab-req');
    const bostrabMap = new Map<string, SVGElement>();
    for (const [asp, id] of [
      ['F0', 'bostrab-bar-f0'],
      ['F1', 'bostrab-bar-f1'],
      ['F2', 'bostrab-bar-f2'],
      ['F3', 'bostrab-bar-f3'],
      ['F4', 'bostrab-dot-f4'],
    ] as const) {
      const el = document.getElementById(id) as SVGElement | null;
      if (el) bostrabMap.set(asp, el);
    }
    this.bostrabAspectEls = bostrabMap;
    this.lampFahrtEl = document.getElementById('lamp-fahrt');
    this.lampDoorsEl = document.getElementById('lamp-doors');
    this.lampHaltEl = document.getElementById('lamp-halt');
    this.lampBrakeEl = document.getElementById('lamp-brake');
    this.lampLightEl = document.getElementById('lamp-light');

    this.timetableModalEl = document.getElementById('modal-timetable');
    this.timetableBodyEl = document.getElementById('timetable-body');
    this.demandReadoutEl = document.getElementById('tt-demand-readout');

    this.settingsModalEl = document.getElementById('modal-settings');
    this.saveStatusEl = document.getElementById('save-status-text');
    this.qualitySelectEl = document.getElementById('sel-quality-preset') as HTMLSelectElement | null;
    this.groundModeSelectEl = document.getElementById('sel-ground-mode') as HTMLSelectElement | null;
    this.audioCheckboxEl = document.getElementById('chk-audio-enabled') as HTMLInputElement | null;
    this.autoDayNightCheckboxEl = document.getElementById('chk-auto-daynight') as HTMLInputElement | null;
    this.nightIntensityRangeEl = document.getElementById('rng-night-intensity') as HTMLInputElement | null;
    this.nightIntensityLabelEl = document.getElementById('lbl-night-intensity');
    this.gmapsKeyInputEl = document.getElementById('inp-gmaps-key') as HTMLInputElement | null;
    this.gmapsValidateBtn = document.getElementById('btn-validate-gmaps-key') as HTMLButtonElement | null;
    this.gmapsStatusEl = document.getElementById('gmaps-status-text');

    this.bindClick(document.getElementById('btn-rotate-ccw'), callbacks.onRotateCCW);
    this.bindClick(document.getElementById('btn-rotate-cw'), callbacks.onRotateCW);
    this.bindClick(this.lightingBtn, callbacks.onToggleLighting);
    this.bindClick(this.rainModeBtn, callbacks.onToggleRainMode);
    this.bindClick(this.christmasModeBtn, callbacks.onToggleChristmasMode);
    this.bindClick(this.audioToggleBtn, callbacks.onToggleAudio);
    this.bindClick(this.google3dBtn, callbacks.onToggleGoogle3d);
    this.bindClick(document.getElementById('btn-reset'), callbacks.onResetCamera);
    this.bindClick(this.followTramBtn, callbacks.onToggleFollowTram);

    this.bindClick(this.tabNetworkBtn, () => callbacks.onSetGameMode('network'));
    this.bindClick(this.tabDriverBtn, () => callbacks.onSetGameMode('driver'));
    this.bindClick(this.netLusan3dBtn, callbacks.onToggleLusan3d);
    this.bindClick(document.getElementById('btn-net-take-control'), () =>
      callbacks.onSetGameMode('driver'),
    );

    this.bindClick(this.drvThrottleBtn, callbacks.onDriverThrottleToggle);
    this.bindClick(this.drvBrakeBtn, callbacks.onDriverBrakeToggle);
    this.bindClick(this.drvEBrakeBtn, callbacks.onDriverEmergencyBrake);
    this.bindClick(this.drvDoorsBtn, callbacks.onDriverToggleDoors);
    this.bindClick(this.drvDirBtn, callbacks.onDriverToggleDirection);
    this.bindClick(this.drvLightsBtn, callbacks.onDriverToggleLights);
    this.bindClick(this.drvWipersBtn, callbacks.onDriverToggleWipers);
    this.bindClick(this.drvCabViewBtn, callbacks.onDriverToggleCabView);
    this.bindClick(document.getElementById('btn-drv-coast'), () => callbacks.onDriverLeverChange(0));

    // Interactive Master Controller Lever pointer drag, handle grab, wheel & clickable notches
    if (this.drvLeverTrackEl) {
      let draggingLever = false;
      const updateLeverFromPointer = (clientY: number): void => {
        const rect = this.drvLeverTrackEl!.getBoundingClientRect();
        const norm = (clientY - rect.top) / Math.max(1, rect.height);
        let value = 1 - Math.max(0, Math.min(1, norm)) * 2;
        if (Math.abs(value) < 0.09) value = 0;
        callbacks.onDriverLeverChange(value);
      };
      const onDown = (e: PointerEvent): void => {
        e.preventDefault();
        e.stopPropagation();
        draggingLever = true;
        try {
          this.drvLeverTrackEl!.setPointerCapture(e.pointerId);
        } catch {
          // ignore synthetic pointer events without active capture
        }
        updateLeverFromPointer(e.clientY);
      };
      const onMove = (e: PointerEvent): void => {
        if (!draggingLever) return;
        e.preventDefault();
        updateLeverFromPointer(e.clientY);
      };
      const onUp = (e: PointerEvent): void => {
        if (!draggingLever) return;
        draggingLever = false;
        try {
          if (this.drvLeverTrackEl!.hasPointerCapture(e.pointerId)) {
            this.drvLeverTrackEl!.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
      };
      const onWheel = (e: WheelEvent): void => {
        e.preventDefault();
        e.stopPropagation();
        const cur = Number(this.drvLeverTrackEl!.getAttribute('aria-valuenow') ?? '0') / 100;
        const step = e.deltaY < 0 ? 0.16 : -0.16;
        let next = Math.max(-1, Math.min(1, cur + step));
        if (Math.abs(next) < 0.08) next = 0;
        callbacks.onDriverLeverChange(next);
      };
      this.drvLeverTrackEl.addEventListener('pointerdown', onDown);
      this.drvLeverTrackEl.addEventListener('pointermove', onMove);
      this.drvLeverTrackEl.addEventListener('pointerup', onUp);
      this.drvLeverTrackEl.addEventListener('pointercancel', onUp);
      this.drvLeverTrackEl.addEventListener('wheel', onWheel, { passive: false });
      this.cleanupFns.push(() => {
        this.drvLeverTrackEl?.removeEventListener('pointerdown', onDown);
        this.drvLeverTrackEl?.removeEventListener('pointermove', onMove);
        this.drvLeverTrackEl?.removeEventListener('pointerup', onUp);
        this.drvLeverTrackEl?.removeEventListener('pointercancel', onUp);
        this.drvLeverTrackEl?.removeEventListener('wheel', onWheel);
      });
    }
    const leverScaleEl = document.getElementById('drv-lever-scale');
    if (leverScaleEl) {
      const notchBtns = leverScaleEl.querySelectorAll<HTMLButtonElement>('.lever-notch-btn');
      notchBtns.forEach((btn) => {
        const val = Number(btn.dataset.lever ?? '0');
        this.bindClick(btn, () => callbacks.onDriverLeverChange(val));
      });
    }
    this.bindClick(this.drvBellBtn, () => {
      callbacks.onDriverBell();
      this.flashBellButton();
    });
    if (this.drvModelSelectEl) {
      const h = (): void => {
        callbacks.onChangeTramModel(this.drvModelSelectEl!.value as GeraTramModelId);
      };
      this.drvModelSelectEl.addEventListener('change', h);
      this.cleanupFns.push(() => this.drvModelSelectEl?.removeEventListener('change', h));
    }
    if (this.netModelSelectEl) {
      const h = (): void => {
        callbacks.onChangeTramModel(this.netModelSelectEl!.value as GeraTramModelId);
      };
      this.netModelSelectEl.addEventListener('change', h);
      this.cleanupFns.push(() => this.netModelSelectEl?.removeEventListener('change', h));
    }
    if (this.settingsModelSelectEl) {
      const h = (): void => {
        callbacks.onChangeTramModel(this.settingsModelSelectEl!.value as GeraTramModelId);
      };
      this.settingsModelSelectEl.addEventListener('change', h);
      this.cleanupFns.push(() => this.settingsModelSelectEl?.removeEventListener('change', h));
    }

    // Modals open/close & App Info collapse toggle
    this.bindClick(this.toggleAppInfoBtn, () => {
      if (!this.hudTopEl || !this.hudTopDetailsEl || !this.toggleAppInfoBtn) return;
      const nextExpanded = this.hudTopDetailsEl.hidden;
      this.hudTopDetailsEl.hidden = !nextExpanded;
      this.hudTopEl.classList.toggle('is-collapsed', !nextExpanded);
      this.toggleAppInfoBtn.setAttribute('aria-expanded', String(nextExpanded));
      this.toggleAppInfoBtn.textContent = nextExpanded ? '▴ Ausblenden' : '▾ Info';
    });
    this.bindClick(document.getElementById('btn-open-timetable'), () => this.openTimetableModal());
    this.bindClick(document.getElementById('btn-close-timetable'), () => this.closeModals());
    this.bindClick(document.getElementById('btn-open-settings'), () => this.openSettingsModal());
    this.bindClick(document.getElementById('btn-close-settings'), () => this.closeModals());

    // Save/Load buttons
    this.bindClick(document.getElementById('btn-save-game'), callbacks.onSaveGame);
    this.bindClick(document.getElementById('btn-load-game'), callbacks.onLoadGame);
    this.bindClick(document.getElementById('btn-delete-save'), callbacks.onDeleteSave);

    // Settings inputs
    if (this.qualitySelectEl) {
      const h = (): void => {
        callbacks.onChangeSettings({
          qualityPreset: this.qualitySelectEl!.value as QualityPreset,
        });
      };
      this.qualitySelectEl.addEventListener('change', h);
      this.cleanupFns.push(() => this.qualitySelectEl?.removeEventListener('change', h));
    }
    if (this.audioCheckboxEl) {
      const h = (): void => {
        callbacks.onChangeSettings({ audioEnabled: this.audioCheckboxEl!.checked });
      };
      this.audioCheckboxEl.addEventListener('change', h);
      this.cleanupFns.push(() => this.audioCheckboxEl?.removeEventListener('change', h));
    }
    if (this.autoDayNightCheckboxEl) {
      const h = (): void => {
        callbacks.onChangeSettings({ autoDayNight: this.autoDayNightCheckboxEl!.checked });
      };
      this.autoDayNightCheckboxEl.addEventListener('change', h);
      this.cleanupFns.push(() => this.autoDayNightCheckboxEl?.removeEventListener('change', h));
    }
    if (this.nightIntensityRangeEl) {
      const h = (): void => {
        const pct = Math.max(15, Math.min(180, Number(this.nightIntensityRangeEl!.value) || 100));
        if (this.nightIntensityLabelEl) this.nightIntensityLabelEl.textContent = `${Math.round(pct)} %`;
        callbacks.onChangeSettings({ nightLightIntensity: pct / 100 });
      };
      this.nightIntensityRangeEl.addEventListener('input', h);
      this.cleanupFns.push(() => this.nightIntensityRangeEl?.removeEventListener('input', h));
    }
    if (this.groundModeSelectEl) {
      const h = (): void => {
        callbacks.onChangeSettings({
          groundImageryMode: this.groundModeSelectEl!.value as GroundImageryMode,
        });
      };
      this.groundModeSelectEl.addEventListener('change', h);
      this.cleanupFns.push(() => this.groundModeSelectEl?.removeEventListener('change', h));
    }
    if (this.gmapsKeyInputEl) {
      let inputTimer: number | null = null;
      const saveKey = (): void => {
        if (inputTimer !== null) {
          window.clearTimeout(inputTimer);
          inputTimer = null;
        }
        callbacks.onChangeSettings({
          googleMapsApiKeyOverride: this.gmapsKeyInputEl!.value.trim(),
        });
      };
      const onInput = (): void => {
        if (inputTimer !== null) window.clearTimeout(inputTimer);
        inputTimer = window.setTimeout(saveKey, 350);
      };
      this.gmapsKeyInputEl.addEventListener('change', saveKey);
      this.gmapsKeyInputEl.addEventListener('input', onInput);
      this.cleanupFns.push(() => {
        if (inputTimer !== null) window.clearTimeout(inputTimer);
        this.gmapsKeyInputEl?.removeEventListener('change', saveKey);
        this.gmapsKeyInputEl?.removeEventListener('input', onInput);
      });
    }
    const toggleKeyVisBtn = document.getElementById('btn-toggle-gmaps-key-vis') as HTMLButtonElement | null;
    if (toggleKeyVisBtn && this.gmapsKeyInputEl) {
      this.bindClick(toggleKeyVisBtn, () => {
        if (!this.gmapsKeyInputEl) return;
        const showing = this.gmapsKeyInputEl.type === 'text';
        this.gmapsKeyInputEl.type = showing ? 'password' : 'text';
        toggleKeyVisBtn.textContent = showing ? 'Anzeigen' : 'Verbergen';
      });
    }
    this.bindClick(this.gmapsValidateBtn, callbacks.onValidateGoogleMapsKey);

    const calEntries: Array<[ServiceDayType, string]> = [
      ['weekday', 'btn-cal-weekday'],
      ['saturday', 'btn-cal-saturday'],
      ['sunday', 'btn-cal-sunday'],
    ];
    const calMap = new Map<ServiceDayType, HTMLButtonElement>();
    for (const [dayType, id] of calEntries) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) {
        calMap.set(dayType, btn);
        this.bindClick(btn, () => callbacks.onSetServiceDayType(dayType));
      }
    }
    this.calButtons = calMap;

    const lineEntries: Array<[LineHighlightFilter, string]> = [
      ['all', 'btn-line-all'],
      ['1', 'btn-line-1'],
      ['2', 'btn-line-2'],
      ['3', 'btn-line-3'],
    ];
    const lineMap = new Map<LineHighlightFilter, HTMLButtonElement>();
    for (const [filter, id] of lineEntries) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) {
        lineMap.set(filter, btn);
        this.bindClick(btn, () => callbacks.onSelectLineHighlight(filter));
      }
    }
    this.lineFilterButtons = lineMap;

    const zoomIds = ['btn-zoom-0', 'btn-zoom-1', 'btn-zoom-2', 'btn-zoom-3', 'btn-zoom-4'];
    const foundZoomButtons: HTMLButtonElement[] = [];
    zoomIds.forEach((id, index) => {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) {
        foundZoomButtons.push(btn);
        this.bindClick(btn, () => callbacks.onSelectZoom(index));
      }
    });
    this.zoomButtons = foundZoomButtons;

    const speedEntries: Array<[SimulationSpeedMultiplier, string]> = [
      [0, 'btn-sim-0'],
      [1, 'btn-sim-1'],
      [2, 'btn-sim-2'],
      [5, 'btn-sim-5'],
      [10, 'btn-sim-10'],
    ];
    const speedMap = new Map<SimulationSpeedMultiplier, HTMLButtonElement>();
    for (const [speed, id] of speedEntries) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) {
        speedMap.set(speed, btn);
        this.bindClick(btn, () => callbacks.onSetSimSpeed(speed));
      }
    }
    this.speedButtons = speedMap;
  }

  public openTimetableModal(): void {
    if (this.settingsModalEl) this.settingsModalEl.hidden = true;
    if (this.timetableModalEl) this.timetableModalEl.hidden = false;
  }

  public toggleTimetableModal(): void {
    if (!this.timetableModalEl) return;
    if (this.timetableModalEl.hidden) this.openTimetableModal();
    else this.closeModals();
  }

  public openSettingsModal(): void {
    if (this.timetableModalEl) this.timetableModalEl.hidden = true;
    if (this.settingsModalEl) this.settingsModalEl.hidden = false;
  }

  public closeModals(): void {
    if (this.timetableModalEl) this.timetableModalEl.hidden = true;
    if (this.settingsModalEl) this.settingsModalEl.hidden = true;
  }

  public showToast(message: string): void {
    if (this.toastEl) {
      this.toastEl.textContent = message;
    }
  }

  public setSaveStatusText(message: string): void {
    if (this.saveStatusEl) {
      this.saveStatusEl.textContent = message;
    }
  }

  public syncSettingsInputs(settings: UserSettingsV1): void {
    if (this.qualitySelectEl) this.qualitySelectEl.value = settings.qualityPreset;
    if (this.groundModeSelectEl) this.groundModeSelectEl.value = settings.groundImageryMode;
    if (this.audioCheckboxEl) this.audioCheckboxEl.checked = settings.audioEnabled;
    if (this.autoDayNightCheckboxEl) this.autoDayNightCheckboxEl.checked = settings.autoDayNight;
    if (this.nightIntensityRangeEl) {
      const pct = Math.round(Math.max(0.15, Math.min(1.8, settings.nightLightIntensity)) * 100);
      this.nightIntensityRangeEl.value = String(pct);
      if (this.nightIntensityLabelEl) this.nightIntensityLabelEl.textContent = `${pct} %`;
    }
    if (this.gmapsKeyInputEl) {
      this.gmapsKeyInputEl.value = settings.googleMapsApiKeyOverride;
    }
    this.updateAudioEnabled(settings.audioEnabled);
  }

  public updateAudioEnabled(enabled: boolean): void {
    if (this.audioToggleBtn) {
      this.audioToggleBtn.classList.toggle('is-active', enabled);
      this.audioToggleBtn.setAttribute('aria-pressed', String(enabled));
      this.audioToggleBtn.textContent = enabled ? '🔊 Ton (U)' : '🔇 Stumm (U)';
    }
    if (this.audioCheckboxEl) {
      this.audioCheckboxEl.checked = enabled;
    }
  }

  public getGoogleMapsKeyInputValue(): string {
    return this.gmapsKeyInputEl?.value.trim() ?? '';
  }

  public setGoogleMapsKeyValidationState(
    state: 'idle' | 'checking' | 'valid' | 'error',
    message?: string,
  ): void {
    if (this.gmapsValidateBtn) {
      this.gmapsValidateBtn.disabled = state === 'checking';
      this.gmapsValidateBtn.textContent = state === 'checking' ? 'Prüfe...' : 'Prüfen';
    }
    if (this.gmapsStatusEl) {
      this.gmapsStatusEl.classList.toggle('is-valid', state === 'valid');
      this.gmapsStatusEl.classList.toggle('is-error', state === 'error');
      if (message) {
        const prefix = state === 'valid' ? '✓ ' : state === 'error' ? '✕ ' : '';
        this.gmapsStatusEl.textContent = `${prefix}${message}`;
      }
    }
  }

  public setGroundLayerStatus(message: string, attributionSuffix: string): void {
    if (this.gmapsStatusEl) {
      this.gmapsStatusEl.classList.remove('is-valid', 'is-error');
      this.gmapsStatusEl.textContent = `Bodenebene: ${message}`;
    }
    if (this.attributionEl && this.baseAttributionText) {
      this.attributionEl.textContent = attributionSuffix
        ? `${this.baseAttributionText} • ${attributionSuffix}`
        : this.baseAttributionText;
    }
  }

  public flashBellButton(): void {
    if (!this.drvBellBtn) return;
    this.drvBellBtn.classList.add('is-active');
    window.setTimeout(() => {
      this.drvBellBtn?.classList.remove('is-active');
    }, 260);
  }

  public setCityInfo(
    attribution: string,
    totalBuildings: number,
    totalRoads: number,
    totalTiles: number,
    districts: readonly GeraDistrictPin[],
  ): void {
    this.baseAttributionText = `${attribution} • ${totalBuildings.toLocaleString('de-DE')} Gebäude • ${totalRoads.toLocaleString('de-DE')} Straßen • ${totalTiles} Kacheln (500 m)`;
    if (this.attributionEl) {
      this.attributionEl.textContent = this.baseAttributionText;
    }

    if (this.landmarksContainer) {
      this.landmarksContainer.innerHTML = '';
      for (const district of districts) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hud-btn hud-landmark-btn';
        btn.textContent = district.name;
        btn.title = `Kamera zu ${district.name} springen (X ${district.x} m, Z ${district.z} m)`;
        const handler = (): void => {
          this.callbacks.onFocusDistrict(district);
        };
        btn.addEventListener('click', handler);
        this.cleanupFns.push(() => btn.removeEventListener('click', handler));
        this.landmarksContainer.appendChild(btn);
      }
    }
  }

  public updateTramStatus(status: TramHudStatus): void {
    const isDriver = status.activeMode === 'driver';

    if (this.hudCompactClockEl) {
      this.hudCompactClockEl.textContent = `${status.simTimeFormatted} • ${status.simSpeed}×`;
    }

    if (this.simClockEl) {
      const ts = status.tileStats;
      const peakBadge = isPeakReinforcementWindow(status.simTimeOfDaySeconds, status.serviceDayType)
        ? 'HVZ 3E AKTIV'
        : 'Normaltakt';
      this.simClockEl.textContent =
        `Zeit ${status.simTimeFormatted} (${status.simSpeed}× • ${peakBadge}) • ` +
        `Aktive Bahnen: ${status.activeTramsCount}/${status.fleet.length} (${status.visibleTramsCount} sichtb.) • ` +
        `Höhe: ${status.cameraGroundElevationNhn.toFixed(1)} m NHN • ` +
        `Kacheln: ${ts.loadedLod3Count} LOD3 / ${ts.loadedLod2Count} LOD2 (${ts.loadedLod2MeshCount} LoD2-3D • ${ts.loadedOrthoCount} DOP20) • ` +
        `Pkw: ${status.activeTrafficCars}`;
    }

    this.tabNetworkBtn?.classList.toggle('is-active', !isDriver);
    this.tabNetworkBtn?.setAttribute('aria-pressed', String(!isDriver));
    this.tabDriverBtn?.classList.toggle('is-active', isDriver);
    this.tabDriverBtn?.setAttribute('aria-pressed', String(isDriver));

    if (this.networkViewEl) this.networkViewEl.hidden = isDriver;
    if (this.driverViewEl) this.driverViewEl.hidden = !isDriver;
    this.modePanelEl?.classList.toggle('is-driver-mode', isDriver);

    for (const [filter, btn] of this.lineFilterButtons.entries()) {
      const active = filter === status.highlightedLine;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    for (const [dayType, btn] of this.calButtons.entries()) {
      const active = dayType === status.serviceDayType;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    // Update Timetable modal rows if open
    if (this.timetableModalEl && !this.timetableModalEl.hidden && this.timetableBodyEl) {
      const demand = getPassengerDemandMultiplier(status.simTimeOfDaySeconds, status.serviceDayType);
      const peakActive = isPeakReinforcementWindow(status.simTimeOfDaySeconds, status.serviceDayType);
      if (this.demandReadoutEl) {
        this.demandReadoutEl.textContent = `Nachfrage: ${demand.toFixed(2)}× (${formatServiceDayGerman(status.serviceDayType)} • HVZ 3E: ${peakActive ? 'AKTIV' : 'Bereitschaft'})`;
      }
      this.timetableBodyEl.innerHTML = '';
      for (const item of status.fleet) {
        const tr = document.createElement('tr');
        if (!item.inService) tr.classList.add('is-standby-row');
        const linePillText = item.isPeakReinforcement ? `L${item.lineNumber}E` : `L${item.lineNumber}`;
        const statusCell = item.inService ? item.nextStopName : 'Bereitschaft (nur Werktag-HVZ)';
        const delayCell = item.inService ? formatDelayLabel(item.delaySeconds) : '—';
        const routeLabelDe = item.routeName.replace(/^Line\s+/i, 'Linie ');
        tr.innerHTML =
          `<td><span class="line-pill" style="background:${item.lineColor}">${linePillText}</span></td>` +
          `<td>${item.displayName}</td>` +
          `<td>${routeLabelDe}</td>` +
          `<td>${statusCell}</td>` +
          `<td>${item.inService ? formatTimeOfDay(item.plannedArrivalSeconds).slice(0, 5) : '—'}</td>` +
          `<td>${delayCell}</td>` +
          `<td>${item.inService ? `${item.passengerCount}/${item.passengerCapacity}` : '—'}</td>`;
        const tdAct = document.createElement('td');
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'hud-btn';
        jumpBtn.textContent = item.inService ? 'Folgen' : 'Ansehen';
        jumpBtn.addEventListener('click', () => {
          this.callbacks.onSelectTram(item.id);
          this.closeModals();
        });
        tdAct.appendChild(jumpBtn);
        tr.appendChild(tdAct);
        this.timetableBodyEl.appendChild(tr);
      }
    }

    // Persistent fleet row buttons (NEVER recreate innerHTML on speed changes so clicks never drop!)
    if (this.netFleetListEl) {
      const needRebuild =
        this.fleetRowEls.size !== status.fleet.length ||
        status.fleet.some((f) => !this.fleetRowEls.has(f.id));
      if (needRebuild) {
        this.netFleetListEl.innerHTML = '';
        this.fleetRowEls.clear();
        for (const item of status.fleet) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'fleet-row-btn';

          const badge = document.createElement('span');
          badge.className = 'line-pill';
          badge.style.backgroundColor = item.lineColor;
          badge.textContent = item.isPeakReinforcement ? `L${item.lineNumber}E` : `L${item.lineNumber}`;

          const text = document.createElement('span');
          text.className = 'fleet-row-text';

          btn.appendChild(badge);
          btn.appendChild(text);
          const tramId = item.id;
          btn.addEventListener('click', () => this.callbacks.onSelectTram(tramId));
          this.netFleetListEl.appendChild(btn);
          this.fleetRowEls.set(tramId, { btn, badge, text });
        }
      }

      for (const item of status.fleet) {
        const row = this.fleetRowEls.get(item.id);
        if (!row) continue;
        row.btn.classList.toggle('is-selected', item.id === status.selectedTramId);
        row.btn.classList.toggle('is-blocked', item.isBlocked);
        row.btn.classList.toggle('is-standby', !item.inService);
        const modeTag = !item.inService
          ? 'BEREIT'
          : item.isManual
            ? 'MANUELL'
            : item.isBlocked
              ? 'HALT'
              : 'AUTO';
        const modelShort = getTramModelDefinition(item.modelId).shortLabel;
        row.text.textContent = item.inService
          ? `${item.displayName} (${modelShort}) [${modeTag}] • ${item.speedKmh.toFixed(0)} km/h → ${item.nextStopName}`
          : `${item.displayName} (${modelShort}) [HVZ-BEREITSCHAFT] • Lusan/Brüte`;
      }
    }

    if (this.netRouteHeadingEl) {
      const routeLabelDe = status.trip.routeName.replace(/^Line\s+/i, 'Linie ');
      this.netRouteHeadingEl.textContent = `${routeLabelDe} (${status.trip.stops.length} Halte)`;
    }

    const stopSignature = `${status.selectedTramId}:${status.trip.nextStopIndex}:${status.trip.stops.map((s) => (s.served ? '1' : '0')).join('')}`;
    if (this.netStopListEl && stopSignature !== this.lastStopsSignature) {
      this.lastStopsSignature = stopSignature;
      this.netStopListEl.innerHTML = '';
      const stops = status.trip.stops;
      const startIdx = stops.length > 10 ? Math.max(0, status.trip.nextStopIndex - 2) : 0;
      const endIdx = stops.length > 10 ? Math.min(stops.length, startIdx + 7) : stops.length;

      for (let idx = startIdx; idx < endIdx; idx++) {
        const stop = stops[idx]!;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'stop-row-btn';
        if (idx === status.trip.nextStopIndex) btn.classList.add('is-next');
        if (stop.served) btn.classList.add('is-served');

        const marker = stop.served ? '✓' : idx === status.trip.nextStopIndex ? '▶' : '•';
        const sched = formatTimeOfDay(stop.plannedArrivalSeconds).slice(0, 5);
        btn.textContent = `${marker} ${stop.name}  [${sched} Plan]`;
        btn.title = `Kamera auf ${stop.name} zentrieren`;
        btn.addEventListener('click', () => this.callbacks.onFocusStop(stop.x, stop.z));
        this.netStopListEl.appendChild(btn);
      }
    }

    // Driver Mode Realistic Cockpit Console (Fahrerpult)
    if (this.drvHeaderEl) this.drvHeaderEl.textContent = `${status.selectedTramName} • L${status.lineNumber}`;
    if (this.drvModelSelectEl && this.drvModelSelectEl.value !== status.selectedModelId) {
      this.drvModelSelectEl.value = status.selectedModelId;
    }
    if (this.netModelSelectEl && this.netModelSelectEl.value !== status.selectedModelId) {
      this.netModelSelectEl.value = status.selectedModelId;
    }
    if (this.settingsModelSelectEl && this.settingsModelSelectEl.value !== status.selectedModelId) {
      this.settingsModelSelectEl.value = status.selectedModelId;
    }
    if (this.drvSpeedEl) this.drvSpeedEl.textContent = `${status.speedKmh.toFixed(1)}`;
    if (this.drvLimitEl) this.drvLimitEl.textContent = `MAX ${Math.round(status.speedLimitKmh)}`;

    if (this.drvSpeedNeedleEl) {
      const clampedKmh = Math.max(0, Math.min(70, status.speedKmh));
      const angle = -130 + (clampedKmh / 70) * 260;
      this.drvSpeedNeedleEl.setAttribute('transform', `rotate(${angle.toFixed(1)} 70 70)`);
    }
    if (this.drvGaugeLimitArcEl) {
      const limitClamped = Math.max(10, Math.min(68, status.speedLimitKmh));
      const limitStartDeg = -130 + (limitClamped / 70) * 260;
      this.drvGaugeLimitArcEl.setAttribute('d', describeSvgArc(70, 70, 56, limitStartDeg, 130));
    }

    const effectiveLever = status.emergencyBrakeActive ? -1 : status.leverValue;
    if (this.drvLeverHandleEl && this.drvLeverFillEl && this.drvLeverReadoutEl) {
      const topPct = 50 - effectiveLever * 44;
      this.drvLeverHandleEl.style.top = `${topPct.toFixed(1)}%`;
      if (effectiveLever > 0.02) {
        const hPct = effectiveLever * 44;
        this.drvLeverFillEl.style.top = `${(50 - hPct).toFixed(1)}%`;
        this.drvLeverFillEl.style.height = `${hPct.toFixed(1)}%`;
        this.drvLeverFillEl.style.backgroundColor = '#3ad17c';
        this.drvLeverReadoutEl.textContent = `+${Math.round(effectiveLever * 100)}%`;
      } else if (effectiveLever < -0.02) {
        const hPct = -effectiveLever * 44;
        this.drvLeverFillEl.style.top = '50%';
        this.drvLeverFillEl.style.height = `${hPct.toFixed(1)}%`;
        this.drvLeverFillEl.style.backgroundColor = status.emergencyBrakeActive ? '#ff3b2f' : '#e87846';
        this.drvLeverReadoutEl.textContent = status.emergencyBrakeActive
          ? 'NOTBRM'
          : `${Math.round(effectiveLever * 100)}%`;
      } else {
        this.drvLeverFillEl.style.top = '50%';
        this.drvLeverFillEl.style.height = '0%';
        this.drvLeverReadoutEl.textContent = '0%';
      }
      this.drvLeverTrackEl?.setAttribute('aria-valuenow', String(Math.round(effectiveLever * 100)));
    }
    if (this.drvPowerNeedleEl) {
      const pwrAngle = effectiveLever * 76;
      this.drvPowerNeedleEl.setAttribute('transform', `rotate(${pwrAngle.toFixed(1)} 50 54)`);
    }

    // BOStrab Cab Signal Repeater (F0 / F1 / F2 / F3 / F4 + Anforderung A + SPAD / Collision alert)
    const isColliding = status.collidedWithDisplayName !== null || status.signalState === 'collision';
    const activeAspect = status.spadWarningActive || isColliding ? 'F0' : status.aheadSignal.aspect;
    for (const [asp, el] of this.bostrabAspectEls.entries()) {
      el.setAttribute('opacity', asp === activeAspect ? '1' : '0.07');
    }
    this.drvBostrabBoxEl?.classList.toggle(
      'is-halt',
      activeAspect === 'F0' || status.spadWarningActive || isColliding,
    );
    if (this.drvSignalEl) {
      this.drvSignalEl.textContent = isColliding
        ? 'KOLLISION!'
        : status.spadWarningActive
          ? 'F0 ZWANGSBRM!'
          : status.aheadSignal.signalId
            ? status.aheadSignal.label
            : formatSignalLabel(status.signalState);
      this.drvSignalEl.dataset.state = status.signalState;
    }
    if (this.drvBostrabDistEl) {
      this.drvBostrabDistEl.textContent = isColliding
        ? (status.collidedWithDisplayName ?? 'BLOCKIERT')
        : status.aheadSignal.distanceMeters !== null
          ? `${Math.round(status.aheadSignal.distanceMeters)} m`
          : 'FREI';
    }
    this.drvBostrabReqEl?.classList.toggle('is-lit', status.aheadSignal.requestActive);

    if (this.drvNextStopEl) {
      const atText = status.trip.isAtPlatform
        ? `BAHNSTEIG: ${status.trip.atStopName}`
        : `${status.trip.nextStopName} (${Math.round(status.trip.distanceToNextStopMeters)} m)`;
      this.drvNextStopEl.textContent = atText;
    }
    if (this.drvDoorsEl) {
      const side = formatDoorSideGerman(status.activeDoorSide);
      const phaseTag =
        status.doorState === 'open'
          ? status.boardingPhase === 'alighting'
            ? ' • AUSSTIEG'
            : status.boardingPhase === 'boarding'
              ? ' • EINSTIEG'
              : status.boardingPhase === 'complete'
                ? ' • BEREIT'
                : ''
          : '';
      this.drvDoorsEl.textContent = `${formatDoorStateGerman(status.doorState)}${side}${phaseTag}`;
    }
    if (this.drvPassengersEl) {
      this.drvPassengersEl.textContent = `${status.passengerCount} / ${status.passengerCapacity}`;
    }
    if (this.drvDelayEl) this.drvDelayEl.textContent = formatDelayLabel(status.trip.delaySeconds);
    if (this.drvDirEl) this.drvDirEl.textContent = status.direction === 'forward' ? 'VOR' : 'RÜCK';
    if (this.drvElevationEl) {
      this.drvElevationEl.textContent = `${status.elevationMetersNhn.toFixed(1)} m`;
    }
    if (this.drvGradeEl) {
      const sign = status.gradePercent > 0.05 ? '+' : '';
      this.drvGradeEl.textContent = `${sign}${status.gradePercent.toFixed(1)}%`;
    }

    const tractionReady =
      status.doorState === 'closed' &&
      !status.emergencyBrakeActive &&
      activeAspect !== 'F0';
    this.lampFahrtEl?.classList.toggle('is-green', tractionReady);
    this.lampDoorsEl?.classList.toggle('is-amber', status.doorState !== 'closed');
    this.lampDoorsEl?.classList.toggle('is-green', status.doorState === 'closed');
    this.lampHaltEl?.classList.toggle(
      'is-red',
      activeAspect === 'F0' || status.emergencyBrakeActive || status.spadWarningActive || isColliding,
    );
    this.lampBrakeEl?.classList.toggle(
      'is-amber',
      status.brakeActive || status.emergencyBrakeActive || effectiveLever < -0.05,
    );
    this.lampLightEl?.classList.toggle('is-blue', status.tramLightsOn);

    this.drvThrottleBtn?.classList.toggle('is-active', status.throttleActive);
    this.drvBrakeBtn?.classList.toggle('is-active', status.brakeActive);
    this.drvEBrakeBtn?.classList.toggle('is-danger-active', status.emergencyBrakeActive);
    const doorsClosed = status.doorState === 'closed';
    const doorsOutsidePlatform = doorsClosed && !status.isAtPlatformForDoors;
    if (this.drvDoorsBtn) {
      this.drvDoorsBtn.classList.toggle('is-active', !doorsClosed);
      this.drvDoorsBtn.classList.toggle('is-disabled', doorsOutsidePlatform);
      this.drvDoorsBtn.setAttribute('aria-disabled', String(doorsOutsidePlatform));
      this.drvDoorsBtn.textContent = doorsClosed ? 'Türen öffnen (O)' : 'Türen schließen (O)';
      this.drvDoorsBtn.title = doorsOutsidePlatform
        ? 'Türen können nur am Bahnsteig geöffnet werden'
        : doorsClosed
          ? 'Türfreigabe im Stillstand (O)'
          : 'Türen schließen (O)';
    }
    if (this.drvDirBtn) {
      this.drvDirBtn.textContent = `${status.direction === 'forward' ? 'VOR' : 'RÜCK'} (V)`;
    }
    if (this.drvLightsBtn) {
      this.drvLightsBtn.classList.toggle('is-active', status.tramLightsOn);
      this.drvLightsBtn.textContent = status.tramLightsOn ? '💡 Licht: AN (K)' : 'Licht: AUS (K)';
    }
    if (this.drvWipersBtn) {
      this.drvWipersBtn.classList.toggle('is-active', status.tramWipersOn);
      this.drvWipersBtn.textContent = status.tramWipersOn ? '🧹 Wischer: AN (X)' : 'Wischer: AUS (X)';
    }
    if (this.rainModeBtn) {
      const isRain = status.weatherMode === 'rain';
      this.rainModeBtn.classList.toggle('is-active', isRain);
      this.rainModeBtn.setAttribute('aria-pressed', String(isRain));
      this.rainModeBtn.textContent = isRain ? '🌧️ Regen: AN' : '🌧️ Regen';
    }
    if (this.christmasModeBtn) {
      const isXmas = status.weatherMode === 'christmas';
      this.christmasModeBtn.classList.toggle('is-active', isXmas);
      this.christmasModeBtn.setAttribute('aria-pressed', String(isXmas));
      this.christmasModeBtn.textContent = isXmas ? '🎄 Weihnachten: AN' : '🎄 Weihnachten';
    }
    if (this.drvCabViewBtn) {
      this.drvCabViewBtn.classList.toggle('is-active', status.isFirstPersonCab);
      this.drvCabViewBtn.textContent = status.isFirstPersonCab ? 'Außenansicht (C)' : 'Führerstand (C)';
    }

    if (this.followTramBtn) {
      this.followTramBtn.classList.toggle('is-active', status.isFollowingTram);
      this.followTramBtn.setAttribute('aria-pressed', String(status.isFollowingTram));
      this.followTramBtn.textContent = status.isFollowingTram ? 'Folgen (F)' : 'Freie Kamera (F)';
    }

    for (const [speed, btn] of this.speedButtons.entries()) {
      const active = speed === status.simSpeed;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      if (speed === 0) {
        btn.textContent = status.simSpeed === 0 ? '▶' : '❚❚';
        btn.title =
          status.simSpeed === 0
            ? 'Simulation fortsetzen (Leertaste)'
            : 'Simulation pausieren (Leertaste)';
      }
    }
  }

  public updateCamera(snapshot: CameraSnapshot): void {
    if (this.orientationEl) {
      const yaw = Math.round(snapshot.yawDeg) % 360;
      const tilt = Math.round(snapshot.tiltDeg);
      this.orientationEl.textContent = tilt === 45 ? `${yaw}°` : `${yaw}° · ${tilt}°`;
    }
    if (this.coordsEl) {
      this.coordsEl.textContent = `Ziel: X ${snapshot.targetX.toFixed(1)} m • Z ${snapshot.targetZ.toFixed(1)} m`;
    }
    this.zoomButtons.forEach((btn, idx) => {
      const isActive = idx === snapshot.zoomIndex;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  public updateGoogle3dStatus(status: GoogleMaps3dOverlayStatus): void {
    if (this.google3dErrorResetTimer !== null) {
      window.clearTimeout(this.google3dErrorResetTimer);
      this.google3dErrorResetTimer = null;
    }
    if (this.google3dBtn) {
      const hasError = !status.active && Boolean(status.error);
      this.google3dBtn.classList.toggle('is-active', status.active);
      this.google3dBtn.classList.toggle('is-danger-active', hasError);
      this.google3dBtn.setAttribute('aria-pressed', String(status.active));
      this.google3dBtn.title = status.error
        ? `Google 3D Fehler: ${status.error}`
        : 'Google 3D Live-Ansicht im Netzmodus (Maps JavaScript API • EWR-kompatibel) ein-/ausschalten (P)';
      if (hasError) {
        this.google3dBtn.textContent = 'Google 3D: Fehler';
        this.google3dErrorResetTimer = window.setTimeout(() => {
          this.google3dErrorResetTimer = null;
          if (this.google3dBtn && !this.google3dBtn.classList.contains('is-active')) {
            this.google3dBtn.classList.remove('is-danger-active');
            this.google3dBtn.textContent = 'Google 3D (P)';
          }
        }, 4500);
      } else {
        this.google3dBtn.textContent = status.loading
          ? 'Google 3D lädt...'
          : status.active
            ? 'Google 3D: AN (P)'
            : 'Google 3D (P)';
      }
    }
    if (this.attributionEl && this.baseAttributionText) {
      this.attributionEl.textContent = status.active
        ? `${this.baseAttributionText} • ${status.attribution}`
        : this.baseAttributionText;
    }
    if (this.gmapsStatusEl && (status.active || status.error)) {
      this.gmapsStatusEl.textContent = status.error
        ? `Google 3D Fehler: ${status.error}`
        : status.message;
    }
  }

  public updateLusan3dState(enabled: boolean, loadState: 'idle' | 'loading' | 'loaded' | 'error'): void {
    if (!this.netLusan3dBtn) return;
    this.netLusan3dBtn.classList.toggle('is-active', enabled);
    this.netLusan3dBtn.disabled = loadState === 'loading';
    if (loadState === 'loading') {
      this.netLusan3dBtn.textContent = 'Lusan 3D lädt...';
    } else if (loadState === 'error') {
      this.netLusan3dBtn.textContent = 'Lusan 3D: Fehler';
    } else {
      this.netLusan3dBtn.textContent = enabled ? 'Lusan 3D-Ansicht: AN' : 'Lusan 3D-Ansicht: AUS';
    }
  }

  public updateLighting(mode: LightingMode): void {
    if (!this.lightingBtn) return;
    const isNight = mode === 'night';
    this.lightingBtn.textContent = isNight ? 'Nacht (N)' : 'Tag (N)';
    this.lightingBtn.classList.toggle('is-active', isNight);
    this.lightingBtn.setAttribute('aria-pressed', String(isNight));
  }

  public updateTelemetry(backend: RenderBackend, metrics: RenderTelemetrySnapshot): void {
    if (!this.telemetryEl) return;
    this.telemetryEl.textContent =
      `${backend.toUpperCase()} (GL ${metrics.webGLVersion}) • ` +
      `${metrics.fps} FPS (${metrics.frameTimeMs.toFixed(1)} ms) • ` +
      `Aufrufe: ${metrics.drawCalls} • Eckpunkte: ${metrics.activeVertices.toLocaleString('de-DE')} • ` +
      `${metrics.viewportWidthPx}×${metrics.viewportHeightPx}`;
  }

  public dispose(): void {
    if (this.google3dErrorResetTimer !== null) {
      window.clearTimeout(this.google3dErrorResetTimer);
      this.google3dErrorResetTimer = null;
    }
    for (const cleanup of this.cleanupFns) {
      cleanup();
    }
    this.cleanupFns.length = 0;
  }

  private bindClick(element: HTMLElement | null, handler: () => void): void {
    if (!element) return;
    element.addEventListener('click', handler);
    this.cleanupFns.push(() => element.removeEventListener('click', handler));
  }
}
