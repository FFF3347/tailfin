import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  cloudLabAltitudeState,
  cloudLabBackShellFactor,
  cloudLabCottonDensity,
  cloudLabPeakOpacity,
  cloudLabCentreFade,
  cloudLabCentreFadeEndM,
  cloudLabDistanceFade,
  cloudLabEllipsoidQ,
  cloudLabNearFade,
  cloudLabPuffBudget,
  cloudLabScreenScore,
  cloudLabVisibleFraction,
  CLOUD_LAB_BACK_SHELL_ALPHA,
  CLOUD_LAB_DEPTH_SPECS,
  CLOUD_LAB_SEAM_MARGIN_M,
  CLOUD_LAB_MAX_PUFFS,
  CLOUD_LAB_NEAR_FADE_END_M,
  CLOUD_LAB_NEAR_FADE_START_M,
  CLOUD_LAB_PALETTES,
  generateCloudLabLayout,
  wrapCloudLabCoord,
  type CloudLabDepthSpec,
} from '@/atmosphere/cloud-lab/cloud-lab-depth';
import { createCloudLabObjects } from '@/atmosphere/cloud-lab/cloud-lab-objects';
import {
  lightingForSunElevation,
  MANUAL_PRESETS,
  presetForWeather,
  type CloudLabFamily,
} from '@/atmosphere/cloud-lab/cloud-lab-sync';

const FAMILIES = Object.keys(CLOUD_LAB_DEPTH_SPECS) as CloudLabFamily[];
const DEFAULT_CRUISE_M = 1_500;

describe('Cloud Lab preset mapping (profondeur réelle)', () => {
  it('golden cumulus at the default sun keeps the golden passage look', () => {
    const preset = presetForWeather('golden-cumulus', 12, 0.51);
    expect(preset.cloud).toBe('cumulus');
    expect(preset.lighting).toBe('gold');
    expect(preset.label).toBe('cumulus doré');
  });

  it('storms and overcast map to their families, night to moonlight', () => {
    expect(presetForWeather('thunderstorm', 12, 0.8).cloud).toBe('cumulonimbus');
    expect(presetForWeather('imc-storm', 12, 0.9).cloud).toBe('supercell');
    expect(presetForWeather('overcast-rain', 20, 0.9).cloud).toBe('stratocumulus');
    expect(presetForWeather('sky-clear', 40, 0.1).cloud).toBe('cirrus');
    expect(presetForWeather('golden-cumulus', -6, 0.5).lighting).toBe('moon');
    expect(lightingForSunElevation(1, false)).toBe('ember');
    expect(lightingForSunElevation(45, false)).toBe('alpine');
    expect(lightingForSunElevation(12, true)).toBe('storm');
  });

  it('manual presets cover cumulus, sea, deck, storm, night and cirrus', () => {
    expect(MANUAL_PRESETS.map((preset) => preset.id)).toEqual([
      'passage',
      'sea',
      'deck',
      'storm',
      'night',
      'cirrus',
    ]);
    expect(MANUAL_PRESETS.map((preset) => preset.label)).toEqual([
      'passage doré',
      'mer de nuages',
      'stratocumulus bas',
      'orage',
      'nuit mammatus',
      'cirrus fin haut',
    ]);
    for (const preset of MANUAL_PRESETS) {
      expect(CLOUD_LAB_DEPTH_SPECS[preset.cloud]).toBeDefined();
      expect(CLOUD_LAB_PALETTES[preset.lighting]).toBeDefined();
    }
  });
});

