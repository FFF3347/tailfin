[Reading 53 lines from start (total: 53 lines, 0 remaining)]

import { describe, expect, it } from 'vitest';
import { resolveTileRuntimeBudget } from '@/world/streaming/tile-streamer';
import { createGlobalGeoTransform } from '@/world/geo-math';
import { detailProfile, tileLayout } from '@/world/streaming/tile-layout';
import { FAR_WINDOW_METERS, MID_WINDOW_METERS } from '@/world/world-constants';

describe('terrain runtime memory budget', () => {
  it('limits concurrent requests and decoded caches on compact touch screens', () => {
    expect(
      resolveTileRuntimeBudget({ maxTouchPoints: 5, viewportWidth: 390, viewportHeight: 844 }),
    ).toEqual({
      maxConcurrentRequests: 8,
      demCacheEntries: 320,
      colorCacheEntries: 1280,
    });
  });

  it('keeps the initial Pau flight tile set inside the compact cache budget', () => {
    const budget = resolveTileRuntimeBudget({
      maxTouchPoints: 5,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    const geo = createGlobalGeoTransform(43.2951, -0.3708);
    const count = (width: number, zoom: number) =>
      (Math.ceil(width * geo.normPerMeter * 2 ** zoom) + 1) ** 2;

    for (const altitude of [4_000, 6_000, 12_000]) {
      const layout = tileLayout(geo, detailProfile(altitude));
      const dem =
        count(FAR_WINDOW_METERS, layout.far - 1) +
        count(FAR_WINDOW_METERS, layout.far) +
        count(MID_WINDOW_METERS, layout.mid) +
        count(detailProfile(altitude).window, layout.detail);
      let imagery = dem + count(MID_WINDOW_METERS, layout.midColor);
      for (let zoom = layout.detail + 1; zoom <= layout.detailColor; zoom++)
        imagery += count(detailProfile(altitude).window, zoom);
      expect(dem).toBeLessThan(budget.demCacheEntries);
      expect(imagery).toBeLessThan(budget.colorCacheEntries);
    }
  });

  it('keeps the full-resolution desktop cache budget', () => {
    const budget = resolveTileRuntimeBudget({
      maxTouchPoints: 0,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    expect(budget.maxConcurrentRequests).toBe(24);
    expect(budget.demCacheEntries).toBe(896);
    expect(budget.colorCacheEntries).toBe(1600);
  });
});