import { describe, expect, it } from 'vitest';
import rawCentralTracks from '../../public/data/central_gera_tracks_m3.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import { createPrototypeTrip } from '../transit/prototypeTripController';
import {
  DEFAULT_PLACEHOLDER_TRAM_SPEC,
  createTramStateOnRoute,
} from '../vehicles/tramKinematics';
import {
  createInitialGameModeState,
  setManualServiceBrake,
  setManualThrottle,
  toggleEmergencyBrake,
  toggleGameMode,
  tryToggleDriverDirection,
  tryToggleManualDoors,
} from './gameModeController';

describe('gameModeController (Shared Simulation Driver <-> Network Mode)', () => {
  const graph = new TrackGraph(rawCentralTracks as unknown as TrackNetworkDataset);
  const line1 = graph.getPrototypeRoute('proto_line1_central')!;

  it('switches cleanly between Network Management Mode and Driver Mode without losing tram position', () => {
    const tram = createTramStateOnRoute('tram_mode_test', line1.segmentIds, DEFAULT_PLACEHOLDER_TRAM_SPEC, true);
    const trip = createPrototypeTrip('trip_mode_test', line1, graph, 8 * 3600, true);
    const mode = createInitialGameModeState('network');

    tram.distanceAlongSegmentMeters = 42.5;
    expect(toggleGameMode(mode, tram, trip)).toBe('driver');
    expect(tram.operatingMode).toBe('manual');
    expect(tram.distanceAlongSegmentMeters).toBe(42.5);

    // Doors open only while stopped
    tram.speedMps = 5;
    expect(tryToggleManualDoors(tram)).toBe(false);
    tram.speedMps = 0;
    expect(tryToggleManualDoors(tram)).toBe(true);
    expect(tram.doorState).toBe('open');

    // Direction cannot flip while doors open; succeeds once closed
    expect(tryToggleDriverDirection(tram)).toBe(false);
    expect(tryToggleManualDoors(tram)).toBe(true);
    expect(tryToggleDriverDirection(tram)).toBe(true);
    expect(tram.direction).toBe('backward');

    // Returning to Network Management Mode restores automatic forward operation cleanly
    expect(toggleGameMode(mode, tram, trip)).toBe('network');
    expect(tram.operatingMode).toBe('automatic');
    expect(tram.direction).toBe('forward');
    expect(tram.doorState).toBe('closed');
    expect(tram.distanceAlongSegmentMeters).toBe(42.5);
  });

  it('latches emergency brake until stopped and coordinates throttle/service brake exclusivity', () => {
    const tram = createTramStateOnRoute('tram_ebrake_test', line1.segmentIds, DEFAULT_PLACEHOLDER_TRAM_SPEC, true);
    const trip = createPrototypeTrip('trip_ebrake_test', line1, graph, 8 * 3600, true);
    const mode = createInitialGameModeState('network');
    toggleGameMode(mode, tram, trip);

    setManualThrottle(mode, 1);
    expect(mode.manualThrottle).toBe(1);
    setManualServiceBrake(mode, 1);
    expect(mode.manualThrottle).toBe(0);
    expect(mode.manualServiceBrake).toBe(1);

    tram.speedMps = 8;
    expect(toggleEmergencyBrake(mode, tram)).toBe(true);
    expect(tram.emergencyBrakeActive).toBe(true);

    // Cannot release emergency brake while moving
    expect(toggleEmergencyBrake(mode, tram)).toBe(true);

    // Can release once stopped
    tram.speedMps = 0;
    expect(toggleEmergencyBrake(mode, tram)).toBe(false);
    expect(tram.emergencyBrakeActive).toBe(false);
  });
});
