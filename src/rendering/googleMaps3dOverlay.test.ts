import { describe, expect, it } from 'vitest';
import {
  buildOrientedRectCoords,
  classifyGoogleMapsJsError,
  localHeadingToGeographicDeg,
  resolveGoogle3dTramAltitudeMode,
  resolveGoogle3dTramLightsOn,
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

  it('resolves per-tram Google 3D lights from driver switch override before automatic day/night state', () => {
    // AI trams (no override) follow day/night automatically
    expect(resolveGoogle3dTramLightsOn(false, undefined)).toBe(false);
    expect(resolveGoogle3dTramLightsOn(true, undefined)).toBe(true);

    // Driver light switch ON works during both day and night
    expect(resolveGoogle3dTramLightsOn(false, true)).toBe(true);
    expect(resolveGoogle3dTramLightsOn(true, true)).toBe(true);

    // Driver light switch OFF turns off interior + front/rear lights even at night
    expect(resolveGoogle3dTramLightsOn(false, false)).toBe(false);
    expect(resolveGoogle3dTramLightsOn(true, false)).toBe(false);
  });

  it('builds closed WGS84 platform rectangles at the requested altitude for Google 3D mode', () => {
    const ring = buildOrientedRectCoords(0, 0, 0, 1, 1, 0, 2.4, 36.0, 0.44);
    expect(ring.length).toBe(5);
    expect(ring[0]).toEqual(ring[4]);
    for (const pt of ring) {
      expect(pt.altitude).toBe(0.44);
      expect(Number.isFinite(pt.lat)).toBe(true);
      expect(Number.isFinite(pt.lng)).toBe(true);
    }
  });

  it('uses ABSOLUTE elevation on streets and RELATIVE_TO_MESH only on Weiße Elster bridges', () => {
    // Street / tree-lined avenue in Central Gera & Lusan -> bare-earth ABSOLUTE elevation
    expect(resolveGoogle3dTramAltitudeMode(0, 0)).toBe('ABSOLUTE');
    expect(resolveGoogle3dTramAltitudeMode(-200, -2500)).toBe('ABSOLUTE');

    // Debschwitz & Zwötzen Weiße Elster bridge decks -> mesh clamping
    expect(resolveGoogle3dTramAltitudeMode(-353.7, -998.8)).toBe('RELATIVE_TO_MESH');
    expect(resolveGoogle3dTramAltitudeMode(305.1, -3387.3)).toBe('RELATIVE_TO_MESH');

    // Just outside the bridge span -> back to ABSOLUTE
    expect(resolveGoogle3dTramAltitudeMode(-353.7, -940.0)).toBe('ABSOLUTE');
  });
});