describe('Cloud Lab altitude bands', () => {
  it('every band is real, ordered and flyable above and below', () => {
    for (const family of FAMILIES) {
      const spec = CLOUD_LAB_DEPTH_SPECS[family];
      expect(spec.baseM).toBeGreaterThan(0);
      expect(spec.topM).toBeGreaterThan(spec.baseM);
      // Reachable dessus within the 12 000 m cruise ceiling, and
      // dessous above the ground: all three states are flyable.
      expect(spec.topM).toBeLessThan(12_000);
      expect(cloudLabAltitudeState(spec.baseM - 1, spec)).toBe('dessous');
      expect(cloudLabAltitudeState(spec.baseM, spec)).toBe('dedans');
      expect(cloudLabAltitudeState((spec.baseM + spec.topM) / 2, spec)).toBe('dedans');
      expect(cloudLabAltitudeState(spec.topM, spec)).toBe('dedans');
      expect(cloudLabAltitudeState(spec.topM + 1, spec)).toBe('dessus');
    }
  });

  it('default 1 500 m cruise sits in a readable state per preset', () => {
    // Golden cumulus bases just overhead: climb to enter, tops 3 400 m.
    expect(CLOUD_LAB_DEPTH_SPECS.cumulus.baseM).toBe(1_600);
    expect(CLOUD_LAB_DEPTH_SPECS.cumulus.topM).toBe(3_400);
    expect(cloudLabAltitudeState(DEFAULT_CRUISE_M, CLOUD_LAB_DEPTH_SPECS.cumulus)).toBe('dessous');
    // Sea deck below the aircraft, stratocumulus bases overhead,
    // cirrus high above: no preset starts as permanent in-cloud.
    expect(cloudLabAltitudeState(DEFAULT_CRUISE_M, CLOUD_LAB_DEPTH_SPECS.sea)).toBe('dessus');
    expect(cloudLabAltitudeState(DEFAULT_CRUISE_M, CLOUD_LAB_DEPTH_SPECS.stratocumulus)).toBe(
      'dessous',
    );
    expect(cloudLabAltitudeState(DEFAULT_CRUISE_M, CLOUD_LAB_DEPTH_SPECS.cirrus)).toBe('dessous');
    expect(CLOUD_LAB_DEPTH_SPECS.cirrus.baseM).toBeGreaterThan(4_500);
    for (const preset of MANUAL_PRESETS) {
      expect(cloudLabAltitudeState(DEFAULT_CRUISE_M, CLOUD_LAB_DEPTH_SPECS[preset.cloud])).not.toBe(
        'dedans',
      );
    }
  });

  it('distance fade ends before the wrap seam for every family', () => {
    for (const family of FAMILIES) {
      const spec = CLOUD_LAB_DEPTH_SPECS[family];
      expect(spec.fadeStartM).toBeLessThan(spec.fadeEndM);
      expect(spec.fadeEndM).toBeLessThanOrEqual(spec.tileM / 2 - CLOUD_LAB_SEAM_MARGIN_M);
      expect(cloudLabDistanceFade(spec.fadeStartM, spec.fadeStartM, spec.fadeEndM)).toBe(1);
      expect(cloudLabDistanceFade(spec.fadeEndM, spec.fadeStartM, spec.fadeEndM)).toBe(0);
      expect(cloudLabDistanceFade(spec.tileM / 2, spec.fadeStartM, spec.fadeEndM)).toBe(0);
    }
  });

  it('B2 seam: centre fade is 0 at the seam for every puff, worst fragment included', () => {
    for (const family of FAMILIES) {
      const spec = CLOUD_LAB_DEPTH_SPECS[family];
      for (const puff of generateCloudLabLayout(spec)) {
        // Closest the centre can be when its anchor swaps copy:
        // tile/2 along the wrapping axis, offset toward camera.
        const seamCentreM = spec.tileM / 2 - puff.offsetMagM;
        expect(cloudLabCentreFadeEndM(spec, puff.offsetMagM)).toBeLessThanOrEqual(
          seamCentreM - CLOUD_LAB_SEAM_MARGIN_M + 0.001,
        );
        // Uniform per-instance fade: centre AND every fragment
        // (even the one a full radius closer) share this factor.
        expect(cloudLabCentreFade(seamCentreM, spec, puff.offsetMagM)).toBe(0);
        expect(cloudLabCentreFade(seamCentreM + 5_000, spec, puff.offsetMagM)).toBe(0);
      }
    }
    // Regression proof: the old per-fragment fade was still ≈ 1 on
    // the closest fragment of seam-crossing sea/cirrus puffs.
    for (const family of ['sea', 'cirrus', 'cumulus'] as const) {
      const spec = CLOUD_LAB_DEPTH_SPECS[family];
      const worstOld = Math.max(
        ...generateCloudLabLayout(spec).map((puff) =>
          cloudLabDistanceFade(
            Math.max(0, spec.tileM / 2 - puff.offsetMagM - Math.max(puff.scaleX, puff.scaleZ)),
            spec.fadeStartM,
            spec.fadeEndM,
          ),
        ),
      );
      expect(worstOld).toBeGreaterThan(0.5);
    }
    // Central lobes keep the full horizon; offset lobes fade earlier.
    const cumulus = CLOUD_LAB_DEPTH_SPECS.cumulus;
    expect(cloudLabCentreFadeEndM(cumulus, 0)).toBe(cumulus.fadeEndM);
    expect(cloudLabCentreFade(5_000, cumulus, 1_200)).toBe(1);
  });
});

