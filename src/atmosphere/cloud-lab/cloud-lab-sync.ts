import type { WeatherPreset } from '@/contracts';

/**
 * Pure mapping between Tailfin flight state and the vendored Cloud Lab
 * renderer (public/cloud-lab-test/engine/, MIT © 2026 Lovis Odin).
 *
 * Coordinate conventions, verified against both codebases:
 * - Tailfin world (metres): +X east, +Y up, -Z north. Sun azimuth 0° = north,
 *   90° = east (see computeSunDirection in sky-shader.ts).
 * - Cloud Lab world (kilometres): direction(yaw, pitch) =
 *   [sin(yaw)·cos(pitch), sin(pitch), cos(yaw)·cos(pitch)], and its screen
 *   right vector is [cos(yaw), 0, -sin(yaw)] (trace.glsl).
 * Mapping cloud = [worldX, worldY, -worldZ] / 1000 therefore makes
 * yaw = compass heading in radians and sun bearing = sun azimuth in degrees,
 * with east on screen-right when facing north. No mirroring.
 */

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CloudLabView {
  /** Compass heading of the camera axis, radians (0 = north, +90° = east). */
  readonly yaw: number;
  /** Camera elevation angle, radians, positive looking up. */
  readonly pitch: number;
  /**
   * Cloud Lab roll, radians. Its shader rotates sample coordinates by +roll,
   * so a right bank (camera right axis tilting down) is a negative roll.
   */
  readonly roll: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Derive the Cloud Lab view from the flight camera basis. `forward` and
 * `right` are world-space unit vectors (Three camera -Z and +X axes).
 */
export function cloudLabViewFromCamera(forward: Vec3Like, right: Vec3Like): CloudLabView {
  const pitch = Math.asin(clamp(forward.y, -1, 1));
  const yaw = Math.atan2(forward.x, -forward.z);
  // Level-flight screen axes in Tailfin world space for this yaw/pitch,
  // matching trace.glsl right/up after the [x, y, -z] mapping.
  const right0 = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) };
  const front0 = { x: Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
  const up0 = {
    x: -front0.x * Math.sin(pitch),
    y: Math.cos(pitch),
    z: -front0.z * Math.sin(pitch),
  };
  const dotRight = right.x * right0.x + right.y * right0.y + right.z * right0.z;
  const dotUp = right.x * up0.x + right.y * up0.y + right.z * up0.z;
  return { yaw, pitch, roll: Math.atan2(dotUp, dotRight) };
}

export type CloudLabFamily =
  | 'cumulus'
  | 'cumulonimbus'
  | 'cirrus'
  | 'lenticular'
  | 'mammatus'
  | 'stratocumulus'
  | 'supercell'
  | 'sea';

export type CloudLabLighting = 'alpine' | 'silver' | 'dawn' | 'gold' | 'ember' | 'storm' | 'moon';

/** Horizontal/vertical span (km) of each family, from engine/library.mjs. */
export const CLOUD_LAB_SPAN_KM: Record<
  CloudLabFamily,
  { readonly x: number; readonly y: number; readonly z: number; readonly centerY: number }
> = {
  cumulus: { x: 11.6, y: 7.5, z: 11.6, centerY: 2 },
  cumulonimbus: { x: 21, y: 14, z: 17, centerY: 5 },
  cirrus: { x: 24, y: 9, z: 17, centerY: 3 },
  lenticular: { x: 16, y: 8, z: 12, centerY: 2 },
  mammatus: { x: 21, y: 9, z: 21, centerY: 2.2 },
  stratocumulus: { x: 21, y: 6, z: 21, centerY: 1.1 },
  supercell: { x: 23, y: 12, z: 21, centerY: 3.3 },
  sea: { x: 24, y: 7, z: 24, centerY: 1.3 },
};

/**
 * Blanket families (engine kinds 5 and 7): field/lighting textures use
 * mirrored repeat on S/R (engine/index.mjs), so density and lighting tile
 * with period 2·span. That does NOT make traversal endless on its own:
 * trace.glsl intersects a 140 km box centred on the origin and caps
 * blanket integration at 42 km, so an eye that keeps flying one way
 * reaches the box edge and the deck disappears ahead. The eye itself
 * must wrap modulo the mirrored-repeat period (see cloudLabWrapSpanKm).
 */
