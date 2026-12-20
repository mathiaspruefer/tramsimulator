import type { TrackGraph } from '../track/trackGraph';
import type { FleetTramUnit } from '../transit/fleetManager';
import {
  type GeraTramModelId,
  TRAM_MODULE_GLB_URLS,
  getTramModelDefinition,
} from '../vehicles/tramCatalog';
import { localToWgs84 } from '../world/coordinateConverter';
import type { LineHighlightFilter } from './trackRenderer';

export interface GoogleMaps3dOverlayStatus {
  readonly active: boolean;
  readonly loading: boolean;
  readonly message: string;
  readonly error: string | null;
  readonly attribution: string;
}

export interface GoogleMapsKeyValidationResult {
  readonly valid: boolean;
  readonly message: string;
  readonly detail?: string;
}

interface LatLngAltitudeLiteral {
  lat: number;
  lng: number;
  altitude?: number;
}

interface Orientation3DLiteral {
  heading: number;
  tilt: number;
  roll: number;
}

interface GmpMap3DElement extends HTMLElement {
  center: LatLngAltitudeLiteral;
  range: number;
  tilt: number;
  heading: number;
  mode: string;
  defaultUIHidden?: boolean;
  flyCameraTo?: (options: {
    endCamera: {
      center: LatLngAltitudeLiteral;
      range?: number;
      tilt?: number;
      heading?: number;
    };
    durationMillis?: number;
  }) => void;
}

interface GmpPolyline3DElement extends HTMLElement {
  coordinates: LatLngAltitudeLiteral[];
  strokeColor: string;
  strokeWidth: number;
  altitudeMode: string;
  drawsOccludedSegments?: boolean;
}

interface GmpModel3DElement extends HTMLElement {
  src: string;
  position: LatLngAltitudeLiteral;
  orientation: Orientation3DLiteral;
  altitudeMode: string;
  scale: number;
}

interface GmpMarker3DElement extends HTMLElement {
  position: LatLngAltitudeLiteral;
  altitudeMode: string;
  label?: string;
  extruded?: boolean;
}

interface GoogleMaps3dLibrary {
  Map3DElement: new (options?: Record<string, unknown>) => GmpMap3DElement;
  Polyline3DElement: new (options?: Record<string, unknown>) => GmpPolyline3DElement;
  Model3DElement: new (options?: Record<string, unknown>) => GmpModel3DElement;
  Marker3DElement: new (options?: Record<string, unknown>) => GmpMarker3DElement;
  AltitudeMode?: Record<string, string>;
  MapMode?: Record<string, string>;
}

interface GoogleMapsGlobal {
  maps?: {
    importLibrary?: (name: string) => Promise<unknown>;
  };
}

interface MountedPolyline {
  readonly lineNumbers: readonly string[];
  readonly baseColor: string;
  readonly el: GmpPolyline3DElement;
}

interface MountedTramVisual3d {
  modelId: GeraTramModelId;
  carModels: GmpModel3DElement[];
  carModuleIndices: number[];
  carFlips: boolean[];
  marker: GmpMarker3DElement;
  visible: boolean;
}

const ZOOM_INDEX_TO_CAMERA: readonly { readonly range: number; readonly tilt: number }[] = [
  { range: 2600, tilt: 48 }, // Zoom 1: Gesamtnetz
  { range: 1150, tilt: 54 }, // Zoom 2: Stadtgebiet
  { range: 460, tilt: 60 }, // Zoom 3: Stadtübersicht
  { range: 210, tilt: 64 }, // Zoom 4: Stadtteil
  { range: 95, tilt: 67 }, // Zoom 5: Straßendetail
];

const LINE_COLORS: Record<string, string> = {
  '1': '#E30613',
  '2': '#F39200',
  '3': '#0072CE',
};

let loadedScriptKey = '';
let maps3dLibPromise: Promise<GoogleMaps3dLibrary> | null = null;
let authFailureListeners: Array<() => void> = [];

function installAuthFailureHook(): void {
  const win = window as unknown as { gm_authFailure?: () => void };
  const prev = win.gm_authFailure;
  win.gm_authFailure = () => {
    prev?.();
    for (const fn of authFailureListeners) fn();
  };
}

