import type { CloudLabFamily, CloudLabLighting } from './cloud-lab-sync';

/**
 * Pure depth model for the Cloud Lab objects in real flight
 * (« profondeur réelle » lot).
 *
 * The previous lot composited an opaque WebGL2 sky behind the flight
 * canvas plus a permanent foreground veil in front of it: terrain
 * always masked the background formation (clouds read as beyond the
 * horizon) and the veil read as being inside cloud at every
 * altitude. No screen-space layer can fix that ordering, so the
 * clouds are now real 3D objects inside the WebGPU scene
 * (cloud-lab-objects.ts): instanced puffs at world positions, in a
 * fixed altitude band per preset, depth-tested against terrain and
 * aircraft. Below the band the pilot sees cloud bases, inside it a
 * brief traversal, above it a sea of cloud tops. There is no
 * screen-space veil at any altitude.
 *
 * Field layout: clusters live on a jittered grid inside a square
 * tile of `tileM` metres. Each cluster anchor is wrapped modulo the
 * tile to its copy nearest the camera, so the field is endless in
 * every heading without following the aircraft heading — turning
 * reveals the same anchored field, flying straight passes clusters
 * that fall behind and re-enter far ahead. The distance fade is
 * per-instance on the puff CENTRE (not per-fragment: a huge puff
 * whose anchor sits on the seam can still have fragments kilometres
 * inside the fade, which popped at alpha ≈ 1 on re-entry). Each
 * puff's fade ends at min(fadeEndM, tileM/2 − |offset| − margin),
 * and at the seam its centre is always at least tileM/2 − |offset|
 * away, so both copies are at alpha 0 when the anchor swaps: no
 * pop, for the worst fragment as for the centre, since the fade is
 * uniform over the puff. Altitude is never wrapped or remapped:
 * base/top are real metres, navigable, and puff geometry is
 * clamped inside the band (centre ± scaleY within [base, top]), so
 * dessous/dedans/dessus readouts are geometrically true — at the
 * 1 500 m spawn the cumulus bases (1 600 m) are really overhead and
 * the sea deck top (1 350 m) really below.
 *
 * Coverage is the visible fraction of clusters (stratified ranks,
 * so the count tracks the weather coverage closely). Deck families
 * keep the same rule; their puffs are simply wide enough to overlap
 * into a deck at moderate coverage.
 *
 * Instance budget: the largest layout is 360 puffs (storm
 * 36 clusters × 10 lobes), one instanced draw call, low-segment
 * spheres. Puffs beyond the distance fade or hidden by coverage
 * are not drawn at all. That is the whole mobile cost: no
 * raymarch, no render target, no texture, no second canvas.
 */

export type CloudLabShape = 'tower' | 'deck' | 'canopy' | 'lens' | 'wispy';

export interface CloudLabDepthSpec {
  readonly family: CloudLabFamily;
  readonly shape: CloudLabShape;
  /** Real cloud base / top, metres. The pilot can fly under, in, over. */
  readonly baseM: number;
  readonly topM: number;
  /** Wrap period of the anchored field, metres. */
  readonly tileM: number;
  /** Clusters per tile side (grid² clusters at full coverage). */
  readonly grid: number;
  readonly puffsPerCluster: number;
  readonly clusterWidthM: readonly [number, number];
  /** Peak puff alpha before density scaling. */
  readonly opacity: number;
  /** Noise erosion strength in the puff shader, 0..1. */
  readonly erosion: number;
  /**
   * Centre-distance fade (m) for a zero-offset puff; a puff offset
   * from its anchor fades earlier (cloudLabCentreFadeEndM) so its
   * fade always ends before the wrap seam. fadeEndM itself stays
   * within tileM/2 − margin for every family.
   */
  readonly fadeStartM: number;
  readonly fadeEndM: number;
}

/**
 * Bands are set against the default 1 500 m cruise: golden cumulus
 * bases just overhead (climb 100 m to enter, tops at 3 400 m), the
 * sea deck below the aircraft, stratocumulus bases overhead,
 * cirrus high. Every band is reachable above and below in normal
 * flight (cruise ceiling 12 000 m), so dessous/dedans/dessus are
 * all flyable states, not framing tricks.
 */