describe('Cloud Lab anchored field wrap', () => {
  it('wraps to the copy nearest the camera, within half a tile', () => {
    let samples = 0;
    for (const tileM of [30_000, 32_000, 40_000]) {
      for (let local = 0; local < tileM; local += 997) {
        for (let camera = -95_000; camera <= 95_000; camera += 7_919) {
          const wrapped = wrapCloudLabCoord(local, camera, tileM);
          samples++;
          expect(Math.abs(wrapped - camera)).toBeLessThanOrEqual(tileM / 2 + 0.001);
          // Periodic in both inputs: flying a whole tile further
          // reproduces the same field, no accumulation or jump.
          expect(wrapCloudLabCoord(local + tileM, camera, tileM)).toBeCloseTo(wrapped);
          expect(wrapCloudLabCoord(local, camera + tileM, tileM)).toBeCloseTo(wrapped + tileM);
        }
      }
    }
    expect(samples).toBeGreaterThan(2_000);
  });

  it('clusters pass behind the aircraft instead of following the heading', () => {
    // A cluster at local x = 2 000 in a 26 km tile: ahead of a
    // camera at 0, behind it after flying 6 km past, then re-enters
    // far ahead only after the wrap, beyond the fade.
    const tileM = CLOUD_LAB_DEPTH_SPECS.cumulus.tileM;
    expect(wrapCloudLabCoord(2_000, 0, tileM)).toBe(2_000);
    expect(wrapCloudLabCoord(2_000, 6_000, tileM)).toBe(2_000);
    expect(wrapCloudLabCoord(2_000, 6_000, tileM) - 6_000).toBeLessThan(0);
    // Re-entry happens at half a tile ahead (13 000 m), beyond the
    // 12 700 m fade end: the copy swap is fully faded out.
    const fadeEndM = CLOUD_LAB_DEPTH_SPECS.cumulus.fadeEndM;
    expect(Math.abs(wrapCloudLabCoord(2_000, 14_999, tileM) - 14_999)).toBeGreaterThan(fadeEndM);
    expect(wrapCloudLabCoord(2_000, 15_001, tileM) - 15_001).toBeGreaterThan(fadeEndM);
  });
});

describe('Cloud Lab puff layout and coverage', () => {
  it('instance budget stays within one mobile instanced draw', () => {
    for (const family of FAMILIES) {
      const budget = cloudLabPuffBudget(CLOUD_LAB_DEPTH_SPECS[family]);
      expect(budget).toBeLessThanOrEqual(400);
      expect(budget).toBeLessThanOrEqual(CLOUD_LAB_MAX_PUFFS);
      expect(generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS[family])).toHaveLength(budget);
    }
    expect(cloudLabPuffBudget(CLOUD_LAB_DEPTH_SPECS.cumulus)).toBe(343);
  });

  it('layout is deterministic and puff centres stay inside the band', () => {
    for (const family of FAMILIES) {
      const spec = CLOUD_LAB_DEPTH_SPECS[family];
      const first = generateCloudLabLayout(spec);
      const second = generateCloudLabLayout(spec);
      expect(second).toEqual(first);
      for (const puff of first) {
        expect(puff.yM).toBeGreaterThanOrEqual(spec.baseM);
        expect(puff.yM).toBeLessThanOrEqual(spec.topM);
        // B3 strict containment: full vertical extent inside the
        // announced band, so dessous/dedans/dessus are true.
        expect(puff.yM - puff.scaleY).toBeGreaterThanOrEqual(spec.baseM - 0.001);
        expect(puff.yM + puff.scaleY).toBeLessThanOrEqual(spec.topM + 0.001);
        expect(puff.offsetMagM).toBeCloseTo(Math.hypot(puff.offsetX, puff.offsetZ));
        expect(puff.horizontalScaleM).toBeCloseTo(Math.sqrt(puff.scaleX * puff.scaleZ));
        expect(puff.clusterX).toBeGreaterThanOrEqual(0);
        expect(puff.clusterX).toBeLessThan(spec.tileM);
        expect(puff.clusterZ).toBeGreaterThanOrEqual(0);
        expect(puff.clusterZ).toBeLessThan(spec.tileM);
        expect(puff.scaleX).toBeGreaterThan(0);
        expect(puff.scaleY).toBeGreaterThan(0);
        expect(puff.seed).toBeGreaterThanOrEqual(0);
        expect(puff.seed).toBeLessThan(1);
      }
    }
  });

  it('coverage is the visible cluster fraction, stratified', () => {
    expect(cloudLabVisibleFraction(0)).toBe(0);
    expect(cloudLabVisibleFraction(0.51)).toBeCloseTo(0.51);
    expect(cloudLabVisibleFraction(1)).toBe(1);
    expect(cloudLabVisibleFraction(1.4)).toBe(1);
    expect(cloudLabVisibleFraction(-0.2)).toBe(0);
    expect(cloudLabVisibleFraction(Number.NaN)).toBe(0);
    for (const family of FAMILIES) {
      const spec: CloudLabDepthSpec = CLOUD_LAB_DEPTH_SPECS[family];
      const layout = generateCloudLabLayout(spec);
      const ranks = [...new Set(layout.map((puff) => puff.rank))];
      expect(ranks).toHaveLength(spec.grid * spec.grid);
      let previous = -1;
      for (const coverage of [0, 0.25, 0.51, 0.75, 1]) {
        const visible = ranks.filter((rank) => rank <= cloudLabVisibleFraction(coverage)).length;
        expect(visible).toBeGreaterThanOrEqual(previous);
        expect(Math.abs(visible - coverage * ranks.length)).toBeLessThanOrEqual(1);
        previous = visible;
      }
    }
  });

  it('B3 spawn truth: 1 500 m is really below cumulus, really above the sea', () => {
    const cumulus = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS.cumulus);
    expect(Math.min(...cumulus.map((puff) => puff.yM - puff.scaleY))).toBeGreaterThanOrEqual(1_600);
    expect(DEFAULT_CRUISE_M).toBeLessThan(1_600);
    const sea = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS.sea);
    expect(Math.max(...sea.map((puff) => puff.yM + puff.scaleY))).toBeLessThanOrEqual(1_350);
    expect(DEFAULT_CRUISE_M).toBeGreaterThan(1_350);
    // Bases/tops are not one coplanar shelf (seeded clamp inset).
    const bottoms = new Set(cumulus.map((puff) => Math.round(puff.yM - puff.scaleY)));
    expect(bottoms.size).toBeGreaterThan(5);
  });

  it('cumulus clusters are multi-lobe towers, decks are flat and wide', () => {
    const cumulus = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS.cumulus);
    const byCluster = new Map<string, typeof cumulus>();
    for (const puff of cumulus) {
      const key = puff.clusterX + ':' + puff.clusterZ;
      byCluster.set(key, [...(byCluster.get(key) ?? []), puff]);
    }
    expect(byCluster.size).toBe(49);
    for (const lobes of byCluster.values()) {
      expect(lobes).toHaveLength(7);
      const heights = lobes.map((puff) => puff.yM);
      // Centres are clamp-compressed inside the band; the full
      // geometry extent still spans most of 1 600–3 400 m.
      expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(700);
      const extent =
        Math.max(...lobes.map((puff) => puff.yM + puff.scaleY)) -
        Math.min(...lobes.map((puff) => puff.yM - puff.scaleY));
      expect(extent).toBeGreaterThan(1_400);
      expect(extent).toBeLessThanOrEqual(1_800);
    }
    const sea = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS.sea);
    for (const puff of sea) {
      // Flat slabs: much wider than tall, overlapping into a deck.
      expect(puff.scaleX).toBeGreaterThan(puff.scaleY * 3);
    }
    const cirrus = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS.cirrus);
    for (const puff of cirrus) {
      expect(puff.scaleX).toBeGreaterThan(puff.scaleZ * 3);
      expect(puff.yM).toBeGreaterThan(5_000);
    }
  });
});

