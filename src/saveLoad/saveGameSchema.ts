import type { CameraOrientationDeg } from '../camera/isometricCameraState';
import type { LightingMode } from '../rendering/lightingState';
import type { LineHighlightFilter } from '../rendering/trackRenderer';
import type { SimulationSpeedMultiplier } from '../simulation/simulationClock';
import type { ServiceDayType } from '../transit/serviceCalendar';
import type { TrackDirection } from '../track/trackGraph';

export type QualityPreset = 'high' | 'balanced';
export type GroundImageryMode = 'ortho' | 'stylized' | 'google_live';

export interface UserSettingsV1 {
  readonly schemaVersion: 1;
  readonly qualityPreset: QualityPreset;
  readonly groundImageryMode: GroundImageryMode;
  readonly audioEnabled: boolean;
  readonly autoDayNight: boolean;
  readonly preferWebGpu: boolean;
  readonly googleMapsOverlayEnabled: boolean;
  readonly googleMapsApiKeyOverride: string;
  /** Multiplier for night building & tram interior window illumination (0.15 .. 1.8, default 1.0). */
  readonly nightLightIntensity: number;
}

export interface SavedTramStateV1 {
  readonly id: string;
  readonly routeSegmentIndex: number;
  readonly segmentId: string;
  readonly distanceAlongSegmentMeters: number;
  readonly direction: TrackDirection;
  readonly speedMps: number;
  readonly passengerCount: number;
  readonly nextStopIndex: number;
  readonly servedStopFlags: readonly boolean[];
}

export interface SaveGameSnapshotV1 {
  readonly schemaVersion: 1;
  readonly slotId: string;
  readonly savedAtIso: string;
  readonly simTimeOfDaySeconds: number;
  readonly elapsedSimSeconds: number;
  readonly speedMultiplier: Exclude<SimulationSpeedMultiplier, 0>;
  readonly paused: boolean;
  readonly serviceDayType: ServiceDayType;
  readonly lightingMode: LightingMode;
  readonly highlightedLine: LineHighlightFilter;
  readonly selectedTramId: string;
  readonly cameraTargetX: number;
  readonly cameraTargetZ: number;
  readonly cameraOrientationDeg: CameraOrientationDeg;
  readonly cameraZoomIndex: number;
  readonly trams: readonly SavedTramStateV1[];
}

export const DEFAULT_USER_SETTINGS: UserSettingsV1 = {
  schemaVersion: 1,
  qualityPreset: 'high',
  groundImageryMode: 'ortho',
  audioEnabled: true,
  autoDayNight: false,
  preferWebGpu: false,
  googleMapsOverlayEnabled: false,
  googleMapsApiKeyOverride: '',
  nightLightIntensity: 1.0,
};

export function validateUserSettings(raw: unknown): UserSettingsV1 {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_USER_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const mode: GroundImageryMode =
    obj.groundImageryMode === 'stylized' || obj.groundImageryMode === 'google_live'
      ? obj.groundImageryMode
      : 'ortho';
  return {
    schemaVersion: 1,
    qualityPreset: obj.qualityPreset === 'balanced' ? 'balanced' : 'high',
    groundImageryMode: mode,
    audioEnabled: typeof obj.audioEnabled === 'boolean' ? obj.audioEnabled : true,
    autoDayNight: typeof obj.autoDayNight === 'boolean' ? obj.autoDayNight : false,
    preferWebGpu: typeof obj.preferWebGpu === 'boolean' ? obj.preferWebGpu : false,
    googleMapsOverlayEnabled:
      typeof obj.googleMapsOverlayEnabled === 'boolean' ? obj.googleMapsOverlayEnabled : false,
    googleMapsApiKeyOverride:
      typeof obj.googleMapsApiKeyOverride === 'string' ? obj.googleMapsApiKeyOverride : '',
    nightLightIntensity:
      typeof obj.nightLightIntensity === 'number' && Number.isFinite(obj.nightLightIntensity)
        ? Math.max(0.15, Math.min(1.8, obj.nightLightIntensity))
        : 1.0,
  };
}

export function validateSaveGameSnapshot(raw: unknown): SaveGameSnapshotV1 {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Save game data must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    throw new Error(`Unsupported save schemaVersion: ${String(obj.schemaVersion)}`);
  }
  if (typeof obj.slotId !== 'string' || typeof obj.savedAtIso !== 'string') {
    throw new Error('Save game missing slotId or savedAtIso.');
  }
  if (typeof obj.simTimeOfDaySeconds !== 'number' || !Number.isFinite(obj.simTimeOfDaySeconds)) {
    throw new Error('Save game has invalid simTimeOfDaySeconds.');
  }
  if (!Array.isArray(obj.trams) || obj.trams.length === 0) {
    throw new Error('Save game contains no tram records.');
  }
  for (const t of obj.trams) {
    if (
      typeof t !== 'object' ||
      t === null ||
      typeof (t as Record<string, unknown>).id !== 'string' ||
      typeof (t as Record<string, unknown>).segmentId !== 'string'
    ) {
      throw new Error('Save game contains invalid tram entry.');
    }
  }
  return obj as unknown as SaveGameSnapshotV1;
}