export const CLOUD_LAB_DEPTH_SPECS: Record<CloudLabFamily, CloudLabDepthSpec> = {
  cumulus: {
    family: 'cumulus',
    shape: 'tower',
    baseM: 1_600,
    topM: 3_400,
    tileM: 26_000,
    grid: 7,
    puffsPerCluster: 7,
    clusterWidthM: [2_400, 4_200],
    opacity: 0.85,
    erosion: 0.42,
    fadeStartM: 10_200,
    fadeEndM: 12_700,
  },
  cumulonimbus: {
    family: 'cumulonimbus',
    shape: 'tower',
    baseM: 1_650,
    topM: 5_400,
    tileM: 34_000,
    grid: 6,
    puffsPerCluster: 10,
    clusterWidthM: [3_400, 5_600],
    opacity: 0.92,
    erosion: 0.34,
    fadeStartM: 13_500,
    fadeEndM: 16_700,
  },
  supercell: {
    family: 'supercell',
    shape: 'tower',
    baseM: 1_200,
    topM: 4_800,
    tileM: 34_000,
    grid: 6,
    puffsPerCluster: 10,
    clusterWidthM: [3_600, 5_800],
    opacity: 0.92,
    erosion: 0.3,
    fadeStartM: 13_500,
    fadeEndM: 16_700,
  },
  sea: {
    family: 'sea',
    shape: 'deck',
    baseM: 800,
    topM: 1_350,
    tileM: 32_000,
    grid: 8,
    puffsPerCluster: 5,
    clusterWidthM: [4_200, 6_400],
    opacity: 0.88,
    erosion: 0.36,
    fadeStartM: 12_500,
    fadeEndM: 15_200,
  },
  stratocumulus: {
    family: 'stratocumulus',
    shape: 'deck',
    baseM: 1_750,
    topM: 2_550,
    tileM: 32_000,
    grid: 7,
    puffsPerCluster: 6,
    clusterWidthM: [4_200, 6_400],
    opacity: 0.86,
    erosion: 0.4,
    fadeStartM: 12_500,
    fadeEndM: 15_200,
  },
  mammatus: {
    family: 'mammatus',
    shape: 'canopy',
    baseM: 2_100,
    topM: 3_300,
    tileM: 30_000,
    grid: 7,
    puffsPerCluster: 6,
    clusterWidthM: [3_000, 4_800],
    opacity: 0.85,
    erosion: 0.38,
    fadeStartM: 12_200,
    fadeEndM: 14_700,
  },
  cirrus: {
    family: 'cirrus',
    shape: 'wispy',
    baseM: 5_200,
    topM: 6_400,
    tileM: 40_000,
    grid: 6,
    puffsPerCluster: 6,
    clusterWidthM: [6_000, 10_000],
    opacity: 0.4,
    erosion: 0.55,
    fadeStartM: 15_000,
    fadeEndM: 19_000,
  },
  lenticular: {
    family: 'lenticular',
    shape: 'lens',
    baseM: 2_400,
    topM: 3_800,
    tileM: 32_000,
    grid: 6,
    puffsPerCluster: 7,
    clusterWidthM: [3_600, 5_800],
    opacity: 0.8,
    erosion: 0.25,
    fadeStartM: 12_500,
    fadeEndM: 15_700,
  },
};

/** Hard instance capacity of the single instanced draw. */
export const CLOUD_LAB_MAX_PUFFS = 384;

export function cloudLabPuffBudget(spec: CloudLabDepthSpec): number {
  return spec.grid * spec.grid * spec.puffsPerCluster;
}

/**
 * Near-camera fragment fade (metres of view distance): cloud
 * fragments closer than the start are invisible, full density past
 * the end. Entering a puff therefore dissolves its front shell
 * instead of white-outing the screen or clipping hard, and the far
 * shell stays softly visible during the brief traversal. Mirrored
 * in the TSL shader (cloud-lab-objects.ts) from these constants.
 */
