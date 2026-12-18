import { describe, expect, it } from 'vitest';
import { computeAutoLightingMode, getPassengerDemandMultiplier } from './serviceCalendar';

describe('serviceCalendar (Timetable Calendar & Passenger Demand)', () => {
  it('models higher weekday rush demand than Sunday and late-night periods', () => {
    const weekdayRush = getPassengerDemandMultiplier(7.5 * 3600, 'weekday');
    const sundayMorning = getPassengerDemandMultiplier(7.5 * 3600, 'sunday');
    const lateNight = getPassengerDemandMultiplier(23 * 3600, 'weekday');

    expect(weekdayRush).toBeGreaterThan(1.4);
    expect(weekdayRush).toBeGreaterThan(sundayMorning);
    expect(sundayMorning).toBeGreaterThan(lateNight);
  });

  it('switches automatic lighting cleanly between Day (06:30-20:00) and Night', () => {
    expect(computeAutoLightingMode(5 * 3600)).toBe('night');
    expect(computeAutoLightingMode(8 * 3600)).toBe('day');
    expect(computeAutoLightingMode(19.5 * 3600)).toBe('day');
    expect(computeAutoLightingMode(21 * 3600)).toBe('night');
  });
});
