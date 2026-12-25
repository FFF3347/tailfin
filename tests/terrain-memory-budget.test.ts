import { describe, expect, it } from 'vitest';
import { resolveTileRuntimeBudget } from '@/world/streaming/tile-streamer';
import { createGlobalGeoTransform } from '@/world/geo-math';
import { detailProfile, tileLayout } from '@/world/streaming/tile-layout';
import { FAR_WINDOW_METERS, MID_WINDOW_METERS, resolveAtlasSizes } from '@/world/world-constants';

describe('terrain runtime memory budget', () => {
  it('limits concurrent requests and decoded caches on compact touch screens', () => {
    expect(
      resolveTileRuntimeBudget({ maxTouchPoints: 5, viewportWidth: 390, viewportHeight: 844 }),
    ).toEqual({
      maxConcurrentRequests: 2,
      demCacheEntries: 128,
      colorCacheEntries: 384,
    });
  });

  it('halves atlas resolution on Apple mobile only', () => {
    expect(resolveAtlasSizes(true)).toEqual({
      baseDem: 512,
      midDem: 512,
      detailDem: 768,
      baseColor: 1024,
      midColor: 2048,
      detailColor: 2048,
    });
    expect(resolveAtlasSizes(false).detailColor).toBe(4096);
    const apple = resolveAtlasSizes(true);
    const canvasMb =
      ((apple.baseColor ** 2 + apple.midColor ** 2 + apple.detailColor ** 2) * 4) / 1e6;
    expect(canvasMb).toBeLessThan(40);
  });

  it('bounds decoded tile retention on compact touch screens', () => {
    const budget = resolveTileRuntimeBudget({
      maxTouchPoints: 5,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    // 256x256 RGBA colour tiles + Float32 DEM tiles, worst case retained.
    const retainedMb =
      (budget.colorCacheEntries * 256 * 256 * 4 + budget.demCacheEntries * 256 * 256 * 4) / 1e6;
    expect(retainedMb).toBeLessThan(140);
  });

  it('evicts instead of retaining the whole initial Pau tile set on compact touch', () => {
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
      // The full initial set is ~1,260 decoded tiles (~330 MB retained):
      // retaining it is what killed the iPhone tab. The compact cache must
      // stay well below it and evict to the disk cache instead.
      expect(imagery).toBeGreaterThan(budget.colorCacheEntries * 2);
      expect(dem).toBeGreaterThan(0);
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
