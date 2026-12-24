import type { PrototypeTripState } from '../transit/prototypeTripController';
import {
  type ManualDriveInput,
  type TramVehicleState,
  tryToggleTramDirection,
} from '../vehicles/tramKinematics';

export type ActiveGameMode = 'network' | 'driver';

export interface GameModeState {
  activeMode: ActiveGameMode;
  manualThrottle: number;
  manualServiceBrake: number;
  manualEmergencyBrake: boolean;
  bellRingCount: number;
}

export function createInitialGameModeState(initialMode: ActiveGameMode = 'network'): GameModeState {
  return {
    activeMode: initialMode,
    manualThrottle: 0,
    manualServiceBrake: 0,
    manualEmergencyBrake: false,
    bellRingCount: 0,
  };
}

/**
 * Switches seamlessly between Network Management Mode (automatic AI service)
 * and Driver Mode (manual player control) on the exact same live tram simulation.
 */
export function setActiveGameMode(
  modeState: GameModeState,
  nextMode: ActiveGameMode,
  tram: TramVehicleState,
  trip: PrototypeTripState,
): void {
  if (modeState.activeMode === nextMode) {
    return;
  }

  modeState.activeMode = nextMode;

  if (nextMode === 'driver') {
    tram.operatingMode = 'manual';
    modeState.manualThrottle = 0;
    modeState.manualServiceBrake = 0;
    modeState.manualEmergencyBrake = tram.emergencyBrakeActive;
    // If handed over mid-door transition, snap cleanly to open/closed for manual control
    if (tram.doorState === 'opening') {
      tram.doorState = 'open';
    } else if (tram.doorState === 'closing') {
      tram.doorState = 'closed';
      tram.activeDoorSide = null;
    }
  } else {
    // Returning to Network Management Mode restores safe forward automatic operation
    tram.emergencyBrakeActive = false;
    modeState.manualThrottle = 0;
    modeState.manualServiceBrake = 0;
    modeState.manualEmergencyBrake = false;
    tram.direction = 'forward';
    if (tram.doorState !== 'closed') {
      tram.doorState = 'closed';
      tram.activeDoorSide = null;
    }
    trip.dwellPhase = 'en_route';
    tram.operatingMode = 'automatic';
    tram.targetSpeedMps = tram.spec.maxSpeedMps;
  }
}

export function toggleGameMode(
  modeState: GameModeState,
  tram: TramVehicleState,
  trip: PrototypeTripState,
): ActiveGameMode {
  const next: ActiveGameMode = modeState.activeMode === 'driver' ? 'network' : 'driver';
  setActiveGameMode(modeState, next, tram, trip);
  return next;
}

export function setManualThrottle(modeState: GameModeState, value: number): void {
  const clamped = Math.max(0, Math.min(1, value));
  modeState.manualThrottle = clamped;
  if (clamped > 0) {
    modeState.manualServiceBrake = 0;
  }
}

export function setManualServiceBrake(modeState: GameModeState, value: number): void {
  const clamped = Math.max(0, Math.min(1, value));
  modeState.manualServiceBrake = clamped;
  if (clamped > 0) {
    modeState.manualThrottle = 0;
  }
}

/**
 * Sets the physical Master Controller Lever (Sollwertgeber) continuously from
 * -1.0 (full service brake) through 0.0 (coast neutral detent) to +1.0 (full traction).
 */
export function setMasterControllerLever(modeState: GameModeState, leverValue: number): void {
  const clamped = Math.max(-1, Math.min(1, leverValue));
  if (Math.abs(clamped) < 0.08) {
    modeState.manualThrottle = 0;
    modeState.manualServiceBrake = 0;
  } else if (clamped > 0) {
    modeState.manualThrottle = clamped;
    modeState.manualServiceBrake = 0;
  } else {
    modeState.manualThrottle = 0;
    modeState.manualServiceBrake = -clamped;
  }
}

export function toggleEmergencyBrake(modeState: GameModeState, tram: TramVehicleState): boolean {
  if (modeState.manualEmergencyBrake || tram.emergencyBrakeActive) {
    // Allow releasing emergency brake only once fully stopped
    if (tram.speedMps > 0.05) {
      return true;
    }
    modeState.manualEmergencyBrake = false;
    tram.emergencyBrakeActive = false;
    tram.signalState = 'clear';
    return false;
  }
  modeState.manualEmergencyBrake = true;
  modeState.manualThrottle = 0;
  tram.emergencyBrakeActive = true;
  tram.signalState = 'emergency_brake';
  return true;
}

/**
 * Toggles manual doors open/closed when stopped (enforces zero-speed safety interlock
 * AND platform-presence interlock when `platformSideAtStop` is provided).
 */
export function tryToggleManualDoors(
  tram: TramVehicleState,
  platformSideAtStop?: 'right' | 'left' | 'both' | null,
): boolean {
  if (tram.operatingMode !== 'manual') {
    return false;
  }
  if (tram.speedMps > 0.1) {
    return false;
  }
  if (tram.doorState === 'closed') {
    if (platformSideAtStop === null) {
      return false;
    }
    tram.doorState = 'open';
    tram.activeDoorSide = platformSideAtStop ?? 'right';
    tram.signalState = 'door_interlock';
  } else {
    tram.doorState = 'closed';
    tram.activeDoorSide = null;
    tram.signalState = tram.emergencyBrakeActive ? 'emergency_brake' : 'clear';
  }
  return true;
}

export function tryToggleDriverDirection(tram: TramVehicleState): boolean {
  if (tram.operatingMode !== 'manual') {
    return false;
  }
  return tryToggleTramDirection(tram);
}

export function getManualDriveInput(modeState: GameModeState): ManualDriveInput {
  return {
    throttle: modeState.manualThrottle,
    serviceBrake: modeState.manualServiceBrake,
    emergencyBrake: modeState.manualEmergencyBrake,
  };
}