describe('Cloud Lab traversal fades and palette', () => {
  it('near fade dissolves close fragments, full density past 780 m', () => {
    expect(cloudLabNearFade(0)).toBe(0);
    expect(cloudLabNearFade(CLOUD_LAB_NEAR_FADE_START_M)).toBe(0);
    expect(cloudLabNearFade(CLOUD_LAB_NEAR_FADE_END_M)).toBe(1);
    expect(cloudLabNearFade(2_000)).toBe(1);
    let previous = -1;
    for (let distance = 0; distance <= 1_000; distance += 25) {
      const fade = cloudLabNearFade(distance);
      expect(fade).toBeGreaterThanOrEqual(previous);
      expect(fade).toBeLessThanOrEqual(1);
      previous = fade;
    }
    // Mid-traversal the far shell (~600 m through a tower) is
    // present but still soft, and the entry shell is gone: no
    // permanent whiteout, no grey wall inside the puff.
    expect(cloudLabNearFade(150)).toBeLessThan(0.1);
    expect(cloudLabNearFade(600)).toBeGreaterThan(0.75);
    expect(cloudLabNearFade(600)).toBeLessThan(0.9);
  });

  it('B3 back-shell factor: full inside only, zero far, monotonic ramp', () => {
    expect(cloudLabBackShellFactor(0)).toBe(1);
    expect(cloudLabBackShellFactor(0.95)).toBe(1);
    // A puff merely overhead/alongside (q ≈ 1.3) no longer lays an
    // interior veil over the scene; fully gone by q = 1.5.
    expect(cloudLabBackShellFactor(1.3)).toBeLessThan(0.35);
    expect(cloudLabBackShellFactor(1.5)).toBe(0);
    expect(cloudLabBackShellFactor(4)).toBe(0);
    expect(CLOUD_LAB_BACK_SHELL_ALPHA).toBeLessThanOrEqual(0.25);
    let previous = 2;
    for (let q = 0; q <= 3; q += 0.1) {
      const factor = cloudLabBackShellFactor(q);
      expect(factor).toBeLessThanOrEqual(previous);
      previous = factor;
    }
    const puff = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS.sea)[0]!;
    expect(cloudLabEllipsoidQ(0, 0, 0, puff)).toBe(0);
    // 1 500 m over a sea puff centre: vertically well outside.
    expect(cloudLabEllipsoidQ(0, 1_500 - puff.yM, 0, puff)).toBeGreaterThan(1.4);
  });

  it('quality shedding score is angular size, not distance alone', () => {
    // Huge far deck slab outranks a tiny nearer pouch.
    expect(cloudLabScreenScore(3_400, 12_000)).toBeGreaterThan(cloudLabScreenScore(300, 2_000));
    // A traversal puff at the camera always wins.
    expect(cloudLabScreenScore(500, 10)).toBeGreaterThan(cloudLabScreenScore(3_400, 1_000));
  });

  it('golden palette: warm tops over grey-blue bases, dark storm/night', () => {
    const gold = CLOUD_LAB_PALETTES.gold;
    expect(gold.top[0]).toBeGreaterThan(gold.top[2] + 0.4);
    expect(gold.base[2]).toBeGreaterThanOrEqual(gold.base[0]);
    expect(gold.sun[0]).toBeGreaterThan(gold.sun[2]);
    for (const lighting of ['storm', 'moon'] as const) {
      const palette = CLOUD_LAB_PALETTES[lighting];
      expect(Math.max(...palette.top)).toBeLessThan(0.7);
      expect(Math.max(...palette.base)).toBeLessThan(0.3);
    }
  });
});