export const CLOUD_LAB_NEAR_FADE_START_M = 50;
export const CLOUD_LAB_NEAR_FADE_END_M = 780;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** GLSL-style smoothstep, clamped; edge0 must be below edge1. */
export function cloudLabSmoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Pure mirror of the shader near fade, for tests. */
export function cloudLabNearFade(viewDistanceM: number): number {
  return cloudLabSmoothstep(CLOUD_LAB_NEAR_FADE_START_M, CLOUD_LAB_NEAR_FADE_END_M, viewDistanceM);
}

/** Generic distance fade shape, 1 near → 0 at fadeEndM. */
export function cloudLabDistanceFade(
  viewDistanceM: number,
  fadeStartM: number,
  fadeEndM: number,
): number {
  return 1 - cloudLabSmoothstep(fadeStartM, fadeEndM, viewDistanceM);
}

/** Safety margin (m) between a puff's fade end and the wrap seam. */
export const CLOUD_LAB_SEAM_MARGIN_M = 50;

/**
 * Effective centre-fade end for one puff. At the wrap seam the
 * anchor is tileM/2 away along the wrapping axis, so the puff
 * centre is at least tileM/2 − |offset| from the camera (3D centre
 * distance is never below its horizontal part). Ending the fade
 * there (minus margin) guarantees alpha 0 on both copies at the
 * swap, whatever the puff size; central lobes keep the full
 * fadeEndM horizon, far-offset lobes dissolve earlier.
 */
export function cloudLabCentreFadeEndM(
  spec: Pick<CloudLabDepthSpec, 'tileM' | 'fadeEndM'>,
  offsetMagM: number,
): number {
  return Math.min(spec.fadeEndM, spec.tileM / 2 - offsetMagM - CLOUD_LAB_SEAM_MARGIN_M);
}

/**
 * Per-instance distance fade on the puff centre distance, computed
 * on the CPU and passed as an instanced attribute: uniform over
 * the whole puff, so no fragment of a seam-crossing puff can be
 * visible while its centre is faded out.
 */
export function cloudLabCentreFade(
  centreDistanceM: number,
  spec: Pick<CloudLabDepthSpec, 'tileM' | 'fadeStartM' | 'fadeEndM'>,
  offsetMagM: number,
): number {
  const endM = cloudLabCentreFadeEndM(spec, offsetMagM);
  const widthM = spec.fadeEndM - spec.fadeStartM;
  return cloudLabDistanceFade(centreDistanceM, endM - widthM, endM);
}

/**
 * Interior back-shell factor for traversal: 1 only inside the
 * puff ellipsoid (normalised distance q ≤ 0.95), ramping to 0 at
 * q = 1.5 so a puff entering the near set never pops, and so a
 * puff merely overhead or alongside never lays a grey interior
 * veil over the scene. Only near puffs get a BackSide shell (cloud-lab-objects.ts), so the fill
 * cost is a few large puffs, not a DoubleSide doubling everywhere;
 * from above a deck (q ≫ 2 vertically) no back shell is drawn.
 */
export function cloudLabBackShellFactor(ellipsoidQ: number): number {
  return 1 - cloudLabSmoothstep(0.95, 1.5, ellipsoidQ);
}

/**
 * Alpha scale of the interior shell vs the front shell. Kept low:
 * inside a puff the far wall is a soft luminous haze, never a
 * grey screen in front of the terrain.
 */
export const CLOUD_LAB_BACK_SHELL_ALPHA = 0.2;

/**
 * Peak alpha of one puff (« cotonneux » lot). A single lobe stays
 * translucent; cotton density comes from several overlapping
 * lobes compositing, the way a real cumulus core builds up. The
 * previous scaling let one golden puff reach ≈ 0.95 alpha, so any
 * overlap saturated into a flat grey veil.
 */
export function cloudLabPeakOpacity(specOpacity: number, presetDensity: number): number {
  const density = Math.min(1.35, Math.max(0.7, presetDensity));
  return Math.min(0.64, (specOpacity * density) / 1.8);
}

