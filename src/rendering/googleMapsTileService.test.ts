import { describe, expect, it } from 'vitest';
import {
  GoogleMapsTileService,
  computeGoogleTileCoverageForLocalRect,
} from './googleMapsTileService';

describe('GoogleMapsTileService (Optional Live Satellite Ground Layer)', () => {
  it('computes valid Zoom 17 Web Mercator slippy tile coverage for Central Gera / Gera Arcaden', () => {
    const cov = computeGoogleTileCoverageForLocalRect(-500, 0, -500, 0, 17);
    expect(cov.zoom).toBe(17);
    expect(cov.maxTx).toBeGreaterThanOrEqual(cov.minTx);
    expect(cov.maxTy).toBeGreaterThanOrEqual(cov.minTy);
    // Zoom 17 around 12.08° E, 50.88° N -> tx ~ 69934, ty ~ 43934
    expect(cov.minTx).toBeGreaterThan(69800);
    expect(cov.minTx).toBeLessThan(70100);
    expect(cov.minTy).toBeGreaterThan(43800);
    expect(cov.minTy).toBeLessThan(44100);
  });

  it('falls back cleanly with zero errors when disabled or no API key is configured', async () => {
    const service = new GoogleMapsTileService();
    const offSnap = await service.configure(false, '');
    expect(offSnap.status).toBe('off');
    expect(offSnap.attributionText).toBe('');

    const noKeySnap = await service.configure(true, '   ');
    expect(noKeySnap.status).toBe('no_key');
    expect(service.isActive()).toBe(false);
  });
});
