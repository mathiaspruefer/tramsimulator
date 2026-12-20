import { describe, expect, it } from 'vitest';
import { computeGoogleOrbitEyeLocal } from './googleNightLightsCompositor';

describe('GoogleNightLightsCompositor camera reconstruction', () => {
  it('places the eye opposite the true-north heading, accounting for grid convergence', () => {
    // Heading 0 (looking true north), tilt 60, range 200 -> eye is south of target and above it
    const eye = computeGoogleOrbitEyeLocal(0, 10, 0, 200, 60, 0);
    expect(eye.y).toBeCloseTo(10 + 200 * Math.cos((60 * Math.PI) / 180), 3);
    expect(eye.z).toBeLessThan(-160);
    // ~2.4 deg meridian convergence near Gera -> small but non-zero east/west offset
    expect(Math.abs(eye.x)).toBeGreaterThan(2);
    expect(Math.abs(eye.x)).toBeLessThan(15);
    // Horizontal distance stays range * sin(tilt)
    expect(Math.hypot(eye.x, eye.z)).toBeCloseTo(200 * Math.sin((60 * Math.PI) / 180), 3);
  });

  it('looks straight down at tilt 0', () => {
    const eye = computeGoogleOrbitEyeLocal(100, 0, -50, 500, 0, 90);
    expect(eye.x).toBeCloseTo(100, 6);
    expect(eye.z).toBeCloseTo(-50, 6);
    expect(eye.y).toBeCloseTo(500, 6);
  });
});
