import {
  GERA_LOCAL_ORIGIN,
  epsg25832ToWgs84,
} from '../world/coordinateConverter';

export type GoogleMapsLayerStatus =
  | 'off'
  | 'no_key'
  | 'connecting'
  | 'active'
  | 'api_error';

export interface GoogleMapsStatusSnapshot {
  readonly status: GoogleMapsLayerStatus;
  readonly message: string;
  readonly attributionText: string;
}

export interface SlippyTileBounds {
  readonly zoom: number;
  readonly minTx: number;
  readonly maxTx: number;
  readonly minTy: number;
  readonly maxTy: number;
  readonly minWorldPxX: number;
  readonly maxWorldPxX: number;
  readonly minWorldPxY: number;
  readonly maxWorldPxY: number;
}

const DEG_TO_RAD = Math.PI / 180;

/**
 * Projects WGS84 coordinates into continuous Web Mercator pixel space at the given zoom (256 px/tile).
 */
export function wgs84ToMercatorPixel(
  latDeg: number,
  lonDeg: number,
  zoom: number,
): { readonly px: number; readonly py: number } {
  const scale = 256 * 2 ** zoom;
  const latRad = latDeg * DEG_TO_RAD;
  const px = ((lonDeg + 180) / 360) * scale;
  const py =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return { px, py };
}

/**
 * Computes the exact Google 2D slippy tile coverage for a local Gera spatial tile
 * (minX..maxX, minZ..maxZ in Local Gera Meters anchored at GERA_LOCAL_ORIGIN).
 */
export function computeGoogleTileCoverageForLocalRect(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  zoom = 17,
): SlippyTileBounds {
  const corners = [
    epsg25832ToWgs84({
      eastingMeters: GERA_LOCAL_ORIGIN.eastingMeters + minX,
      northingMeters: GERA_LOCAL_ORIGIN.northingMeters + minZ,
    }),
    epsg25832ToWgs84({
      eastingMeters: GERA_LOCAL_ORIGIN.eastingMeters + maxX,
      northingMeters: GERA_LOCAL_ORIGIN.northingMeters + minZ,
    }),
    epsg25832ToWgs84({
      eastingMeters: GERA_LOCAL_ORIGIN.eastingMeters + minX,
      northingMeters: GERA_LOCAL_ORIGIN.northingMeters + maxZ,
    }),
    epsg25832ToWgs84({
      eastingMeters: GERA_LOCAL_ORIGIN.eastingMeters + maxX,
      northingMeters: GERA_LOCAL_ORIGIN.northingMeters + maxZ,
    }),
  ];

  const pxPts = corners.map((c) => wgs84ToMercatorPixel(c.latDeg, c.lonDeg, zoom));
  const minWorldPxX = Math.min(...pxPts.map((p) => p.px));
  const maxWorldPxX = Math.max(...pxPts.map((p) => p.px));
  const minWorldPxY = Math.min(...pxPts.map((p) => p.py));
  const maxWorldPxY = Math.max(...pxPts.map((p) => p.py));

  return {
    zoom,
    minTx: Math.floor(minWorldPxX / 256),
    maxTx: Math.floor(maxWorldPxX / 256),
    minTy: Math.floor(minWorldPxY / 256),
    maxTy: Math.floor(maxWorldPxY / 256),
    minWorldPxX,
    maxWorldPxX,
    minWorldPxY,
    maxWorldPxY,
  };
}

/**
 * Official runtime-only Google Maps Map Tiles API client for live satellite ground textures.
 * - Never persists Google imagery to disk or static assets (strictly volatile in-memory session cache).
 * - Never commits or logs raw API keys.
 * - Gracefully falls back to classic stylized terrain when no key is set or Map Tiles API is disabled.
 */
export class GoogleMapsTileService {
  private apiKey = '';
  private enabled = false;
  private sessionToken: string | null = null;
  private status: GoogleMapsLayerStatus = 'off';
  private statusMessage = 'Stylized classic terrain active.';
  private readonly tileImageCache = new Map<string, Promise<HTMLImageElement | null>>();
  private readonly onStatusChange?: (snap: GoogleMapsStatusSnapshot) => void;

  public constructor(onStatusChange?: (snap: GoogleMapsStatusSnapshot) => void) {
    this.onStatusChange = onStatusChange;
  }

  public getStatus(): GoogleMapsStatusSnapshot {
    return {
      status: this.status,
      message: this.statusMessage,
      attributionText: this.status === 'active' ? 'Satellite imagery © Google' : '',
    };
  }

  public isActive(): boolean {
    return this.enabled && this.status === 'active' && this.sessionToken !== null;
  }