export function isBlanketFamily(family: CloudLabFamily): boolean {
  return family === 'stratocumulus' || family === 'sea';
}

/**
 * Horizontal wrap period (km) for the cloud-space eye on one axis.
 * Finite formations wrap at their span (re-enter the same formation).
 * Blankets wrap at 2·span, the mirrored-repeat period of their
 * field/lighting textures (stratocumulus span 21 km → 42 km, sea span
 * 24 km → 48 km, spans from engine/library.mjs), which keeps the eye
 * within ±24 km of the origin, so the 42 km integration reach always
 * stays inside the shader's 140 km box.
 *
 * Honest reserve: the shader's noise/advection terms (drift, billow,
 * cells) are functions of world position/time and are not periodic at
 * 42/48 km, so a slight pop can show at the wrap instant. That is
 * preferable to the deck vanishing for the rest of the flight.
 */
export function cloudLabWrapSpanKm(family: CloudLabFamily, axis: 'x' | 'z'): number {
  const span = CLOUD_LAB_SPAN_KM[family][axis];
  return isBlanketFamily(family) ? span * 2 : span;
}

/**
 * True only when the WebGPU canvas configuration is known opaque: the
 * cloud canvas behind it could never show through, so Cloud Lab must
 * fall back instead of hiding the game's sky behind a black frame.
 * Unknown (null/undefined, context not configured yet) is not a block.
 */
export function isOpaqueWebGpuAlphaMode(alphaMode: unknown): boolean {
  return alphaMode === 'opaque';
}

/**
 * A WebGL2 context loss only forces the fallback mode when Cloud Lab was
 * actually on (active or loading). If the pilot had switched it off
 * manually, that choice stands; the dead engine is dropped either way
 * and the next manual enable recreates a fresh canvas.
 */
export function shouldFallbackOnContextLoss(mode: string): boolean {
  return mode === 'active' || mode === 'loading';
}

export interface CloudLabPreset {
  readonly cloud: CloudLabFamily;
  readonly lighting: CloudLabLighting;
  /** Engine time scale for internal cloud advection (seconds = t · wind). */
  readonly wind: number;
  /** Density multiplier handed to the engine (extinction scale). */
  readonly density: number;
  /** Optional engine lift (advection); passage recipe uses 0.6. */
  readonly lift?: number;
  readonly label: string;
}

/** Lighting palette from sun elevation; the sun position itself stays exact. */
export function lightingForSunElevation(sunElevationDeg: number, storm: boolean): CloudLabLighting {
  if (sunElevationDeg < -2) return 'moon';
  if (storm) return 'storm';
  if (sunElevationDeg < 2.5) return 'ember';
  if (sunElevationDeg < 7) return 'dawn';
  if (sunElevationDeg < 20) return 'gold';
  if (sunElevationDeg < 32) return 'silver';
  return 'alpine';
}

/**
 * Automatic preset from the game's own weather + sun + coverage settings.
 * The engine scene also receives the exact sun bearing/elevation, so the
 * palette only chooses spectra, never the sun position.
 */
export function presetForWeather(
  weather: WeatherPreset,
  sunElevationDeg: number,
  cloudCoverage: number,
): CloudLabPreset {
  const storm = weather === 'thunderstorm' || weather === 'imc-storm';
  const lighting = lightingForSunElevation(sunElevationDeg, storm);
  const coverage = clamp(cloudCoverage, 0, 1);
  switch (weather) {
    case 'sky-clear':
      return { cloud: 'cirrus', lighting, wind: 1, density: 0.85, label: 'cirrus clair' };
    case 'clear-alpine':
      return {
        cloud: 'cumulus',
        lighting: sunElevationDeg < -2 ? 'moon' : 'alpine',
        wind: 1.1,
        density: 0.9 + coverage * 0.5,
        label: 'cumulus alpin',
      };
    case 'overcast-rain':
      return {
        cloud: 'stratocumulus',
        lighting: sunElevationDeg < -2 ? 'moon' : 'silver',
        wind: 1.4,
        density: 1.05 + coverage * 0.4,
        label: 'stratocumulus couvert',
      };
    case 'thunderstorm':
      return { cloud: 'cumulonimbus', lighting, wind: 2.2, density: 1.2, label: 'cumulonimbus' };
    case 'imc-storm':
      return { cloud: 'supercell', lighting, wind: 2.6, density: 1.25, label: 'supercellule' };
    case 'golden-cumulus':
    default:
      return {
        cloud: 'cumulus',
        lighting,
        wind: 1.6,
        // First screen of the lot: denser than the isolated passage
        // recipe (1.0) so tower edges and gaps read in the narrow
        // portrait chase frame, above the terrain-occluded horizon.
        density: 0.95 + coverage * 0.65,
        lift: 0.6,
        label: 'cumulus doré',
      };
  }
}

