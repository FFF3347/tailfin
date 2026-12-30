import type { WeatherPreset } from '@/contracts';
import {
  adaptPixelBudget,
  cloudLabAheadEye,
  cloudLabEyeAltitudeKm,
  cloudLabViewFromCamera,
  cloudLabWrapSpanKm,
  CLOUD_LAB_BUDGET,
  isBlanketFamily,
  isOpaqueWebGpuAlphaMode,
  MANUAL_PRESETS,
  presetForWeather,
  quantize,
  shouldFallbackOnContextLoss,
  SustainedLowFps,
  wrapCloudCoord,
  type CloudLabPreset,
  type Vec3Like,
} from './cloud-lab-sync';

/**
 * Cloud Lab as the live flight sky (lot « + Cloud Lab vol réel »).
 *
 * Compositing: the vendored WebGL2 engine renders an opaque sky+cloud image
 * on its own canvas placed *behind* the WebGPU flight canvas. The flight
 * renderer runs with alpha enabled and a transparent clear, and the
 * atmosphere hides its sky dome + lightweight clouds while Cloud Lab is
 * active, so terrain and aircraft composite over the cloud sky with zero
 * texture copies. Honest limits of this layering:
 * - No depth interaction: terrain/aircraft are always in front of the
 *   clouds. Inside a dense cloud the image whitens, but the terrain stays
 *   drawn over the haze instead of being occluded by it.
 * - Photo capture reads only the WebGPU canvas, so captures taken while
 *   Cloud Lab is active have a transparent sky.
 * - On desktop the volumetric post pipeline (opaque output) is bypassed
 *   while Cloud Lab is active; the direct scene render is used instead.
 *
 * Camera sync: yaw/pitch/roll come from the real flight camera basis and
 * FOV is the camera's vertical FOV. Altitude is remapped per family into
 * the band where the formation actually is (above the sea deck, under
 * the stratocumulus plafond and mammatus canopy, at cumulus focus
 * height — see cloudLabEyeAltitudeKm). Blanket decks integrate camera
 * movement 1:1 in kilometres with the mirrored-repeat wrap at twice
 * their span, so the eye never leaves the shader's 140 km box (see
 * cloudLabWrapSpanKm for the small pop this can cause). Finite
 * formations anchor the eye ahead of the focus along the heading with
 * reflected lateral drift / distance breathing (cloudLabAheadEye):
 * integrating 1:1 through a single finite cluster left the sky ahead
 * empty for roughly half of a straight flight once the eye exited the
 * span, which is the "quasi aucun nuage" this lot fixes.
 * Sun bearing/elevation are the game's exact sun; weather + coverage pick
 * the cloud family, lighting palette and density (manual preset override
 * in the overlay).
 *
 * Fallback: no WebGL2, context loss, engine error, an opaque WebGPU
 * canvas configuration, or sustained low FPS at the minimum pixel
 * budget all restore the game's own sky automatically. After a context
 * loss the retry builds the engine on a brand-new canvas element: a
 * lost canvas keeps returning its lost context, so reusing it would
 * fail shader compilation forever, while waiting for
 * webglcontextrestored may never fire. The overlay toggle switches
 * manually for A/B comparison.
 */

interface CloudLabEngine {
  draw(
    scene: Record<string, unknown>,
    camera: { position: number[]; yaw: number; pitch: number; fov: number; roll: number },
    time: number,
    options: { quality: number; accumulate: boolean },
  ): unknown;
  dispose(): void;
}

interface CloudLabModule {
  createCloudRenderer(canvas: HTMLCanvasElement): Promise<CloudLabEngine>;
}

export interface CloudLabFrameInput {
  readonly cameraPosition: Vec3Like;
  readonly cameraForward: Vec3Like;
  readonly cameraRight: Vec3Like;
  readonly cameraFovDeg: number;
  readonly weather: WeatherPreset;
  readonly sunElevationDeg: number;
  readonly sunAzimuthDeg: number;
  readonly cloudCoverage: number;
  readonly elapsedSeconds: number;
  readonly paused: boolean;
}

export type CloudLabMode = 'loading' | 'active' | 'off' | 'fallback';

export interface CloudLabSky {
  readonly mode: CloudLabMode;
  /** True only while Cloud Lab frames are actually being presented. */
  readonly active: boolean;
  update(input: CloudLabFrameInput): void;
  /** Called from the flight render loop, before the WebGPU scene render. */
  frame(): void;
  setEnabled(enabled: boolean): void;
  dispose(): void;
}