/**
 * Pure mirror of the puff fragment density (« cotonneux » lot):
 * a broad fresnel body (ndv = |normal·view|, 1 at the puff centre,
 * 0 at the silhouette) gently reshaped by a low-frequency billow
 * in [-1, 1]. The rim gate forces alpha to 0 at the silhouette
 * whatever the billow does, so edges always dissolve instead of
 * ending on the ellipsoid outline, and the billow can only move
 * density by a bounded, smooth amount — no high-frequency term,
 * no dithering, hence no grain. Mirrored in the TSL shader
 * (cloud-lab-objects.ts).
 */
export function cloudLabCottonDensity(ndv: number, billow: number, erosion: number): number {
  const body = Math.pow(clamp01(ndv), 1.2);
  const shaped = body + Math.min(1, Math.max(-1, billow)) * erosion * 0.34;
  return cloudLabSmoothstep(0.06, 0.86, shaped) * cloudLabSmoothstep(0, 0.3, clamp01(ndv));
}

/**
 * Normalised ellipsoid distance of the camera from a puff centre
 * (rotation ignored, geometric-mean horizontal scale): q < 1 is
 * inside the puff, q ≈ 1 on its surface.
 */
export function cloudLabEllipsoidQ(
  dxM: number,
  dyM: number,
  dzM: number,
  puff: Pick<CloudLabPuff, 'scaleY' | 'horizontalScaleM'>,
): number {
  const horizontal = Math.hypot(dxM, dzM) / puff.horizontalScaleM;
  const vertical = dyM / puff.scaleY;
  return Math.hypot(horizontal, vertical);
}

/**
 * Screen-footprint score for adaptive quality shedding: angular
 * size, so a huge far deck slab outranks a tiny near pouch, while
 * a traversal puff (centre metres away) always scores highest.
 */
export function cloudLabScreenScore(scaleM: number, centreDistanceM: number): number {
  return scaleM / Math.max(centreDistanceM, 50);
}

/**
 * Wrap a tile-local coordinate to the copy nearest the camera:
 * result is always within tileM/2 of the camera coordinate, and
 * shifting either input by a whole tile changes nothing. This is
 * what anchors the field in the world instead of on the heading.
 */
export function wrapCloudLabCoord(localM: number, cameraM: number, tileM: number): number {
  return localM + tileM * Math.round((cameraM - localM) / tileM);
}

export type CloudLabAltitudeState = 'dessous' | 'dedans' | 'dessus';

/** Where the aircraft sits against the preset band, real metres. */
export function cloudLabAltitudeState(
  altitudeM: number,
  spec: Pick<CloudLabDepthSpec, 'baseM' | 'topM'>,
): CloudLabAltitudeState {
  if (altitudeM < spec.baseM) return 'dessous';
  if (altitudeM > spec.topM) return 'dessus';
  return 'dedans';
}

/**
 * Visible cluster fraction for a weather coverage: the coverage
 * itself, clamped. Deck continuity comes from puff width, not from
 * inflating the fraction.
 */
export function cloudLabVisibleFraction(coverage: number): number {
  return Number.isFinite(coverage) ? clamp01(coverage) : 0;
}

export interface CloudLabPuff {
  /** Cluster anchor in tile-local metres, [0, tileM). */
  readonly clusterX: number;
  readonly clusterZ: number;
  /** Stratified coverage rank of the cluster, (0, 1). */
  readonly rank: number;
  /** Puff offset from the cluster anchor, metres. */
  readonly offsetX: number;
  readonly offsetZ: number;
  /** Puff centre altitude, real metres inside the band. */
  readonly yM: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly rotY: number;
  /** |offset| from the anchor, metres (seam fade bound). */
  readonly offsetMagM: number;
  /** Geometric-mean horizontal scale, metres (ellipsoid q). */
  readonly horizontalScaleM: number;
  /** Per-puff shader seed, 0..1, travels with the puff when sorted. */
  readonly seed: number;
}

