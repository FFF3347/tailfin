import type * as THREE from 'three/webgpu';
import type { WeatherPreset } from '@/contracts';
import {
  cloudLabAltitudeState,
  CLOUD_LAB_DEPTH_SPECS,
  type CloudLabAltitudeState,
} from './cloud-lab-depth';
import {
  createCloudLabObjects,
  type CloudLabObjects,
  type CloudLabObjectsStats,
} from './cloud-lab-objects';
import { createCloudLabOverlay } from './cloud-lab-overlay';
import {
  MANUAL_PRESETS,
  presetForWeather,
  type CloudLabPreset,
  type Vec3Like,
} from './cloud-lab-sync';

/**
 * Cloud Lab in real flight, « profondeur réelle » lot.
 *
 * The clouds are 3D objects inside the WebGPU scene
 * (cloud-lab-objects.ts): instanced puffs at world positions in a
 * fixed altitude band per preset, depth-tested against terrain and
 * aircraft. This replaced the previous compositing (opaque WebGL2
 * sky behind the flight canvas + permanent foreground veil), which
 * could not represent depth: terrain masked every background cloud
 * (« toujours au-delà de l'horizon »), then the veil read as being
 * inside cloud at every altitude. There is now no external canvas
 * and no screen-space veil: below the band the pilot sees bases,
 * inside it a brief traversal with near-fragment fade, above it a
 * sea of tops. The native sky dome stays visible; only the native
 * lightweight cloud layer is hidden while these objects are active
 * (onActiveChange), and restored when they are switched off.
 *
 * Honest limits: puffs are soft alpha lobes with low-frequency
 * billow (« cotonneux »), not a volumetric raymarch — silhouettes
 * are rounder than the isolated Cloud Lab page, the interior is a single
 * back-shell haze on near puffs only (not a volume), and
 * overlapping puffs composite in CPU back-to-front order without
 * per-fragment sorting. In exchange the depth, altitude (geometry
 * clamped inside the announced band) and occlusion are real, and
 * the cost is two instanced draw calls (front + near interiors).
 *
 * Fallback: if object creation throws, the native Tailfin sky
 * (dome + lightweight clouds) is restored and the reason is shown
 * in the DIAG; the toggle button retries. Sustained low FPS only
 * reduces the drawn instance fraction, never kills the layer.
 */

export interface CloudLabFrameInput {
  readonly cameraPosition: Vec3Like;
  /** Aircraft altitude, metres, for the dessous/dedans/dessus readout. */
  readonly aircraftAltitudeM: number;
  readonly weather: WeatherPreset;
  readonly sunElevationDeg: number;
  readonly sunAzimuthDeg: number;
  readonly cloudCoverage: number;
  readonly elapsedSeconds: number;
  readonly paused: boolean;
}

export type CloudLabMode = 'active' | 'off' | 'fallback';

export interface CloudLabSky {
  readonly mode: CloudLabMode;
  /** True only while the Cloud Lab objects are in the scene. */
  readonly active: boolean;
  update(input: CloudLabFrameInput): void;
  /** Terrain origin rebase: keep the anchored field invariant. */
  shiftOrigin(shiftX: number, shiftZ: number): void;
  /** Called from the flight render loop, before the scene render. */
  frame(): void;
  setEnabled(enabled: boolean): void;
  dispose(): void;
}

export interface CloudLabSkyOptions {
  readonly container: HTMLElement;
  /** The flight scene the cloud objects are added to. */
  readonly scene: THREE.Scene;
  readonly initiallyEnabled: boolean;
  readonly cleanCapture: boolean;
  /** Fired when presented state changes (hide/restore native clouds). */
  readonly onActiveChange: (active: boolean) => void;
}

const BADGE_LABEL = '+ Cloud Lab vol réel · cotonneux';
/** Adaptive drawn-instance fractions, nearest puffs kept. */
const QUALITY_STEPS = [1, 0.75, 0.55] as const;

