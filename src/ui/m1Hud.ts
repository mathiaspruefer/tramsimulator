import type { CameraSnapshot } from '../camera/isometricCameraController';
import type { RenderBackend } from '../core/engineConfig';
import type { ActiveGameMode } from '../gameModes/gameModeController';
import type { CityLandmarkPin } from '../geoImport/cityDataSchema';
import type { LightingMode } from '../rendering/lightingState';
import type { RenderTelemetrySnapshot } from '../rendering/renderMetrics';
import { type SimulationSpeedMultiplier, formatTimeOfDay } from '../simulation/simulationClock';
import type { TripStatusSnapshot } from '../transit/prototypeTripController';
import type { TramDoorState, TramSignalState } from '../vehicles/tramKinematics';

export interface TramHudStatus {
  readonly activeMode: ActiveGameMode;
  readonly lineNumber: string;
  readonly speedKmh: number;
  readonly speedLimitKmh: number;
  readonly throttleActive: boolean;
  readonly brakeActive: boolean;
  readonly emergencyBrakeActive: boolean;
  readonly direction: 'forward' | 'backward';
  readonly doorState: TramDoorState;
  readonly activeDoorSide: 'right' | 'left' | 'both' | null;
  readonly signalState: TramSignalState;
  readonly passengerCount: number;
  readonly passengerCapacity: number;
  readonly simTimeFormatted: string;
  readonly simSpeed: SimulationSpeedMultiplier;
  readonly isFollowingTram: boolean;
  readonly trip: TripStatusSnapshot;
}

export interface M1HudCallbacks {
  readonly onRotateCCW: () => void;
  readonly onRotateCW: () => void;
  readonly onSelectZoom: (zoomIndex: number) => void;
  readonly onToggleLighting: () => void;
  readonly onResetCamera: () => void;
  readonly onFocusLandmark: (landmark: CityLandmarkPin) => void;
  readonly onFocusStop: (x: number, z: number) => void;
  readonly onToggleFollowTram: () => void;
  readonly onSetSimSpeed: (speed: SimulationSpeedMultiplier) => void;
  readonly onSetGameMode: (mode: ActiveGameMode) => void;
  readonly onDriverThrottleToggle: () => void;
  readonly onDriverBrakeToggle: () => void;
  readonly onDriverEmergencyBrake: () => void;
  readonly onDriverToggleDoors: () => void;
  readonly onDriverToggleDirection: () => void;
  readonly onDriverBell: () => void;
}

function formatSignalLabel(signal: TramSignalState): string {
  switch (signal) {
    case 'clear':
      return 'CLEAR';
    case 'stop_approaching':
      return 'APPROACHING STOP';
    case 'door_interlock':
      return 'DOOR INTERLOCK';
    case 'emergency_brake':
      return 'EMERGENCY BRAKE';
    case 'terminus_stop':
      return 'TERMINUS';
  }
}

function formatDelayLabel(delaySeconds: number): string {
  if (Math.abs(delaySeconds) < 10) {
    return 'On time';
  }
  const sign = delaySeconds > 0 ? '+' : '-';
  return `${sign}${Math.abs(delaySeconds)}s`;
}

export class M1Hud {
  private readonly orientationEl: HTMLElement | null;
  private readonly coordsEl: HTMLElement | null;
  private readonly lightingBtn: HTMLButtonElement | null;
  private readonly followTramBtn: HTMLButtonElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly attributionEl: HTMLElement | null;
  private readonly simClockEl: HTMLElement | null;
  private readonly landmarksContainer: HTMLElement | null;

  private readonly tabNetworkBtn: HTMLButtonElement | null;
  private readonly tabDriverBtn: HTMLButtonElement | null;
  private readonly networkViewEl: HTMLElement | null;
  private readonly driverViewEl: HTMLElement | null;

  // Network Management panel elements
  private readonly netFleetSummaryEl: HTMLElement | null;
  private readonly netStopListEl: HTMLElement | null;

  // Driver Mode panel elements
  private readonly drvSpeedEl: HTMLElement | null;
  private readonly drvLimitEl: HTMLElement | null;
  private readonly drvNextStopEl: HTMLElement | null;
  private readonly drvSignalEl: HTMLElement | null;
  private readonly drvDoorsEl: HTMLElement | null;
  private readonly drvPassengersEl: HTMLElement | null;
  private readonly drvDelayEl: HTMLElement | null;
  private readonly drvDirEl: HTMLElement | null;

