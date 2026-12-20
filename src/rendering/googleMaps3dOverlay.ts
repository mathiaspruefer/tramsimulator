import type { TrackGraph } from '../track/trackGraph';
import type { FleetTramUnit } from '../transit/fleetManager';
import {
  type GeraTramModelId,
  type TramModuleAssetKey,
  getTramModelDefinition,
} from '../vehicles/tramCatalog';
import { localToWgs84, wgs84ToLocal } from '../world/coordinateConverter';
import type { ElevationGrid } from '../world/elevationGrid';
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

interface GmpPolygon3DElement extends HTMLElement {
  outerCoordinates: LatLngAltitudeLiteral[];
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  altitudeMode: string;
  drawsOccludedSegments?: boolean;
}

interface GoogleMaps3dLibrary {
  Map3DElement: new (options?: Record<string, unknown>) => GmpMap3DElement;
  Polyline3DElement?: new (options?: Record<string, unknown>) => GmpPolyline3DElement;
  Polygon3DElement?: new (options?: Record<string, unknown>) => GmpPolygon3DElement;
  Model3DElement?: new (options?: Record<string, unknown>) => GmpModel3DElement;
  Marker3DElement?: new (options?: Record<string, unknown>) => GmpMarker3DElement;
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

interface MountedModule3d {
  readonly moduleIndex: number;
  readonly assetKey: TramModuleAssetKey;
  readonly el: GmpModel3DElement;
  smoothX: number;
  smoothZ: number;
  smoothHeadingDeg: number;
  lastAppliedX: number;
  lastAppliedZ: number;
  lastAppliedHeadingDeg: number;
}

interface MountedTramVisual3d {
  modelId: GeraTramModelId;
  modules: MountedModule3d[];
  visible: boolean;
  lastUpdateMs: number;
}

interface NightWindowChunkMeta {
  readonly key: string;
  readonly url: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly altitudeMeters: number;
  readonly windowCount: number;
  readonly bytes: number;
}

interface NightWindowManifest {
  readonly chunks: readonly NightWindowChunkMeta[];
}

const ZOOM_INDEX_TO_CAMERA: readonly { readonly range: number; readonly tilt: number }[] = [
  { range: 2400, tilt: 46 }, // Zoom 1: Gesamtnetz
  { range: 1050, tilt: 52 }, // Zoom 2: Stadtgebiet
  { range: 480, tilt: 56 }, // Zoom 3: Stadtübersicht
  { range: 220, tilt: 58 }, // Zoom 4: Stadtteil
  { range: 110, tilt: 60 }, // Zoom 5: Straßendetail
];

const LINE_COLORS: Record<string, string> = {
  '1': '#E30613',
  '2': '#F39200',
  '3': '#0072CE',
};

const MODULAR_ZUP_GLB_URLS: Record<TramModuleAssetKey, string> = {
  tina_end: './assets/trams/gera_tina_end_zup.glb',
  tina_mid: './assets/trams/gera_tina_mid_zup.glb',
  tina_panto: './assets/trams/gera_tina_panto_zup.glb',
  ngt8g_end: './assets/trams/gera_ngt8g_end_zup.glb',
  ngt8g_center: './assets/trams/gera_ngt8g_center_zup.glb',
  tatra_end: './assets/trams/gera_tatra_end_zup.glb',
  tatra_rear: './assets/trams/gera_tatra_rear_zup.glb',
  tatra_lowmid: './assets/trams/gera_tatra_lowmid_zup.glb',
  bellows: './assets/trams/gera_tram_bellows_zup.glb',
  coupler: './assets/trams/gera_coupler_zup.glb',
};

const MODULAR_ZUP_NIGHT_GLB_URLS: Partial<Record<TramModuleAssetKey, string>> = {
  tina_end: './assets/trams/gera_tina_end_zup_night.glb',
  tina_mid: './assets/trams/gera_tina_mid_zup_night.glb',
  tina_panto: './assets/trams/gera_tina_panto_zup_night.glb',
  ngt8g_end: './assets/trams/gera_ngt8g_end_zup_night.glb',
  ngt8g_center: './assets/trams/gera_ngt8g_center_zup_night.glb',
  tatra_end: './assets/trams/gera_tatra_end_zup_night.glb',
  tatra_rear: './assets/trams/gera_tatra_rear_zup_night.glb',
  tatra_lowmid: './assets/trams/gera_tatra_lowmid_zup_night.glb',
};

function getModuleGlbUrl(assetKey: TramModuleAssetKey, isNight: boolean): string {
  const rel = (isNight && MODULAR_ZUP_NIGHT_GLB_URLS[assetKey]) || MODULAR_ZUP_GLB_URLS[assetKey];
  return new URL(rel, window.location.href).href;
}

function buildGroundCircleCoords(
  worldX: number,
  worldZ: number,
  radiusMeters: number,
  segments = 12,
): LatLngAltitudeLiteral[] {
  const ring: LatLngAltitudeLiteral[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const wgs = localToWgs84({
      x: worldX + Math.cos(a) * radiusMeters,
      y: 0,
      z: worldZ + Math.sin(a) * radiusMeters,
    });
    ring.push({ lat: wgs.latDeg, lng: wgs.lonDeg, altitude: 0 });
  }
  return ring;
}

function lerpAngleDeg(currentDeg: number, targetDeg: number, alpha: number): number {
  const diff = ((targetDeg - currentDeg + 540) % 360) - 180;
  return (((currentDeg + diff * alpha) % 360) + 360) % 360;
}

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
    const cbName = '__geraGmaps3dReady';
    (window as unknown as Record<string, unknown>)[cbName] = () => {
      delete (window as unknown as Record<string, unknown>)[cbName];
      void finishImport();
    };
    script.id = 'gera-gmaps-js-api-script';
    script.async = true;
    script.defer = true;
    script.src =
      `https://maps.googleapis.com/maps/api/js` +
      `?key=${encodeURIComponent(cleanKey)}` +
      `&v=beta&libraries=maps3d&loading=async&callback=${cbName}&language=de&region=DE`;
    script.onerror = () => {
      delete (window as unknown as Record<string, unknown>)[cbName];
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
    return 'Dieser API-Schlüssel ist abgelaufen (ExpiredKeyMapError).';
  }
  if (/ApiProjectMapError/i.test(joined)) {
    return 'Google-Cloud-Projekt-Konfigurationsfehler (ApiProjectMapError) — Maps JavaScript API & Abrechnung prüfen.';
  }
  const snippet = joined.replace(/\s+/g, ' ').trim().slice(0, 240);
  return snippet
    ? `Google Maps Fehler: ${snippet}`
    : 'Authentifizierung fehlgeschlagen — bitte „Maps JavaScript API“, Abrechnung & Schlüssel-Beschränkungen prüfen.';
}

