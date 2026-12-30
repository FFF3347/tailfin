import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  adaptPixelBudget,
  cloudLabAheadEye,
  cloudLabEyeAltitudeKm,
  cloudLabViewFromCamera,
  cloudLabWrapSpanKm,
  CLOUD_LAB_BUDGET,
  CLOUD_LAB_FRAME,
  CLOUD_LAB_SPAN_KM,
  MANUAL_PRESETS,
  reflectCoord,
  isBlanketFamily,
  isOpaqueWebGpuAlphaMode,
  shouldFallbackOnContextLoss,
  lightingForSunElevation,
  presetForWeather,
  quantize,
  SustainedLowFps,
  wrapCloudCoord,
} from '@/atmosphere/cloud-lab/cloud-lab-sync';

const DEG = Math.PI / 180;
// Tailfin world: +X east, +Y up, -Z north.
const NORTH = { x: 0, y: 0, z: -1 };
const EAST = { x: 1, y: 0, z: 0 };
const SOUTH = { x: 0, y: 0, z: 1 };

describe('Cloud Lab camera sync', () => {
  it('maps compass headings to Cloud Lab yaw (0 = north, +90° = east)', () => {
    expect(cloudLabViewFromCamera(NORTH, EAST).yaw).toBeCloseTo(0);
    // Facing east, screen-right is south.
    expect(cloudLabViewFromCamera(EAST, SOUTH).yaw).toBeCloseTo(90 * DEG);
    expect(cloudLabViewFromCamera(SOUTH, { x: -1, y: 0, z: 0 }).yaw).toBeCloseTo(180 * DEG);
  });

  it('level flight has zero pitch and roll', () => {
    const view = cloudLabViewFromCamera(NORTH, EAST);
    expect(view.pitch).toBeCloseTo(0);
    expect(view.roll).toBeCloseTo(0);
  });

  it('pitch follows the camera elevation', () => {
    const forward = { x: 0, y: Math.sin(20 * DEG), z: -Math.cos(20 * DEG) };
    expect(cloudLabViewFromCamera(forward, EAST).pitch).toBeCloseTo(20 * DEG);
  });

  it('right bank is a negative Cloud Lab roll, left bank positive', () => {
    // Banked 30° right heading north: right axis tilts down toward east.
    const rightBank = { x: Math.cos(30 * DEG), y: -Math.sin(30 * DEG), z: 0 };
    expect(cloudLabViewFromCamera(NORTH, rightBank).roll).toBeCloseTo(-30 * DEG);
    const leftBank = { x: Math.cos(30 * DEG), y: Math.sin(30 * DEG), z: 0 };
    expect(cloudLabViewFromCamera(NORTH, leftBank).roll).toBeCloseTo(30 * DEG);
  });

  it('roll stays correct while pitched up in a turn', () => {
    // Heading east, pitched up 10°, banked right 25°: build the basis by
    // rotating level-east axes. right0 = south, up0 tilted back.
    const pitch = 10 * DEG;
    const bank = 25 * DEG;
    const forward = { x: Math.cos(pitch), y: Math.sin(pitch), z: 0 };
    const right0 = SOUTH;
    const up0 = { x: -Math.sin(pitch), y: Math.cos(pitch), z: 0 };
    const right = {
      x: right0.x * Math.cos(bank) - up0.x * Math.sin(bank),
      y: right0.y * Math.cos(bank) - up0.y * Math.sin(bank),
      z: right0.z * Math.cos(bank) - up0.z * Math.sin(bank),
    };
    const view = cloudLabViewFromCamera(forward, right);
    expect(view.yaw).toBeCloseTo(90 * DEG);
    expect(view.pitch).toBeCloseTo(pitch);
    expect(view.roll).toBeCloseTo(-bank);
  });
});

