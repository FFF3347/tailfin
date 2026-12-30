import type { ViewportControlStore } from '@engine/core/viewport-controls';
import { precompileSceneAsync, yieldToMain } from '@engine/three/asset-loader';
import { isAppleMobileDevice } from '@engine/three/device-capabilities';
import type { ThreeWebGPUContext, ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import { createCloudFallbackGuard } from './cloud-fallback-guard';
import { createFlightPipeline } from './flight-pipeline';
import * as THREE from 'three/webgpu';
import { createAtmosphereClouds } from '@/atmosphere/atmosphere-system';
import { createFlightAudio } from '@/audio/flight-audio';
import { registerFlightShortcuts } from '@/aircraft/cockpit-interactions';
import { resolveCamera } from '@/config/camera-profiles';
import { FLEET } from '@/config/fleet.catalog';
import { createFlightCapture, createFlightShutter } from '@/capture/flight-shutter';
import { createFlightQuality } from '@engine/core/flight-quality';
import { createFleet } from '@/aircraft/fleet';
import { flightTimeStep, MPS_TO_KT } from '@/simulation/flight-atmosphere';
import { createTimedCourse } from '@/gameplay/timed-course';
import { preloadAircraft } from './preload-aircraft';
import { createFlightActors } from './flight-actors';
import { buildFlightLayerToggles } from './flight-layers';
import {
  createFlightSyncCallbacks,
  createSceneDirector,
  resolveInitialLocationMeta,
  type SceneDirectorActions,
  type SceneDirectorState,
} from './scene-director';
import type {
  AircraftId,
  FlightSettings,
  FlightRuntime,
  CockpitToastEvent,
  FlightEvents,
  TeleportLocationInput,
} from '@/contracts';
import { createTerrainWorld } from '@/world/terrain-world';

export type { FlightRuntime, CockpitToastEvent, FlightEvents };

// Stable identities: the quality observer republishes every 90 frames, and
// a fresh budget object each time defeated the identity check in
// setRenderBudget, forcing a renderer resize (canvas backing-store reset)
// at the same cadence even though nothing had changed.
const APPLE_MOBILE_RENDER_BUDGET = { pixels: 320_000, minDpr: 0.5, maxDpr: 0.55 } as const;
const APPLE_MOBILE_CLOUD_BUDGET = { scale: 0.18, raw: 256, resolve: 480 } as const;

export async function createFlight(
  ctx: ThreeWebGPUContext,
  params: FlightSettings,
  viewportControls: ViewportControlStore,
  callbacks?: FlightEvents,
  initialLocation?: TeleportLocationInput,
): Promise<FlightRuntime> {
  const setupStartMs = performance.now();
  const { renderer, scene, camera, canvas, disposables } = ctx;

  viewportControls.setLoadingProgress(0.05);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const appleMobileRenderPath = isAppleMobileDevice();
  // Explicit visual QA mode: opt-in via ?cloud-test=1; normal flights keep their
  // saved weather and the lightweight direct-render path.
  const cloudVisualTest = new URLSearchParams(window.location.search).get('cloud-test') === '1';
  if (cloudVisualTest) {
    params.weather = 'overcast-rain';
    params.cloudCoverage = 1;
    callbacks?.onParamsSync?.({ weather: params.weather, cloudCoverage: params.cloudCoverage });
    console.info('[Tailfin QA] Cloud visual test enabled: overcast weather, full cloud coverage.');
  }

  let aircraftLoadRatio = 0;
  let terrainReady = false;
  const updateFetchProgress = () => {
    const ratio = 0.08 + aircraftLoadRatio * 0.44 + (terrainReady ? 0.24 : 0.06);
    viewportControls.setLoadingProgress(Math.min(0.78, ratio));
  };

  // Volumetric clouds everywhere, iPhone included (Fred's measured-risk
  // choice after the hybrid instanced layer disappointed): Apple mobile
  // runs the raymarch at a strongly reduced scale/steps/texture budget
  // (see quality override below, cloud-noise, cloud-volume, raymarch
  // shader), staged activation + black-frame probe + FPS guard fall back
  // to the hybrid instanced layer automatically. ?clouds=light forces
  // the instanced layer; ?cloud-test=1 forces volumetric QA weather.
  const volumetricClouds =
    cloudVisualTest || new URLSearchParams(window.location.search).get('clouds') !== 'light';
  const atmosphere = createAtmosphereClouds(
    scene,
    renderer,
    params,
    !volumetricClouds,
    appleMobileRenderPath ? 64 : 160,
  );
  disposables.add(() => atmosphere.dispose());

  await yieldToMain();
  if (disposables.isDisposed) throw new Error('Scene disposed during atmosphere bootstrap');

  const terrain = createTerrainWorld({
    applyAerialPerspective: atmosphere.applyAerialPerspective,
    sampleCloudShadow: atmosphere.sampleCloudShadow,
    sampleCloudReflection: atmosphere.sampleCloudReflection,
    initialRegion: params.region,
    ...(initialLocation && {
      initialLat: initialLocation.lat,
      initialLon: initialLocation.lon,
      initialLabel: initialLocation.label,
    }),
    initialAltitudeMeters: params.targetAltitudeMeters,
  });
  scene.add(terrain.terrainGroup);
  disposables.add(() => terrain.dispose());

  const terrainReadyPromise = terrain.readyPromise.then(() => {
    terrainReady = true;
    updateFetchProgress();
  });

  const fleet = createFleet({
    disposables,
    renderer,
    params,
    sampleElevation: (x, z) => terrain.sampleElevation(x, z),
    sampleCloudDensity: atmosphere.sampleCloudDensityCPU,
    reflectSky: atmosphere.reflectSky,
    getSatelliteMapSource: () => terrain.getSatelliteMapSource(),
  });
  scene.add(fleet.group);
  const aircraftReady = preloadAircraft(params.aircraft, fleet, disposables, (ratio) => {
    aircraftLoadRatio = ratio;
    updateFetchProgress();
  });

  const audio = createFlightAudio();
  disposables.add(() => audio.dispose());
  disposables.add(viewportControls.registerSoundscape(audio));
  audio.setEffectsVolume(params.effectsVolume);
  disposables.add(
    audio.subscribe(() => {
      callbacks?.onAudioMuteChange?.(audio.muted);
      callbacks?.onRadioState?.(audio.getRadioState());
    }),
  );
  callbacks?.onAudioMuteChange?.(audio.muted);

  const tryUnlockAudio = (event?: Event) => {
    const target = event?.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (!audio.muted && !audio.isUnlocked) audio.unlock();
  };
  // The menu gesture already primed the shared context: unlock now so
  // sound starts with the flight, not at the first control touch.
  tryUnlockAudio();
  disposables.listen(window, 'pointerdown', tryUnlockAudio, { passive: true, capture: true });
  disposables.listen(window, 'touchend', tryUnlockAudio, { passive: true, capture: true });
  disposables.listen(window, 'keydown', tryUnlockAudio, { passive: true, capture: true });

  const [initialAircraft] = await Promise.all([aircraftReady, terrainReadyPromise]);
  if (disposables.isDisposed) throw new Error('Scene disposed during asset & real-Earth tile load');
  viewportControls.setLoadingProgress(0.8);
  const initialCamera = resolveCamera(FLEET[initialAircraft].camera, params.cameraMode);
  if (initialAircraft !== params.aircraft || initialCamera !== params.cameraMode) {
    params.aircraft = initialAircraft;
    params.cameraMode = initialCamera;
    callbacks?.onParamsSync?.({ aircraft: initialAircraft, cameraMode: params.cameraMode });
  }

  function triggerAircraftAction() {
    if (disposables.isDisposed || session.controlled !== aircraft) return false;
    return fleet.action?.trigger(params.actionCamera && params.autopilot) ?? false;
  }
  function releaseView() {
    if (!fleet.action?.following) return;
    fleet.action.releaseView();
    atmosphere.resetTemporalHistory?.();
  }
  function inspectAction(apply: (action: NonNullable<typeof fleet.action>) => void) {
    if (!fleet.action?.following) return false;
    if (!viewportControls.state.paused) {
      releaseView();
      return false;
    }
    apply(fleet.action);
    return true;
  }
  const { session, aircraft, flightDynamics } = createFlightActors(
    {
      domElement: canvas,
      onAircraftAction: triggerAircraftAction,
      getActionClimbM: () => fleet.action?.climbM ?? 0,
      onSelectView: releaseView,
      onActionDrag: (dx, dy) => inspectAction((a) => a.orbit(dx, dy)),
      onActionZoom: (delta) => inspectAction((a) => a.zoom(delta)),
      isActionView: () => !!fleet.action?.following,
      isPaused: () => viewportControls.state.paused,
      sampleElevation: (x, z) => terrain.sampleElevation(x, z),
      getMaxElevationNear: (x, z, r) => terrain.getMaxElevationNear(x, z, r),
      ...createFlightSyncCallbacks(params, callbacks),
    },
    params,
    camera,
    terrain.getGeoAtWorld,
    (x, y, z, elapsed) =>
      state.cloudsVisible ? atmosphere.sampleCloudDensityCPU(x, y, z, elapsed) : 0,
  );
  disposables.add(() => session.dispose());
  if (!(await fleet.select(params.aircraft, flightDynamics)) || disposables.isDisposed)
    throw new Error('Aircraft selection interrupted during setup');
  if (initialLocation) {
    // Terrain origin is already the chosen place: spawn at its centre with
    // its heading, never at the legacy region-preset offset (SF Bay spawn
    // projected onto Pau landed near Saint-Pé-de-Bigorre).
    flightDynamics.teleportToGlobalSpawn({
      altM: initialLocation.recommendedAltM ?? params.targetAltitudeMeters,
      headingDeg: initialLocation.headingDeg ?? 335,
      label: initialLocation.label,
      lat: initialLocation.lat,
      lon: initialLocation.lon,
      immediate: true,
    });
    atmosphere.resetWeatherOrigin(
      flightDynamics.aircraftPosition,
      initialLocation.lat,
      initialLocation.lon,
    );
  }

  const initialLoc = initialLocation
    ? {
        activeLocationId: initialLocation.id ?? null,
        locationLabel: initialLocation.label,
        locationTag: initialLocation.regionTag ?? initialLocation.label,
      }
    : resolveInitialLocationMeta(params.region);
  const state: SceneDirectorState = {
    currentRegion: params.region,
    currentTargetAltM: params.targetAltitudeMeters,
    currentRadioStation: params.radioStation,
    currentRadioVolume: params.radioVolume,
    activeLocationId: initialLoc.activeLocationId,
    locationLabel: initialLoc.locationLabel,
    locationTag: initialLoc.locationTag,
    isNavigating: false,
    cloudsVisible: true,
    weatherFxVisible: true,
    lastElapsed: 0,
    emaFps: 60,
    lastTelemetry: flightDynamics.getTelemetry(),
  };
  callbacks?.onNavigationState?.({
    activeLocationId: state.activeLocationId,
    locationLabel: state.locationLabel,
    locationTag: state.locationTag,
    isNavigating: false,
  });
  let directorRef: SceneDirectorActions | null = null;

  disposables.add(
    viewportControls.registerLayerToggles(
      buildFlightLayerToggles({
        aircraftGroup: fleet.group,
        state,
        atmosphere,
        terrain,
      }),
    ),
  );

  // Do not allocate the post-processing/cloud-composite render targets on
  // Apple mobile while those passes are disabled: unused GPU memory is
  // exactly what gets the Safari tab killed on iPhone.
  const renderPipeline = !volumetricClouds
    ? null
    : createFlightPipeline(ctx, atmosphere, {
        // TRAA/motion-blur (MRT velocity) is the prime suspect for the
        // silent black frame + stalled tile streaming seen on desktop
        // GPUs: the volumetric cloud composite, bloom and FXAA stay,
        // temporal reprojection goes until it can be proven per-GPU.
        temporalEffects: false,
      });
  const quality = createFlightQuality(
    (status, budget) => {
      terrain.setCityBudget(
        status.level === 'performance' ? 0 : status.level === 'balanced' ? 7 : 13,
      );
      if (appleMobileRenderPath) {
        // Fund the iPhone raymarch from the screen/cloud budgets: fewer
        // shaded pixels, cloud raw edge 256, resolve/history 480.
        atmosphere.setCloudBudget(APPLE_MOBILE_CLOUD_BUDGET);
        viewportControls.setRenderBudget(APPLE_MOBILE_RENDER_BUDGET);
      } else {
        atmosphere.setCloudBudget(budget.clouds);
        viewportControls.setRenderBudget(budget.screen);
      }
      callbacks?.onQuality?.(status);
    },
    callbacks?.initialQuality,
    {
      // Auto quality must never climb back to high/ultra on iPhone: the
      // memory and frame-time cost is what kills the Safari tab.
      // Balanced triples the pixel budget and re-enables city buildings;
      // on iPhone that is exactly the memory spike that kills the tab a
      // few seconds in. Auto stays at Performance on Apple mobile.
      maxAutoLevel: appleMobileRenderPath ? 'performance' : 'balanced',
    },
  );
  let strikes = 0;
  let telemetryNotifyAccum = 0;
  let lastReportedTileCount = -1;

  audio.setRadioVolume?.(state.currentRadioVolume);
  if (state.currentRadioStation !== 'off') audio.setRadioStation?.(state.currentRadioStation);

  const ear = new THREE.Vector3();
  const nose = new THREE.Vector3();
  const stepSimulation = (delta: number, elapsed: number) => {
    const dt = flightTimeStep(delta);
    state.lastElapsed = elapsed;
    if (dt > 0.0005) state.emaFps = state.emaFps * 0.9 + Math.min(240, 1 / dt) * 0.1;

    if (params.region !== state.currentRegion) {
      if (directorRef) {
        directorRef.setRegion(params.region);
        return;
      }
      state.currentRegion = params.region;
      flightDynamics.setRegion(state.currentRegion);
      atmosphere.resetTemporalHistory?.();
    }
    if (Math.abs(params.targetAltitudeMeters - state.currentTargetAltM) > 1) {
      const snapped = flightDynamics.setTargetAltitude(params.targetAltitudeMeters);
      state.currentTargetAltM = snapped;
      params.targetAltitudeMeters = snapped;
      terrain.setAltitudeMeters(flightDynamics.getAltitudeState().effectiveTargetAltM);
    }
    if (params.radioStation !== state.currentRadioStation) {
      state.currentRadioStation = params.radioStation;
      audio.setRadioStation?.(state.currentRadioStation);
    }
    if (Math.abs(params.radioVolume - state.currentRadioVolume) > 0.005) {
      state.currentRadioVolume = THREE.MathUtils.clamp(params.radioVolume, 0, 1);
      audio.setRadioVolume?.(state.currentRadioVolume);
    }

    const subject = session.controlled;
    const rebase = terrain.rebaseOrigin(subject.position.x, subject.position.z);
    if (rebase) {
      session.applyOriginShift(rebase.shiftX, rebase.shiftZ, rebase.reproject);
      fleet.action?.rebase(rebase.reproject);
      atmosphere.shiftOrigin(rebase.shiftX, rebase.shiftZ);
      camera.position.x -= rebase.shiftX;
      camera.position.z -= rebase.shiftZ;
    }

    const point = session.step(dt, elapsed);
    const acPos = aircraft.position;
    const geo = subject === aircraft ? point : terrain.getGeoAtWorld(acPos.x, acPos.z);
    state.lastTelemetry = flightDynamics.getTelemetry();
    const altState = flightDynamics.getAltitudeState();
    state.lastTelemetry.lat = geo.lat;
    state.lastTelemetry.lon = geo.lon;
    state.lastTelemetry.locationLabel = state.locationLabel;
    state.lastTelemetry.locationTag = state.locationTag;
    state.lastTelemetry.selectedAltM = altState.selectedAltM;
    state.lastTelemetry.msaFloorM = altState.msaFloorM;
    state.lastTelemetry.msaActive = altState.msaActive;
    state.lastTelemetry.altMode = altState.mode;
    terrain.setAltitudeMeters(
      subject === aircraft ? altState.effectiveTargetAltM : subject.position.y,
    );

    const subjectAircraft = subject === aircraft ? params.aircraft : null;
    if (!params.autopilot || !subjectAircraft) releaseView();
    const action = fleet.action;
    if (action) {
      const following = action.following;
      const cut = action.step(dt, aircraft.velocity, atmosphere.windVelocity, camera);
      if (cut || following !== action.following) atmosphere.resetTemporalHistory?.();
    }
    const cameraMode = action?.following ? 'chase' : params.cameraMode;
    atmosphere.update({
      aircraft: subjectAircraft,
      dt,
      elapsed,
      camera,
      aircraftPos: subject.position,
      shadowFocus: action?.shadowFocus,
      aircraftVel: subject.velocity,
      attitude: subject.attitude,
      cameraMode,
      weather: params.weather,
      sunElevation: params.sunElevation,
      sunAzimuth: params.sunAzimuth,
      cloudCoverage: params.cloudCoverage,
      cloudsVisible: state.cloudsVisible,
      weatherFxVisible: state.weatherFxVisible,
      region: state.currentRegion,
    });

    const lightningFlash = atmosphere.getLightningFlashIntensity();
    const rainIntensity = atmosphere.getRainIntensity();
    const rainWetness = atmosphere.getRainWetness();
    const strike = atmosphere.getStrikeCount();
    if (
      !state.weatherFxVisible ||
      !(params.weather === 'thunderstorm' || params.weather === 'imc-storm')
    )
      audio.clearThunder();
    if (strike !== strikes) {
      const at = atmosphere.uniforms.uLightningPos.value;
      const pan = ear
        .subVectors(at, camera.position)
        .normalize()
        .dot(nose.set(1, 0, 0).applyQuaternion(camera.quaternion));
      audio.triggerThunder(at.distanceTo(subject.position), pan);
      strikes = strike;
    }

    terrain.update({
      dt,
      elapsed,
      cameraPos: camera.position,
      cameraDirection: camera.getWorldDirection(nose),
      lens:
        cameraMode === 'survey' || cameraMode === 'formation'
          ? {
              distance: camera.focus,
              width:
                2 *
                camera.focus *
                Math.tan((camera.fov * Math.PI) / 360) *
                Math.max(1, camera.aspect),
            }
          : undefined,
      aircraftPos: subject.position,
      sunDirection: atmosphere.sunDirection,
      sunColor: atmosphere.getSunColor(),
      skyColor: atmosphere.getSkyColor(),
      horizonColor: atmosphere.uniforms.uHorizonColor.value,
      horizonWarmColor: atmosphere.uniforms.uHorizonWarmColor.value,
      rainWetness,
      windStrength: atmosphere.getWindStrength(),
      lightningFlash,
      latitude: point.lat,
      lightningPos: atmosphere.uniforms.uLightningPos.value,
    });

    const radioStatus = audio.getRadioState?.();
    state.lastTelemetry.radioStation = radioStatus?.stationId ?? state.currentRadioStation;
    state.lastTelemetry.radioState =
      radioStatus?.state ?? (state.currentRadioStation === 'off' ? 'off' : 'playing');
    fleet.update(state.lastTelemetry, dt, elapsed, rainWetness, rainIntensity);
    const listener = subjectAircraft
      ? state.lastTelemetry
      : {
          ...state.lastTelemetry,
          iasKt: subject.velocity.length() * MPS_TO_KT,
          inCloud: atmosphere.uniforms.uLocalInCloud.value,
        };
    audio.update(
      dt,
      listener,
      cameraMode,
      state.weatherFxVisible ? rainIntensity : 0,
      subjectAircraft,
      0.5 +
        0.5 *
          ear
            .subVectors(camera.position, acPos)
            .normalize()
            .dot(nose.set(0, 0, -1).applyQuaternion(flightDynamics.aircraftQuaternion)),
      params.flaps,
      subjectAircraft ? action?.sound : undefined,
    );

    telemetryNotifyAccum += dt;
    if (telemetryNotifyAccum >= 0.125) {
      telemetryNotifyAccum = 0;
      callbacks?.onTelemetry?.({ ...state.lastTelemetry });
      const stats = terrain.getTileStats();
      const totalTiles = stats.baseTilesLoaded + stats.detailTilesLoaded;
      if (totalTiles !== lastReportedTileCount) {
        lastReportedTileCount = totalTiles;
        ctx.setTelemetryExtra({
          entities: totalTiles,
          entityLabel: `tuiles · nuages ${
            typeof document !== 'undefined'
              ? (document.body.dataset['cloudMode'] ?? 'hybride')
              : 'hybride'
          }`,
        });
      }
    }
  };

  stepSimulation(1 / 60, 0);
  callbacks?.onTelemetry?.({ ...state.lastTelemetry });

  const initialTileStats = terrain.getTileStats();
  lastReportedTileCount = initialTileStats.baseTilesLoaded + initialTileStats.detailTilesLoaded;
  ctx.setTelemetryExtra({ entities: lastReportedTileCount, entityLabel: 'earth tiles' });

  // Keep the flight session alive if an optional GPU pass fails. On iOS,
  // a synchronous render exception previously escaped setup/the RAF callback:
  // simulation + HUD could continue while the canvas stayed on its last frame.
  // iOS Safari can freeze the presented WebGPU image while JavaScript and the
  // HUD continue running. Start Apple mobile devices on the simplest render path:
  // avoid the extra city-lighting, volumetric-cloud and post-processing GPU passes.
  // Start with the direct scene renderer on every platform. The post-processing
  // RenderPipeline can fail silently (black output without throwing), which bypasses
  // the exception-based fallback below while leaving the HUD and audio operational.
  // Re-enable optional GPU passes only after the base scene is visibly rendering.
  let cityLightingEnabled = !appleMobileRenderPath;
  // Staged activation: direct render first, volumetric pipeline after the
  // base scene is visibly rendering, with a black-frame probe and an
  // automatic fallback to the instanced clouds (see render()).
  let cloudPassEnabled = false;
  let postPipelineEnabled = false;
  let volumetricStage = volumetricClouds && renderPipeline ? 'arming' : 'off';
  let volumetricFrames = 0;
  let directProbeMean: number | null = null;
  let blackProbes = 0;
  const cloudFallbackGuard = createCloudFallbackGuard();
  const probeCanvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (probeCanvas) {
    probeCanvas.width = 32;
    probeCanvas.height = 18;
  }
  const probeFrameMean = (): number | null => {
    if (!probeCanvas) return null;
    try {
      const g = probeCanvas.getContext('2d', { willReadFrequently: true });
      if (!g) return null;
      g.drawImage(canvas, 0, 0, probeCanvas.width, probeCanvas.height);
      const data = g.getImageData(0, 0, probeCanvas.width, probeCanvas.height).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += data[i]! + data[i + 1]! + data[i + 2]!;
      return sum / (data.length / 4) / 3;
    } catch {
      return null;
    }
  };
  const setCloudMode = (mode: string) => {
    if (typeof document !== 'undefined') document.body.dataset['cloudMode'] = mode;
  };
  setCloudMode(volumetricClouds ? 'volumetrique-armement' : 'hybride');
  const fallbackToLightweightClouds = (reason: string) => {
    volumetricStage = 'fallback';
    setCloudMode('repli-hybride');
    cloudPassEnabled = false;
    postPipelineEnabled = false;
    atmosphere.setLightweightCloudsVisible?.(true);
    console.warn(`[Tailfin] Volumetric clouds disabled (${reason}); instanced clouds restored.`);
  };
  // A transient direct-render exception must not permanently disable the only
  // remaining render path. Retry on the next frame and report recovery once.
  let directRenderFailures = 0;
  const reportRenderFallback = (pass: string, error: unknown) => {
    console.warn(
      `[Tailfin WebGPU recovery] ${pass} failed; switching to a simpler render path.`,
      error,
    );
  };
  const render = () => {
    if (cityLightingEnabled) {
      try {
        terrain.renderCityLighting(renderer, camera);
      } catch (error) {
        cityLightingEnabled = false;
        reportRenderFallback('city lighting', error);
      }
    }
    if (volumetricStage === 'arming') {
      volumetricFrames++;
      if (volumetricFrames >= 30) {
        volumetricStage = 'probing';
        volumetricFrames = 0;
        cloudPassEnabled = true;
        postPipelineEnabled = true;
        console.info('[Tailfin] Volumetric clouds enabled (staged).');
      }
    }
    if (cloudPassEnabled) {
      try {
        atmosphere.updateCloudPass?.(renderer, camera, null);
      } catch (error) {
        reportRenderFallback('volumetric cloud pass', error);
        fallbackToLightweightClouds('cloud pass exception');
      }
    }
    if (postPipelineEnabled && renderPipeline) {
      try {
        renderPipeline.render();
        if (volumetricStage === 'probing') {
          volumetricFrames++;
          if (volumetricFrames % 5 === 0) {
            // Read in the same task as the render, before presentation
            // clears the drawing buffer. Fail-safe: volumetric stays
            // only on positive proof of a bright frame. A black or
            // unreadable probe counts against it, never for it — the
            // previous abstention path validated a black screen and
            // stalled tile streaming on desktop.
            const mean = probeFrameMean();
            const brightThreshold =
              directProbeMean !== null && directProbeMean > 8
                ? Math.max(4, directProbeMean * 0.25)
                : 8;
            if (mean !== null && mean > brightThreshold) {
              volumetricStage = 'on';
              setCloudMode(appleMobileRenderPath ? 'volumetrique-iphone' : 'volumetrique-pc');
              console.info(`[Tailfin] Volumetric clouds proven bright (probe ${mean.toFixed(1)}).`);
            } else {
              blackProbes++;
              if (blackProbes >= 3 || volumetricFrames >= 90) {
                fallbackToLightweightClouds(
                  mean === null ? 'unreadable frame probe' : 'black frame probe',
                );
              }
            }
          }
        }
        if (appleMobileRenderPath && volumetricStage === 'on') {
          // Sustained slow frames or a later black frame: drop back to
          // the hybrid instanced layer before Safari kills the tab.
          // Paused rendering (menu open) and the first frame after a
          // pause/hidden gap never count as slow flight: they used to
          // restore the old white instanced clouds on resume.
          const guard = cloudFallbackGuard.observe(
            performance.now(),
            viewportControls.state.paused,
          );
          if (guard.fallback) {
            fallbackToLightweightClouds('sustained fps below 18 on iPhone');
          } else if (guard.probeDue) {
            const mean = probeFrameMean();
            if (mean === null || mean <= 4) {
              fallbackToLightweightClouds('late black frame probe on iPhone');
            }
          }
        }
        return;
      } catch (error) {
        reportRenderFallback('post-processing pipeline', error);
        fallbackToLightweightClouds('pipeline exception');
      }
    }
    try {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      // Baseline probe in the same task as the direct render: reading
      // the canvas after presentation returns blank on WebGPU, which
      // is why the previous baseline was unreadable and the guard
      // abstained instead of falling back.
      if (volumetricStage === 'arming' && volumetricFrames >= 25 && directProbeMean === null) {
        directProbeMean = probeFrameMean();
      }
      if (directRenderFailures > 0) {
        console.info(
          `[Tailfin WebGPU recovery] Direct scene rendering recovered after ${directRenderFailures} failed frame(s).`,
        );
        directRenderFailures = 0;
      }
    } catch (error) {
      directRenderFailures++;
      // Keep retrying: WebGPU can recover from a transient frame-level failure.
      // Throttle diagnostics so a persistent device failure does not flood logs.
      if (directRenderFailures === 1 || directRenderFailures % 120 === 0) {
        console.error(
          `[Tailfin WebGPU recovery] Direct scene render failed (${directRenderFailures} consecutive frame(s)); retrying.`,
          error,
        );
      }
    }
  };

  viewportControls.setLoadingProgress(0.9);
  // iOS WebGPU can stall in compileAsync; let its first live render compile on demand.
  if (!isAppleMobileDevice()) await precompileSceneAsync(renderer, scene, camera, disposables);
  if (!disposables.isDisposed) {
    render();
    try {
      if (renderPipeline) fleet.action?.prepare?.(renderPipeline.drawOffscreen);
    } catch (error) {
      reportRenderFallback('fleet action preparation', error);
    }
  }
  const readyMs = Math.round(performance.now() - setupStartMs);
  viewportControls.setLoadingProgress(null);

  const director = createSceneDirector({
    params,
    state,
    camera,
    renderer,
    isWebGPU: ctx.isWebGPU,
    readyMs,
    atmosphere,
    terrain,
    flightDynamics,
    audio,
    ...(callbacks && { callbacks }),
    stepSimulation,
    resetSession: () => {
      fleet.action?.reset();
      session.reset();
    },
    isDisposed: () => disposables.isDisposed,
  });
  directorRef = director;

  registerFlightShortcuts({
    disposables,
    cycleWeather: director.cycleWeather,
    cycleTimeOfDay: director.cycleTimeOfDay,
    cycleRadio: director.cycleRadio,
  });

  const shutter = createFlightShutter(canvas, render, () => disposables.isDisposed);
  const controller: ThreeWebGPUController = {
    observeFrameTime: quality.observe,
    update: stepSimulation,
    render() {
      render();
      shutter.present(atmosphere.getLightningFlashIntensity());
    },
    resize: (width, height, dpr) => {
      renderPipeline?.resize(width, height, dpr);
      atmosphere.resetTemporalHistory?.();
      stepSimulation(0, state.lastElapsed);
    },
    reset: director.reset,
    dispose: () => viewportControls.setLoadingProgress(null),
  };

  async function setAircraft(id: AircraftId) {
    if (!(await fleet.select(id, flightDynamics)) || disposables.isDisposed) return;
    if (params.aircraft !== id) session.reset();
    params.aircraft = id;
    params.cameraMode = resolveCamera(FLEET[id].camera, params.cameraMode);
    callbacks?.onParamsSync?.({ aircraft: id, cameraMode: params.cameraMode });
    atmosphere.resetTemporalHistory?.();
    stepSimulation(0, state.lastElapsed);
    if (renderPipeline) fleet.action?.prepare?.(renderPipeline.drawOffscreen);
    callbacks?.onTelemetry?.({ ...state.lastTelemetry });
  }
  const setReducedFlashes = (reduceFlashes: boolean) => {
    params.reduceFlashes = reduceFlashes;
    callbacks?.onParamsSync?.({ reduceFlashes });
  };
  const setEffectsVolume = (value: number) => {
    const effectsVolume = THREE.MathUtils.clamp(value, 0, 1);
    params.effectsVolume = effectsVolume;
    audio.setEffectsVolume(effectsVolume);
    callbacks?.onParamsSync?.({ effectsVolume });
  };
  return {
    controller,
    ...director,
    setShot(id) {
      releaseView();
      director.setShot(id);
    },
    setCockpitLook(yaw, pitch) {
      releaseView();
      director.setCockpitLook(yaw, pitch);
    },
    triggerAircraftAction,
    getAircraftAction: () => fleet.action?.status() ?? null,
    setActionCamera(enabled) {
      params.actionCamera = enabled;
      if (!enabled) releaseView();
      callbacks?.onParamsSync?.({ actionCamera: enabled });
    },
    setAircraft,
    startCourse: (course) => session.start(createTimedCourse(course, session.point)),
    endActivity: () => session.endActivity(),
    getActivity: () => session.status,
    getFinish: fleet.getFinish,
    applyFinish: fleet.applyFinish,
    inspectAircraft: fleet.inspectAircraft,
    getAircraftCover: fleet.getAircraftCover,
    setReducedFlashes,
    setEffectsVolume,
    setQuality: quality.select,
    getQuality: quality.status,
    getView: flightDynamics.getView,
    ...createFlightCapture(terrain, renderer, render),
    capturePhoto: shutter.capturePhoto,
    onLightningFrame: shutter.onLightningFrame,
  };
}