export function createCloudLabSky(options: CloudLabSkyOptions): CloudLabSky {
  const { container, scene, onActiveChange } = options;
  const { overlay, diag, toggleButton, presetButton } = createCloudLabOverlay(
    container,
    BADGE_LABEL,
    options.cleanCapture,
  );

  let mode: CloudLabMode = 'off';
  let fallbackReason = '';
  let objects: CloudLabObjects | null = null;
  let disposed = false;
  let manualPresetIndex = -1; // -1 = auto (weather + sun)
  let latest: CloudLabFrameInput | null = null;
  let stats: CloudLabObjectsStats | null = null;
  let altitudeState: CloudLabAltitudeState | null = null;
  let dirty = true;

  let qualityStep = 0;
  let qualityCooldownUntil = 0;
  let frames = 0;
  let fpsWindowStart = performance.now();
  let fps = 0;
  let worstFrameMs = 0;
  let lastFrameAt: number | null = null;
  let slowGapStreak = 0;
  let lastDiagAt = 0;

  // Cached auto preset: weather/sun/coverage are settings, so the
  // frame loop reuses one object instead of allocating per frame.
  let cachedPreset: CloudLabPreset | null = null;
  let cachedKey = '';
  function currentPreset(): CloudLabPreset {
    if (manualPresetIndex >= 0) return MANUAL_PRESETS[manualPresetIndex]!;
    if (!latest) return presetForWeather('golden-cumulus', 12, 0.5);
    const key = latest.weather + '|' + latest.sunElevationDeg + '|' + latest.cloudCoverage;
    if (!cachedPreset || key !== cachedKey) {
      cachedPreset = presetForWeather(latest.weather, latest.sunElevationDeg, latest.cloudCoverage);
      cachedKey = key;
    }
    return cachedPreset;
  }

  function refreshOverlay(): void {
    const preset = currentPreset();
    presetButton.textContent =
      'Preset : ' + (manualPresetIndex < 0 ? 'Auto · ' + preset.label : preset.label);
    if (mode === 'active') {
      toggleButton.textContent = 'Nuages : Cloud Lab';
      const spec = stats?.spec ?? CLOUD_LAB_DEPTH_SPECS[preset.cloud];
      const altitudeM = latest ? Math.round(latest.aircraftAltitudeM) : null;
      diag.textContent =
        'DIAG Cloud Lab · actif · profondeur réelle · ' +
        (fps > 0
          ? fps.toFixed(0) + ' FPS vol · pire ' + worstFrameMs.toFixed(0) + ' ms'
          : 'mesure FPS…') +
        '\nbase ' +
        spec.baseM +
        ' m · sommet ' +
        spec.topM +
        ' m' +
        (altitudeM !== null && altitudeState
          ? ' · avion ' + altitudeM + ' m · ' + altitudeState
          : '') +
        '\n' +
        (stats
          ? 'instances visibles ' +
            stats.drawn +
            '/' +
            stats.totalPuffs +
            ' · clusters ' +
            stats.visibleClusters +
            '/' +
            stats.totalClusters +
            (stats.backShells > 0 ? ' · coques int. ' + stats.backShells : '')
          : 'instances…') +
        ' · couverture ' +
        Math.round((latest?.cloudCoverage ?? 0) * 100) +
        ' %' +
        (qualityStep > 0
          ? ' · qualité instances ' + Math.round(QUALITY_STEPS[qualityStep]! * 100) + ' %'
          : '');
    } else if (mode === 'fallback') {
      toggleButton.textContent = 'Réessayer Cloud Lab';
      diag.textContent =
        'DIAG Cloud Lab · repli ciel Tailfin\n' +
        fallbackReason +
        ' · En mobilité / Tactile : bouton pour réessayer.';
    } else {
      toggleButton.textContent = 'Nuages : ciel Tailfin';
      diag.textContent = 'DIAG Cloud Lab · désactivé · ciel Tailfin affiché';
    }
    lastDiagAt = performance.now();
  }

  function fallback(reason: string): void {
    if (disposed) return;
    const wasActive = mode === 'active';
    mode = 'fallback';
    fallbackReason = reason;
    if (objects) objects.group.visible = false;
    if (wasActive) onActiveChange(false);
    refreshOverlay();
    console.warn('[Tailfin] Cloud Lab fallback:', reason);
  }

  function ensureObjects(): boolean {
    if (objects) return true;
    try {
      objects = createCloudLabObjects(scene);
      return true;
    } catch (error) {
      fallback(
        'création des nuages 3D impossible (' +
          (error instanceof Error ? error.message : String(error)) +
          ')',
      );
      return false;
    }
  }

  function resetFpsWindow(now = performance.now()): void {
    slowGapStreak = 0;
    frames = 0;
    fpsWindowStart = now;
    worstFrameMs = 0;
    lastFrameAt = null;
    qualityCooldownUntil = Math.max(qualityCooldownUntil, now + 2000);
  }

  function setEnabled(enabled: boolean): void {
    if (disposed) return;
    if (!enabled) {
      const wasActive = mode === 'active';
      mode = 'off';
      if (objects) objects.group.visible = false;
      if (wasActive) onActiveChange(false);
      refreshOverlay();
      return;
    }
    if (mode === 'active') return;
    if (!ensureObjects()) return;
    mode = 'active';
    objects!.group.visible = true;
    dirty = true;
    resetFpsWindow();
    onActiveChange(true);
    refreshOverlay();
  }

  toggleButton.addEventListener('click', () => {
    setEnabled(mode !== 'active');
  });
  presetButton.addEventListener('click', () => {
    manualPresetIndex = manualPresetIndex + 1 >= MANUAL_PRESETS.length ? -1 : manualPresetIndex + 1;
    dirty = true;
    refreshOverlay();
  });

  const onVisibility = (): void => {
    resetFpsWindow();
    dirty = true;
  };
  document.addEventListener('visibilitychange', onVisibility);

  function update(input: CloudLabFrameInput): void {
    latest = input;
  }

  function frame(): void {
    if (disposed || mode !== 'active' || !objects || !latest) return;
    const now = performance.now();
    const preset = currentPreset();
    altitudeState = cloudLabAltitudeState(
      latest.aircraftAltitudeM,
      CLOUD_LAB_DEPTH_SPECS[preset.cloud],
    );
    // Sync objects before the scene render. While paused, only a
    // dirty flag (preset/toggle/visibility) re-syncs, so a static
    // frame costs nothing.
    if (!latest.paused || dirty) {
      try {
        stats = objects.update({
          cameraPos: latest.cameraPosition,
          preset,
          coverage: latest.cloudCoverage,
          sunElevationDeg: latest.sunElevationDeg,
          sunAzimuthDeg: latest.sunAzimuthDeg,
          elapsedSeconds: latest.elapsedSeconds,
          qualityFraction: QUALITY_STEPS[qualityStep]!,
        });
      } catch (error) {
        fallback(
          'mise à jour des nuages 3D interrompue (' +
            (error instanceof Error ? error.message : String(error)) +
            ')',
        );
        return;
      }
      dirty = false;
    }

    // FPS accounting over continuous presented flight only (pause,
    // background and loading gaps never read as slow).
    if (latest.paused || document.hidden) {
      lastFrameAt = null;
      if (now - lastDiagAt > 500) refreshOverlay();
      return;
    }
    if (lastFrameAt !== null && now - lastFrameAt > 1000) {
      slowGapStreak++;
      if (slowGapStreak === 1) {
        resetFpsWindow(now);
        lastFrameAt = now;
        return;
      }
      worstFrameMs = Math.max(worstFrameMs, now - lastFrameAt);
    } else if (lastFrameAt !== null) {
      slowGapStreak = 0;
      worstFrameMs = Math.max(worstFrameMs, now - lastFrameAt);
    }
    lastFrameAt = now;
    frames++;

    const elapsed = (now - fpsWindowStart) / 1000;
    if (elapsed < 0.5) {
      if (now - lastDiagAt > 500) refreshOverlay();
      return;
    }
    fps = frames / elapsed;
    frames = 0;
    fpsWindowStart = now;
    // Adaptive instance budget: shed farthest puffs under load,
    // restore with headroom. Never a fallback to the native sky.
    if (now > qualityCooldownUntil) {
      if (fps < 24 && qualityStep < QUALITY_STEPS.length - 1) {
        qualityStep++;
        qualityCooldownUntil = now + 4000;
        dirty = true;
      } else if (fps > 50 && qualityStep > 0) {
        qualityStep--;
        qualityCooldownUntil = now + 6000;
        dirty = true;
      }
    }
    refreshOverlay();
    worstFrameMs = 0;
  }

  refreshOverlay();
  if (options.initiallyEnabled) setEnabled(true);

  return {
    get mode() {
      return mode;
    },
    get active() {
      return mode === 'active';
    },
    update,
    shiftOrigin(shiftX, shiftZ) {
      // Forward even while off (objects exist): re-enabling must
      // show the same anchored field. Before first creation there
      // is nothing to keep invariant — the field was invisible.
      objects?.shiftOrigin(shiftX, shiftZ);
      dirty = true;
    },
    frame,
    setEnabled,
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (mode === 'active') onActiveChange(false);
      mode = 'off';
      objects?.dispose();
      objects = null;
      overlay.remove();
    },
  };
}