describe('Cloud Lab cotonneux density (no grain, no veil)', () => {
  it('rim always dissolves to 0, centre stays dense, whatever the billow', () => {
    for (const erosion of [0.25, 0.42, 0.55]) {
      for (const billow of [-1, -0.5, 0, 0.5, 1]) {
        expect(cloudLabCottonDensity(0, billow, erosion)).toBe(0);
        expect(cloudLabCottonDensity(0.05, billow, erosion)).toBeLessThan(0.05);
        expect(cloudLabCottonDensity(1, billow, erosion)).toBeGreaterThan(0.9);
      }
    }
  });

  it('density is a broad smooth body: monotonic in ndv, bounded billow effect', () => {
    for (const billow of [-1, 0, 1]) {
      let previous = -1;
      for (let ndv = 0; ndv <= 1.001; ndv += 0.05) {
        const density = cloudLabCottonDensity(ndv, billow, 0.42);
        expect(density).toBeGreaterThanOrEqual(previous);
        expect(density).toBeLessThanOrEqual(1);
        previous = density;
      }
    }
    // The whole billow swing moves mid-puff density gently (large
    // soft lobes), never the ±0.5 speckle of the old erosion.
    const swing = cloudLabCottonDensity(0.5, 1, 0.42) - cloudLabCottonDensity(0.5, -1, 0.42);
    expect(swing).toBeGreaterThan(0.05);
    expect(swing).toBeLessThan(0.55);
    // Mid-body is translucent: cotton builds by overlap.
    expect(cloudLabCottonDensity(0.5, 0, 0.42)).toBeLessThan(0.55);
  });

  it('one lobe never saturates: peak opacity stays translucent', () => {
    // Golden cumulus at default coverage (density ≈ 1.28) used to
    // reach ≈ 0.95 alpha per puff — any overlap became grey veil.
    const golden = cloudLabPeakOpacity(
      CLOUD_LAB_DEPTH_SPECS.cumulus.opacity,
      presetForWeather('golden-cumulus', 12, 0.51).density,
    );
    expect(golden).toBeGreaterThan(0.45);
    expect(golden).toBeLessThan(0.65);
    for (const family of FAMILIES) {
      expect(cloudLabPeakOpacity(CLOUD_LAB_DEPTH_SPECS[family].opacity, 1.35)).toBeLessThanOrEqual(
        0.64,
      );
    }
    expect(cloudLabPeakOpacity(CLOUD_LAB_DEPTH_SPECS.cirrus.opacity, 1.05)).toBeLessThan(0.3);
    // Three overlapping lobes still build a near-opaque core.
    expect(1 - Math.pow(1 - golden, 3)).toBeGreaterThan(0.9);
  });

  it('golden bases are lifted luminous blue-grey, not flat grey', () => {
    const gold = CLOUD_LAB_PALETTES.gold;
    expect(gold.base[0]).toBeGreaterThanOrEqual(0.35);
    expect(gold.base[2]).toBeGreaterThan(gold.base[0]);
    expect(gold.top[0]).toBeGreaterThan(gold.top[2] + 0.4);
  });
});

