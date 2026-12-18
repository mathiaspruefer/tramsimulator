import type { LightingMode } from '../rendering/lightingState';
import { normalizeDaySeconds } from '../simulation/simulationClock';

export type ServiceDayType = 'weekday' | 'saturday' | 'sunday';

export const SERVICE_DAY_LABELS: Record<ServiceDayType, string> = {
  weekday: 'Weekday (Mo–Fr)',
  saturday: 'Saturday (Sa)',
  sunday: 'Sunday / Holiday (So)',
};

/**
 * Returns a realistic time-of-day passenger demand multiplier for Gera urban transit.
 * Used for clearly labeled prototype passenger exchange at verified stops.
 */
export function getPassengerDemandMultiplier(
  timeOfDaySeconds: number,
  dayType: ServiceDayType,
): number {
  const hour = normalizeDaySeconds(timeOfDaySeconds) / 3600;
  const dayScale = dayType === 'weekday' ? 1.0 : dayType === 'saturday' ? 0.72 : 0.52;

  let todFactor = 0.9;
  if (hour >= 6.5 && hour < 9.0) {
    todFactor = dayType === 'weekday' ? 1.65 : 0.85; // Morning commuter/school rush
  } else if (hour >= 9.0 && hour < 14.5) {
    todFactor = 1.0;
  } else if (hour >= 14.5 && hour < 18.25) {
    todFactor = dayType === 'weekday' ? 1.55 : 1.1; // Afternoon peak
  } else if (hour >= 18.25 && hour < 21.5) {
    todFactor = 0.72;
  } else {
    todFactor = 0.35; // Late evening / night service
  }

  return Math.round(todFactor * dayScale * 100) / 100;
}

/**
 * Determines automatic Day vs. Night lighting mode from simulation time of day.
 * Daylight: 06:30–20:00; Night: 20:00–06:30.
 */
export function computeAutoLightingMode(timeOfDaySeconds: number): LightingMode {
  const hour = normalizeDaySeconds(timeOfDaySeconds) / 3600;
  return hour >= 6.5 && hour < 20.0 ? 'day' : 'night';
}

/**
 * Returns true during Gera Weekday peak commuter windows when Line 3 short-turn
 * reinforcements (Bieblach-Ost ↔ Lusan/Brüte) operate in addition to base service.
 * Morning peak: 06:30–09:00; Afternoon peak: 14:30–18:15 (Weekdays only).
 */
export function isPeakReinforcementWindow(
  timeOfDaySeconds: number,
  dayType: ServiceDayType,
): boolean {
  if (dayType !== 'weekday') {
    return false;
  }
  const hour = normalizeDaySeconds(timeOfDaySeconds) / 3600;
  return (hour >= 6.5 && hour < 9.0) || (hour >= 14.5 && hour < 18.25);
}