/** Manual presets cycled from the overlay; `auto` follows weather + sun. */
export const MANUAL_PRESETS: readonly (CloudLabPreset & { readonly id: string })[] = [
  {
    id: 'passage',
    cloud: 'cumulus',
    lighting: 'gold',
    wind: 1.6,
    density: 1.3,
    lift: 0.6,
    label: 'passage doré',
  },
  { id: 'sea', cloud: 'sea', lighting: 'ember', wind: 1.3, density: 1.2, label: 'mer de nuages' },
  {
    id: 'deck',
    cloud: 'stratocumulus',
    lighting: 'silver',
    wind: 1.4,
    density: 1.25,
    label: 'plafond stratocumulus',
  },
  {
    id: 'storm',
    cloud: 'cumulonimbus',
    lighting: 'storm',
    wind: 2.2,
    density: 1.2,
    label: 'orage',
  },
  {
    id: 'night',
    cloud: 'mammatus',
    lighting: 'moon',
    wind: 1.1,
    density: 1.05,
    label: 'nuit mammatus',
  },
];

/**
 * Per-family framing of the cloud-space eye, from engine/library.mjs
 * (focus) and engine/forms.mjs (where the lobes actually are), checked
 * against the upstream guided routes (public/cloud-lab-test/camera.mjs):
 * decks are skimmed from above (sea), flown under (stratocumulus
 * plafond, mammatus canopy), finite towers are framed from a few km.
 *
 * Why not integrate the eye 1:1 through a finite formation? Measured
 * headless at chase framing (FOV 46°, pitch -10°, portrait): the
 * cumulus cluster fills the frame on approach, then the eye exits the
 * 11.6 km span and the sky ahead is empty until the toroidal wrap —
 * roughly half of a straight flight, and any turn away from the
 * cluster is empty immediately. That is the "quasi aucun nuage"
 * report. So for finite families the eye is anchored ahead of the
 * formation focus along the camera heading (like the guided route),
 * with a slow lateral drift and distance breathing driven by flown
 * distance, both reflected (triangle wave) so motion is continuous
 * with no wrap pop. Honest simplification: the formation never passes
 * behind the aircraft; turning swings it across the sky instead.
 * Blanket decks tile everywhere, so they keep true 1:1 integration
 * with the mirrored-repeat wrap; only their eye altitude is remapped.
 */
export interface CloudLabFamilyFrame {
  /** Formation focus (km), engine/library.mjs. */
  readonly focus: readonly [number, number, number];
  /** Cloud-space eye altitude (km) at the default 1.5 km flight altitude. */
  readonly anchorEyeYKm: number;
  /** Eye altitude gain per km of flight altitude away from 1.5 km. */
  readonly eyeYSlope: number;
  readonly eyeYMinKm: number;
  readonly eyeYMaxKm: number;
  /** Ahead-anchor distance range (km) for finite families; null = blanket. */
  readonly aheadDistanceKm: readonly [number, number] | null;
  /** Lateral drift half-range (km) around the heading axis. */
  readonly lateralKm: number;
}