describe('Cloud Lab objects in the scene (runtime)', () => {
  const golden = presetForWeather('golden-cumulus', 12, 0.51);

  it('draws instanced puffs around the camera, coverage-gated', () => {
    const scene = new THREE.Scene();
    const objects = createCloudLabObjects(scene);
    expect(scene.children).toContain(objects.group);
    const stats = objects.update({
      cameraPos: { x: 0, y: DEFAULT_CRUISE_M, z: 0 },
      preset: golden,
      coverage: 0.51,
      sunElevationDeg: 12,
      sunAzimuthDeg: 318,
      elapsedSeconds: 0,
      qualityFraction: 1,
    });
    expect(stats.totalPuffs).toBe(343);
    expect(stats.visibleClusters).toBe(25);
    expect(stats.totalClusters).toBe(49);
    expect(stats.drawn).toBeGreaterThan(40);
    expect(stats.drawn).toBeLessThanOrEqual(343);
    expect(stats.spec.baseM).toBe(1_600);

    const clear = objects.update({
      cameraPos: { x: 0, y: DEFAULT_CRUISE_M, z: 0 },
      preset: golden,
      coverage: 0,
      sunElevationDeg: 12,
      sunAzimuthDeg: 318,
      elapsedSeconds: 1,
      qualityFraction: 1,
    });
    expect(clear.drawn).toBe(0);
    expect(clear.visibleClusters).toBe(0);
    objects.dispose();
    expect(scene.children).not.toContain(objects.group);
  });

  it('field follows by wrap over long flights and quality sheds far puffs', () => {
    const scene = new THREE.Scene();
    const objects = createCloudLabObjects(scene);
    const at = (x: number, qualityFraction: number, elapsedSeconds: number) =>
      objects.update({
        cameraPos: { x, y: 2_500, z: -x * 0.5 },
        preset: golden,
        coverage: 1,
        sunElevationDeg: 12,
        sunAzimuthDeg: 318,
        elapsedSeconds,
        qualityFraction,
      });
    const start = at(0, 1, 0);
    const far = at(250_000, 1, 10);
    // Same anchored field after 250 km: still populated, never empty.
    expect(start.drawn).toBeGreaterThan(100);
    expect(far.drawn).toBeGreaterThan(100);
    const shed = at(250_000, 0.55, 11);
    expect(shed.drawn).toBeLessThan(far.drawn);
    expect(shed.drawn).toBeGreaterThan(40);
    objects.dispose();
  });

  it('B1 origin rebase: matrices invariant under a 30 km shift', () => {
    const scene = new THREE.Scene();
    const objects = createCloudLabObjects(scene);
    const frontMesh = objects.group.children.find(
      (child) => child.name === 'CloudLabPuffs',
    ) as THREE.InstancedMesh;
    const input = (x: number, z: number) => ({
      cameraPos: { x, y: DEFAULT_CRUISE_M, z },
      preset: golden,
      coverage: 1,
      sunElevationDeg: 12,
      sunAzimuthDeg: 318,
      elapsedSeconds: 5,
      qualityFraction: 1,
    });
    const before = objects.update(input(1_000, -2_000));
    const matricesBefore = Float32Array.from(frontMesh.instanceMatrix.array);
    const shiftX = 30_000;
    const shiftZ = -17_500;
    objects.shiftOrigin(shiftX, shiftZ);
    // Same elapsed: no drift integration, camera translated by
    // (−shiftX, −shiftZ) exactly like create-flight does.
    const after = objects.update(input(1_000 - shiftX, -2_000 - shiftZ));
    expect(after.drawn).toBe(before.drawn);
    expect(after.backShells).toBe(before.backShells);
    for (let instance = 0; instance < before.drawn; instance++) {
      for (let element = 0; element < 16; element++) {
        const index = instance * 16 + element;
        const expected =
          matricesBefore[index]! - (element === 12 ? shiftX : element === 14 ? shiftZ : 0);
        expect(Math.abs(frontMesh.instanceMatrix.array[index]! - expected)).toBeLessThan(0.05);
      }
    }
    objects.dispose();
  });

  it('aPuffCentre tracks the instance translation, geometry is the unit sphere', () => {
    // Garde-fou for the positionLocal blocker: billow/topness read
    // positionGeometry (pre-instance, radius 1) and the vertex dent
    // shrinks toward aPuffCentre. If the centre attribute ever
    // desyncs from the instance matrix (sort order, rebase, wrap),
    // the dent would drag vertices toward a stale centre — this
    // pins them together far from the origin, where an
    // origin-relative dent would be off by kilometres.
    const scene = new THREE.Scene();
    const objects = createCloudLabObjects(scene);
    const stats = objects.update({
      cameraPos: { x: 123_000, y: DEFAULT_CRUISE_M, z: -45_000 },
      preset: golden,
      coverage: 1,
      sunElevationDeg: 12,
      sunAzimuthDeg: 318,
      elapsedSeconds: 3,
      qualityFraction: 1,
    });
    expect(stats.drawn).toBeGreaterThan(40);
    for (const name of ['CloudLabPuffs', 'CloudLabPuffInteriors']) {
      const mesh = objects.group.children.find(
        (child) => child.name === name,
      ) as THREE.InstancedMesh;
      const centre = mesh.geometry.getAttribute('aPuffCentre') as THREE.InstancedBufferAttribute;
      expect(centre).toBeDefined();
      expect(centre.itemSize).toBe(3);
      for (let instance = 0; instance < mesh.count; instance++) {
        // Centre attribute == instance-matrix translation, exactly
        // the same floats writeInstance composed.
        expect(centre.array[instance * 3]).toBe(mesh.instanceMatrix.array[instance * 16 + 12]);
        expect(centre.array[instance * 3 + 1]).toBe(mesh.instanceMatrix.array[instance * 16 + 13]);
        expect(centre.array[instance * 3 + 2]).toBe(mesh.instanceMatrix.array[instance * 16 + 14]);
        // Centre altitude inside the announced band: the dent can
        // only shrink the offset from here, never leave the band.
        expect(centre.array[instance * 3 + 1]).toBeGreaterThanOrEqual(stats.spec.baseM);
        expect(centre.array[instance * 3 + 1]).toBeLessThanOrEqual(stats.spec.topM);
      }
      // positionGeometry domain really is the unit sphere the
      // billow frequency (≈3.4–4.5 rad/unit) and topness assume.
      const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      let maxRadius = 0;
      for (let vertex = 0; vertex < position.count; vertex++) {
        const radius = Math.hypot(
          position.array[vertex * 3]!,
          position.array[vertex * 3 + 1]!,
          position.array[vertex * 3 + 2]!,
        );
        maxRadius = Math.max(maxRadius, radius);
        expect(radius).toBeLessThanOrEqual(1.0001);
      }
      expect(maxRadius).toBeGreaterThan(0.99);
    }
    objects.dispose();
  });

  it('B3 interior shells only for near puffs, never from far above', () => {
    const scene = new THREE.Scene();
    const objects = createCloudLabObjects(scene);
    // Camera at a cumulus puff centre: its back shell is drawn.
    const puff = generateCloudLabLayout(CLOUD_LAB_DEPTH_SPECS.cumulus)[0]!;
    const inside = objects.update({
      cameraPos: { x: puff.clusterX + puff.offsetX, y: puff.yM, z: puff.clusterZ + puff.offsetZ },
      preset: golden,
      coverage: 1,
      sunElevationDeg: 12,
      sunAzimuthDeg: 318,
      elapsedSeconds: 0,
      qualityFraction: 1,
    });
    expect(inside.backShells).toBeGreaterThanOrEqual(1);
    expect(inside.backShells).toBeLessThanOrEqual(inside.drawn);
    // Cirrus band 3.7 km overhead: no interior shell at all.
    const cirrus = MANUAL_PRESETS.find((preset) => preset.id === 'cirrus')!;
    const far = objects.update({
      cameraPos: { x: 0, y: DEFAULT_CRUISE_M, z: 0 },
      preset: cirrus,
      coverage: 1,
      sunElevationDeg: 12,
      sunAzimuthDeg: 318,
      elapsedSeconds: 1,
      qualityFraction: 1,
    });
    expect(far.drawn).toBeGreaterThan(0);
    expect(far.backShells).toBe(0);
    objects.dispose();
  });

  it('every manual preset builds and draws at the default cruise', () => {
    const scene = new THREE.Scene();
    const objects = createCloudLabObjects(scene);
    MANUAL_PRESETS.forEach((preset, index) => {
      const stats = objects.update({
        cameraPos: { x: index * 3_000, y: DEFAULT_CRUISE_M, z: 0 },
        preset,
        coverage: 0.51,
        sunElevationDeg: 12,
        sunAzimuthDeg: 318,
        elapsedSeconds: index,
        qualityFraction: 1,
      });
      expect(stats.drawn).toBeGreaterThan(20);
      expect(stats.drawn).toBeLessThanOrEqual(CLOUD_LAB_MAX_PUFFS);
    });
    objects.dispose();
  });
});