  private readonly drvThrottleBtn: HTMLButtonElement | null;
  private readonly drvBrakeBtn: HTMLButtonElement | null;
  private readonly drvEBrakeBtn: HTMLButtonElement | null;
  private readonly drvDoorsBtn: HTMLButtonElement | null;
  private readonly drvDirBtn: HTMLButtonElement | null;
  private readonly drvBellBtn: HTMLButtonElement | null;

  private readonly zoomButtons: readonly HTMLButtonElement[];
  private readonly speedButtons: ReadonlyMap<SimulationSpeedMultiplier, HTMLButtonElement>;
  private readonly callbacks: M1HudCallbacks;
  private readonly cleanupFns: Array<() => void> = [];
  private lastStopsSignature = '';

  public constructor(callbacks: M1HudCallbacks) {
    this.callbacks = callbacks;
    this.orientationEl = document.getElementById('hud-orientation');
    this.coordsEl = document.getElementById('hud-coords');
    this.lightingBtn = document.getElementById('btn-lighting') as HTMLButtonElement | null;
    this.followTramBtn = document.getElementById('btn-follow-tram') as HTMLButtonElement | null;
    this.telemetryEl = document.getElementById('hud-telemetry');
    this.attributionEl = document.getElementById('hud-attribution');
    this.simClockEl = document.getElementById('hud-sim-clock');
    this.landmarksContainer = document.getElementById('hud-landmarks');

    this.tabNetworkBtn = document.getElementById('btn-mode-network') as HTMLButtonElement | null;
    this.tabDriverBtn = document.getElementById('btn-mode-driver') as HTMLButtonElement | null;
    this.networkViewEl = document.getElementById('panel-network-view');
    this.driverViewEl = document.getElementById('panel-driver-view');

    this.netFleetSummaryEl = document.getElementById('net-fleet-summary');
    this.netStopListEl = document.getElementById('net-stop-list');

    this.drvSpeedEl = document.getElementById('drv-speed');
    this.drvLimitEl = document.getElementById('drv-limit');
    this.drvNextStopEl = document.getElementById('drv-next-stop');
    this.drvSignalEl = document.getElementById('drv-signal');
    this.drvDoorsEl = document.getElementById('drv-doors');
    this.drvPassengersEl = document.getElementById('drv-passengers');
    this.drvDelayEl = document.getElementById('drv-delay');
    this.drvDirEl = document.getElementById('drv-dir');

    this.drvThrottleBtn = document.getElementById('btn-drv-throttle') as HTMLButtonElement | null;
    this.drvBrakeBtn = document.getElementById('btn-drv-brake') as HTMLButtonElement | null;
    this.drvEBrakeBtn = document.getElementById('btn-drv-ebrake') as HTMLButtonElement | null;
    this.drvDoorsBtn = document.getElementById('btn-drv-doors') as HTMLButtonElement | null;
    this.drvDirBtn = document.getElementById('btn-drv-dir') as HTMLButtonElement | null;
    this.drvBellBtn = document.getElementById('btn-drv-bell') as HTMLButtonElement | null;

    this.bindClick(document.getElementById('btn-rotate-ccw'), callbacks.onRotateCCW);
    this.bindClick(document.getElementById('btn-rotate-cw'), callbacks.onRotateCW);
    this.bindClick(this.lightingBtn, callbacks.onToggleLighting);
    this.bindClick(document.getElementById('btn-reset'), callbacks.onResetCamera);
    this.bindClick(this.followTramBtn, callbacks.onToggleFollowTram);

    this.bindClick(this.tabNetworkBtn, () => callbacks.onSetGameMode('network'));
    this.bindClick(this.tabDriverBtn, () => callbacks.onSetGameMode('driver'));
    this.bindClick(document.getElementById('btn-net-take-control'), () => callbacks.onSetGameMode('driver'));

    this.bindClick(this.drvThrottleBtn, callbacks.onDriverThrottleToggle);
    this.bindClick(this.drvBrakeBtn, callbacks.onDriverBrakeToggle);
    this.bindClick(this.drvEBrakeBtn, callbacks.onDriverEmergencyBrake);
    this.bindClick(this.drvDoorsBtn, callbacks.onDriverToggleDoors);
    this.bindClick(this.drvDirBtn, callbacks.onDriverToggleDirection);
    this.bindClick(this.drvBellBtn, () => {
      callbacks.onDriverBell();
      this.flashBellButton();
    });

    const zoomIds = ['btn-zoom-0', 'btn-zoom-1', 'btn-zoom-2'];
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

  public flashBellButton(): void {
    if (!this.drvBellBtn) return;
    this.drvBellBtn.classList.add('is-active');
    window.setTimeout(() => {
      this.drvBellBtn?.classList.remove('is-active');
    }, 260);
  }

  public setDistrictInfo(
    attribution: string,
    buildingCount: number,
    roadCount: number,
    landmarks: readonly CityLandmarkPin[],
  ): void {
    if (this.attributionEl) {
      this.attributionEl.textContent = `${attribution} • ${buildingCount} buildings • ${roadCount} streets`;
    }

    if (this.landmarksContainer) {
      this.landmarksContainer.innerHTML = '';
      for (const landmark of landmarks) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hud-btn hud-landmark-btn';
        btn.textContent = landmark.name.replace(' (Central Interchange)', '');
        btn.title = `${landmark.name} (${landmark.osmRef}) — X ${landmark.x} m, Z ${landmark.z} m`;
        const handler = (): void => {
          this.callbacks.onFocusLandmark(landmark);
        };
        btn.addEventListener('click', handler);
        this.cleanupFns.push(() => btn.removeEventListener('click', handler));
        this.landmarksContainer.appendChild(btn);
      }
    }
  }