  public async configure(enabled: boolean, apiKey: string): Promise<GoogleMapsStatusSnapshot> {
    const trimmed = apiKey.trim();
    const keyChanged = trimmed !== this.apiKey;
    this.enabled = enabled;
    this.apiKey = trimmed;

    if (keyChanged) {
      this.sessionToken = null;
      this.tileImageCache.clear();
    }

    if (!enabled) {
      this.setStatus('off', 'Google Maps Satellite overlay disabled (using stylized Gera terrain).');
      return this.getStatus();
    }

    if (!trimmed) {
      this.setStatus(
        'no_key',
        'No Google Maps API key configured. Enter a key or set VITE_GOOGLE_MAPS_API_KEY in .env.local.',
      );
      return this.getStatus();
    }

    if (this.sessionToken) {
      this.setStatus('active', 'Google Maps Map Tiles API (Satellite) active.');
      return this.getStatus();
    }

    this.setStatus('connecting', 'Connecting to Google Maps Map Tiles API...');
    try {
      const res = await fetch(
        `https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(this.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mapType: 'satellite',
            language: 'de-DE',
            region: 'DE',
            scale: 'scaleFactor1x',
          }),
        },
      );

      if (!res.ok) {
        const hint =
          res.status === 403
            ? 'HTTP 403 — enable "Map Tiles API" on this key in Google Cloud Console (falling back to stylized terrain).'
            : `HTTP ${res.status} — Google Map Tiles API unavailable (falling back to stylized terrain).`;
        this.sessionToken = null;
        this.setStatus('api_error', hint);
        return this.getStatus();
      }

      const data = (await res.json()) as { session?: string };
      if (!data.session) {
        this.setStatus('api_error', 'Google Map Tiles session response missing token.');
        return this.getStatus();
      }

      this.sessionToken = data.session;
      this.setStatus('active', 'Live Google Maps Satellite overlay active (© Google).');
      return this.getStatus();
    } catch {
      this.sessionToken = null;
      this.setStatus(
        'api_error',
        'Unable to reach Google Map Tiles API (offline or blocked; using stylized terrain).',
      );
      return this.getStatus();
    }
  }

  /**
   * Composites live Google Satellite tiles for one 500 m x 500 m Gera tile onto a 2D canvas context.
   * Returns true if at least one satellite tile painted cleanly.
   */
  public async drawSatelliteForLocalRect(
    ctx: CanvasRenderingContext2D,
    canvasSize: number,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    zoom = 17,
  ): Promise<boolean> {
    if (!this.isActive() || !this.sessionToken) {
      return false;
    }

    const cov = computeGoogleTileCoverageForLocalRect(minX, maxX, minZ, maxZ, zoom);
    const spanPxX = Math.max(1, cov.maxWorldPxX - cov.minWorldPxX);
    const spanPxY = Math.max(1, cov.maxWorldPxY - cov.minWorldPxY);

    const tileCoords: Array<{ tx: number; ty: number }> = [];
    for (let ty = cov.minTy; ty <= cov.maxTy; ty++) {
      for (let tx = cov.minTx; tx <= cov.maxTx; tx++) {
        tileCoords.push({ tx, ty });
      }
    }

    const images = await Promise.all(
      tileCoords.map((c) => this.fetchTileImage(zoom, c.tx, c.ty)),
    );

    let drawn = 0;
    for (let i = 0; i < tileCoords.length; i++) {
      const img = images[i];
      if (!img) continue;
      const { tx, ty } = tileCoords[i]!;

      const tileLeftWorldPx = tx * 256;
      const tileTopWorldPx = ty * 256;

      const dstX = ((tileLeftWorldPx - cov.minWorldPxX) / spanPxX) * canvasSize;
      const dstY = ((tileTopWorldPx - cov.minWorldPxY) / spanPxY) * canvasSize;
      const dstW = (256 / spanPxX) * canvasSize;
      const dstH = (256 / spanPxY) * canvasSize;

      ctx.drawImage(img, dstX, dstY, dstW, dstH);
      drawn++;
    }

    return drawn > 0;
  }

  public dispose(): void {
    this.tileImageCache.clear();
    this.sessionToken = null;
  }

  private fetchTileImage(zoom: number, tx: number, ty: number): Promise<HTMLImageElement | null> {
    const cacheKey = `${zoom}_${tx}_${ty}`;
    const existing = this.tileImageCache.get(cacheKey);
    if (existing) {
      return existing;
    }

    const session = this.sessionToken;
    const key = this.apiKey;
    if (!session || !key) {
      return Promise.resolve(null);
    }

    const url = `https://tile.googleapis.com/v1/2dtiles/${zoom}/${tx}/${ty}?session=${encodeURIComponent(session)}&key=${encodeURIComponent(key)}`;
    const promise = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });

    // Cap volatile in-memory cache to 160 tiles (~40 MB max GPU/RAM)
    if (this.tileImageCache.size > 160) {
      const oldestKey = this.tileImageCache.keys().next().value;
      if (oldestKey) this.tileImageCache.delete(oldestKey);
    }
    this.tileImageCache.set(cacheKey, promise);
    return promise;
  }

  private setStatus(status: GoogleMapsLayerStatus, message: string): void {
    this.status = status;
    this.statusMessage = message;
    this.onStatusChange?.(this.getStatus());
  }
}
