export type RenderBackend = 'webgl2' | 'webgpu';

export interface RenderRuntimeConfig {
  readonly baselineBackend: 'webgl2';
  readonly allowOptionalWebGpu: boolean;
  readonly targetViewportWidthPx: number;
  readonly targetViewportHeightPx: number;
  readonly defaultTileSizeMeters: number;
  readonly sourceCrsEpsg: string;
}

export interface OrthographicBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Authoritative M0 baseline configuration matching
 * Gera_Tram_Simulator_Browser_Master_Brief.md.
 */
export const DEFAULT_RUNTIME_CONFIG: RenderRuntimeConfig = {
  baselineBackend: 'webgl2',
  allowOptionalWebGpu: false,
  targetViewportWidthPx: 1920,
  targetViewportHeightPx: 1080,
  defaultTileSizeMeters: 500,
  sourceCrsEpsg: 'EPSG:25832',
};

/**
 * Selects the rendering backend. WebGL 2 is always the mandatory baseline;
 * WebGPU is only selected when explicitly opted in and supported by the browser.
 */
export function selectRenderBackend(
  webGpuSupported: boolean,
  allowOptionalWebGpu: boolean,
): RenderBackend {
  if (allowOptionalWebGpu && webGpuSupported) {
    return 'webgpu';
  }
  return 'webgl2';
}

/**
 * Computes symmetric orthographic frustum bounds in world meters
 * for a given viewport aspect ratio and half-height extent.
 */
export function computeOrthographicBounds(
  viewportWidthPx: number,
  viewportHeightPx: number,
  halfHeightMeters: number,
): OrthographicBounds {
  if (viewportWidthPx <= 0 || viewportHeightPx <= 0) {
    throw new RangeError('Viewport dimensions must be positive numbers.');
  }
  if (halfHeightMeters <= 0) {
    throw new RangeError('Orthographic halfHeightMeters must be positive.');
  }

  const aspect = viewportWidthPx / viewportHeightPx;
  const halfWidthMeters = halfHeightMeters * aspect;

  return {
    left: -halfWidthMeters,
    right: halfWidthMeters,
    top: halfHeightMeters,
    bottom: -halfHeightMeters,
  };
}