  public updateTramStatus(status: TramHudStatus): void {
    const isDriver = status.activeMode === 'driver';

    if (this.simClockEl) {
      this.simClockEl.textContent =
        `Sim ${status.simTimeFormatted} (${status.simSpeed}×) • Line ${status.lineNumber} [Prototype Schedule] • ${status.speedKmh.toFixed(1)} km/h`;
    }

    // Mode tabs & visible panel
    this.tabNetworkBtn?.classList.toggle('is-active', !isDriver);
    this.tabNetworkBtn?.setAttribute('aria-pressed', String(!isDriver));
    this.tabDriverBtn?.classList.toggle('is-active', isDriver);
    this.tabDriverBtn?.setAttribute('aria-pressed', String(isDriver));

    if (this.networkViewEl) {
      this.networkViewEl.hidden = isDriver;
    }
    if (this.driverViewEl) {
      this.driverViewEl.hidden = !isDriver;
    }

    // Network overview summary & clickable stop timeline
    if (this.netFleetSummaryEl) {
      const modeBadge = isDriver ? 'MANUAL' : 'AUTO';
      const doorText = status.doorState === 'closed' ? 'Doors Closed' : `Doors ${status.doorState.toUpperCase()}`;
      this.netFleetSummaryEl.textContent =
        `Tram 01 (${modeBadge}) • ${status.speedKmh.toFixed(1)} km/h • ` +
        `Next: ${status.trip.nextStopName} (${Math.round(status.trip.distanceToNextStopMeters)} m) • ` +
        `${doorText} • Pax ${status.passengerCount}/${status.passengerCapacity} • ` +
        `${formatDelayLabel(status.trip.delaySeconds)}`;
    }

    const stopSignature = `${status.trip.nextStopIndex}:${status.trip.stops.map((s) => (s.served ? '1' : '0')).join('')}`;
    if (this.netStopListEl && stopSignature !== this.lastStopsSignature) {
      this.lastStopsSignature = stopSignature;
      this.netStopListEl.innerHTML = '';
      status.trip.stops.forEach((stop, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'stop-row-btn';
        if (idx === status.trip.nextStopIndex) btn.classList.add('is-next');
        if (stop.served) btn.classList.add('is-served');

        const marker = stop.served ? '✓' : idx === status.trip.nextStopIndex ? '▶' : '•';
        const sched = formatTimeOfDay(stop.plannedArrivalSeconds).slice(0, 5);
        btn.textContent = `${marker} ${stop.name}  [${sched} proto]`;
        btn.title = `Focus camera on ${stop.name}`;
        btn.addEventListener('click', () => this.callbacks.onFocusStop(stop.x, stop.z));
        this.netStopListEl!.appendChild(btn);
      });
    }

    // Driver Mode gauges & buttons
    if (this.drvSpeedEl) {
      this.drvSpeedEl.textContent = `${status.speedKmh.toFixed(1)} km/h`;
    }
    if (this.drvLimitEl) {
      this.drvLimitEl.textContent = `Limit ${Math.round(status.speedLimitKmh)} km/h`;
    }
    if (this.drvNextStopEl) {
      const atText = status.trip.isAtPlatform ? `AT PLATFORM: ${status.trip.atStopName}` : `${status.trip.nextStopName} (${Math.round(status.trip.distanceToNextStopMeters)} m)`;
      this.drvNextStopEl.textContent = atText;
    }
    if (this.drvSignalEl) {
      this.drvSignalEl.textContent = formatSignalLabel(status.signalState);
      this.drvSignalEl.dataset.state = status.signalState;
    }
    if (this.drvDoorsEl) {
      const side = status.activeDoorSide ? ` (${status.activeDoorSide.toUpperCase()})` : '';
      this.drvDoorsEl.textContent = `${status.doorState.toUpperCase()}${side}`;
    }
    if (this.drvPassengersEl) {
      this.drvPassengersEl.textContent = `${status.passengerCount} / ${status.passengerCapacity}`;
    }
    if (this.drvDelayEl) {
      this.drvDelayEl.textContent = formatDelayLabel(status.trip.delaySeconds);
    }
    if (this.drvDirEl) {
      this.drvDirEl.textContent = status.direction === 'forward' ? 'FWD' : 'REV';
    }

    this.drvThrottleBtn?.classList.toggle('is-active', status.throttleActive);
    this.drvBrakeBtn?.classList.toggle('is-active', status.brakeActive);
    this.drvEBrakeBtn?.classList.toggle('is-danger-active', status.emergencyBrakeActive);
    this.drvDoorsBtn?.classList.toggle('is-active', status.doorState !== 'closed');
    if (this.drvDoorsBtn) {
      this.drvDoorsBtn.textContent = status.doorState === 'closed' ? 'Open Doors (O)' : 'Close Doors (O)';
    }
    if (this.drvDirBtn) {
      this.drvDirBtn.textContent = `Dir: ${status.direction === 'forward' ? 'FWD' : 'REV'} (V)`;
    }

    // Follow & sim speed buttons
    if (this.followTramBtn) {
      this.followTramBtn.classList.toggle('is-active', status.isFollowingTram);
      this.followTramBtn.setAttribute('aria-pressed', String(status.isFollowingTram));
      this.followTramBtn.textContent = status.isFollowingTram ? 'Following Tram (F)' : 'Follow Tram (F)';
    }

    for (const [speed, btn] of this.speedButtons.entries()) {
      const active = speed === status.simSpeed;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  public updateCamera(snapshot: CameraSnapshot): void {
    if (this.orientationEl) {
      this.orientationEl.textContent = `${snapshot.orientationDeg}°`;
    }

    if (this.coordsEl) {
      const xStr = snapshot.targetX.toFixed(1);
      const zStr = snapshot.targetZ.toFixed(1);
      this.coordsEl.textContent = `Target: X ${xStr} m • Z ${zStr} m`;
    }

    this.zoomButtons.forEach((btn, idx) => {
      const isActive = idx === snapshot.zoomIndex;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  public updateLighting(mode: LightingMode): void {
    if (!this.lightingBtn) {
      return;
    }
    const isNight = mode === 'night';
    this.lightingBtn.textContent = isNight ? 'Night Mode (N)' : 'Day Mode (N)';
    this.lightingBtn.classList.toggle('is-active', isNight);
    this.lightingBtn.setAttribute('aria-pressed', String(isNight));
  }

  public updateTelemetry(backend: RenderBackend, metrics: RenderTelemetrySnapshot): void {
    if (!this.telemetryEl) {
      return;
    }
    this.telemetryEl.textContent =
      `${backend.toUpperCase()} (GL ${metrics.webGLVersion}) • ` +
      `${metrics.fps} FPS (${metrics.frameTimeMs.toFixed(1)} ms) • ` +
      `Draws: ${metrics.drawCalls} • Verts: ${metrics.activeVertices.toLocaleString()} • ` +
      `${metrics.viewportWidthPx}×${metrics.viewportHeightPx}`;
  }

  public dispose(): void {
    for (const cleanup of this.cleanupFns) {
      cleanup();
    }
    this.cleanupFns.length = 0;
  }

  private bindClick(element: HTMLElement | null, handler: () => void): void {
    if (!element) {
      return;
    }
    element.addEventListener('click', handler);
    this.cleanupFns.push(() => element.removeEventListener('click', handler));
  }
}