/**
 * Validates a Google Maps API key for Maps JavaScript API 3D (`maps3d`) inside a real
 * same-origin hidden iframe (`./gmaps-validate.html`) so Google sees the real `http://` origin
 * (never `about:srcdoc`) while keeping repeated checks isolated from `window.google`.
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
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '-9999px';
    iframe.style.width = '128px';
    iframe.style.height = '128px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.setAttribute('aria-hidden', 'true');

    let settled = false;
    let posted = false;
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
      if (event.source !== iframe.contentWindow || event.origin !== window.location.origin) return;
      const data = event.data as
        | { type?: string; id?: string; ok?: boolean; errors?: string[]; detail?: string }
        | undefined;
      if (!data) return;

      if (data.type === 'gmaps-validator-ready' && !posted) {
        posted = true;
        iframe.contentWindow?.postMessage(
          { type: 'validate-gmaps-3d', id: requestId, apiKey: cleanKey },
          window.location.origin,
        );
        return;
      }

      if (data.id !== requestId) return;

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
    }, 12000);

    iframe.src = new URL('./gmaps-validate.html', window.location.href).href;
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
  private readonly elevationGrid: ElevationGrid;
  private readonly onStatusChange: (status: GoogleMaps3dOverlayStatus) => void;
  private readonly onUserPan?: () => void;

  private lib: GoogleMaps3dLibrary | null = null;
  private mapEl: GmpMap3DElement | null = null;
  private nightSkyEl: HTMLDivElement | null = null;
  private readonly polylines: MountedPolyline[] = [];
  private readonly stopGlowPolygons: GmpPolygon3DElement[] = [];
  private readonly tramVisuals = new Map<string, MountedTramVisual3d>();
  private nightWindowManifest: readonly NightWindowChunkMeta[] | null = null;
  private nightWindowManifestLoading = false;
  private readonly mountedNightWindowChunks = new Map<string, GmpModel3DElement>();
  private lastNightWindowSyncMs = 0;
  private lastNightWindowCamX = Number.NaN;
  private lastNightWindowCamZ = Number.NaN;

  private active = false;
  private loading = false;
  private mapReady = false;
  private activeApiKey = '';
  private statusMessage = 'Google 3D-Ansicht: AUS';
  private lastError: string | null = null;
  private highlightedLine: LineHighlightFilter = 'all';
  private nightBlend = 0;
  private nightTramsActive = false;
  private nightStopGlowsVisible = false;
  private smoothFollowX = Number.NaN;
  private smoothFollowZ = Number.NaN;
  private isDisposed = false;
  private readonly authFailureHandler: () => void;
  private readonly pointerDownHandler: () => void;

  public constructor(
    hostEl: HTMLElement,
    trackGraph: TrackGraph,
    elevationGrid: ElevationGrid,
    onStatusChange: (status: GoogleMaps3dOverlayStatus) => void,
    onUserPan?: () => void,
  ) {
    this.hostEl = hostEl;
    this.trackGraph = trackGraph;
    this.elevationGrid = elevationGrid;
    this.onStatusChange = onStatusChange;
    this.onUserPan = onUserPan;

    this.pointerDownHandler = () => {
      if (this.active) {
        this.smoothFollowX = Number.NaN;
        this.smoothFollowZ = Number.NaN;
        this.onUserPan?.();
      }
    };
    this.hostEl.addEventListener('pointerdown', this.pointerDownHandler, { passive: true });

    this.authFailureHandler = () => {
      if (!this.active && !this.loading) return;
      this.active = false;
      this.loading = false;
      this.mapReady = false;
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
      this.mapReady = false;
      this.lastError = null;
      this.unmountAllNightWindowChunks();
      this.hostEl.hidden = true;
      this.statusMessage = 'Google 3D-Ansicht: AUS';
      this.emitStatus();
      return;
    }

    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      this.active = false;
      this.loading = false;
      this.mapReady = false;
      this.hostEl.hidden = true;
      this.lastError = 'Kein Google-Maps-API-Schlüssel hinterlegt.';
      this.statusMessage = 'Bitte zuerst den Google-Maps-API-Schlüssel in den Einstellungen eintragen.';
      this.emitStatus();
      return;
    }

    this.active = true;
    this.loading = true;
    this.mapReady = false;
    this.lastError = null;
    this.statusMessage = 'Lade Google Maps 3D (Maps JavaScript API)...';
    this.emitStatus();

    try {
      const lib = await loadGoogleMaps3dLibrary(cleanKey);
      if (this.isDisposed || !this.active) return;

      this.lib = lib;
      this.activeApiKey = cleanKey;

      // Unhide host container FIRST so <gmp-map-3d> initializes with real non-zero viewport dimensions!
      this.hostEl.hidden = false;

      if (!this.mapEl) {
        this.mountMapElement(lib, focusX, focusZ, zoomIndex, orientationDeg);
        // Wait one animation frame after attaching <gmp-map-3d> before mounting overlays & starting syncFleet
        await new Promise<void>((r) => window.requestAnimationFrame(() => r()));
        if (this.isDisposed || !this.active) return;
        this.mountTrackNetwork(lib);
      } else {
        this.focusLocalPosition(focusX, focusZ, zoomIndex, orientationDeg, false);
      }

      this.mapReady = true;
      this.applyNightVisuals(true);
      this.loading = false;
      this.lastError = null;
      this.statusMessage = 'Google 3D Live-Ansicht aktiv (Maps JavaScript API • EWR-kompatibel)';
      this.emitStatus();
    } catch (err) {
      if (this.isDisposed) return;
      const errText = err instanceof Error ? err.message : String(err);
      this.active = false;
      this.loading = false;
      this.mapReady = false;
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

  /**
   * Smoothly grades Google Photorealistic 3D Maps between sunlit Day (0) and moonlight
   * indigo Night (1), toggling warm station streetlamp pools and illuminated night tram GLBs.
   */
  public setNightBlend(blend: number): void {
    const clamped = Math.max(0, Math.min(1, blend));
    if (Math.abs(clamped - this.nightBlend) < 0.004) return;
    this.nightBlend = clamped;
    this.applyNightVisuals(false);
  }

  private applyNightVisuals(force: boolean): void {
    const t = this.nightBlend;
    if (this.mapEl) {
      if (t <= 0.01) {
        this.mapEl.style.filter = 'none';
      } else {
        const brightness = (1.0 - t * 0.54).toFixed(3);
        const contrast = (1.0 + t * 0.3).toFixed(3);
        const saturate = (1.0 - t * 0.12).toFixed(3);
        const hue = (-10 * t).toFixed(1);
        this.mapEl.style.filter =
          `brightness(${brightness}) contrast(${contrast}) saturate(${saturate}) hue-rotate(${hue}deg)`;
      }
    }
    if (this.nightSkyEl) {
      this.nightSkyEl.style.opacity = t <= 0.01 ? '0' : (t * 0.72).toFixed(3);
    }

    if (!this.mapEl || !this.lib) return;

    // 1. Toggle warm sodium-amber streetlamp pools at Gera tram stops
    const wantStopGlows = t >= 0.25;
    if (force || wantStopGlows !== this.nightStopGlowsVisible) {
      if (wantStopGlows) {
        this.ensureStopGlowPolygons(this.lib);
        if (!this.nightStopGlowsVisible) {
          for (const poly of this.stopGlowPolygons) this.mapEl.append(poly);
        }
        this.nightStopGlowsVisible = true;
      } else if (t < 0.15 || force) {
        for (const poly of this.stopGlowPolygons) poly.remove();
        this.nightStopGlowsVisible = false;
      }
    }

    // 2. Hot-swap car bodies between daytime & night-illuminated Z-up tram GLBs
    const wantNightTrams = t >= 0.35 ? true : t < 0.2 ? false : this.nightTramsActive;
    if (force || wantNightTrams !== this.nightTramsActive) {
      this.nightTramsActive = wantNightTrams;
      for (const vis of this.tramVisuals.values()) {
        for (const mod of vis.modules) {
          if (!MODULAR_ZUP_NIGHT_GLB_URLS[mod.assetKey]) continue;
          const nextSrc = getModuleGlbUrl(mod.assetKey, wantNightTrams);
          if (mod.el.src !== nextSrc) {
            mod.el.src = nextSrc;
          }
        }
      }
      this.applyPolylineHighlight();
    }

    // 3. Stream glowing 3D building windows (derived from official TLBG LoD2 walls) ONLY at night
    if (t >= 0.25) {
      if (!this.nightWindowManifest && !this.nightWindowManifestLoading) {
        void this.loadNightWindowManifest();
      } else if (this.nightWindowManifest) {
        this.syncNightWindowChunks(true);
      }
    } else if (t < 0.15 || force) {
      this.unmountAllNightWindowChunks();
    }
  }

  private async loadNightWindowManifest(): Promise<void> {
    if (this.nightWindowManifestLoading || this.nightWindowManifest) return;
    this.nightWindowManifestLoading = true;
    try {
      const url = new URL('./assets/night_windows/manifest.json', window.location.href).href;
      const resp = await fetch(url);
      if (!resp.ok) return;
      const data = (await resp.json()) as NightWindowManifest;
      if (this.isDisposed || !Array.isArray(data?.chunks)) return;
      this.nightWindowManifest = data.chunks;
      if (this.active && this.mapReady && this.nightBlend >= 0.25) {
        this.syncNightWindowChunks(true);
      }
    } catch (err) {
      console.warn('[Google3D night_windows manifest]', err);
    } finally {
      this.nightWindowManifestLoading = false;
    }
  }

  private unmountAllNightWindowChunks(): void {
    for (const el of this.mountedNightWindowChunks.values()) {
      el.remove();
    }
    this.mountedNightWindowChunks.clear();
    this.lastNightWindowCamX = Number.NaN;
    this.lastNightWindowCamZ = Number.NaN;
  }

  private syncNightWindowChunks(force = false): void {
    if (
      !this.active ||
      !this.mapReady ||
      !this.mapEl ||
      !this.lib ||
      this.isDisposed ||
      this.nightBlend < 0.25 ||
      !this.nightWindowManifest ||
      typeof this.lib.Model3DElement !== 'function'
    ) {
      return;
    }

    const center = this.mapEl.center;
    if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) return;

    const camLocal = wgs84ToLocal({ latDeg: center.lat, lonDeg: center.lng });
    const now = performance.now();
    const moved = Number.isFinite(this.lastNightWindowCamX)
      ? Math.hypot(camLocal.x - this.lastNightWindowCamX, camLocal.z - this.lastNightWindowCamZ)
      : Infinity;

    if (!force && now - this.lastNightWindowSyncMs < 650 && moved < 220) {
      return;
    }
    this.lastNightWindowSyncMs = now;
    this.lastNightWindowCamX = camLocal.x;
    this.lastNightWindowCamZ = camLocal.z;

    const range = this.mapEl.range || 600;
    const loadRadius = Math.max(1900, range * 2.0);
    const keepRadius = Math.max(2600, range * 2.6);

    const ranked = this.nightWindowManifest
      .map((chunk) => ({
        chunk,
        dist: Math.hypot(chunk.centerX - camLocal.x, chunk.centerZ - camLocal.z),
      }))
      .sort((a, b) => a.dist - b.dist);

    const desiredKeys = new Set<string>();
    const toMount: NightWindowChunkMeta[] = [];
    for (const item of ranked) {
      if (item.dist > loadRadius || desiredKeys.size >= 9) break;
      desiredKeys.add(item.chunk.key);
      if (!this.mountedNightWindowChunks.has(item.chunk.key)) {
        toMount.push(item.chunk);
      }
    }

    // Unmount far chunks outside keepRadius so memory stays lean when panning across Gera
    const chunkDistByKey = new Map(ranked.map((r) => [r.chunk.key, r.dist]));
    for (const [key, el] of Array.from(this.mountedNightWindowChunks.entries())) {
      const dist = chunkDistByKey.get(key) ?? Infinity;
      if (!desiredKeys.has(key) && dist > keepRadius) {
        el.remove();
        this.mountedNightWindowChunks.delete(key);
      }
    }

    const ModelCtor = this.lib.Model3DElement;
    const absMode = this.lib.AltitudeMode?.ABSOLUTE ?? 'ABSOLUTE';
    for (const chunk of toMount) {
      const el = new ModelCtor({
        src: new URL(chunk.url, window.location.href).href,
        position: {
          lat: chunk.latDeg,
          lng: chunk.lonDeg,
          altitude: chunk.altitudeMeters,
        },
        orientation: { heading: 0, tilt: 0, roll: 0 },
        altitudeMode: absMode,
        scale: 1.0,
      });
      this.mapEl.append(el);
      this.mountedNightWindowChunks.set(chunk.key, el);
    }
  }

  private ensureStopGlowPolygons(lib: GoogleMaps3dLibrary): void {
    if (this.stopGlowPolygons.length > 0 || typeof lib.Polygon3DElement !== 'function') return;
    const PolyCtor = lib.Polygon3DElement;
    const clampMode = lib.AltitudeMode?.CLAMP_TO_GROUND ?? 'CLAMP_TO_GROUND';
    const placed: Array<{ x: number; z: number }> = [];

    for (const stop of this.trackGraph.getAllStops()) {
      // Deduplicate dual-platform stop pairs within 24 m into one clean warm station pool
      if (placed.some((p) => Math.hypot(p.x - stop.x, p.z - stop.z) < 24)) continue;
      placed.push({ x: stop.x, z: stop.z });

      const outer = new PolyCtor({
        outerCoordinates: buildGroundCircleCoords(stop.x, stop.z, 15.0, 12),
        fillColor: '#FFBA4E46',
        strokeColor: '#00000000',
        strokeWidth: 0,
        altitudeMode: clampMode,
        drawsOccludedSegments: false,
      });
      const inner = new PolyCtor({
        outerCoordinates: buildGroundCircleCoords(stop.x, stop.z, 6.0, 10),
        fillColor: '#FFE48C78',
        strokeColor: '#00000000',
        strokeWidth: 0,
        altitudeMode: clampMode,
        drawsOccludedSegments: false,
      });
      this.stopGlowPolygons.push(outer, inner);
    }
  }

  private sampleSurfaceAltitudeMeters(worldX: number, worldZ: number): number {
    // Gera lies ~195-265 m NHN above sea level; anchoring Map3DElement.center to real street elevation
    // keeps close zoom levels (Zoom 3-5) cleanly above the ground & buildings instead of clipping underground!
    return Math.round(this.elevationGrid.sampleElevationMetersNhn(worldX, worldZ) + 2.0);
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
    const groundAlt = this.sampleSurfaceAltitudeMeters(worldX, worldZ);
    const camPreset =
      zoomIndex !== undefined
        ? ZOOM_INDEX_TO_CAMERA[Math.max(0, Math.min(ZOOM_INDEX_TO_CAMERA.length - 1, zoomIndex))]
        : undefined;
    const targetHeading =
      orientationDeg !== undefined ? ((orientationDeg + 45) % 360 + 360) % 360 : this.mapEl.heading;
    const nextCenter: LatLngAltitudeLiteral = {
      lat: wgs.latDeg,
      lng: wgs.lonDeg,
      altitude: groundAlt,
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
   * Smoothly synchronizes every tram as a true multi-car articulated chain onto Google Maps 3D:
   * - Each car body & bellows joint follows its independent rail-locked two-bogie chord pose
   *   with hydraulic per-section position & yaw smoothing so curves bend fluidly like a chain.
   * - Selected tram updates every frame (~60 Hz); background trams stagger cleanly to avoid bursts.
   */
  public syncFleet(
    units: readonly FleetTramUnit[],
    selectedTramId: string,
    followSelected: boolean,
    deltaSeconds = 1 / 60,
  ): void {
    if (!this.active || !this.mapReady || !this.mapEl || !this.lib || this.isDisposed) return;

    const clampMode = this.lib.AltitudeMode?.CLAMP_TO_GROUND ?? 'CLAMP_TO_GROUND';
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.004, deltaSeconds));
    const posAlpha = 1 - Math.exp(-18 * dt);
    const yawAlpha = 1 - Math.exp(-12 * dt);

    const updateUnitVisual = (unit: FleetTramUnit, force = false, smoothStep = true): void => {
      let vis = this.tramVisuals.get(unit.id);
      if (!vis || vis.modelId !== unit.modelId) {
        if (vis) this.removeTramVisual(unit.id);
        vis = this.createTramVisual(unit, clampMode);
        this.tramVisuals.set(unit.id, vis);
        force = true;
      }

      if (!unit.inService) {
        if (vis.visible) {
          for (const m of vis.modules) m.el.remove();
          vis.visible = false;
        }
        return;
      }

      if (!vis.visible) {
        for (const m of vis.modules) this.mapEl!.append(m.el);
        vis.visible = true;
        force = true;
      }

      const modPoses = unit.articulatedPose.modulePoses;
      for (const mod of vis.modules) {
        const pose = modPoses[mod.moduleIndex] ?? unit.lastPose;
        // Note: unit.articulatedPose.modulePoses[i].headingRad ALREADY includes flipOrientation for trailing cabs!
        const targetHeading = localHeadingToGeographicDeg(pose.x, pose.z, pose.headingRad);

        const jumpDist = Number.isFinite(mod.smoothX)
          ? Math.hypot(pose.x - mod.smoothX, pose.z - mod.smoothZ)
          : Infinity;

        if (!smoothStep || force || jumpDist > 25) {
          mod.smoothX = pose.x;
          mod.smoothZ = pose.z;
          mod.smoothHeadingDeg = targetHeading;
        } else {
          mod.smoothX += (pose.x - mod.smoothX) * posAlpha;
          mod.smoothZ += (pose.z - mod.smoothZ) * posAlpha;
          mod.smoothHeadingDeg = lerpAngleDeg(mod.smoothHeadingDeg, targetHeading, yawAlpha);
        }

        const appliedMove = Number.isFinite(mod.lastAppliedX)
          ? Math.hypot(mod.smoothX - mod.lastAppliedX, mod.smoothZ - mod.lastAppliedZ)
          : Infinity;
        const appliedYawDiff = Number.isFinite(mod.lastAppliedHeadingDeg)
          ? Math.abs(((mod.smoothHeadingDeg - mod.lastAppliedHeadingDeg + 540) % 360) - 180)
          : Infinity;

        if (!force && appliedMove < 0.06 && appliedYawDiff < 0.25) {
          continue;
        }

        mod.lastAppliedX = mod.smoothX;
        mod.lastAppliedZ = mod.smoothZ;
        mod.lastAppliedHeadingDeg = mod.smoothHeadingDeg;

        const wgs = localToWgs84({ x: mod.smoothX, y: 0, z: mod.smoothZ });
        mod.el.position = { lat: wgs.latDeg, lng: wgs.lonDeg, altitude: 0 };
        mod.el.orientation = {
          heading: mod.smoothHeadingDeg,
          tilt: 0,
          roll: 0,
        };
      }
      vis.lastUpdateMs = now;
    };

    try {
      const center = this.mapEl.center;
      const camLocal =
        center && Number.isFinite(center.lat) && Number.isFinite(center.lng)
          ? wgs84ToLocal({ latDeg: center.lat, lonDeg: center.lng })
          : { x: 0, y: 0, z: 0 };
      const visibleRadiusMeters = Math.max(1800, (this.mapEl.range || 600) * 2.4);

      let selectedUnit: FleetTramUnit | undefined;

      // Update EVERY visible/in-range tram every frame (~60 Hz) with full hydraulic chain smoothing
      // so oncoming and crossing trams glide just as smoothly as the followed tram!
      for (const unit of units) {
        const isSelected = unit.id === selectedTramId;
        if (isSelected) selectedUnit = unit;

        const vis = this.tramVisuals.get(unit.id);
        const distToCam = Math.hypot(unit.lastPose.x - camLocal.x, unit.lastPose.z - camLocal.z);

        if (isSelected || !vis || distToCam <= visibleRadiusMeters) {
          updateUnitVisual(unit, !vis, true);
        } else if (now - vis.lastUpdateMs >= 350) {
          // Far off-screen trams stay synced lazily without wasting GPU work
          updateUnitVisual(unit, false, false);
        }
      }

      if (selectedUnit && followSelected && selectedUnit.inService) {
        const targetX = selectedUnit.lastPose.x;
        const targetZ = selectedUnit.lastPose.z;
        if (
          !Number.isFinite(this.smoothFollowX) ||
          Math.hypot(targetX - this.smoothFollowX, targetZ - this.smoothFollowZ) > 120
        ) {
          this.smoothFollowX = targetX;
          this.smoothFollowZ = targetZ;
        } else {
          const alpha = 1 - Math.exp(-dt * 5.5);
          this.smoothFollowX += (targetX - this.smoothFollowX) * alpha;
          this.smoothFollowZ += (targetZ - this.smoothFollowZ) * alpha;
        }
        if (
          selectedUnit.tram.speedMps > 0.05 ||
          Math.hypot(targetX - this.smoothFollowX, targetZ - this.smoothFollowZ) > 0.18
        ) {
          const camWgs = localToWgs84({ x: this.smoothFollowX, y: 0, z: this.smoothFollowZ });
          this.mapEl.center = {
            lat: camWgs.latDeg,
            lng: camWgs.lonDeg,
            altitude: this.sampleSurfaceAltitudeMeters(this.smoothFollowX, this.smoothFollowZ),
          };
        }
      } else {
        this.smoothFollowX = Number.NaN;
        this.smoothFollowZ = Number.NaN;
      }

      if (this.nightBlend >= 0.25) {
        this.syncNightWindowChunks(false);
      }
    } catch (err) {
      console.warn('[Google3D syncFleet]', err);
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    this.hostEl.removeEventListener('pointerdown', this.pointerDownHandler);
    authFailureListeners = authFailureListeners.filter((fn) => fn !== this.authFailureHandler);
    for (const id of Array.from(this.tramVisuals.keys())) {
      this.removeTramVisual(id);
    }
    for (const p of this.polylines) {
      p.el.remove();
    }
    this.polylines.length = 0;
    for (const g of this.stopGlowPolygons) {
      g.remove();
    }
    this.stopGlowPolygons.length = 0;
    this.unmountAllNightWindowChunks();
    this.nightSkyEl?.remove();
    this.nightSkyEl = null;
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
    const groundAlt = this.sampleSurfaceAltitudeMeters(focusX, focusZ);
    const preset =
      ZOOM_INDEX_TO_CAMERA[Math.max(0, Math.min(ZOOM_INDEX_TO_CAMERA.length - 1, zoomIndex))] ??
      ZOOM_INDEX_TO_CAMERA[3]!;
    const heading = ((orientationDeg + 45) % 360 + 360) % 360;

    const mapEl = new lib.Map3DElement({
      center: { lat: wgs.latDeg, lng: wgs.lonDeg, altitude: groundAlt },
      range: preset.range,
      tilt: preset.tilt,
      heading,
      // SATELLITE mode renders pure photorealistic 3D Gera with ZERO Google POIs or business labels!
      mode: lib.MapMode?.SATELLITE ?? 'SATELLITE',
      defaultUIHidden: true,
    });
    mapEl.style.width = '100%';
    mapEl.style.height = '100%';
    mapEl.style.display = 'block';
    mapEl.addEventListener('gmp-error', (ev) => {
      console.error('[Google3D gmp-error]', ev);
      this.mapReady = false;
      this.active = false;
      this.loading = false;
      this.hostEl.hidden = true;
      this.lastError =
        'Google Maps 3D meldete einen Initialisierungsfehler (gmp-error) — Details in der Browser-Konsole (F12).';
      this.statusMessage = `Google 3D Fehler: ${this.lastError}`;
      this.emitStatus();
    });

    this.hostEl.innerHTML = '';
    this.hostEl.append(mapEl);
    const nightSkyEl = document.createElement('div');
    nightSkyEl.className = 'google-maps-3d-night-sky';
    this.hostEl.append(nightSkyEl);
    this.nightSkyEl = nightSkyEl;
    this.mapEl = mapEl;
  }

  private mountTrackNetwork(lib: GoogleMaps3dLibrary): void {
    if (!this.mapEl || typeof lib.Polyline3DElement !== 'function') return;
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
    const filteringSpecificLine = this.highlightedLine !== 'all';
    const isNight = this.nightTramsActive;
    for (const item of this.polylines) {
      const highlighted =
        !filteringSpecificLine || item.lineNumbers.includes(this.highlightedLine);
      // Subtle translucent line overlay (slightly brighter at night so tracks stay readable in moonlight)
      item.el.strokeColor = highlighted
        ? filteringSpecificLine
          ? `${item.baseColor}${isNight ? '96' : '78'}`
          : `${item.baseColor}${isNight ? '66' : '44'}`
        : '#555E6B24';
      item.el.strokeWidth = highlighted ? (filteringSpecificLine ? 2.8 : 2.1) : 1.4;
    }
  }

  private createTramVisual(unit: FleetTramUnit, clampMode: string): MountedTramVisual3d {
    const lib = this.lib!;
    const def = getTramModelDefinition(unit.modelId);
    const modules: MountedModule3d[] = [];

    if (typeof lib.Model3DElement === 'function') {
      const ModelCtor = lib.Model3DElement;
      const modPoses = unit.articulatedPose.modulePoses;
      def.modules.forEach((modSpec, idx) => {
        const pose = modPoses[idx] ?? unit.lastPose;
        const wgs = localToWgs84({ x: pose.x, y: 0, z: pose.z });
        const headingDeg = localHeadingToGeographicDeg(pose.x, pose.z, pose.headingRad);
        const absUrl = getModuleGlbUrl(modSpec.assetKey, this.nightTramsActive);
        const el = new ModelCtor({
          src: absUrl,
          position: { lat: wgs.latDeg, lng: wgs.lonDeg, altitude: 0 },
          orientation: { heading: headingDeg, tilt: 0, roll: 0 },
          altitudeMode: clampMode,
          scale: 1.0,
        });
        if (unit.inService && this.mapEl) {
          this.mapEl.append(el);
        }
        modules.push({
          moduleIndex: idx,
          assetKey: modSpec.assetKey,
          el,
          smoothX: pose.x,
          smoothZ: pose.z,
          smoothHeadingDeg: headingDeg,
          lastAppliedX: pose.x,
          lastAppliedZ: pose.z,
          lastAppliedHeadingDeg: headingDeg,
        });
      });
    }

    return {
      modelId: unit.modelId,
      modules,
      visible: unit.inService,
      lastUpdateMs: 0,
    };
  }

  private removeTramVisual(tramId: string): void {
    const vis = this.tramVisuals.get(tramId);
    if (!vis) return;
    for (const m of vis.modules) m.el.remove();
    this.tramVisuals.delete(tramId);
  }

  private emitStatus(): void {
    this.onStatusChange(this.getStatus());
  }
}
