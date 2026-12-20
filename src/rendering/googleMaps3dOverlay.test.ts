import { describe, expect, it } from 'vitest';
import {
  classifyGoogleMapsJsError,
  localHeadingToGeographicDeg,
} from './googleMaps3dOverlay';

describe('GoogleMaps3dOverlay coordinate heading conversion & error classification', () => {
  it('maps UTM32N cardinal headings to true geographic compass headings near Gera (~2.4 deg convergence)', () => {
    const northDeg = localHeadingToGeographicDeg(0, 0, 0);
    // Gera is ~3.08 deg East of UTM32N central meridian (9 deg E) -> UTM Grid North is slightly west of True North (~357.6 deg)
    expect(northDeg > 356 || northDeg < 4).toBe(true);

    const eastDeg = localHeadingToGeographicDeg(0, 0, Math.PI / 2);
    expect(eastDeg).toBeGreaterThan(86);
    expect(eastDeg).toBeLessThan(94);

    const southDeg = localHeadingToGeographicDeg(0, 0, Math.PI);
    expect(southDeg).toBeGreaterThan(176);
    expect(southDeg).toBeLessThan(184);

    const westDeg = localHeadingToGeographicDeg(0, 0, -Math.PI / 2);
    expect(westDeg).toBeGreaterThan(266);
    expect(westDeg).toBeLessThan(274);
  });

  it('classifies Google Maps JavaScript API errors into actionable German messages', () => {
    expect(classifyGoogleMapsJsError(['Google Maps JavaScript API error: ApiNotActivatedMapError'])).toContain(
      'Maps JavaScript API',
    );
    expect(classifyGoogleMapsJsError(['InvalidKeyMapError'])).toContain('ungültig');
    expect(classifyGoogleMapsJsError(['BillingNotEnabledMapError'])).toContain('Abrechnungskonto');
    expect(classifyGoogleMapsJsError(['RefererNotAllowedMapError'])).toContain('Referrer');
  });
});
