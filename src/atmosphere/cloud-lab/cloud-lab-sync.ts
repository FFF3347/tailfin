import type { WeatherPreset } from '@/contracts';

/**
 * Preset mapping for the Cloud Lab clouds in real flight.
 *
 * History: this module used to sync a vendored WebGL2 sky renderer
 * (public/cloud-lab-test/engine/, MIT © 2026 Lovis Odin) composited
 * behind the flight canvas, with a foreground veil in front. That
 * compositing could not represent depth — terrain masked every
 * background cloud, the veil read as permanent in-cloud — so the
 * « profondeur réelle » lot replaced it with 3D cloud objects inside
 * the WebGPU scene (cloud-lab-depth.ts + cloud-lab-objects.ts).
 * What remains here is only the shared vocabulary: cloud families,
 * lighting palettes, and the weather/manual preset selection. The
 * isolated Cloud Lab test page still uses the vendored engine.
 */

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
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

export interface CloudLabPreset {
  readonly cloud: CloudLabFamily;
  readonly lighting: CloudLabLighting;
  /** Field drift speed scale (objects drift ~wind × 6 m/s). */
  readonly wind: number;
  /** Density multiplier: scales puff opacity in the object shader. */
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

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Automatic preset from the game's own weather + sun + coverage
 * settings. Coverage also drives the visible cluster fraction
 * (cloud-lab-depth.ts); density only thickens each puff.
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
        density: 0.95 + coverage * 0.65,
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
  {
    id: 'cirrus',
    cloud: 'cirrus',
    lighting: 'silver',
    wind: 1,
    density: 1.05,
    label: 'cirrus fin haut',
  },
];
