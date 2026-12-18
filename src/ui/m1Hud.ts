import type { CameraSnapshot } from '../camera/isometricCameraController';
import type { RenderBackend } from '../core/engineConfig';
import type { CityLandmarkPin } from '../geoImport/cityDataSchema';
import type { LightingMode } from '../rendering/lightingState';
import type { RenderTelemetrySnapshot } from '../rendering/renderMetrics';
import type { SimulationSpeedMultiplier } from '../simulation/simulationClock';

export interface TramHudStatus {
  readonly lineNumber: string;
  readonly speedKmh: number;
  readonly segmentId: string;
  readonly segmentIndex: number;
  readonly totalSegments: number;
  readonly simTimeFormatted: string;
  readonly simSpeed: SimulationSpeedMultiplier;
  readonly isFollowingTram: boolean;
}

export interface M1HudCallbacks {
  readonly onRotateCCW: () => void;
  readonly onRotateCW: () => void;
  readonly onSelectZoom: (zoomIndex: number) => void;
  readonly onToggleLighting: () => void;
  readonly onResetCamera: () => void;
  readonly onFocusLandmark?: (landmark: CityLandmarkPin) => void;
  readonly onToggleFollowTram?: () => void;
  readonly onSetSimSpeed?: (speed: SimulationSpeedMultiplier) => void;
}

export class M1Hud {
  private readonly orientationEl: HTMLElement | null;
  private readonly coordsEl: HTMLElement | null;
  private readonly lightingBtn: HTMLButtonElement | null;
  private readonly followTramBtn: HTMLButtonElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly attributionEl: HTMLElement | null;
  private readonly tramStatusEl: HTMLElement | null;
  private readonly landmarksContainer: HTMLElement | null;
  private readonly zoomButtons: readonly HTMLButtonElement[];
  private readonly speedButtons: ReadonlyMap<SimulationSpeedMultiplier, HTMLButtonElement>;
  private readonly onFocusLandmark?: (landmark: CityLandmarkPin) => void;
  private readonly cleanupFns: Array<() => void> = [];

  public constructor(callbacks: M1HudCallbacks) {
    this.orientationEl = document.getElementById('hud-orientation');
    this.coordsEl = document.getElementById('hud-coords');
    this.lightingBtn = document.getElementById('btn-lighting') as HTMLButtonElement | null;
    this.followTramBtn = document.getElementById('btn-follow-tram') as HTMLButtonElement | null;
    this.telemetryEl = document.getElementById('hud-telemetry');
    this.attributionEl = document.getElementById('hud-attribution');
    this.tramStatusEl = document.getElementById('hud-tram-status');
    this.landmarksContainer = document.getElementById('hud-landmarks');
    this.onFocusLandmark = callbacks.onFocusLandmark;

    const rotateCcwBtn = document.getElementById('btn-rotate-ccw');
    const rotateCwBtn = document.getElementById('btn-rotate-cw');
    const resetBtn = document.getElementById('btn-reset');

    this.bindClick(rotateCcwBtn, callbacks.onRotateCCW);
    this.bindClick(rotateCwBtn, callbacks.onRotateCW);
    this.bindClick(this.lightingBtn, callbacks.onToggleLighting);
    this.bindClick(resetBtn, callbacks.onResetCamera);
    if (callbacks.onToggleFollowTram) {
      this.bindClick(this.followTramBtn, callbacks.onToggleFollowTram);
    }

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
    ];
    const speedMap = new Map<SimulationSpeedMultiplier, HTMLButtonElement>();
    for (const [speed, id] of speedEntries) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) {
        speedMap.set(speed, btn);
        if (callbacks.onSetSimSpeed) {
          this.bindClick(btn, () => callbacks.onSetSimSpeed?.(speed));
        }
      }
    }
    this.speedButtons = speedMap;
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
          this.onFocusLandmark?.(landmark);
        };
        btn.addEventListener('click', handler);
        this.cleanupFns.push(() => btn.removeEventListener('click', handler));
        this.landmarksContainer.appendChild(btn);
      }
    }
  }

  public updateTramStatus(status: TramHudStatus): void {
    if (this.tramStatusEl) {
      this.tramStatusEl.textContent =
        `Line ${status.lineNumber} Prototype Tram • ${status.speedKmh.toFixed(1)} km/h • ` +
        `Seg ${status.segmentIndex + 1}/${status.totalSegments} (${status.segmentId}) • ` +
        `Sim ${status.simTimeFormatted}`;
    }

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

  public setError(message: string): void {
    if (this.telemetryEl) {
      this.telemetryEl.textContent = `Error: ${message}`;
    }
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