export const CLOUD_LAB_FRAME: Record<CloudLabFamily, CloudLabFamilyFrame> = {
  // Heads y 0.8-4.1, shelf y ~0.5: eye at focus height, towers ahead.
  cumulus: {
    focus: [0.17, 1.94, 0],
    anchorEyeYKm: 1.85,
    eyeYSlope: 0.22,
    eyeYMinKm: 0.7,
    eyeYMaxKm: 3.4,
    aheadDistanceKm: [3.4, 5.4],
    lateralKm: 1.9,
  },
  cumulonimbus: {
    focus: [-0.35, 5.18, 0],
    anchorEyeYKm: 4,
    eyeYSlope: 0.3,
    eyeYMinKm: 1.6,
    eyeYMaxKm: 6.5,
    aheadDistanceKm: [9.5, 13],
    lateralKm: 3,
  },
  // Fibres around y 3, very low extinction: eye below them, denser preset.
  cirrus: {
    focus: [0, 2.86, 0],
    anchorEyeYKm: 2.3,
    eyeYSlope: 0.2,
    eyeYMinKm: 1,
    eyeYMaxKm: 4.2,
    aheadDistanceKm: [6, 9],
    lateralKm: 3.5,
  },
  lenticular: {
    focus: [0, 2.12, 0],
    anchorEyeYKm: 1.7,
    eyeYSlope: 0.2,
    eyeYMinKm: 0.6,
    eyeYMaxKm: 3.2,
    aheadDistanceKm: [5, 7.5],
    lateralKm: 2.5,
  },
  // Canopy pendants hang to y ~2: eye well under it, deck fills the top.
  mammatus: {
    focus: [0, 2.13, -1.97],
    anchorEyeYKm: 0.35,
    eyeYSlope: 0.16,
    eyeYMinKm: -0.6,
    eyeYMaxKm: 1.3,
    aheadDistanceKm: [2.6, 4.2],
    lateralKm: 2.5,
  },
  // Blanket deck y ~0.3-1.45: eye under it (plafond), never inside it.
  stratocumulus: {
    focus: [0, 1.25, 0],
    anchorEyeYKm: 0.15,
    eyeYSlope: 0.18,
    eyeYMinKm: -0.5,
    eyeYMaxKm: 0.8,
    aheadDistanceKm: null,
    lateralKm: 0,
  },
  supercell: {
    focus: [0, 3.85, 0],
    anchorEyeYKm: 2.4,
    eyeYSlope: 0.26,
    eyeYMinKm: 0.8,
    eyeYMaxKm: 5,
    aheadDistanceKm: [7.5, 11],
    lateralKm: 3,
  },
  // Blanket deck tops y ~1.6-2.3: eye just above them so towers breach
  // the horizon band; the deck itself fills the below-horizon frame
  // wherever terrain does not cover it (measured: 58-92% of frame).
  sea: {
    focus: [0, 1.94, 0],
    anchorEyeYKm: 2.4,
    eyeYSlope: 0.2,
    eyeYMinKm: 2,
    eyeYMaxKm: 3.8,
    aheadDistanceKm: null,
    lateralKm: 0,
  },
};

/**
 * Project flight altitude (km, 0-12) into the family's useful band:
 * anchored at the default 1.5 km cruise, gentle slope so climbing or
 * descending stays perceptible, clamped so the eye never ends up
 * inside a blanket deck or above the towers it should frame.
 */
export function cloudLabEyeAltitudeKm(family: CloudLabFamily, flightAltitudeKm: number): number {
  const frame = CLOUD_LAB_FRAME[family];
  const alt = Number.isFinite(flightAltitudeKm) ? flightAltitudeKm : 1.5;
  return clamp(
    frame.anchorEyeYKm + (alt - 1.5) * frame.eyeYSlope,
    frame.eyeYMinKm,
    frame.eyeYMaxKm,
  );
}

/**
 * Triangle-wave reflection into [-halfRange, halfRange]: continuous
 * (no pop), velocity flips at the bounds. Drives lateral drift and
 * distance breathing from unbounded flown distance.
 */
export function reflectCoord(valueKm: number, halfRangeKm: number): number {
  if (!(halfRangeKm > 0)) return 0;
  const period = halfRangeKm * 4;
  const t = (((valueKm + halfRangeKm) % period) + period) % period;
  return t < halfRangeKm * 2 ? t - halfRangeKm : period - t - halfRangeKm;
}

