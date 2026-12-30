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
    label: 'stratocumulus bas',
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
 * (focus) and engine/forms.mjs (where the lobes actually are), tuned
 * for the « horizon bas » lot: the formation must sit low against the
 * terrain horizon, its dense base below the visual horizon and cloud
 * showing between hills, not a golden sky band cut by blue terrain
 * (Fred's capture: clouds always beyond the horizon, traversal 10%).
 *
 * Three levers, measured headless (SwiftShader, portrait 260x563,
 * chase FOV 46°, camera pitch -10°, cloud coverage = pixels differing
 * from the same scene at density 0; horizon at uvY 0.708):
 * - Eye altitude above the dense base (anchorEyeYKm > baseYKm,
 *   mammatus canopy excepted) and a
 *   shorter ahead distance, so the base projects well below the
 *   horizon instead of floating above the terrain silhouette.
 * - A per-family render-pitch drop (pitchDropDeg, see
 *   cloudLabRenderPitchRad): the cloud camera aims a few degrees
 *   above the real camera, shifting the whole formation and the
 *   golden horizon glow down behind the terrain. Honest cost: the
 *   rendered sun/glow sit that many degrees below their true
 *   bearing elevation; the veil horizon stays on the real pitch.
 * - Tighter lateral drift, so the formation stays centred on the
 *   heading instead of leaving a clear golden gap at screen centre.
 *
 * Golden cumulus, flown 0/2/4/6/9/12 km: before (eye 1.85 km,
 * 3.4-5.4 km, lateral 1.9, no drop) below-horizon coverage
 * 75/65/54/59/78/95% and deep-frame (uvY < 0.45) 67/53/34/41/74/96%,
 * base row uvY 0.12-0.23 at the worst phases. After (eye 2.85 km,
 * 2.6-3.6 km, lateral 1.15, drop 5°) below-horizon 90/82/85/85/96/94%,
 * deep 98/95/98/97/94/95%, base at the frame bottom (uvY 0.001) at
 * every phase and heading tested (yaw 90-335°: below 78-98%).
 * Other families, flown 0/4 km below-horizon before -> after:
 * supercell 66/27% -> 72/78%, cirrus 7/4% -> 33/34% (wispy),
 * lenticular 37/24% -> 84/92%, mammatus 26/28% -> 57/64%,
 * stratocumulus nappe 94-100% below with clear sky above (2%),
 * sea unchanged 85-99%. Cumulonimbus 76/55% -> 70/60% with base
 * at the frame bottom; it keeps a gentler drop because a stronger
 * one emptied the above-horizon anvil (above 20-28%).
 *
 * Why not integrate the eye 1:1 through a finite formation? Measured
 * headless at chase framing: the eye exits the 11.6 km cumulus span
 * and the sky ahead is empty for roughly half of a straight flight,
 * and any turn away from the cluster is empty immediately. So for
 * finite families the eye is anchored ahead of the formation focus
 * along the camera heading, with lateral drift and distance
 * breathing driven by flown distance, both reflected (triangle
 * wave) so motion is continuous with no wrap pop. Honest
 * simplification: the formation never passes behind the aircraft;
 * turning swings it across the sky instead. Blanket decks tile
 * everywhere, so they keep true 1:1 integration with the
 * mirrored-repeat wrap; only their eye altitude is remapped, now
 * above the deck for both blankets so the deck surface, not the
 * engine's below-horizon colour, fills the gaps between hills.
 */
export interface CloudLabFamilyFrame {
  /** Formation focus (km), engine/library.mjs. */
  readonly focus: readonly [number, number, number];
  /** Dense cloud base altitude (km), from engine/forms.mjs lobes. */
  readonly baseYKm: number;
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
  /**
   * Render-pitch drop (degrees): the cloud camera aims this far above
   * the real camera pitch, shifting the formation down on screen so
   * its base crosses the terrain horizon. See framing note above.
   */
  readonly pitchDropDeg: number;
}

export const CLOUD_LAB_FRAME: Record<CloudLabFamily, CloudLabFamilyFrame> = {
  // Heads y 0.8-4.1, shelf y ~0.5, dense base ~0.8: eye above the
  // shelf at 2.85, close (2.6-3.6), drop 5° — measured above.
  cumulus: {
    focus: [0.17, 1.94, 0],
    baseYKm: 0.8,
    anchorEyeYKm: 2.85,
    eyeYSlope: 0.22,
    eyeYMinKm: 2,
    eyeYMaxKm: 3.7,
    aheadDistanceKm: [2.6, 3.6],
    lateralKm: 1.15,
    pitchDropDeg: 5,
  },
  // Anvil y ~8.3, shelf base ~0.6: tall tower needs a gentler drop
  // and more distance than cumulus or the anvil leaves the frame.
  cumulonimbus: {
    focus: [-0.35, 5.18, 0],
    baseYKm: 0.6,
    anchorEyeYKm: 4.6,
    eyeYSlope: 0.3,
    eyeYMinKm: 2.6,
    eyeYMaxKm: 6.8,
    aheadDistanceKm: [8, 10.5],
    lateralKm: 2.2,
    pitchDropDeg: 2,
  },
  // Fibres y ~1.5-4.5, very low extinction: eye just above the main
  // fibre layer so the lower fibres cross the horizon band.
  cirrus: {
    focus: [0, 2.86, 0],
    baseYKm: 2.2,
    anchorEyeYKm: 3.35,
    eyeYSlope: 0.2,
    eyeYMinKm: 2.2,
    eyeYMaxKm: 4.6,
    aheadDistanceKm: [4.8, 6.8],
    lateralKm: 2.4,
    pitchDropDeg: 3,
  },
  // Lens layers y 1.0-3.4: eye inside the stack height, close, so
  // the lowest lens sits below the horizon between hills.
  lenticular: {
    focus: [0, 2.12, 0],
    baseYKm: 1,
    anchorEyeYKm: 2.55,
    eyeYSlope: 0.2,
    eyeYMinKm: 1.5,
    eyeYMaxKm: 3.8,
    aheadDistanceKm: [3.8, 5.4],
    lateralKm: 1.8,
    pitchDropDeg: 4,
  },
  // Canopy pendants hang to y ~2, canopy y ~4.2: a canopy cannot go
  // below the horizon without putting the eye inside it, so the eye
  // rises to 1.55 and the drop (7°) brings pendant bases to the
  // horizon line; the deck still fills the top of the frame.
  mammatus: {
    focus: [0, 2.13, -1.97],
    baseYKm: 2,
    anchorEyeYKm: 1.55,
    eyeYSlope: 0.16,
    eyeYMinKm: 0.7,
    eyeYMaxKm: 2.4,
    aheadDistanceKm: [3, 4.4],
    lateralKm: 1.9,
    pitchDropDeg: 7,
  },
  // Blanket deck y ~0.3-1.45: eye now above the deck (was plafond
  // under it) so deck surface fills below-horizon terrain gaps
  // instead of the engine below-horizon colour. Never inside it:
  // eyeYMinKm stays above the ~1.45 km deck tops.
  stratocumulus: {
    focus: [0, 1.25, 0],
    baseYKm: 0.5,
    anchorEyeYKm: 1.78,
    eyeYSlope: 0.18,
    eyeYMinKm: 1.58,
    eyeYMaxKm: 2.7,
    aheadDistanceKm: null,
    lateralKm: 0,
    // No pitch drop: measured, a 3° drop thinned the just-below-
    // horizon band (bandTop 98/93% -> 53/49%); the deck surface
    // already sits below the horizon from above.
    pitchDropDeg: 0,
  },
  // Wall cloud base ~0.7, flared top y ~7.8: eye raised and closer
  // than the first framing, gentle drop for the tall mesocyclone.
  supercell: {
    focus: [0, 3.85, 0],
    baseYKm: 0.7,
    anchorEyeYKm: 3.45,
    eyeYSlope: 0.26,
    eyeYMinKm: 2,
    eyeYMaxKm: 5.4,
    aheadDistanceKm: [5.8, 8.2],
    lateralKm: 2.2,
    pitchDropDeg: 4,
  },
  // Blanket deck tops y ~1.6-2.3: eye just above them so towers
  // breach the horizon band and the deck fills the below-horizon
  // frame wherever terrain does not cover it.
  sea: {
    focus: [0, 1.94, 0],
    baseYKm: 1.4,
    anchorEyeYKm: 2.4,
    eyeYSlope: 0.2,
    eyeYMinKm: 2.05,
    eyeYMaxKm: 3.6,
    aheadDistanceKm: null,
    lateralKm: 0,
    // No pitch drop and eye unchanged: measured below-horizon
    // 85-99% already; lowering the eye + 2° drop thinned it to 67%.
    pitchDropDeg: 0,
  },
};

/**
 * Render pitch for the cloud camera: real camera pitch plus the
 * family's horizon drop, so the formation and golden horizon glow
 * shift down behind the terrain silhouette. The traversal veil
 * keeps the real pitch for its horizon band (terrain is real; only
 * the cloud image is re-aimed).
 */
export function cloudLabRenderPitchRad(family: CloudLabFamily, pitchRad: number): number {
  return pitchRad + (CLOUD_LAB_FRAME[family].pitchDropDeg * Math.PI) / 180;
}

/**
 * Screen uvY (0 = bottom, 1 = top) of the family's dense cloud base
 * at the anchor framing (anchor eye altitude, mid ahead distance,
 * render pitch with horizon drop). Below cloudLabHorizonUvY means
 * the base crosses under the visual horizon; near or below 0 it
 * leaves the frame bottom, so cloud fills the terrain gaps.
 * Blankets have no ahead distance: their deck extends to the
 * horizon, reported at a nominal 6 km.
 */
export function cloudLabBaseUvY(family: CloudLabFamily, pitchRad: number, fovDeg: number): number {
  const frame = CLOUD_LAB_FRAME[family];
  const distanceKm = frame.aheadDistanceKm
    ? (frame.aheadDistanceKm[0] + frame.aheadDistanceKm[1]) / 2
    : 6;
  const baseAngle = Math.atan2(frame.baseYKm - frame.anchorEyeYKm, distanceKm);
  const halfFov = Math.tan(((fovDeg > 0 ? fovDeg : 46) * Math.PI) / 360);
  return 0.5 + (0.5 * Math.tan(baseAngle - cloudLabRenderPitchRad(family, pitchRad))) / halfFov;
}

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

/** GLSL-style smoothstep, clamped; edge0 may exceed edge1 (falling edge). */
export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Per-family floor for the permanent foreground cloud layer (see
 * cloud-lab-veil.ts, « nuages devant terrain »): even far from the
 * formation and outside any passage episode, the layer stays in
 * front of the terrain at this strength. Dense tower/deck families
 * sit high; wispy cirrus and the mammatus canopy lower, because
 * their sampled mass is thinner — but never near zero: a floor near
 * zero was exactly the old failure (clouds always beyond the
 * horizon, terrain masking everything between episodes).
 */
export const CLOUD_LAB_FOREGROUND_FLOOR: Record<CloudLabFamily, number> = {
  cumulus: 0.58,
  cumulonimbus: 0.58,
  cirrus: 0.34,
  lenticular: 0.42,
  mammatus: 0.46,
  stratocumulus: 0.52,
  supercell: 0.58,
  sea: 0.54,
};

/** Per-family ceiling reached at full proximity inside an episode. */
const FOREGROUND_CEILING: Record<CloudLabFamily, number> = {
  cumulus: 0.92,
  cumulonimbus: 0.92,
  cirrus: 0.62,
  lenticular: 0.72,
  mammatus: 0.78,
  stratocumulus: 0.86,
  supercell: 0.92,
  sea: 0.88,
};

/**
 * Foreground cloud strength, floor..ceiling per family: how much
 * cloud sits *in front of* the aircraft and terrain right now. This
 * is a depth approximation, not a measurement — the vendored engine
 * renders an opaque sky behind the flight canvas, so without this
 * layer the terrain masks every cloud and the formation always reads
 * as beyond the horizon, however low it is framed.
 *
 * Permanent by construction: the per-family floor
 * (CLOUD_LAB_FOREGROUND_FLOOR) always applies. Two bonuses thicken
 * it, both continuous so the layer never pops:
 * - Proximity: finite families use eye distance to the formation
 *   focus (against the ahead-anchor breathing range) and eye altitude
 *   against the focus height; blanket decks use eye altitude against
 *   the deck band the remap approaches (both blankets from above:
 *   sea tops ~1.6-2.3 km, stratocumulus deck ~0.3-1.45 km).
 * - Passage episodes: a smooth bump every 7 km flown (first peak at
 *   2.5 km, ~2.1 km wide with a 0.5 km plateau), scaled by proximity,
 *   standing in for entering a tower edge or skimming a deck top.
 *   Episodes are a bonus on a permanent layer, never its switch:
 *   between them the strength returns to the floor, not to zero.
 * Anti-whiteout lives in the veil shader (alpha cap 0.55, centre
 * keep-clear), not in switching this layer off.
 */
export function cloudLabTraversalStrength(
  family: CloudLabFamily,
  eye: CloudLabEye,
  flownKm: number,
): number {
  const frame = CLOUD_LAB_FRAME[family];
  const flown = Number.isFinite(flownKm) ? Math.max(0, flownKm) : 0;
  const phase = (((flown - 2.5) % 7) + 7) % 7;
  // Falling edge written as 1 - smoothstep(...) (same convention the
  // GLSL veil must use: smoothstep with edge0 >= edge1 is undefined).
  const episode = 1 - smoothstep(0.25, 1.05, Math.min(phase, 7 - phase));

  let proximity: number;
  if (frame.aheadDistanceKm) {
    const [nearKm, farKm] = frame.aheadDistanceKm;
    const distanceKm = Math.hypot(eye.x - frame.focus[0], eye.z - frame.focus[2]);
    // 1.4x far: with the tighter horizon-bas distance ranges the eye
    // sits near the formation for most of the breathing cycle.
    const closeness = clamp((farKm * 1.4 - distanceKm) / (farKm * 1.4 - nearKm), 0, 1);
    const altitudeFactor = clamp(
      1 - Math.abs(eye.y - frame.focus[1]) / (CLOUD_LAB_SPAN_KM[family].y * 0.5),
      0.25,
      1,
    );
    proximity = closeness * altitudeFactor;
  } else if (family === 'sea') {
    // Eye above the deck: proximity rises as the remap lowers it into
    // the tower tops (eyeY floor 2.05 km, tops up to ~2.3 km).
    proximity = clamp((2.75 - eye.y) / 0.75, 0, 1);
  } else {
    // Stratocumulus nappe: eye above the deck (horizon bas), proximity
    // rises as the remap lowers it toward the deck tops (~1.45 km,
    // eyeY floor 1.58 km).
    proximity = clamp((2.35 - eye.y) / 0.8, 0, 1);
  }

  const floor = CLOUD_LAB_FOREGROUND_FLOOR[family];
  const ceiling = FOREGROUND_CEILING[family];
  const bonus = 0.35 * proximity + 0.65 * episode * (0.55 + 0.45 * proximity);
  return clamp(floor + (ceiling - floor) * bonus, floor, 0.92);
}

/**
 * Screen-space horizon height as a UV y (0 = bottom, 1 = top) for the
 * veil's horizon feather: looking down (negative pitch) puts the
 * horizon above centre. Clamped so steep climbs/dives keep the band
 * near the frame edge instead of far outside it.
 */
export function cloudLabHorizonUvY(pitchRad: number, fovDeg: number): number {
  const halfFov = Math.tan(((fovDeg > 0 ? fovDeg : 46) * Math.PI) / 360);
  return clamp(0.5 + (0.5 * Math.tan(-pitchRad)) / halfFov, -0.25, 1.25);
}
