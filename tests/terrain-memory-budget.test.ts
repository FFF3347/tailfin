import { describe, expect, it } from 'vitest';
import { resolveTileRuntimeBudget } from '@/world/streaming/tile-streamer';
import { tileFetchPriority } from '@/world/streaming/tile-scheduler';
import { createGlobalGeoTransform } from '@/world/geo-math';
import {
  detailProfile,
  detailProfileWithHysteresis,
  tileLayout,
} from '@/world/streaming/tile-layout';
import { FAR_WINDOW_METERS, MID_WINDOW_METERS, resolveAtlasSizes } from '@/world/world-constants';

describe('terrain runtime memory budget', () => {
  it('limits concurrent requests and decoded caches on compact touch screens', () => {
    expect(
      resolveTileRuntimeBudget({ maxTouchPoints: 5, viewportWidth: 390, viewportHeight: 844 }),
    ).toEqual({
      maxConcurrentRequests: 2,
      demCacheEntries: 96,
      colorCacheEntries: 256,
    });
  });

  it('halves atlas resolution on Apple mobile only', () => {
    expect(resolveAtlasSizes(true)).toEqual({
      baseDem: 512,
      midDem: 512,
      detailDem: 768,
      baseColor: 1024,
      midColor: 1536,
      detailColor: 1536,
    });
    expect(resolveAtlasSizes(false).detailColor).toBe(4096);
    const apple = resolveAtlasSizes(true);
    const canvasMb =
      ((apple.baseColor ** 2 + apple.midColor ** 2 + apple.detailColor ** 2) * 4) / 1e6;
    expect(canvasMb).toBeLessThan(24);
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
    expect(retainedMb).toBeLessThan(100);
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

  it('fits the reduced-atlas working set into the compact caches over Sydney', () => {
    // Field report: Mach 2+ climb and dive over Sydney painted a checkerboard
    // of sharp rectangles over holes. The full zooms oversample the halved
    // atlases, so the working set thrashed the 256/96 decoded caches and
    // parents were evicted before their children landed.
    const budget = resolveTileRuntimeBudget({
      maxTouchPoints: 5,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    const geo = createGlobalGeoTransform(-33.86, 151.21);
    const count = (width: number, zoom: number) =>
      (Math.ceil(width * geo.normPerMeter * 2 ** zoom) + 1) ** 2;

    for (const altitude of [4_000, 6_000, 12_000]) {
      const profile = detailProfile(altitude);
      const full = tileLayout(geo, profile);
      const reduced = tileLayout(geo, profile, true);
      expect(reduced.far).toBe(full.far - 1);
      expect(reduced.mid).toBe(full.mid - 1);
      expect(reduced.detail).toBe(full.detail - 1);
      expect(reduced.detailColor).toBe(full.detailColor - 1);
      expect(reduced.midColor).toBe(reduced.mid);
      expect(new Set(reduced.midColors).size).toBe(reduced.midColors.length);
      expect(new Set(reduced.detailColors).size).toBe(reduced.detailColors.length);

      const dem =
        count(FAR_WINDOW_METERS, reduced.far - 1) +
        count(FAR_WINDOW_METERS, reduced.far) +
        count(MID_WINDOW_METERS, reduced.mid) +
        count(profile.window, reduced.detail);
      let imagery =
        count(FAR_WINDOW_METERS, reduced.far - 1) +
        count(FAR_WINDOW_METERS, reduced.far) +
        count(MID_WINDOW_METERS, reduced.midColor);
      for (let zoom = reduced.detail; zoom <= reduced.detailColor; zoom++)
        imagery += count(profile.window, zoom);
      expect(dem, `DEM at ${altitude} m`).toBeLessThan(budget.demCacheEntries);
      expect(imagery, `imagery at ${altitude} m`).toBeLessThan(budget.colorCacheEntries);
    }
  });

  it('does not flip the detail LOD while porpoising around a switch altitude', () => {
    const high = detailProfile(12_000);
    const low = detailProfile(6_000);
    const close = detailProfile(4_000);
    // Diving through 6 500 m: keep HIGH until clearly below, then LOW.
    expect(detailProfileWithHysteresis(high, 6_400)).toBe(high);
    expect(detailProfileWithHysteresis(high, 6_000)).toBe(low);
    // Climbing back: keep LOW until clearly above, then HIGH.
    expect(detailProfileWithHysteresis(low, 6_800)).toBe(low);
    expect(detailProfileWithHysteresis(low, 7_000)).toBe(high);
    // Same dead band around the 4 500 m close switch.
    expect(detailProfileWithHysteresis(low, 4_400)).toBe(low);
    expect(detailProfileWithHysteresis(low, 4_100)).toBe(close);
    expect(detailProfileWithHysteresis(close, 4_700)).toBe(close);
    expect(detailProfileWithHysteresis(close, 4_900)).toBe(low);
    // Survey footprints keep their exact profile, hysteresis or not.
    expect(detailProfileWithHysteresis(high, 4_000, 350)).toBe(detailProfile(4_000, 350));
  });

  it('fetches parent tiles before finer children, ahead before behind', () => {
    expect(tileFetchPriority(9, 4e10)).toBeLessThan(tileFetchPriority(13, 0));
    expect(tileFetchPriority(13, 1e6)).toBeLessThan(tileFetchPriority(13, 9e6));
  });

  it('keeps the full-resolution desktop cache budget', () => {
    const budget = resolveTileRuntimeBudget({
      maxTouchPoints: 0,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    expect(budget.maxConcurrentRequests).toBe(8);
    expect(budget.demCacheEntries).toBe(896);
    expect(budget.colorCacheEntries).toBe(1600);
  });
});
