export type SimulationSpeedMultiplier = 0 | 1 | 2 | 5 | 10;

export const ALLOWED_SIM_SPEEDS: readonly SimulationSpeedMultiplier[] = [0, 1, 2, 5, 10];

export interface SimulationClockState {
  paused: boolean;
  speedMultiplier: Exclude<SimulationSpeedMultiplier, 0>;
  /** Seconds elapsed since midnight (0..86400, wraps cleanly at 24h) */
  timeOfDaySeconds: number;
  /** Total monotonic simulation seconds elapsed since session start */
  elapsedSimSeconds: number;
}

export function createSimulationClock(initialTimeOfDaySeconds = 8 * 3600): SimulationClockState {
  return {
    paused: false,
    speedMultiplier: 1,
    timeOfDaySeconds: normalizeDaySeconds(initialTimeOfDaySeconds),
    elapsedSimSeconds: 0,
  };
}

export function normalizeDaySeconds(seconds: number): number {
  const day = 86400;
  return ((seconds % day) + day) % day;
}

export function setSimulationPaused(clock: SimulationClockState, paused: boolean): void {
  clock.paused = paused;
}

export function toggleSimulationPaused(clock: SimulationClockState): boolean {
  clock.paused = !clock.paused;
  return clock.paused;
}

export function setSimulationSpeed(
  clock: SimulationClockState,
  speed: SimulationSpeedMultiplier,
): void {
  if (speed === 0) {
    clock.paused = true;
    return;
  }
  clock.paused = false;
  clock.speedMultiplier = speed;
}

export function getEffectiveSpeedMultiplier(clock: SimulationClockState): SimulationSpeedMultiplier {
  return clock.paused ? 0 : clock.speedMultiplier;
}

/**
 * Advances simulation clock deterministically from real elapsed delta seconds.
 * Returns the simulation delta seconds to pass to domain systems.
 */
export function advanceSimulationClock(
  clock: SimulationClockState,
  realDeltaSeconds: number,
): number {
  if (clock.paused || realDeltaSeconds <= 0) {
    return 0;
  }
  const simDelta = Math.min(0.25, realDeltaSeconds) * clock.speedMultiplier;
  clock.elapsedSimSeconds += simDelta;
  clock.timeOfDaySeconds = normalizeDaySeconds(clock.timeOfDaySeconds + simDelta);
  return simDelta;
}

export function formatTimeOfDay(timeOfDaySeconds: number): string {
  const normalized = Math.floor(normalizeDaySeconds(timeOfDaySeconds));
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  const seconds = normalized % 60;
  const pad = (v: number): string => String(v).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