function seeded(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43_758.5453;
  return value - Math.floor(value);
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Deterministic puff layout for a family: jittered-grid clusters,
 * multi-lobe shapes per family (cumulus towers narrowing with
 * height, flat overlapping decks, mammatus canopy with hanging
 * pouches, stacked lenses, elongated cirrus wisps). Same layout
 * every flight; only the wrap anchor moves with the camera.
 */
export function generateCloudLabLayout(spec: CloudLabDepthSpec): CloudLabPuff[] {
  const bandM = spec.topM - spec.baseM;
  const cellM = spec.tileM / spec.grid;
  const clusterCount = spec.grid * spec.grid;
  // Stratified ranks: shuffle order by a seeded key, then rank by
  // position in that order, so visible count ≈ coverage × clusters
  // at every coverage instead of clumping by chance.
  const order = Array.from({ length: clusterCount }, (_, i) => i).toSorted(
    (a, b) => seeded(a, 91) - seeded(b, 91),
  );
  const rankOf = Array.from({ length: clusterCount }, () => 0);
  order.forEach((cluster, position) => {
    rankOf[cluster] = (position + 0.5) / clusterCount;
  });

  const puffs: CloudLabPuff[] = [];
  for (let cluster = 0; cluster < clusterCount; cluster++) {
    const gx = cluster % spec.grid;
    const gz = Math.floor(cluster / spec.grid);
    const clusterX = (gx + 0.5 + (seeded(cluster, 1) - 0.5) * 0.7) * cellM;
    const clusterZ = (gz + 0.5 + (seeded(cluster, 2) - 0.5) * 0.7) * cellM;
    const width = lerp(spec.clusterWidthM[0], spec.clusterWidthM[1], seeded(cluster, 3));
    const clusterRot = seeded(cluster, 4) * Math.PI;
    const cosR = Math.cos(clusterRot);
    const sinR = Math.sin(clusterRot);
    const n = spec.puffsPerCluster;

    for (let lobe = 0; lobe < n; lobe++) {
      const index = cluster * n + lobe;
      const r1 = seeded(index, 11);
      const r2 = seeded(index, 12);
      const r3 = seeded(index, 13);
      const r4 = seeded(index, 14);
      const main = lobe === 0;
      let yFrac: number;
      let radialFrac: number;
      let scaleX: number;
      let scaleY: number;
      let scaleZ: number;
      switch (spec.shape) {
        case 'tower': {
          // Stacked lobes: wide base shelf, narrower lit towers.
          yFrac = main
            ? 0.16 + r1 * 0.08
            : 0.18 + 0.72 * Math.pow(lobe / (n - 1), 0.9) + (r1 - 0.5) * 0.08;
          radialFrac = main ? 0 : (0.1 + r2 * 0.3) * (1 - yFrac * 0.55);
          scaleX = width * (main ? 0.44 : (0.38 - 0.16 * yFrac) * (0.8 + r3 * 0.4));
          scaleZ = scaleX * (0.72 + r4 * 0.2);
          scaleY = bandM * (0.18 + 0.12 * (1 - yFrac));
          break;
        }
        case 'deck': {
          // Flat overlapping slabs with soft billow tops.
          yFrac = 0.32 + r1 * 0.36;
          radialFrac = main ? 0 : 0.16 + r2 * 0.3;
          scaleX = width * (main ? 0.52 : 0.34 + r3 * 0.2);
          scaleZ = scaleX * (0.78 + r4 * 0.25);
          scaleY = bandM * (0.3 + r2 * 0.12);
          break;
        }
        case 'canopy': {
          // Wide canopy slab, round pouches hanging below it.
          if (main) {
            yFrac = 0.78;
            radialFrac = 0;
            scaleX = width * 0.52;
            scaleZ = scaleX * 0.85;
            scaleY = bandM * 0.16;
          } else {
            yFrac = 0.14 + r1 * 0.32;
            radialFrac = 0.12 + r2 * 0.34;
            scaleX = width * (0.15 + r3 * 0.08);
            scaleZ = scaleX * (0.85 + r4 * 0.2);
            scaleY = bandM * (0.18 + r2 * 0.08);
          }
          break;
        }
        case 'lens': {
          // Stacked lenses, widest mid-stack.
          yFrac = n === 1 ? 0.5 : 0.12 + 0.76 * (lobe / (n - 1));
          radialFrac = (r2 - 0.5) * 0.08;
          scaleX = width * 0.5 * (0.45 + 0.55 * Math.sin(Math.PI * yFrac)) * (0.9 + r3 * 0.15);
          scaleZ = scaleX * (0.55 + r4 * 0.15);
          scaleY = bandM * 0.09;
          break;
        }
        case 'wispy': {
          // Long thin fibres, strongly elongated.
          yFrac = 0.35 + r1 * 0.3;
          radialFrac = main ? 0 : 0.1 + r2 * 0.26;
          scaleX = width * (main ? 0.5 : 0.32 + r3 * 0.2);
          scaleZ = scaleX * (0.14 + r4 * 0.08);
          scaleY = bandM * 0.1;
          break;
        }
      }
      const angle = r2 * Math.PI * 2 + clusterRot;
      const localX = Math.cos(angle) * radialFrac * width;
      const localZ = Math.sin(angle) * radialFrac * width;
      const offsetX = localX * cosR - localZ * sinR;
      const offsetZ = localX * sinR + localZ * cosR;
      // Strict band containment: centre clamped to
      // [base + scaleY, top − scaleY] (stricter than the reviewed
      // 0.85·scaleY, so geometry never crosses the announced
      // base/top). A seeded inset on clamped puffs keeps bases and
      // tops from aligning on one coplanar shelf. scaleY is capped
      // at half the band so the clamp interval is never inverted
      // (no current shape reaches it: max 0.42·band, deck).
      scaleY = Math.min(scaleY, bandM / 2);
      const loM = spec.baseM + scaleY;
      const hiM = spec.topM - scaleY;
      const yRawM = spec.baseM + Math.min(0.92, Math.max(0.08, yFrac)) * bandM;
      const insetM = seeded(index, 23) * bandM * 0.06;
      const yM =
        yRawM < loM
          ? Math.min(loM + insetM, hiM)
          : yRawM > hiM
            ? Math.max(hiM - insetM, loM)
            : yRawM;
      puffs.push({
        clusterX,
        clusterZ,
        rank: rankOf[cluster]!,
        offsetX,
        offsetZ,
        yM,
        scaleX,
        scaleY,
        scaleZ,
        rotY: clusterRot + (r4 - 0.5) * 0.7,
        offsetMagM: Math.hypot(offsetX, offsetZ),
        horizontalScaleM: Math.sqrt(scaleX * scaleZ),
        seed: seeded(index, 17),
      });
    }
  }
  return puffs;
}

export interface CloudLabPalette {
  /** Lit tops (warm for golden presets), linear-ish RGB, may exceed 1. */
  readonly top: readonly [number, number, number];
  /** Grey-blue bases in shade. */
  readonly base: readonly [number, number, number];
  /** Forward-scattering sun glow tint at cloud edges. */
  readonly sun: readonly [number, number, number];
}

/**
 * Cloud Lab golden look, per lighting palette: warm lit tops over
 * grey-blue bases, ember/sea at sunset, dark storm cores, blue
 * moonlit mammatus. The sun direction itself stays the game's.
 */
export const CLOUD_LAB_PALETTES: Record<CloudLabLighting, CloudLabPalette> = {
  gold: { top: [1.38, 0.98, 0.62], base: [0.38, 0.45, 0.6], sun: [1.0, 0.62, 0.34] },
  dawn: { top: [1.18, 0.86, 0.64], base: [0.46, 0.5, 0.6], sun: [1.0, 0.58, 0.36] },
  ember: { top: [1.28, 0.74, 0.5], base: [0.36, 0.38, 0.5], sun: [1.0, 0.52, 0.3] },
  silver: { top: [1.0, 1.02, 1.05], base: [0.48, 0.53, 0.62], sun: [0.95, 0.85, 0.7] },
  alpine: { top: [1.16, 1.13, 1.09], base: [0.55, 0.6, 0.7], sun: [1.0, 0.92, 0.8] },
  storm: { top: [0.54, 0.57, 0.64], base: [0.2, 0.22, 0.28], sun: [0.6, 0.58, 0.55] },
  moon: { top: [0.34, 0.4, 0.54], base: [0.1, 0.13, 0.2], sun: [0.45, 0.55, 0.75] },
};
