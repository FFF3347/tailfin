import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  adaptPixelBudget,
  cloudLabAheadEye,
  cloudLabBaseUvY,
  cloudLabEyeAltitudeKm,
  cloudLabHorizonUvY,
  cloudLabRenderPitchRad,
  cloudLabTraversalStrength,
  cloudLabViewFromCamera,
  cloudLabWrapSpanKm,
  CLOUD_LAB_BUDGET,
  CLOUD_LAB_FOREGROUND_FLOOR,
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
import {
  cloudLabForegroundSampleUv,
  cloudLabVeilAlpha,
  CLOUD_LAB_VEIL_ALPHA_CAP,
  CLOUD_LAB_VEIL_BAND_CAP,
  CLOUD_LAB_VEIL_CENTRE_FLOOR,
  CLOUD_LAB_VEIL_PRESENCE_FLOOR,
} from '@/atmosphere/cloud-lab/cloud-lab-veil';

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
    expect(sky).toContain('+ Cloud Lab vol réel · nuages devant terrain');
    expect(sky).toContain('nuages devant terrain ');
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

describe('Cloud Lab horizon-bas framing', () => {
  it('remaps flight altitude into each family band, anchored at 1.5 km', () => {
    // Default cruise (horizon bas): cumulus eye above its shelf,
    // both blanket eyes above their decks, mammatus eye raised
    // toward the pendant bases.
    expect(cloudLabEyeAltitudeKm('cumulus', 1.5)).toBeCloseTo(2.85);
    expect(cloudLabEyeAltitudeKm('sea', 1.5)).toBeGreaterThan(2.2);
    expect(cloudLabEyeAltitudeKm('stratocumulus', 1.5)).toBeGreaterThan(1.6);
    expect(cloudLabEyeAltitudeKm('mammatus', 1.5)).toBeCloseTo(1.55);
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
    // Blanket eyes never sit inside their deck at any altitude:
    // sea tops ~2.3 km (eye floor 2.05, towers breach), stratocumulus
    // tops ~1.45 km (eye floor 1.58, always above the nappe).
    expect(cloudLabEyeAltitudeKm('sea', 0)).toBeGreaterThan(2);
    expect(cloudLabEyeAltitudeKm('stratocumulus', 0)).toBeGreaterThan(1.45);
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
        expect(eye.y).toBeCloseTo(2.85);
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

  it('drops the render pitch per family, veil horizon stays real', () => {
    // Chase pitch -10°: render pitch is the real pitch plus the
    // family drop (formation shifted down on screen). Finite
    // families drop 2-7° (mammatus canopy most, tall cumulonimbus
    // least so its anvil stays in frame); blanket decks already
    // sit below the horizon from above and drop 0° (measured: a
    // drop thinned their just-below-horizon band).
    for (const family of Object.keys(CLOUD_LAB_FRAME) as (keyof typeof CLOUD_LAB_FRAME)[]) {
      const drop = CLOUD_LAB_FRAME[family].pitchDropDeg;
      expect(drop).toBeGreaterThanOrEqual(CLOUD_LAB_FRAME[family].aheadDistanceKm ? 2 : 0);
      expect(drop).toBeLessThanOrEqual(7);
      expect(cloudLabRenderPitchRad(family, -10 * DEG)).toBeCloseTo((-10 + drop) * DEG);
    }
    expect(CLOUD_LAB_FRAME.cumulus.pitchDropDeg).toBe(5);
    expect(CLOUD_LAB_FRAME.mammatus.pitchDropDeg).toBe(7);
    expect(CLOUD_LAB_FRAME.cumulonimbus.pitchDropDeg).toBe(2);
    expect(CLOUD_LAB_FRAME.stratocumulus.pitchDropDeg).toBe(0);
    expect(CLOUD_LAB_FRAME.sea.pitchDropDeg).toBe(0);
    // Wiring: engine draw uses the dropped pitch, veil horizon the
    // real camera pitch (terrain silhouette is not re-aimed).
    const sky = readFileSync('src/atmosphere/cloud-lab/cloud-lab-sky.ts', 'utf8');
    expect(sky).toContain('cloudLabRenderPitchRad(preset.cloud, view.pitch)');
    expect(sky).toContain('pitch: renderPitch');
    expect(sky).toContain('horizonUvY: cloudLabHorizonUvY(view.pitch, latest.cameraFovDeg)');
    expect(sky).toContain('horizon bas −');
    expect(sky).toContain('formation ');
  });

  it('puts every dense cloud base below the visual horizon at chase framing', () => {
    // Chase: pitch -10°, FOV 46°, geometric horizon uvY ~0.708.
    // Headless measured (see cloud-lab-sync framing note): golden
    // cumulus below-horizon coverage 82-96% over flown 0-12 km after
    // the repositioning, base row at the frame bottom. The pure
    // geometry here pins the same property for every preset family:
    // anchor eye above the dense base, base uvY under the horizon.
    const horizon = cloudLabHorizonUvY(-10 * DEG, 46);
    expect(horizon).toBeCloseTo(0.708, 2);
    const families = Object.keys(CLOUD_LAB_FRAME) as (keyof typeof CLOUD_LAB_FRAME)[];
    // Eye above the dense base, except the mammatus canopy whose
    // pendant base stays above the eye and reaches the horizon
    // only through the 7° render-pitch drop.
    const aboveBase = families.filter((family) => family !== 'mammatus');
    expect(aboveBase).toHaveLength(7);
    for (const family of aboveBase) {
      expect(CLOUD_LAB_FRAME[family].anchorEyeYKm).toBeGreaterThan(CLOUD_LAB_FRAME[family].baseYKm);
    }
    for (const family of families) {
      expect(cloudLabBaseUvY(family, -10 * DEG, 46)).toBeLessThan(horizon);
    }
    // Finite formations except the mammatus canopy sit well under
    // the horizon (base between hills, not on the skyline); the
    // canopy pendant base only reaches the horizon line.
    const wellBelow = families.filter(
      (family) => CLOUD_LAB_FRAME[family].aheadDistanceKm && family !== 'mammatus',
    );
    expect(wellBelow).toHaveLength(5);
    for (const family of wellBelow) {
      expect(cloudLabBaseUvY(family, -10 * DEG, 46)).toBeLessThan(horizon - 0.15);
    }
    // Golden cumulus base leaves the frame bottom entirely.
    expect(cloudLabBaseUvY('cumulus', -10 * DEG, 46)).toBeLessThan(0);
    // Tighter than the first framing: cumulus distance and lateral
    // drift shrank so the formation stays centred low on the heading.
    expect(CLOUD_LAB_FRAME.cumulus.aheadDistanceKm).toEqual([2.6, 3.6]);
    expect(CLOUD_LAB_FRAME.cumulus.lateralKm).toBeLessThan(1.9);
  });
});

describe('Cloud Lab permanent foreground clouds (nuages devant terrain)', () => {
  const eyeAt = (family: keyof typeof CLOUD_LAB_FRAME, flownKm: number, altKm = 1.5) =>
    cloudLabAheadEye(family, 0, flownKm, 0, altKm);

  it('never switches off: high floor outside episodes, bonus inside', () => {
    // First episode peaks at 2.5 km flown (0.5 km plateau). Between
    // episodes the strength returns to the per-family floor plus the
    // proximity bonus — never to zero. That floor is the fix for
    // « nuages toujours au-delà de la ligne d'horizon »: the layer is
    // in front of the terrain permanently, episodes only thicken it.
    const peak = cloudLabTraversalStrength('cumulus', eyeAt('cumulus', 2.5), 2.5);
    const trough = cloudLabTraversalStrength('cumulus', eyeAt('cumulus', 6), 6);
    expect(CLOUD_LAB_FOREGROUND_FLOOR.cumulus).toBeGreaterThanOrEqual(0.55);
    expect(peak).toBeGreaterThan(0.8);
    expect(trough).toBeGreaterThanOrEqual(CLOUD_LAB_FOREGROUND_FLOOR.cumulus);
    expect(peak).toBeGreaterThan(trough + 0.1);
    for (const flownKm of [0, 1.3, 3.7, 6, 13, 40]) {
      expect(
        cloudLabTraversalStrength('cumulus', eyeAt('cumulus', flownKm), flownKm),
      ).toBeGreaterThanOrEqual(CLOUD_LAB_FOREGROUND_FLOOR.cumulus);
    }
    // Counted sweep: every family, 70 km sampled every 0.25 km, the
    // strength never drops below its floor and stays bounded.
    let samples = 0;
    for (const family of Object.keys(CLOUD_LAB_FRAME) as (keyof typeof CLOUD_LAB_FRAME)[]) {
      expect(CLOUD_LAB_FOREGROUND_FLOOR[family]).toBeGreaterThanOrEqual(0.34);
      for (let flownKm = 0; flownKm <= 70; flownKm += 0.25) {
        const strength = cloudLabTraversalStrength(family, eyeAt(family, flownKm), flownKm);
        samples += 1;
        expect(strength).toBeGreaterThanOrEqual(CLOUD_LAB_FOREGROUND_FLOOR[family]);
        expect(strength).toBeLessThanOrEqual(0.92);
      }
    }
    expect(samples).toBe(8 * 281);
    // Episodes repeat every 7 km on top of the permanent floor.
    const secondPeak = cloudLabTraversalStrength('cumulus', eyeAt('cumulus', 9.5), 9.5);
    expect(secondPeak).toBeGreaterThan(0.8);
  });

  it('grows with formation proximity and deck-altitude proximity', () => {
    const frame = CLOUD_LAB_FRAME.cumulus;
    const nearEye = { x: frame.focus[0], y: frame.focus[1], z: frame.focus[2] - 2.6 };
    const farEye = { x: frame.focus[0], y: frame.focus[1], z: frame.focus[2] - 6.5 };
    expect(cloudLabTraversalStrength('cumulus', nearEye, 2.5)).toBeGreaterThan(
      cloudLabTraversalStrength('cumulus', farEye, 2.5),
    );
    // Blankets: descending into the sea-deck tops / climbing into the
    // stratocumulus base both raise the veil at the same episode phase.
    const seaLow = cloudLabTraversalStrength(
      'sea',
      { x: 0, y: cloudLabEyeAltitudeKm('sea', 0), z: 0 },
      2.5,
    );
    const seaHigh = cloudLabTraversalStrength(
      'sea',
      { x: 0, y: cloudLabEyeAltitudeKm('sea', 12), z: 0 },
      2.5,
    );
    expect(seaLow).toBeGreaterThan(seaHigh);
    // Stratocumulus eye is above the nappe (horizon bas): descending
    // toward the deck tops raises the veil, like the sea deck.
    const deckHigh = cloudLabTraversalStrength(
      'stratocumulus',
      { x: 0, y: cloudLabEyeAltitudeKm('stratocumulus', 12), z: 0 },
      2.5,
    );
    const deckLow = cloudLabTraversalStrength(
      'stratocumulus',
      { x: 0, y: cloudLabEyeAltitudeKm('stratocumulus', 0), z: 0 },
      2.5,
    );
    expect(deckLow).toBeGreaterThan(deckHigh);
    // Wispy cirrus has a lower floor/ceiling than a cumulus tower,
    // but still never switches off.
    expect(cloudLabTraversalStrength('cirrus', eyeAt('cirrus', 2.5), 2.5)).toBeLessThan(0.65);
    expect(cloudLabTraversalStrength('cirrus', eyeAt('cirrus', 6), 6)).toBeGreaterThanOrEqual(
      CLOUD_LAB_FOREGROUND_FLOOR.cirrus,
    );
  });

  it('places the horizon band above centre when looking down', () => {
    expect(cloudLabHorizonUvY(0, 46)).toBeCloseTo(0.5);
    expect(cloudLabHorizonUvY(-10 * DEG, 46)).toBeGreaterThan(0.65);
    expect(cloudLabHorizonUvY(10 * DEG, 46)).toBeLessThan(0.35);
    // Steep attitudes clamp near the frame edge.
    expect(cloudLabHorizonUvY(-80 * DEG, 46)).toBeLessThanOrEqual(1.25);
    expect(cloudLabHorizonUvY(80 * DEG, 46)).toBeGreaterThanOrEqual(-0.25);
  });

  it('alpha > 0 below the horizon outside any episode, golden pixel', () => {
    // The regression Fred reported: hors épisode, sous l'horizon, un
    // cumulus doré doit déjà être devant le terrain. Trough strength
    // (6 km flown, no episode), golden pixel, deep below the horizon,
    // no wisp help: alpha is strong at the edge, present on the wing,
    // bounded at centre.
    const trough = cloudLabTraversalStrength('cumulus', eyeAt('cumulus', 6), 6);
    const golden = [1, 0.72, 0.42] as const;
    const edge = cloudLabVeilAlpha({
      color: golden,
      strength: trough,
      horizonDist: -0.25,
      centre: 2,
      wisp: 0,
    });
    expect(edge).toBeGreaterThan(0.35);
    const wing = cloudLabVeilAlpha({
      color: golden,
      strength: trough,
      horizonDist: -0.25,
      centre: 0.85,
      wisp: 0,
    });
    expect(wing).toBeGreaterThan(0.18);
    expect(wing).toBeLessThan(edge);
    const centre = cloudLabVeilAlpha({
      color: golden,
      strength: trough,
      horizonDist: -0.25,
      centre: 0,
      wisp: 0,
    });
    expect(centre).toBeGreaterThan(0);
    expect(centre).toBeLessThanOrEqual(0.15);
    // Even at the bare family floor (no proximity bonus at all) and
    // even if strength were handed in as 0, the shader presence floor
    // keeps the layer present: no gate can zero it.
    expect(CLOUD_LAB_VEIL_PRESENCE_FLOOR).toBeGreaterThanOrEqual(0.5);
    for (const strength of [CLOUD_LAB_FOREGROUND_FLOOR.cumulus, 0]) {
      expect(
        cloudLabVeilAlpha({ color: golden, strength, horizonDist: -0.25, centre: 2, wisp: 0 }),
      ).toBeGreaterThan(0.2);
    }
    // Envelope: same golden pixel veils harder below the horizon
    // (terrain zone) than high in the sky.
    const high = cloudLabVeilAlpha({
      color: golden,
      strength: trough,
      horizonDist: 0.35,
      centre: 2,
      wisp: 0,
    });
    expect(edge).toBeGreaterThan(high + 0.1);
  });

  it('no saturation gate: golden cores veil, saturated blue sky stays weak', () => {
    const at = (color: readonly [number, number, number], horizonDist = -0.25) =>
      cloudLabVeilAlpha({ color, strength: 0.9, horizonDist, centre: 2, wisp: 0 });
    // Golden / pale-gold / white cores: full foreground veil below
    // the horizon. The old hard saturation gate gave these ~0.
    expect(at([1, 0.72, 0.42])).toBeGreaterThan(0.4);
    expect(at([0.96, 0.84, 0.64])).toBeGreaterThan(0.4);
    expect(at([0.97, 0.96, 0.94])).toBeGreaterThan(0.35);
    // Saturated blue sky: blue-excess penalty keeps it weak, below
    // the horizon and high in the sky, even at maximum strength.
    expect(at([0.72, 0.82, 0.94])).toBeLessThan(0.08);
    expect(at([0.72, 0.82, 0.94], 0.35)).toBeLessThan(0.08);
    // On the horizon line the haze band adds a little, still weak.
    expect(at([0.72, 0.82, 0.94], 0)).toBeLessThan(0.13);
    expect(at([1, 0.72, 0.42])).toBeGreaterThan(at([0.72, 0.82, 0.94]) * 5);
  });

  it('foreground sampling pulls above-horizon mass over the low terrain', () => {
    // Chase framing horizon uvY ~0.708. A fragment just below the
    // horizon (upper terrain band) samples above the horizon line;
    // a fragment deep in the terrain samples near the horizon, far
    // above itself. That is the mass crossing the skyline.
    const horizon = 0.708;
    const [, justBelowY] = cloudLabForegroundSampleUv([0.5, horizon - 0.1], horizon);
    expect(justBelowY).toBeGreaterThan(horizon);
    const [, deepY] = cloudLabForegroundSampleUv([0.5, 0.35], horizon);
    expect(deepY).toBeGreaterThan(0.35 + 0.25);
    expect(deepY).toBeLessThanOrEqual(horizon);
    // Zoom: off-centre fragments sample closer to centre (mass
    // magnified), and samples stay inside the texture.
    const [edgeX] = cloudLabForegroundSampleUv([0.95, 0.4], horizon);
    expect(edgeX).toBeLessThan(0.95);
    expect(edgeX).toBeGreaterThan(0.5);
    for (const uv of [
      [0, 0],
      [1, 1],
      [0, 1],
      [1, 0],
    ] as const) {
      const [x, y] = cloudLabForegroundSampleUv(uv, horizon);
      expect(x).toBeGreaterThanOrEqual(0.02);
      expect(x).toBeLessThanOrEqual(0.98);
      expect(y).toBeGreaterThanOrEqual(0.02);
      expect(y).toBeLessThanOrEqual(0.98);
    }
  });

  it('band capped at 0.18 inside keepClear, global cap 0.55, centre protected', () => {
    // Band alone (black pixel, no wisp, on the horizon, peak strength):
    // 0.18 cap × 0.25 cloudiness floor at the edge, ×0.18 at centre —
    // the ratio proves the band is inside the keep-clear.
    const bandEdge = cloudLabVeilAlpha({
      color: [0, 0, 0],
      strength: 0.92,
      horizonDist: 0,
      centre: 2,
      wisp: 0,
    });
    const bandCentre = cloudLabVeilAlpha({
      color: [0, 0, 0],
      strength: 0.92,
      horizonDist: 0,
      centre: 0,
      wisp: 0,
    });
    expect(bandEdge).toBeCloseTo(CLOUD_LAB_VEIL_BAND_CAP * 0.25);
    expect(bandEdge).toBeLessThanOrEqual(CLOUD_LAB_VEIL_BAND_CAP);
    expect(bandCentre / bandEdge).toBeCloseTo(CLOUD_LAB_VEIL_CENTRE_FLOOR);
    // Everything maxed: edge hits the 0.55 anti-whiteout cap, centre
    // stays ≤ (0.55 + 0.18) × 0.18 ≈ 0.131 so the aircraft stays
    // readable while the wings (centre 0.85) are genuinely veiled.
    const maxed = { color: [1, 1, 1] as const, strength: 0.92, horizonDist: 0, wisp: 1 };
    expect(cloudLabVeilAlpha({ ...maxed, centre: 2 })).toBe(CLOUD_LAB_VEIL_ALPHA_CAP);
    expect(cloudLabVeilAlpha({ ...maxed, centre: 0 })).toBeLessThanOrEqual(0.15);
    expect(cloudLabVeilAlpha({ ...maxed, centre: 0.85 })).toBeGreaterThan(0.25);
  });

  it('counted grid sweep: cap + centre always, golden below horizon always present', () => {
    const colors: readonly (readonly [number, number, number])[] = [
      [1, 1, 1],
      [0.97, 0.96, 0.94],
      [0.72, 0.82, 0.94],
      [1, 0.72, 0.42],
      [0.4, 0.42, 0.45],
      [0, 0, 0],
    ];
    let samples = 0;
    let violations = 0;
    for (const color of colors) {
      for (let strength = 0; strength <= 0.921; strength += 0.04) {
        for (const horizonDist of [-0.4, -0.1, 0, 0.1, 0.4]) {
          for (const centre of [0, 0.4, 0.85, 1.5]) {
            for (const wisp of [0, 0.5, 1]) {
              const alpha = cloudLabVeilAlpha({ color, strength, horizonDist, centre, wisp });
              samples += 1;
              if (!(alpha >= 0 && alpha <= CLOUD_LAB_VEIL_ALPHA_CAP)) violations += 1;
              if (centre === 0 && alpha > 0.15) violations += 1;
              // Permanent layer: a golden core below the horizon, away
              // from centre, is in front of the terrain at every
              // strength — no episode gate anywhere in the grid.
              const isGolden = color[0] === 1 && color[1] === 0.72;
              if (isGolden && horizonDist < 0 && centre >= 0.85 && alpha <= 0.15) {
                violations += 1;
              }
              // Blue sky never veils hard away from the horizon band.
              const isBlueSky = color[0] === 0.72 && color[2] === 0.94;
              if (isBlueSky && Math.abs(horizonDist) >= 0.1 && wisp === 0 && alpha > 0.08) {
                violations += 1;
              }
            }
          }
        }
      }
    }
    expect(samples).toBe(6 * 24 * 5 * 4 * 3);
    expect(violations).toBe(0);
  });

  it('wires the veil in front of the flight canvas, under the HUD, alpha capped', () => {
    const sky = readFileSync('src/atmosphere/cloud-lab/cloud-lab-sky.ts', 'utf8');
    const veil = readFileSync('src/atmosphere/cloud-lab/cloud-lab-veil.ts', 'utf8');
    expect(sky).toContain('createCloudLabVeil(container)');
    expect(sky).toContain('cloudLabTraversalStrength(preset.cloud, eye, flownKm)');
    expect(sky).toContain('veil.draw(canvas,');
    expect(sky).toContain('nuages devant terrain ');
    // z-index 2: above flight canvas (1), below HUD layers (13+).
    expect(veil).toContain('z-index:2');
    expect(veil).toContain('pointer-events:none');
    // Alpha ceiling + centre keep-clear protect aircraft readability;
    // shader literals pinned to the exported caps the numeric model
    // (cloudLabVeilAlpha) is tested against.
    expect(veil).toContain(`0., ${CLOUD_LAB_VEIL_ALPHA_CAP}`);
    expect(veil).not.toContain('0., 0.85');
    expect(veil).toContain('keepClear');
    // Permanent presence, no episode gate, no saturation gate: the
    // two mechanisms that kept clouds beyond the horizon are gone.
    expect(veil).toContain('float presence = mix(0.50, 1., smoothstep(0.20, 0.85, uStrength));');
    expect(veil).not.toContain('satGate');
    expect(veil).not.toContain('smoothstep(0.08, 0.42');
    // Alpha from luminance + warmth, blue sky via blue excess.
    expect(veil).toContain('float warmth = clamp((color.r - color.b + 0.08) / 0.55, 0., 1.);');
    expect(veil).toContain('float blueExcess = color.b - max(color.r, color.g);');
    // Zoomed/shifted foreground sampling across the horizon line.
    expect(veil).toContain('0.5 + (uv.x - 0.5) * 0.78');
    expect(veil).toContain('uHorizonY + (uv.y - uHorizonY) * 0.62 + 0.18');
    expect(veil).toContain('nuages devant terrain');
    // Vertex shader intact and no duplicated closing brace in GLSL.
    expect(veil).toContain('gl_Position = vec4(gl_VertexID == 1 ? 3. : -1.');
    expect(veil).not.toContain('}\n}`;');
    // Horizon band inside the keep-clear, not added after it.
    expect(veil).toContain('clamp((core + band) * keepClear, 0., 0.55)');
    expect(veil).toContain(`${CLOUD_LAB_VEIL_BAND_CAP} * presence`);
    // No inverted GLSL smoothstep anywhere in the veil (undefined
    // behaviour for edge0 >= edge1): parse and count every call.
    const smoothsteps = [...veil.matchAll(/smoothstep\((-?[\d.]+),\s*(-?[\d.]+),/g)];
    expect(smoothsteps.length).toBeGreaterThanOrEqual(6);
    for (const [, edge0, edge1] of smoothsteps) {
      expect(Number(edge0)).toBeLessThan(Number(edge1));
    }
    expect(veil).toContain('float below = 1. - smoothstep(-0.28, 0.06, horizonDist);');
    // Vendored engine untouched: veil samples its canvas as a texture.
    expect(veil).toContain('gl.texImage2D');
    expect(veil).not.toContain("from './cloud-lab-test");
  });
});