export interface CloudLabSkyOptions {
  readonly container: HTMLElement;
  /** The WebGPU canvas; the cloud canvas is inserted behind it. */
  readonly flightCanvas: HTMLCanvasElement;
  readonly baseUrl: string;
  readonly initiallyEnabled: boolean;
  readonly cleanCapture: boolean;
  /** Fired when presented state changes (hide/restore the game's own sky). */
  readonly onActiveChange: (active: boolean) => void;
}

const BADGE_LABEL = '+ Cloud Lab vol réel · nuages densifiés';

export function createCloudLabSky(options: CloudLabSkyOptions): CloudLabSky {
  const { container, flightCanvas, baseUrl, onActiveChange } = options;

  // Mutable: after a WebGL2 context loss the element is replaced whole
  // (see ensureEngine), because getContext on a lost canvas returns the
  // same lost context and the engine could never recompile its shaders.
  let canvas = createCloudCanvas();
  container.insertBefore(canvas, flightCanvas);

  function createCloudCanvas(): HTMLCanvasElement {
    const el = document.createElement('canvas');
    el.setAttribute('aria-label', 'Ciel de nuages volumétriques Cloud Lab');
    el.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;display:none;z-index:0;pointer-events:none;';
    el.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      onContextLost(el);
    });
    return el;
  }
  flightCanvas.style.position = 'relative';
  flightCanvas.style.zIndex = '1';

  // Overlay: badge + DIAG + controls, left column under the existing DIAG
  // FPS pill, clear of the bottom-centre HUD and top-right quick actions.
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:absolute;left:max(12px,env(safe-area-inset-left));' +
    'top:calc(max(12px,env(safe-area-inset-top)) + 44px);z-index:17;' +
    'display:flex;flex-direction:column;gap:6px;align-items:flex-start;' +
    'font:600 11px/1.35 ui-monospace,monospace;color:#f6fafc;pointer-events:none;' +
    (options.cleanCapture ? 'display:none;' : '');
  const badge = document.createElement('div');
  badge.textContent = BADGE_LABEL;
  badge.style.cssText =
    'padding:5px 10px;border-radius:999px;background:#f97316;color:#111;' +
    'font:800 11px/1.2 system-ui,sans-serif;box-shadow:0 4px 18px #0008;';
  const diag = document.createElement('div');
  diag.style.cssText =
    'padding:6px 9px;border-radius:8px;background:rgba(5,14,24,.68);' +
    'border:1px solid rgba(210,227,239,.18);white-space:pre-line;max-width:min(78vw,340px);';
  const buttons = document.createElement('div');
  buttons.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;pointer-events:auto;';
  const buttonCss =
    'min-height:36px;padding:7px 12px;border-radius:999px;border:1px solid rgba(210,227,239,.25);' +
    'background:rgba(8,17,28,.78);color:#f6fafc;font:650 11px system-ui,sans-serif;cursor:pointer;';
  const toggleButton = document.createElement('button');
  toggleButton.type = 'button';
  toggleButton.style.cssText = buttonCss;
  const presetButton = document.createElement('button');
  presetButton.type = 'button';
  presetButton.style.cssText = buttonCss;
  buttons.append(toggleButton, presetButton);
  overlay.append(badge, diag, buttons);
  container.appendChild(overlay);

  let mode: CloudLabMode = 'off';
  let fallbackReason = '';
  let engine: CloudLabEngine | null = null;
  let engineLoading: Promise<CloudLabEngine> | null = null;
  let contextLost = false;
  // Bumped on every context loss / canvas swap so an engine build that
  // was in flight on the dead canvas is discarded instead of adopted.
  let canvasGeneration = 0;
  let alphaVerified = false;
  let disposed = false;
  let manualPresetIndex = -1; // -1 = auto (weather + sun)
  let latest: CloudLabFrameInput | null = null;
  let presented = false;

  // Blanket-deck eye (km): x/z integrate flight movement 1:1 with the
  // mirrored-repeat wrap. Finite families ignore it and anchor ahead
  // of their focus instead (cloudLabAheadEye), driven by flownKm and
  // lateralKm below. Both trackers always run so a preset switch never
  // jumps back to a stale position.
  const cloudPos = { x: 0, z: -4.2 };
  let flownKm = 0;
  let lateralKm = 0;
  let prevCameraPos: Vec3Like | null = null;
  // Last presented eye altitude / density, for the DIAG line.
  let presentedEyeYKm = Number.NaN;

  // Adaptive quality, same policy as the isolated test page.
  let pixelBudget: number = CLOUD_LAB_BUDGET.start;
  let containerW = 0;
  let containerH = 0;
  let frames = 0;
  let fpsWindowStart = performance.now();
  let fps = 0;
  let worstFrameMs = 0;
  let lastFrameAt: number | null = null;
  let adaptCooldownUntil = 0;
  let slowGapStreak = 0;
  const sustainedLow = new SustainedLowFps();

  // Sun/density actually handed to the engine; quantized + throttled because
  // changing them re-bakes the engine light volume.
  let appliedSun = { bearing: Number.NaN, elevation: Number.NaN };
  let appliedDensity = Number.NaN;
  let lastBakeParamsAt = 0;

  let lastDrawSignature = '';

  function currentPreset(): CloudLabPreset {
    if (manualPresetIndex >= 0) return MANUAL_PRESETS[manualPresetIndex]!;
    if (!latest) return presetForWeather('golden-cumulus', 12, 0.5);
    return presetForWeather(latest.weather, latest.sunElevationDeg, latest.cloudCoverage);
  }

  function setPresented(next: boolean): void {
    if (presented === next) return;
    presented = next;
    canvas.style.display = next ? 'block' : 'none';
    onActiveChange(next);
  }

  function refreshOverlay(): void {
    const preset = currentPreset();
    presetButton.textContent =
      'Preset : ' + (manualPresetIndex < 0 ? 'Auto · ' + preset.label : preset.label);
    if (mode === 'active') {
      toggleButton.textContent = 'Nuages : Cloud Lab';
      diag.textContent =
        'DIAG Cloud Lab · actif · ' +
        (fps > 0
          ? fps.toFixed(0) + ' FPS vol · pire ' + worstFrameMs.toFixed(0) + ' ms'
          : 'mesure FPS…') +
        '\n' +
        canvas.width +
        '×' +
        canvas.height +
        ' px · qualité 0 · budget ' +
        Math.round(pixelBudget / 1000) +
        ' kpx · ' +
        preset.cloud +
        '/' +
        preset.lighting +
        ' · densité ' +
        preset.density.toFixed(2).replace('.', ',') +
        (Number.isFinite(presentedEyeYKm)
          ? ' · œil ' + presentedEyeYKm.toFixed(1).replace('.', ',') + ' km'
          : '');
    } else if (mode === 'loading') {
      toggleButton.textContent = 'Nuages : Cloud Lab…';
      diag.textContent = 'DIAG Cloud Lab · chargement moteur + cells.dat (≈ 3,5 Mo)…';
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
  }

  function resetFpsWindow(now = performance.now(), keepSlowGapStreak = false): void {
    if (!keepSlowGapStreak) slowGapStreak = 0;
    frames = 0;
    fpsWindowStart = now;
    worstFrameMs = 0;
    lastFrameAt = null;
    adaptCooldownUntil = Math.max(adaptCooldownUntil, now + 1500);
    sustainedLow.reset();
  }

  function resizeCanvas(): void {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    containerW = w;
    containerH = h;
    const scale = Math.min(
      window.devicePixelRatio || 1,
      Math.sqrt(pixelBudget / Math.max(1, w * h)),
    );
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    lastDrawSignature = '';
  }

  function fallback(reason: string): void {
    if (disposed) return;
    mode = 'fallback';
    fallbackReason = reason;
    setPresented(false);
    refreshOverlay();
    console.warn('[Tailfin] Cloud Lab fallback:', reason);
  }

  function onContextLost(lostCanvas: HTMLCanvasElement): void {
    if (disposed || lostCanvas !== canvas) return;
    contextLost = true;
    canvasGeneration++;
    engine = null;
    engineLoading = null;
    setPresented(false);
    // Respect a manual off: only an active/loading sky is forced into
    // fallback. The dead canvas is swapped on the next enable either way.
    if (shouldFallbackOnContextLoss(mode)) {
      fallback('contexte graphique WebGL2 perdu');
    } else {
      refreshOverlay();
    }
  }

  async function ensureEngine(): Promise<CloudLabEngine> {
    if (engine) return engine;
    if (contextLost) {
      // Fresh element at the same place, fresh context-lost listener
      // (createCloudCanvas binds it). Deterministic, unlike waiting for
      // a webglcontextrestored that may never come.
      const fresh = createCloudCanvas();
      container.insertBefore(fresh, flightCanvas);
      canvas.remove();
      canvas = fresh;
      contextLost = false;
      canvasGeneration++;
      lastDrawSignature = '';
    }
    const generation = canvasGeneration;
    const targetCanvas = canvas;
    engineLoading ??= (async () => {
      // Resolve against the document, not this module: relative bases
      // ('../' in the static preview) are document-relative by design.
      const url = new URL(baseUrl + 'cloud-lab-test/engine/index.mjs', document.baseURI).href;
      const mod = (await import(/* @vite-ignore */ url)) as CloudLabModule;
      const created = await mod.createCloudRenderer(targetCanvas);
      if (generation !== canvasGeneration) {
        // Context was lost while building: this engine sits on a dead
        // canvas. Drop it so the retry path builds on a fresh element.
        try {
          created.dispose();
        } catch {
          // Context already gone; nothing to release.
        }
        throw new Error('contexte graphique WebGL2 perdu pendant le chargement');
      }
      return created;
    })();
    try {
      engine = await engineLoading;
      return engine;
    } catch (error) {
      engineLoading = null;
      throw error;
    }
  }

  /**
   * Read the flight canvas WebGPU alpha mode, if the platform exposes
   * it. Three configures the context lazily on first render, so null
   * (unknown) is normal early on and never blocks; only a known
   * 'opaque' does. Guarded: getContext may return null or throw on
   * engines without this API, and that must not break the flight.
   */
  function flightAlphaMode(): unknown {
    try {
      const ctx = flightCanvas.getContext('webgpu') as {
        getConfiguration?: () => { alphaMode?: unknown } | null;
      } | null;
      return ctx?.getConfiguration?.()?.alphaMode ?? null;
    } catch {
      return null;
    }
  }

  function setEnabled(enabled: boolean): void {
    if (disposed) return;
    if (!enabled) {
      mode = 'off';
      setPresented(false);
      refreshOverlay();
      return;
    }
    if (mode === 'active' || mode === 'loading') return;
    mode = 'loading';
    refreshOverlay();
    void ensureEngine()
      .then(() => {
        if (disposed || mode !== 'loading') return;
        mode = 'active';
        resizeCanvas();
        resetFpsWindow();
        lastDrawSignature = '';
        refreshOverlay();
      })
      .catch((error: unknown) => {
        if (disposed || mode !== 'loading') return;
        fallback(
          'WebGL2 absent ou moteur indisponible (' +
            (error instanceof Error ? error.message : String(error)) +
            ')',
        );
      });
  }

  toggleButton.addEventListener('click', () => {
    setEnabled(mode === 'off' || mode === 'fallback');
  });
  presetButton.addEventListener('click', () => {
    manualPresetIndex = manualPresetIndex + 1 >= MANUAL_PRESETS.length ? -1 : manualPresetIndex + 1;
    lastDrawSignature = '';
    refreshOverlay();
  });

  const onVisibility = (): void => {
    resetFpsWindow();
    lastDrawSignature = '';
  };
  document.addEventListener('visibilitychange', onVisibility);

  function update(input: CloudLabFrameInput): void {
    latest = input;
    const pos = input.cameraPosition;
    if (prevCameraPos) {
      const dx = pos.x - prevCameraPos.x;
      const dz = pos.z - prevCameraPos.z;
      // Ignore teleports and terrain-origin rebases: cloud position stays
      // continuous instead of jumping with the world frame.
      if (Math.hypot(dx, dz) < 2000) {
        // Cloud-space movement is [dx, -dz] / 1000 (see cloud-lab-sync).
        const moveX = dx / 1000;
        const moveZ = -dz / 1000;
        flownKm += Math.hypot(moveX, moveZ);
        const view = cloudLabViewFromCamera(input.cameraForward, input.cameraRight);
        lateralKm += moveX * Math.cos(view.yaw) - moveZ * Math.sin(view.yaw);
        cloudPos.x += moveX;
        cloudPos.z += moveZ;
        // Wrap blankets at their mirrored-repeat period: their
        // field/lighting textures tile at 2·span, but the shader box
        // (140 km centred on the origin, 42 km integration cap) does
        // not follow the eye, so an unwrapped blanket deck ends
        // mid-flight. Finite families anchor ahead instead and never
        // read cloudPos, so wrapping it for them is harmless bookkeeping.
        const family = currentPreset().cloud;
        cloudPos.x = wrapCloudCoord(cloudPos.x, cloudLabWrapSpanKm(family, 'x'));
        cloudPos.z = wrapCloudCoord(cloudPos.z, cloudLabWrapSpanKm(family, 'z'));
      }
    }
    prevCameraPos = { x: pos.x, y: pos.y, z: pos.z };
  }

  function frame(): void {
    if (disposed || mode !== 'active' || !engine || !latest) return;
    const now = performance.now();
    if (container.clientWidth !== containerW || container.clientHeight !== containerH) {
      resizeCanvas();
      resetFpsWindow(now);
    }

    // Opaque WebGPU canvas: the cloud layer behind it can never show
    // through, so fall back with the reason at the DIAG instead of
    // presenting a black sky. Checked until the configuration is known
    // (Three configures lazily on first render), then never again.
    if (!alphaVerified) {
      const alphaMode = flightAlphaMode();
      if (isOpaqueWebGpuAlphaMode(alphaMode)) {
        fallback('canvas WebGPU opaque (alphaMode opaque), ciel Cloud Lab masqué');
        return;
      }
      if (alphaMode !== null && alphaMode !== undefined) alphaVerified = true;
    }

    const preset = currentPreset();
    const view = cloudLabViewFromCamera(latest.cameraForward, latest.cameraRight);
    const flightAltitudeKm = Math.max(0, latest.cameraPosition.y / 1000);
    const eye = isBlanketFamily(preset.cloud)
      ? {
          x: cloudPos.x,
          y: cloudLabEyeAltitudeKm(preset.cloud, flightAltitudeKm),
          z: cloudPos.z,
        }
      : cloudLabAheadEye(preset.cloud, view.yaw, flownKm, lateralKm, flightAltitudeKm);
    presentedEyeYKm = eye.y;

    // Paused with a static camera: keep the last presented cloud frame.
    const signature = [
      eye.x.toFixed(3),
      eye.y.toFixed(3),
      eye.z.toFixed(3),
      view.yaw.toFixed(3),
      view.pitch.toFixed(3),
      view.roll.toFixed(3),
      preset.cloud,
      preset.lighting,
      preset.density.toFixed(2),
      String(preset.lift ?? ''),
      latest.sunElevationDeg.toFixed(0),
      latest.sunAzimuthDeg.toFixed(0),
    ].join('|');
    if (latest.paused && signature === lastDrawSignature && presented) return;
    lastDrawSignature = signature;

    // Throttled, quantized re-bake parameters (sun + density).
    const wantBearing = quantize(latest.sunAzimuthDeg, 2);
    const wantElevation = quantize(latest.sunElevationDeg, 1);
    const wantDensity = quantize(preset.density, 0.05);
    if (
      Number.isNaN(appliedSun.bearing) ||
      ((wantBearing !== appliedSun.bearing ||
        wantElevation !== appliedSun.elevation ||
        wantDensity !== appliedDensity) &&
        now - lastBakeParamsAt > 400)
    ) {
      appliedSun = { bearing: wantBearing, elevation: wantElevation };
      appliedDensity = wantDensity;
      lastBakeParamsAt = now;
    }

    try {
      engine.draw(
        {
          cloud: preset.cloud,
          lighting: preset.lighting,
          bearing: appliedSun.bearing,
          elevation: appliedSun.elevation,
          density: appliedDensity,
          wind: preset.wind,
          ...(preset.lift !== undefined ? { lift: preset.lift } : {}),
        },
        {
          position: [eye.x, eye.y, eye.z],
          yaw: view.yaw,
          pitch: view.pitch,
          fov: latest.cameraFovDeg,
          roll: view.roll,
        },
        latest.elapsedSeconds,
        { quality: 0, accumulate: false },
      );
    } catch (error) {
      fallback(
        'rendu interrompu (' + (error instanceof Error ? error.message : String(error)) + ')',
      );
      return;
    }
    setPresented(true);

    // FPS accounting over continuous presented flight only (same guards as
    // the isolated test page: pause/background/resize never read as slow).
    if (latest.paused || document.hidden) {
      lastFrameAt = null;
      return;
    }
    if (lastFrameAt !== null && now - lastFrameAt > 1000) {
      slowGapStreak++;
      if (slowGapStreak === 1) {
        resetFpsWindow(now, true);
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
    if (elapsed < 0.5) return;
    fps = frames / elapsed;
    frames = 0;
    fpsWindowStart = now;

    if (now > adaptCooldownUntil) {
      const next = adaptPixelBudget(pixelBudget, fps);
      if (next !== pixelBudget) {
        adaptCooldownUntil = now + (next < pixelBudget ? 2500 : 4000);
        pixelBudget = next;
        resizeCanvas();
      }
    }
    if (sustainedLow.observe(now, fps, pixelBudget <= CLOUD_LAB_BUDGET.min)) {
      fallback('FPS trop bas durablement (' + fps.toFixed(0) + ' FPS au budget minimal)');
      return;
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
      return presented;
    },
    update,
    frame,
    setEnabled,
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      setPresented(false);
      engine?.dispose();
      engine = null;
      canvas.remove();
      overlay.remove();
      flightCanvas.style.zIndex = '';
      flightCanvas.style.position = '';
    },
  };
}
