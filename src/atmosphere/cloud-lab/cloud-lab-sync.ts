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
      return { cloud: 'cirrus', lighting, wind: 1, density: 0.55, label: 'cirrus clair' };
    case 'clear-alpine':
      return {
        cloud: 'cumulus',
        lighting: sunElevationDeg < -2 ? 'moon' : 'alpine',
        wind: 1.1,
        density: 0.65 + coverage * 0.4,
        label: 'cumulus alpin',
      };
    case 'overcast-rain':
      return {
        cloud: 'stratocumulus',
        lighting: sunElevationDeg < -2 ? 'moon' : 'silver',
        wind: 1.4,
        density: 0.9 + coverage * 0.45,
        label: 'stratocumulus couvert',
      };
    case 'thunderstorm':
      return { cloud: 'cumulonimbus', lighting, wind: 2.2, density: 1.05, label: 'cumulonimbus' };
    case 'imc-storm':
      return { cloud: 'supercell', lighting, wind: 2.6, density: 1.1, label: 'supercellule' };
    case 'golden-cumulus':
    default:
      return {
        cloud: 'cumulus',
        lighting,
        wind: 1.6,
        density: 0.75 + coverage * 0.55,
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
    density: 1,
    label: 'passage doré',
  },
  { id: 'sea', cloud: 'sea', lighting: 'ember', wind: 1.3, density: 1, label: 'mer de nuages' },
  {
    id: 'deck',
    cloud: 'stratocumulus',
    lighting: 'silver',
    wind: 1.4,
    density: 1,
    label: 'plafond stratocumulus',
  },
  {
    id: 'storm',
    cloud: 'cumulonimbus',
    lighting: 'storm',
    wind: 2.2,
    density: 1.05,
    label: 'orage',
  },
  {
    id: 'night',
    cloud: 'mammatus',
    lighting: 'moon',
    wind: 1.1,
    density: 0.9,
    label: 'nuit mammatus',
  },
];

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
