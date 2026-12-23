import { describe, expect, it } from 'vitest';
import {
  DEFAULT_USER_SETTINGS,
  type SaveGameSnapshotV1,
  validateSaveGameSnapshot,
  validateUserSettings,
} from './saveGameSchema';

describe('saveGameSchema (IndexedDB Local Save & Settings Validation)', () => {
  it('validates complete v1 save snapshots and rejects corrupted payloads', () => {
    const sample: SaveGameSnapshotV1 = {
      schemaVersion: 1,
      slotId: 'autosave_slot_1',
      savedAtIso: '2026-12-18T12:30:00.000Z',
      simTimeOfDaySeconds: 9 * 3600 + 120,
      elapsedSimSeconds: 185.5,
      speedMultiplier: 2,
      paused: false,
      serviceDayType: 'weekday',
      lightingMode: 'day',
      highlightedLine: 'all',
      selectedTramId: 'tram_101',
      cameraTargetX: 12.5,
      cameraTargetZ: -450.2,
      cameraOrientationDeg: 90,
      cameraZoomIndex: 1,
      trams: [
        {
          id: 'tram_101',
          routeSegmentIndex: 12,
          segmentId: 'ts_123_0',
          distanceAlongSegmentMeters: 18.4,
          direction: 'forward',
          speedMps: 8.2,
          passengerCount: 44,
          nextStopIndex: 5,
          servedStopFlags: [true, true, true, true, true, false],
        },
      ],
    };

    const roundTrip = validateSaveGameSnapshot(JSON.parse(JSON.stringify(sample)) as unknown);
    expect(roundTrip.trams[0]!.distanceAlongSegmentMeters).toBe(18.4);
    expect(roundTrip.cameraOrientationDeg).toBe(90);

    expect(() => validateSaveGameSnapshot({ schemaVersion: 99 })).toThrow();
    expect(() => validateSaveGameSnapshot({ ...sample, trams: [] })).toThrow();
  });

  it('normalizes partial or missing user settings safely to defaults', () => {
    expect(validateUserSettings(null)).toEqual(DEFAULT_USER_SETTINGS);
    expect(validateUserSettings({ qualityPreset: 'balanced', audioEnabled: false })).toEqual({
      schemaVersion: 1,
      qualityPreset: 'balanced',
      groundImageryMode: 'ortho',
      audioEnabled: false,
      autoDayNight: false,
      preferWebGpu: false,
      googleMapsOverlayEnabled: false,
      googleMapsApiKeyOverride: '',
      nightLightIntensity: 1,
    });
    expect(validateUserSettings({ nightLightIntensity: 5 }).nightLightIntensity).toBe(1.8);
    expect(validateUserSettings({ nightLightIntensity: 0.01 }).nightLightIntensity).toBe(0.15);
  });
});
