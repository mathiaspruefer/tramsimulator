import type { CameraSnapshot } from '../camera/isometricCameraController';
import type { RenderBackend } from '../core/engineConfig';
import type { CityLandmarkPin } from '../geoImport/cityDataSchema';
import type { LightingMode } from '../rendering/lightingState';
import type { RenderTelemetrySnapshot } from '../rendering/renderMetrics';

export interface M1HudCallbacks {
  readonly onRotateCCW: () => void;
  readonly onRotateCW: () => void;
  readonly onSelectZoom: (zoomIndex: number) => void;
  readonly onToggleLighting: () => void;
  readonly onResetCamera: () => void;
  readonly onFocusLandmark?: (landmark: CityLandmarkPin) => void;
}

export class M1Hud {
  private readonly orientationEl: HTMLElement | null;
  private readonly coordsEl: HTMLElement | null;
  private readonly lightingBtn: HTMLButtonElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly attributionEl: HTMLElement | null;
  private readonly landmarksContainer: HTMLElement | null;
  private readonly zoomButtons: readonly HTMLButtonElement[];
  private readonly onFocusLandmark?: (landmark: CityLandmarkPin) => void;
  private readonly cleanupFns: Array<() => void> = [];

  public constructor(callbacks: M1HudCallbacks) {
    this.orientationEl = document.getElementById('hud-orientation');
    this.coordsEl = document.getElementById('hud-coords');
    this.lightingBtn = document.getElementById('btn-lighting') as HTMLButtonElement | null;
    this.telemetryEl = document.getElementById('hud-telemetry');
    this.attributionEl = document.getElementById('hud-attribution');
    this.landmarksContainer = document.getElementById('hud-landmarks');
    this.onFocusLandmark = callbacks.onFocusLandmark;

    const rotateCcwBtn = document.getElementById('btn-rotate-ccw');
    const rotateCwBtn = document.getElementById('btn-rotate-cw');
    const resetBtn = document.getElementById('btn-reset');

    this.bindClick(rotateCcwBtn, callbacks.onRotateCCW);
    this.bindClick(rotateCwBtn, callbacks.onRotateCW);
    this.bindClick(this.lightingBtn, callbacks.onToggleLighting);
    this.bindClick(resetBtn, callbacks.onResetCamera);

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