describe('Cloud Lab weather mapping', () => {
  it('golden cumulus at the default sun keeps the validated passage look', () => {
    const preset = presetForWeather('golden-cumulus', 12, 0.51);
    expect(preset.cloud).toBe('cumulus');
    expect(preset.lighting).toBe('gold');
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

  it('coverage raises density monotonically', () => {
    const low = presetForWeather('golden-cumulus', 12, 0.1).density;
    const high = presetForWeather('golden-cumulus', 12, 0.95).density;
    expect(high).toBeGreaterThan(low);
  });
});

describe('Cloud Lab traversal and adaptation', () => {
  it('wraps finite formations toroidally at their span', () => {
    expect(wrapCloudCoord(0, 11.6)).toBeCloseTo(0);
    expect(wrapCloudCoord(5.8, 11.6)).toBeCloseTo(-5.8);
    expect(wrapCloudCoord(-7, 11.6)).toBeCloseTo(4.6);
    expect(wrapCloudCoord(23.2, 11.6)).toBeCloseTo(0);
    expect(isBlanketFamily('sea')).toBe(true);
    expect(isBlanketFamily('stratocumulus')).toBe(true);
    expect(isBlanketFamily('cumulus')).toBe(false);
    expect(cloudLabWrapSpanKm('cumulus', 'x')).toBe(CLOUD_LAB_SPAN_KM.cumulus.x);
  });

  it('wraps blanket eyes at 2x span so the deck never leaves the shader box', () => {
    // Spans from engine/library.mjs; mirrored-repeat period is 2x span.
    expect(CLOUD_LAB_SPAN_KM.stratocumulus.x).toBe(21);
    expect(CLOUD_LAB_SPAN_KM.sea.x).toBe(24);
    expect(cloudLabWrapSpanKm('stratocumulus', 'x')).toBe(42);
    expect(cloudLabWrapSpanKm('stratocumulus', 'z')).toBe(42);
    expect(cloudLabWrapSpanKm('sea', 'x')).toBe(48);
    expect(cloudLabWrapSpanKm('sea', 'z')).toBe(48);
    // Long straight flight from the 4.2 km start offset: the wrapped eye
    // stays within half a period, so eye + 42 km integration cap always
    // fits inside the shader 140 km box (half-box 70 km). Unwrapped, the
    // deck edge would show from ~32 km and vanish ahead by ~74 km.
    for (const family of ['stratocumulus', 'sea'] as const) {
      const period = cloudLabWrapSpanKm(family, 'z');
      for (const travelledKm of [32, 74, 150, 1000]) {
        const eye = wrapCloudCoord(-4.2 + travelledKm, period);
        expect(Math.abs(eye)).toBeLessThanOrEqual(period / 2);
        expect(Math.abs(eye) + 42).toBeLessThan(70);
      }
    }
    // Wrap is the identity inside the period and periodic outside it.
    expect(wrapCloudCoord(10, 42)).toBeCloseTo(10);
    expect(wrapCloudCoord(10 + 42, 42)).toBeCloseTo(10);
    expect(wrapCloudCoord(10 - 48, 48)).toBeCloseTo(10);
  });

  it('context loss only forces fallback when Cloud Lab was on', () => {
    expect(shouldFallbackOnContextLoss('active')).toBe(true);
    expect(shouldFallbackOnContextLoss('loading')).toBe(true);
    expect(shouldFallbackOnContextLoss('off')).toBe(false);
    expect(shouldFallbackOnContextLoss('fallback')).toBe(false);
  });

  it('only a known opaque WebGPU alpha mode blocks the cloud layer', () => {
    expect(isOpaqueWebGpuAlphaMode('opaque')).toBe(true);
    expect(isOpaqueWebGpuAlphaMode('premultiplied')).toBe(false);
    expect(isOpaqueWebGpuAlphaMode(null)).toBe(false);
    expect(isOpaqueWebGpuAlphaMode(undefined)).toBe(false);
  });

  it('pixel budget steps down under load, up with headroom, bounded', () => {
    expect(adaptPixelBudget(650_000, 20)).toBeLessThan(650_000);
    expect(adaptPixelBudget(650_000, 60)).toBeGreaterThan(650_000);
    expect(adaptPixelBudget(650_000, 40)).toBe(650_000);
    expect(adaptPixelBudget(CLOUD_LAB_BUDGET.min, 10)).toBe(CLOUD_LAB_BUDGET.min);
    expect(adaptPixelBudget(CLOUD_LAB_BUDGET.max, 120)).toBe(CLOUD_LAB_BUDGET.max);
  });

  it('fallback needs sustained low FPS at the minimum budget', () => {
    const detector = new SustainedLowFps(17, 6000);
    expect(detector.observe(0, 12, false)).toBe(false); // budget can still drop
    expect(detector.observe(0, 12, true)).toBe(false);
    expect(detector.observe(3000, 12, true)).toBe(false);
    expect(detector.observe(3500, 30, true)).toBe(false); // recovery resets
    expect(detector.observe(4000, 12, true)).toBe(false);
    expect(detector.observe(10_500, 12, true)).toBe(true);
  });

  it('quantizes re-bake parameters', () => {
    expect(quantize(318.4, 2)).toBe(318);
    expect(quantize(12.6, 1)).toBe(13);
    expect(quantize(1.032, 0.05)).toBeCloseTo(1.05);
  });
});

describe('Cloud Lab live sky wiring', () => {
  const sky = readFileSync('src/atmosphere/cloud-lab/cloud-lab-sky.ts', 'utf8');
  const flight = readFileSync('src/app/create-flight.ts', 'utf8');

  it('shows the lot badge, DIAG and manual toggle with mobile wording', () => {
    expect(sky).toContain('+ Cloud Lab vol réel · nuages densifiés');
    expect(sky).toContain('DIAG Cloud Lab');
    expect(sky).toContain('repli ciel Tailfin');
    expect(sky).toContain('En mobilité');
    expect(sky).toContain('Tactile');
    expect(sky).not.toContain('sur iPhone');
    expect(flight).not.toContain('sur iPhone');
  });

  it('renders quality 0 behind the flight canvas with context-loss fallback', () => {
    expect(sky).toContain('quality: 0');
    expect(sky).toContain("'webglcontextlost'");
    expect(sky).toContain('cloud-lab-test/engine/index.mjs');
    expect(flight).toContain('setClearColor(0x000000, 0)');
    expect(flight).toContain('setExternalSkyActive');
  });

  it('wraps blanket traversal and retries context loss on a fresh canvas', () => {
    // update() wraps through the per-family period, blankets included;
    // frame() anchors finite families ahead and remaps eye altitude.
    expect(sky).toContain("cloudLabWrapSpanKm(family, 'x')");
    expect(sky).toContain("cloudLabWrapSpanKm(family, 'z')");
    expect(sky).toContain('cloudLabAheadEye(preset.cloud');
    expect(sky).toContain('cloudLabEyeAltitudeKm(preset.cloud');
    // Retry after context loss swaps in a new canvas element (a lost
    // canvas keeps returning its lost context) and rebinds the listener
    // through the same factory; manual off survives a context loss.
    expect(sky).toContain('function createCloudCanvas()');
    expect(sky).toContain('const fresh = createCloudCanvas()');
    expect(sky).toContain('shouldFallbackOnContextLoss(mode)');
    // Opaque WebGPU canvas falls back with a DIAG reason.
    expect(sky).toContain('getConfiguration');
    expect(sky).toContain('alphaMode opaque');
  });
});

describe('Cloud Lab densified framing', () => {
  it('remaps flight altitude into each family band, anchored at 1.5 km', () => {
    // Default cruise: cumulus eye at focus height, sea eye above its
    // deck, stratocumulus/mammatus eyes under their decks.
    expect(cloudLabEyeAltitudeKm('cumulus', 1.5)).toBeCloseTo(1.85);
    expect(cloudLabEyeAltitudeKm('sea', 1.5)).toBeGreaterThan(2.2);
    expect(cloudLabEyeAltitudeKm('stratocumulus', 1.5)).toBeLessThan(0.3);
    expect(cloudLabEyeAltitudeKm('mammatus', 1.5)).toBeLessThan(1);
    for (const family of Object.keys(CLOUD_LAB_FRAME) as (keyof typeof CLOUD_LAB_FRAME)[]) {
      const frame = CLOUD_LAB_FRAME[family];
      // Bounded over the whole 0-12 km flight envelope, monotonic.
      let previous = -Infinity;
      for (const altKm of [0, 0.5, 1.5, 3, 6, 9, 12]) {
        const eyeY = cloudLabEyeAltitudeKm(family, altKm);
        expect(eyeY).toBeGreaterThanOrEqual(frame.eyeYMinKm);
        expect(eyeY).toBeLessThanOrEqual(frame.eyeYMaxKm);
        expect(eyeY).toBeGreaterThanOrEqual(previous);
        previous = eyeY;
      }
      // Climbing stays perceptible around the default altitude.
      expect(cloudLabEyeAltitudeKm(family, 3)).toBeGreaterThan(cloudLabEyeAltitudeKm(family, 1.5));
    }
    // Blanket eyes never sit inside their deck at any altitude.
    expect(cloudLabEyeAltitudeKm('sea', 0)).toBeGreaterThan(2);
    expect(cloudLabEyeAltitudeKm('stratocumulus', 12)).toBeLessThan(0.9);
  });

  it('reflects drift continuously without wrap pop', () => {
    expect(reflectCoord(0, 2)).toBeCloseTo(0);
    expect(reflectCoord(2, 2)).toBeCloseTo(2);
    expect(reflectCoord(3, 2)).toBeCloseTo(1);
    expect(reflectCoord(6, 2)).toBeCloseTo(-2);
    expect(reflectCoord(-3, 2)).toBeCloseTo(-1);
    expect(reflectCoord(100, 0)).toBe(0);
    // Continuity across a bound: no jump larger than the step.
    for (let v = -10; v < 10; v += 0.05) {
      expect(Math.abs(reflectCoord(v + 0.05, 1.9) - reflectCoord(v, 1.9))).toBeLessThan(0.051);
    }
  });

  it('anchors finite formations ahead of the heading at any flown distance', () => {
    const frame = CLOUD_LAB_FRAME.cumulus;
    for (const yawDeg of [0, 90, 180, 335]) {
      for (const flownKm of [0, 3, 6, 12, 40, 250]) {
        const eye = cloudLabAheadEye('cumulus', yawDeg * DEG, flownKm, 0, 1.5);
        const dx = frame.focus[0] - eye.x;
        const dz = frame.focus[2] - eye.z;
        const dist = Math.hypot(dx, dz);
        // Distance stays in the breathing range plus lateral offset.
        expect(dist).toBeGreaterThanOrEqual(frame.aheadDistanceKm![0]);
        expect(dist).toBeLessThanOrEqual(
          Math.hypot(frame.aheadDistanceKm![1], frame.lateralKm) + 0.001,
        );
        // Focus is ahead of the eye along the heading, never behind:
        // this is what keeps clouds in frame after turns and long legs.
        const ahead = dx * Math.sin(yawDeg * DEG) + dz * Math.cos(yawDeg * DEG);
        expect(ahead).toBeGreaterThanOrEqual(frame.aheadDistanceKm![0] - 0.001);
        expect(eye.y).toBeCloseTo(1.85);
      }
    }
    // Straight flight reframes: eye position evolves with flown distance.
    const start = cloudLabAheadEye('cumulus', 0, 0, 0, 1.5);
    const later = cloudLabAheadEye('cumulus', 0, 3, 0, 1.5);
    expect(Math.hypot(later.x - start.x, later.z - start.z)).toBeGreaterThan(0.5);
    // Blankets have no ahead anchor; caller integrates x/z.
    expect(CLOUD_LAB_FRAME.sea.aheadDistanceKm).toBeNull();
    expect(CLOUD_LAB_FRAME.stratocumulus.aheadDistanceKm).toBeNull();
  });

  it('densifies auto and manual presets above the old recipe values', () => {
    const golden = presetForWeather('golden-cumulus', 12, 0.51);
    expect(golden.density).toBeGreaterThan(1.2);
    expect(golden.lift).toBe(0.6);
    expect(presetForWeather('sky-clear', 40, 0.1).density).toBeGreaterThan(0.55);
    expect(presetForWeather('overcast-rain', 20, 0.9).density).toBeGreaterThan(1.3);
    for (const preset of MANUAL_PRESETS) {
      expect(preset.density).toBeGreaterThanOrEqual(1.05);
    }
    expect(MANUAL_PRESETS.find((preset) => preset.id === 'passage')?.lift).toBe(0.6);
  });
});