function loadGoogleMaps3dLibrary(apiKey: string): Promise<GoogleMaps3dLibrary> {
  const cleanKey = apiKey.trim();
  if (maps3dLibPromise && loadedScriptKey === cleanKey) {
    return maps3dLibPromise;
  }

  // If user changed the API key, reload script tag cleanly
  const existingScript = document.getElementById('gera-gmaps-js-api-script');
  if (existingScript && loadedScriptKey !== cleanKey) {
    existingScript.remove();
    maps3dLibPromise = null;
  }

  loadedScriptKey = cleanKey;
  maps3dLibPromise = new Promise<GoogleMaps3dLibrary>((resolve, reject) => {
    const win = window as unknown as { google?: GoogleMapsGlobal };
    const finishImport = async (): Promise<void> => {
      try {
        const importLib = win.google?.maps?.importLibrary;
        if (!importLib) {
          throw new Error(
            'Google Maps JavaScript API konnte nicht initialisiert werden (Maps JavaScript API im Projekt aktivieren).',
          );
        }
        const lib = (await importLib('maps3d')) as GoogleMaps3dLibrary;
        if (!lib?.Map3DElement) {
          throw new Error('Bibliothek „maps3d“ nicht verfügbar — Maps JavaScript API prüfen.');
        }
        resolve(lib);
      } catch (err) {
        maps3dLibPromise = null;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    if (win.google?.maps?.importLibrary && loadedScriptKey === cleanKey) {
      void finishImport();
      return;
    }

    const script = document.createElement('script');
    script.id = 'gera-gmaps-js-api-script';
    script.async = true;
    script.defer = true;
    script.src =
      `https://maps.googleapis.com/maps/api/js` +
      `?key=${encodeURIComponent(cleanKey)}` +
      `&v=beta&libraries=maps3d&loading=async&language=de&region=DE`;
    script.onload = () => {
      void finishImport();
    };
    script.onerror = () => {
      maps3dLibPromise = null;
      reject(
        new Error(
          'Google Maps JavaScript API konnte nicht geladen werden (Netzwerk oder API-Schlüssel prüfen).',
        ),
      );
    };
    document.head.appendChild(script);
  });

  return maps3dLibPromise;
}

/**
 * Translates Google Maps JavaScript API console error codes into clear German feedback.
 */
export function classifyGoogleMapsJsError(rawMessages: readonly string[]): string {
  const joined = rawMessages.join(' | ');
  if (/ApiNotActivatedMapError/i.test(joined)) {
    return '„Maps JavaScript API“ ist in der Google Cloud Console für diesen Schlüssel noch nicht aktiviert.';
  }
  if (/InvalidKeyMapError/i.test(joined)) {
    return 'API-Schlüssel ungültig — bitte Schreibweise prüfen.';
  }
  if (/BillingNotEnabledMapError/i.test(joined)) {
    return 'Für dieses Google-Cloud-Projekt ist kein aktives Abrechnungskonto verknüpft.';
  }
  if (/RefererNotAllowedMapError/i.test(joined)) {
    return 'HTTP-Referrer-Beschränkung blockiert diese lokale Adresse (http://127.0.0.1:5173/* freigeben).';
  }
  if (/OverQuotaMapError|OverQueryLimit/i.test(joined)) {
    return 'API-Kontingent überschritten (OverQuotaMapError).';
  }
  if (/ExpiredKeyMapError/i.test(joined)) {
    return 'Dieser API-Schlüssel ist abgelaufen.';
  }
  return 'Authentifizierung fehlgeschlagen — bitte „Maps JavaScript API“, Abrechnung & Schlüssel-Beschränkungen prüfen.';
}

/**
 * Validates a Google Maps API key for Maps JavaScript API 3D (`maps3d`) inside an isolated
 * temporary hidden iframe so repeated checks with different keys never pollute `window.google`.
 */
export async function validateGoogleMaps3dApiKey(
  apiKey: string,
): Promise<GoogleMapsKeyValidationResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      valid: false,
      message: 'Kein API-Schlüssel eingetragen.',
    };
  }
  if (!/^AIza[0-9A-Za-z_-]{25,}$/.test(cleanKey)) {
    return {
      valid: false,
      message: 'Ungültiges Schlüsselformat (Google-API-Schlüssel beginnen mit „AIza...“).',
    };
  }

  return await new Promise<GoogleMapsKeyValidationResult>((resolve) => {
    const requestId = `gmaps_val_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.setAttribute('aria-hidden', 'true');

    let settled = false;
    let timeoutId = 0;

    const cleanup = (): void => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('message', onMessage);
      iframe.remove();
    };

    const finish = (result: GoogleMapsKeyValidationResult): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== iframe.contentWindow) return;
      const data = event.data as
        | { id?: string; ok?: boolean; errors?: string[]; detail?: string }
        | undefined;
      if (!data || data.id !== requestId) return;

      if (data.ok) {
        finish({
          valid: true,
          message: 'API-Schlüssel gültig — Maps JavaScript API 3D (maps3d) ist bereit!',
        });
      } else {
        const errors = Array.isArray(data.errors) ? data.errors : [];
        const detail = data.detail || classifyGoogleMapsJsError(errors);
        finish({
          valid: false,
          message: `Prüfung fehlgeschlagen: ${detail}`,
          detail,
        });
      }
    };

    window.addEventListener('message', onMessage);
    timeoutId = window.setTimeout(() => {
      finish({
        valid: false,
        message: 'Zeitüberschreitung beim Prüfen des API-Schlüssels (Netzwerk oder Blocker prüfen).',
      });
    }, 10000);

    const scriptSrc =
      `https://maps.googleapis.com/maps/api/js` +
      `?key=${encodeURIComponent(cleanKey)}` +
      `&v=beta&libraries=maps3d&loading=async&language=de&region=DE`;

    iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><script>
      (function () {
        var id = ${JSON.stringify(requestId)};
        var errors = [];
        var authFailed = false;
        var origErr = console.error;
        console.error = function () {
          try {
            var parts = [];
            for (var i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
            errors.push(parts.join(' '));
          } catch (e) {}
          if (origErr) origErr.apply(console, arguments);
        };
        window.gm_authFailure = function () {
          authFailed = true;
          parent.postMessage({ id: id, ok: false, errors: errors }, '*');
        };
        var s = document.createElement('script');
        s.async = true;
        s.src = ${JSON.stringify(scriptSrc)};
        s.onerror = function () {
          parent.postMessage({
            id: id,
            ok: false,
            errors: errors,
            detail: 'Google Maps Script konnte nicht geladen werden (Netzwerk prüfen).'
          }, '*');
        };
        s.onload = function () {
          if (!window.google || !window.google.maps || !window.google.maps.importLibrary) {
            parent.postMessage({ id: id, ok: false, errors: errors }, '*');
            return;
          }
          window.google.maps.importLibrary('maps3d').then(function (lib) {
            if (!lib || !lib.Map3DElement) {
              parent.postMessage({
                id: id,
                ok: false,
                errors: errors,
                detail: 'Bibliothek „maps3d“ nicht verfügbar.'
              }, '*');
              return;
            }
            setTimeout(function () {
              if (authFailed) return;
              var hasAuthErr = errors.some(function (m) {
                return /ApiNotActivatedMapError|InvalidKeyMapError|BillingNotEnabledMapError|RefererNotAllowedMapError|OverQuotaMapError|ExpiredKeyMapError/i.test(m);
              });
              if (hasAuthErr) {
                parent.postMessage({ id: id, ok: false, errors: errors }, '*');
              } else {
                parent.postMessage({ id: id, ok: true }, '*');
              }
            }, 900);
          }).catch(function (err) {
            errors.push(String(err));
            parent.postMessage({ id: id, ok: false, errors: errors }, '*');
          });
        };
        document.head.appendChild(s);
      })();
    <\/script></head><body></body></html>`;

    document.body.appendChild(iframe);
  });
}

/**
 * Computes true geographic compass heading (degrees clockwise from True North)
 * directly from local EPSG:25832 position & local heading, accurately accounting
 * for UTM Zone 32N meridian convergence (~2.39° at Gera).
 */
export function localHeadingToGeographicDeg(
  x: number,
  z: number,
  headingRad: number,
): number {
  const step = 1.5;
  const p0 = localToWgs84({ x, y: 0, z });
  const p1 = localToWgs84({
    x: x + Math.sin(headingRad) * step,
    y: 0,
    z: z + Math.cos(headingRad) * step,
  });
  const dLat = p1.latDeg - p0.latDeg;
  const dLon = (p1.lonDeg - p0.lonDeg) * Math.cos((p0.latDeg * Math.PI) / 180);
  const deg = (Math.atan2(dLon, dLat) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

/**
 * EEA-compatible Google Maps JavaScript API Photorealistic 3D View (`<gmp-map-3d>` / `Map3DElement`)
 * for Netzmodus: renders Google's photorealistic 3D Gera globe with our live simulated GVB tram
 * lines (`Polyline3DElement`) and moving Blender `.glb` trams (`Model3DElement` + `Marker3DElement`).
 *
 * Strictly zero API requests while OFF; loads Maps JS API lazily only when toggled ON.
 */
export class GoogleMaps3dOverlay {
  private readonly hostEl: HTMLElement;
  private readonly trackGraph: TrackGraph;
  private readonly onStatusChange: (status: GoogleMaps3dOverlayStatus) => void;

  private lib: GoogleMaps3dLibrary | null = null;
  private mapEl: GmpMap3DElement | null = null;
  private readonly polylines: MountedPolyline[] = [];
  private readonly tramVisuals = new Map<string, MountedTramVisual3d>();

  private active = false;
  private loading = false;
  private activeApiKey = '';
  private statusMessage = 'Google 3D-Ansicht: AUS';
  private lastError: string | null = null;
  private highlightedLine: LineHighlightFilter = 'all';
  private lastSyncTimeMs = 0;
  private lastFollowTimeMs = 0;
  private isDisposed = false;
  private readonly authFailureHandler: () => void;

  public constructor(
    hostEl: HTMLElement,
    trackGraph: TrackGraph,
    onStatusChange: (status: GoogleMaps3dOverlayStatus) => void,
  ) {
    this.hostEl = hostEl;
    this.trackGraph = trackGraph;
    this.onStatusChange = onStatusChange;

    this.authFailureHandler = () => {
      if (!this.active && !this.loading) return;
      this.active = false;
      this.loading = false;
      this.hostEl.hidden = true;
      this.lastError =
        'Google Maps Authentifizierung fehlgeschlagen — bitte „Maps JavaScript API“ & Abrechnung für diesen Schlüssel prüfen.';
      this.statusMessage = `Google 3D Fehler: ${this.lastError}`;
      this.emitStatus();
    };
    authFailureListeners.push(this.authFailureHandler);
    installAuthFailureHook();
  }

  public isActive(): boolean {
    return this.active;
  }

  public getStatus(): GoogleMaps3dOverlayStatus {
    return {
      active: this.active,
      loading: this.loading,
      message: this.statusMessage,
      error: this.lastError,
      attribution: '© Google 3D Maps',
    };
  }

  public async setActive(
    enabled: boolean,
    apiKey: string,
    focusX: number,
    focusZ: number,
    zoomIndex: number,
    orientationDeg: number,
  ): Promise<void> {
    if (!enabled) {
      this.active = false;
      this.loading = false;
      this.lastError = null;
      this.hostEl.hidden = true;
      this.statusMessage = 'Google 3D-Ansicht: AUS';
      this.emitStatus();
      return;
    }

    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      this.active = false;
      this.loading = false;
      this.hostEl.hidden = true;
      this.lastError = 'Kein Google-Maps-API-Schlüssel hinterlegt.';
      this.statusMessage = 'Bitte zuerst den Google-Maps-API-Schlüssel in den Einstellungen eintragen.';
      this.emitStatus();
      return;
    }

    this.active = true;
    this.loading = true;
    this.lastError = null;
    this.statusMessage = 'Lade Google Maps 3D (Maps JavaScript API)...';
    this.emitStatus();

    try {
      const lib = await loadGoogleMaps3dLibrary(cleanKey);
      if (this.isDisposed || !this.active) return;

      this.lib = lib;
      this.activeApiKey = cleanKey;

      if (!this.mapEl) {
        this.mountMapElement(lib, focusX, focusZ, zoomIndex, orientationDeg);
        this.mountTrackNetwork(lib);
      } else {
        this.focusLocalPosition(focusX, focusZ, zoomIndex, orientationDeg, false);
      }

      this.hostEl.hidden = false;
      this.loading = false;
      this.lastError = null;
      this.statusMessage = 'Google 3D Live-Ansicht aktiv (Maps JavaScript API • EWR-kompatibel)';
      this.emitStatus();
    } catch (err) {
      if (this.isDisposed) return;
      const errText = err instanceof Error ? err.message : String(err);
      this.active = false;
      this.loading = false;
      this.hostEl.hidden = true;
      this.lastError = errText;
      this.statusMessage = `Google 3D Fehler: ${errText}`;
      this.emitStatus();
    }
  }

  public setHighlightedLine(filter: LineHighlightFilter): void {
    this.highlightedLine = filter;
    this.applyPolylineHighlight();
  }

  public focusLocalPosition(
    worldX: number,
    worldZ: number,
    zoomIndex?: number,
    orientationDeg?: number,
    animate = true,
  ): void {
    if (!this.mapEl) return;
    const wgs = localToWgs84({ x: worldX, y: 0, z: worldZ });
    const camPreset =
      zoomIndex !== undefined
        ? ZOOM_INDEX_TO_CAMERA[Math.max(0, Math.min(ZOOM_INDEX_TO_CAMERA.length - 1, zoomIndex))]
        : undefined;
    const targetHeading =
      orientationDeg !== undefined ? ((orientationDeg + 45) % 360 + 360) % 360 : this.mapEl.heading;
    const nextCenter: LatLngAltitudeLiteral = {
      lat: wgs.latDeg,
      lng: wgs.lonDeg,
      altitude: 0,
    };

    if (animate && typeof this.mapEl.flyCameraTo === 'function') {
      try {
        this.mapEl.flyCameraTo({
          endCamera: {
            center: nextCenter,
            range: camPreset?.range ?? this.mapEl.range,
            tilt: camPreset?.tilt ?? this.mapEl.tilt,
            heading: targetHeading,
          },
          durationMillis: 750,
        });
        return;
      } catch {
        // fallback to direct property assignment
      }
    }

    this.mapEl.center = nextCenter;
    if (camPreset) {
      this.mapEl.range = camPreset.range;
      this.mapEl.tilt = camPreset.tilt;
    }
    this.mapEl.heading = targetHeading;
  }

  public setZoomPreset(zoomIndex: number): void {
    if (!this.mapEl) return;
    const preset =
      ZOOM_INDEX_TO_CAMERA[Math.max(0, Math.min(ZOOM_INDEX_TO_CAMERA.length - 1, zoomIndex))]!;
    if (typeof this.mapEl.flyCameraTo === 'function') {
      try {
        this.mapEl.flyCameraTo({
          endCamera: {
            center: this.mapEl.center,
            range: preset.range,
            tilt: preset.tilt,
            heading: this.mapEl.heading,
          },
          durationMillis: 450,
        });
        return;
      } catch {
        // fallback
      }
    }
    this.mapEl.range = preset.range;
    this.mapEl.tilt = preset.tilt;
  }

  public setHeadingOrientation(orientationDeg: number): void {
    if (!this.mapEl) return;
    const targetHeading = ((orientationDeg + 45) % 360 + 360) % 360;
    if (typeof this.mapEl.flyCameraTo === 'function') {
      try {
        this.mapEl.flyCameraTo({
          endCamera: {
            center: this.mapEl.center,
            range: this.mapEl.range,
            tilt: this.mapEl.tilt,
            heading: targetHeading,
          },
          durationMillis: 380,
        });
        return;
      } catch {
        // fallback
      }
    }
    this.mapEl.heading = targetHeading;
  }

  /**
   * Synchronizes all live simulated Gera trams onto Google Maps 3D (`Model3DElement` + `Marker3DElement`),
   * throttled to ~18 Hz to keep DOM custom-element updates silky smooth alongside the 60 FPS sim loop.
   */
  public syncFleet(
    units: readonly FleetTramUnit[],
    selectedTramId: string,
    followSelected: boolean,
  ): void {
    if (!this.active || !this.mapEl || !this.lib || this.isDisposed) return;

    const now = performance.now();
    if (now - this.lastSyncTimeMs < 55) return;
    this.lastSyncTimeMs = now;

    const clampMode = this.lib.AltitudeMode?.CLAMP_TO_GROUND ?? 'CLAMP_TO_GROUND';
    const relMode = this.lib.AltitudeMode?.RELATIVE_TO_GROUND ?? 'RELATIVE_TO_GROUND';

    for (const unit of units) {
      let vis = this.tramVisuals.get(unit.id);
      if (!vis || vis.modelId !== unit.modelId) {
        if (vis) this.removeTramVisual(unit.id);
        vis = this.createTramVisual(unit, clampMode, relMode);
        this.tramVisuals.set(unit.id, vis);
      }

      if (!unit.inService) {
        if (vis.visible) {
          for (const m of vis.carModels) m.remove();
          vis.marker.remove();
          vis.visible = false;
        }
        continue;
      }

      if (!vis.visible) {
        for (const m of vis.carModels) this.mapEl.append(m);
        this.mapEl.append(vis.marker);
        vis.visible = true;
      }

      const modPoses = unit.articulatedPose.modulePoses;
      for (let i = 0; i < vis.carModels.length; i++) {
        const modIdx = vis.carModuleIndices[i]!;
        const pose = modPoses[modIdx] ?? unit.lastPose;
        const wgs = localToWgs84({ x: pose.x, y: 0, z: pose.z });
        const geoHeading = localHeadingToGeographicDeg(pose.x, pose.z, pose.headingRad);
        const finalHeading = vis.carFlips[i] ? (geoHeading + 180) % 360 : geoHeading;

        const el = vis.carModels[i]!;
        el.position = { lat: wgs.latDeg, lng: wgs.lonDeg, altitude: 0.25 };
        // Standard Blender glTF (+Y up, +Z forward) aligned upright on Google Maps 3D ENU frame
        el.orientation = {
          heading: finalHeading,
          tilt: 270,
          roll: 0,
        };
      }

      const lead = modPoses[0] ?? unit.lastPose;
      const leadWgs = localToWgs84({ x: lead.x, y: 0, z: lead.z });
      vis.marker.position = { lat: leadWgs.latDeg, lng: leadWgs.lonDeg, altitude: 6.0 };

      if (followSelected && unit.id === selectedTramId && now - this.lastFollowTimeMs >= 160) {
        this.lastFollowTimeMs = now;
        this.mapEl.center = { lat: leadWgs.latDeg, lng: leadWgs.lonDeg, altitude: 0 };
      }
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    authFailureListeners = authFailureListeners.filter((fn) => fn !== this.authFailureHandler);
    for (const id of Array.from(this.tramVisuals.keys())) {
      this.removeTramVisual(id);
    }
    for (const p of this.polylines) {
      p.el.remove();
    }
    this.polylines.length = 0;
    this.mapEl?.remove();
    this.mapEl = null;
    this.hostEl.hidden = true;
  }

  public getActiveApiKey(): string {
    return this.activeApiKey;
  }

  private mountMapElement(
    lib: GoogleMaps3dLibrary,
    focusX: number,
    focusZ: number,
    zoomIndex: number,
    orientationDeg: number,
  ): void {
    const wgs = localToWgs84({ x: focusX, y: 0, z: focusZ });
    const preset =
      ZOOM_INDEX_TO_CAMERA[Math.max(0, Math.min(ZOOM_INDEX_TO_CAMERA.length - 1, zoomIndex))] ??
      ZOOM_INDEX_TO_CAMERA[3]!;
    const heading = ((orientationDeg + 45) % 360 + 360) % 360;

    const mapEl = new lib.Map3DElement({
      center: { lat: wgs.latDeg, lng: wgs.lonDeg, altitude: 0 },
      range: preset.range,
      tilt: preset.tilt,
      heading,
      mode: lib.MapMode?.SATELLITE ?? 'SATELLITE',
      defaultUIHidden: true,
    });
    mapEl.style.width = '100%';
    mapEl.style.height = '100%';
    mapEl.style.display = 'block';

    this.hostEl.innerHTML = '';
    this.hostEl.append(mapEl);
    this.mapEl = mapEl;
  }

  private mountTrackNetwork(lib: GoogleMaps3dLibrary): void {
    if (!this.mapEl) return;
    const clampMode = lib.AltitudeMode?.CLAMP_TO_GROUND ?? 'CLAMP_TO_GROUND';

    const segmentToLines = new Map<string, string[]>();
    for (const route of this.trackGraph.dataset.prototypeRoutes) {
      const normalizedLine = route.lineNumber.replace(/[^0-9]/g, '') || route.lineNumber;
      for (const segId of route.segmentIds) {
        let list = segmentToLines.get(segId);
        if (!list) {
          list = [];
          segmentToLines.set(segId, list);
        }
        if (!list.includes(normalizedLine)) {
          list.push(normalizedLine);
        }
      }
    }

    for (const seg of this.trackGraph.getAllSegments()) {
      const pts = seg.points;
      if (pts.length < 4) continue;
      const coords: LatLngAltitudeLiteral[] = [];
      for (let i = 0; i < pts.length; i += 2) {
        const wgs = localToWgs84({ x: pts[i]!, y: 0, z: pts[i + 1]! });
        coords.push({ lat: wgs.latDeg, lng: wgs.lonDeg, altitude: 0 });
      }
      const lineNumbers = segmentToLines.get(seg.id) ?? ['1'];
      const primaryLine = lineNumbers[0] ?? '1';
      const baseColor = LINE_COLORS[primaryLine] ?? '#E30613';

      const poly = new lib.Polyline3DElement({
        coordinates: coords,
        strokeColor: `${baseColor}CC`,
        strokeWidth: 4.5,
        altitudeMode: clampMode,
        drawsOccludedSegments: false,
      });
      this.mapEl.append(poly);
      this.polylines.push({
        lineNumbers,
        baseColor,
        el: poly,
      });
    }
    this.applyPolylineHighlight();
  }

  private applyPolylineHighlight(): void {
    for (const item of this.polylines) {
      const highlighted =
        this.highlightedLine === 'all' || item.lineNumbers.includes(this.highlightedLine);
      item.el.strokeColor = highlighted ? `${item.baseColor}E6` : '#555E6B66';
      item.el.strokeWidth = highlighted ? 5.0 : 2.5;
    }
  }

  private createTramVisual(
    unit: FleetTramUnit,
    clampMode: string,
    relMode: string,
  ): MountedTramVisual3d {
    const lib = this.lib!;
    const def = getTramModelDefinition(unit.modelId);
    const carModels: GmpModel3DElement[] = [];
    const carModuleIndices: number[] = [];
    const carFlips: boolean[] = [];

    const initialWgs = localToWgs84({ x: unit.lastPose.x, y: 0, z: unit.lastPose.z });

    def.modules.forEach((modSpec, idx) => {
      if (!modSpec.isCarBody) return;
      const absUrl = new URL(TRAM_MODULE_GLB_URLS[modSpec.assetKey], window.location.href).href;
      const modelEl = new lib.Model3DElement({
        src: absUrl,
        position: { lat: initialWgs.latDeg, lng: initialWgs.lonDeg, altitude: 0.25 },
        orientation: { heading: 0, tilt: 270, roll: 0 },
        altitudeMode: clampMode,
        scale: 1.0,
      });
      carModels.push(modelEl);
      carModuleIndices.push(idx);
      carFlips.push(modSpec.flipOrientation);
      if (unit.inService && this.mapEl) {
        this.mapEl.append(modelEl);
      }
    });

    const lineTag = unit.isPeakReinforcement ? `L${unit.lineNumber}E` : `L${unit.lineNumber}`;
    const marker = new lib.Marker3DElement({
      position: { lat: initialWgs.latDeg, lng: initialWgs.lonDeg, altitude: 6.0 },
      altitudeMode: relMode,
      label: `${lineTag} · ${unit.displayName}`,
      extruded: true,
    });
    if (unit.inService && this.mapEl) {
      this.mapEl.append(marker);
    }

    return {
      modelId: unit.modelId,
      carModels,
      carModuleIndices,
      carFlips,
      marker,
      visible: unit.inService,
    };
  }

  private removeTramVisual(tramId: string): void {
    const vis = this.tramVisuals.get(tramId);
    if (!vis) return;
    for (const m of vis.carModels) m.remove();
    vis.marker.remove();
    this.tramVisuals.delete(tramId);
  }

  private emitStatus(): void {
    this.onStatusChange(this.getStatus());
  }
}