describe('Cloud Lab profondeur réelle wiring', () => {
  const sky = readFileSync('src/atmosphere/cloud-lab/cloud-lab-sky.ts', 'utf8');
  const objects = readFileSync('src/atmosphere/cloud-lab/cloud-lab-objects.ts', 'utf8');
  const flight = readFileSync('src/app/create-flight.ts', 'utf8');
  const atmosphere = readFileSync('src/atmosphere/atmosphere-system.ts', 'utf8');

  it('shows the lot badge, DIAG depth readout and manual toggle', () => {
    expect(sky).toContain('+ Cloud Lab vol réel · cotonneux');
    expect(sky).toContain('DIAG Cloud Lab');
    expect(sky).toContain('FPS vol');
    expect(sky).toContain('base ');
    expect(sky).toContain('sommet ');
    expect(sky).toContain('avion ');
    expect(sky).toContain('instances visibles ');
    expect(sky).toContain('cloudLabAltitudeState(');
    expect(sky).toContain('repli ciel Tailfin');
    expect(sky).toContain('En mobilité');
    expect(sky).toContain('Tactile');
    expect(sky).not.toContain('sur iPhone');
    expect(flight).not.toContain('sur iPhone');
  });

  it('no external canvas, no veil, no vendored engine in the flight path', () => {
    for (const source of [sky, objects, flight]) {
      expect(source).not.toContain('cloud-lab-test/engine');
      expect(source).not.toContain('createCloudLabVeil');
      expect(source).not.toContain('webglcontextlost');
    }
    expect(flight).not.toContain('setClearColor(0x000000, 0)');
    expect(flight).toContain("cloud-lab') !== '0'");
    expect(flight).toContain('setCloudLabObjectsActive');
    expect(flight).toContain('aircraftAltitudeM: subject.position.y');
  });

  it('objects are depth-tested in-scene with near-fragment fade', () => {
    expect(objects).toContain('new THREE.InstancedMesh(');
    expect(objects).toContain('depthTest: true');
    expect(objects).toContain('depthWrite: false');
    expect(objects).toContain('length(positionView)');
    expect(objects).toContain('CLOUD_LAB_NEAR_FADE_START_M');
    expect(objects).toContain('wrapCloudLabCoord(');
    expect(objects).toContain('scene.add(group)');
    // B1 rebase forwarded, B2 centre fade via attribute (no
    // per-fragment distance fade), B3 near-only BackSide shell.
    expect(flight).toContain('cloudLab.shiftOrigin(rebase.shiftX, rebase.shiftZ)');
    expect(sky).toContain('objects?.shiftOrigin(shiftX, shiftZ)');
    expect(objects).toContain('cloudLabCentreFade(');
    expect(objects).toContain('aPuffData');
    expect(objects).not.toContain('uFadeEndM');
    expect(objects).toContain('THREE.BackSide');
    expect(objects).toContain('THREE.FrontSide');
    expect(objects).not.toContain('THREE.DoubleSide');
    expect(sky).toContain('coques int.');
    // Cotonneux: low-frequency billow only — no high-frequency
    // erosion term, no hash/dither grain, inward vertex billow,
    // translucent single lobes.
    expect(objects).toContain('billowNode');
    expect(objects).toContain('material.positionNode');
    expect(objects).toContain('cloudLabPeakOpacity(');
    expect(objects).not.toContain('9.1');
    expect(objects).not.toContain('8.3');
    expect(objects).not.toContain('hash(');
    expect(objects).not.toContain('fract(');
    // Pooled frame records, screen-size shedding.
    expect(objects).not.toContain('placed.push');
    expect(objects).not.toContain('placed.slice');
    expect(objects).toContain('cloudLabScreenScore(');
  });

  it('billow/topness use unit-sphere positionGeometry, dent is centre-relative', () => {
    // Reviewer blocker garde-fou: three TSL positionLocal is
    // POST-instance (instanceMatrix × position, metres, puff
    // centre included) and positionNode runs after instancing.
    // Reading it as unit-sphere coordinates caused per-metre
    // billow grain, saturated topness and a dent toward the world
    // origin. Pin the coordinate spaces in source, comments
    // stripped so only code counts.
    const code = objects.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    // Billow domain and topness up-ness: pre-instance unit sphere.
    expect(code).toContain('positionGeometry.mul(1.15)');
    expect(code).toContain('positionGeometry.y.mul(0.5).add(0.5)');
    // Dent: centre + (post-instance vertex − centre) × (1 − dent),
    // centre carried by its own instanced attribute.
    expect(code).toContain("geometry.setAttribute('aPuffCentre', centreAttribute)");
    expect(code).toContain('const offsetFromCentre = positionLocal.sub(puffCentre)');
    expect(code).toContain('return puffCentre.add(offsetFromCentre.mul(float(1).sub(dent)))');
    expect(code).toContain('shell.centreAttribute.setXYZ(index, record.x, puff.yM, record.z)');
    // The three blocker patterns, banned outright.
    expect(code).not.toContain('positionLocal.mul(1.15)');
    expect(code).not.toContain('positionLocal.y');
    expect(code).not.toContain('positionLocal.mul(float(1).sub(dent))');
    // positionLocal may appear in code exactly twice: the import
    // and the centre-relative offset. Any new use must re-prove
    // its coordinate space and update this count deliberately.
    expect(code.match(/positionLocal/g)).toHaveLength(2);
    // positionGeometry exactly three times: import, billow, topness.
    expect(code.match(/positionGeometry/g)).toHaveLength(3);
  });

  it('native dome stays visible, only lightweight clouds hide', () => {
    expect(atmosphere).toContain('setCloudLabObjectsActive(active)');
    expect(atmosphere).toContain('lightweightClouds.group.visible = lightweightWanted && !active');
    expect(atmosphere).not.toContain('skyDome.visible = !active');
    expect(atmosphere).not.toContain('setExternalSkyActive');
  });
});
