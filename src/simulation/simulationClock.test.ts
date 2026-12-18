import { describe, expect, it } from 'vitest';
import {
  advanceSimulationClock,
  createSimulationClock,
  formatTimeOfDay,
  getEffectiveSpeedMultiplier,
  setSimulationSpeed,
  toggleSimulationPaused,
} from './simulationClock';

describe('simulationClock', () => {
  it('supports pause and 1x/2x/5x/10x time scaling deterministically', () => {
    const clock = createSimulationClock(8 * 3600);
    expect(formatTimeOfDay(clock.timeOfDaySeconds)).toBe('08:00:00');
    expect(getEffectiveSpeedMultiplier(clock)).toBe(1);

    expect(advanceSimulationClock(clock, 0.2)).toBeCloseTo(0.2, 6);
    setSimulationSpeed(clock, 5);
    expect(advanceSimulationClock(clock, 0.2)).toBeCloseTo(1.0, 6);
    expect(clock.elapsedSimSeconds).toBeCloseTo(1.2, 6);

    expect(toggleSimulationPaused(clock)).toBe(true);
    expect(getEffectiveSpeedMultiplier(clock)).toBe(0);
    expect(advanceSimulationClock(clock, 0.2)).toBe(0);

    setSimulationSpeed(clock, 10);
    expect(clock.paused).toBe(false);
    expect(advanceSimulationClock(clock, 0.1)).toBeCloseTo(1.0, 6);
  });

  it('wraps time of day cleanly past midnight', () => {
    const clock = createSimulationClock(23 * 3600 + 59 * 60 + 59);
    setSimulationSpeed(clock, 10);
    advanceSimulationClock(clock, 0.2); // +2 seconds -> 00:00:01
    expect(formatTimeOfDay(clock.timeOfDaySeconds)).toBe('00:00:01');
  });
});