export interface CloudLabEye {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Cloud-space eye for a finite family: ahead of the focus along the
 * camera heading, offset laterally, at the remapped altitude.
 * `flownKm` (total horizontal distance) drives both the lateral drift
 * (0.35 km per km flown, reflected) and the distance breathing
 * (full swing over 8 km flown, reflected), so straight flight keeps
 * reframing the formation instead of exiting it. Blankets return the
 * focus column at remapped altitude; their caller integrates x/z.
 */
export function cloudLabAheadEye(
  family: CloudLabFamily,
  yawRad: number,
  flownKm: number,
  lateralKm: number,
  flightAltitudeKm: number,
): CloudLabEye {
  const frame = CLOUD_LAB_FRAME[family];
  const y = cloudLabEyeAltitudeKm(family, flightAltitudeKm);
  if (!frame.aheadDistanceKm) return { x: frame.focus[0], y, z: frame.focus[2] };
  const [nearKm, farKm] = frame.aheadDistanceKm;
  const midKm = (nearKm + farKm) / 2;
  const distanceKm = midKm + (reflectCoord(flownKm, 4) / 4) * ((farKm - nearKm) / 2);
  const lateral = reflectCoord(lateralKm + flownKm * 0.35, frame.lateralKm);
  const dirX = Math.sin(yawRad);
  const dirZ = Math.cos(yawRad);
  // Screen-right in cloud space is [cos(yaw), 0, -sin(yaw)] (trace.glsl).
  return {
    x: frame.focus[0] - dirX * distanceKm + Math.cos(yawRad) * lateral,
    y,
    z: frame.focus[2] - dirZ * distanceKm - Math.sin(yawRad) * lateral,
  };
}

/**
 * Wrap a horizontal cloud-space coordinate into [-period/2, period/2).
 * Crossing the edge of a finite formation re-enters the same formation
 * from the other side: density near the box edge is low, but the jump is
 * still a visible "next cloud field" cut, not a seamless tile. Blankets
 * pass their 2·span mirrored-repeat period (cloudLabWrapSpanKm).
 */
export function wrapCloudCoord(valueKm: number, spanKm: number): number {
  const half = spanKm / 2;
  return ((((valueKm + half) % spanKm) + spanKm) % spanKm) - half;
}

/** Adaptive pixel budget, same policy as the isolated test page. */
export const CLOUD_LAB_BUDGET = {
  start: 650_000,
  min: 200_000,
  max: 950_000,
} as const;

/**
 * One adaptation step from a measured FPS window. Returns the next budget;
 * unchanged when fluidity is acceptable or a bound is already reached.
 * In real flight the budget protects the whole frame (WebGPU scene + cloud
 * canvas), so thresholds sit a little higher than the isolated page.
 */
export function adaptPixelBudget(budget: number, fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) return budget;
  if (fps < 26 && budget > CLOUD_LAB_BUDGET.min) {
    return Math.max(CLOUD_LAB_BUDGET.min, Math.round(budget * 0.72));
  }
  if (fps > 54 && budget < CLOUD_LAB_BUDGET.max) {
    return Math.min(CLOUD_LAB_BUDGET.max, Math.round(budget * 1.18));
  }
  return budget;
}

/**
 * Sustained-collapse detector for the automatic fallback: only fires when
 * the budget is already at its floor and FPS stays under the threshold for
 * the whole window, so a loading hitch never kills the cloud sky.
 */
export class SustainedLowFps {
  private lowSinceMs: number | null = null;

  constructor(
    private readonly thresholdFps = 17,
    private readonly windowMs = 6000,
  ) {}

  /** Feed each FPS window; returns true once the collapse is sustained. */
  observe(nowMs: number, fps: number, atMinBudget: boolean): boolean {
    if (!atMinBudget || !Number.isFinite(fps) || fps >= this.thresholdFps) {
      this.lowSinceMs = null;
      return false;
    }
    if (this.lowSinceMs === null) {
      this.lowSinceMs = nowMs;
      return false;
    }
    return nowMs - this.lowSinceMs >= this.windowMs;
  }

  reset(): void {
    this.lowSinceMs = null;
  }
}

/**
 * Quantize a value that would trigger an engine volume re-bake (sun angle,
 * density) so slider drags and coverage drift do not re-bake every frame.
 */
export function quantize(value: number, step: number): number {
  return Math.round(value / step) * step;
}
