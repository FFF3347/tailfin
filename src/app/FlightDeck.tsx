import { useFlightContext } from '@engine/core/FlightContext';
import { isAppleMobileDevice } from '@engine/three/device-capabilities';
import { type ThreeWebGPUContext, ThreeWebGPUViewport } from '@engine/three/ThreeWebGPUViewport';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import { findLandmarkById, resolveInitialLocationMeta } from '@/navigation';
import type { TimedCourse } from '@/gameplay/timed-course';
import { applyFlyby, sharedFlyby } from '@/navigation/flyby-link';
import { overflight } from '@/navigation/overflight';
import { createFlight } from './create-flight';
import type { QualityMode, QualityStatus } from '@engine/core/flight-quality';
import type {
  AircraftId,
  FlightSettings,
  FlightRuntime,
  FlightTelemetry,
  NavigationStatusEvent,
  RadioStationId,
  RadioStatus,
  RegionPreset,
  TeleportLocationInput,
  WeatherPreset,
} from '@/contracts';
import type { FlightNotice } from '@/ui/FlightToast';
import { FlightHub, LoadingFlight } from '@/ui/FlightHub';
import { preferences } from '@/platform/storage/preferences';
import type { LaunchSelection } from '@/ui/LaunchScreen';
import { START_ALTITUDE_M } from '@/navigation/france-launch';

function flyOver(handle: FlightRuntime, site: ReturnType<typeof findLandmarkById>, lens?: 6 | 7) {
  if (!site) return;
  handle.teleportToLocation(overflight(site, lens));
  if (lens) handle.setShot(lens);
}

export default function FlightDeck({ launch }: { launch?: LaunchSelection | undefined }) {
  const initialLocation = launch?.location;
  const { viewportControls } = useFlightContext();
  const [shared] = useState(() => sharedFlyby(location));
  const [params] = useState<FlightSettings>(() => ({
    ...DEFAULT_FLIGHT_SETTINGS,
    ...(launch && {
      aircraft: launch.aircraft,
      weather: launch.weather,
      targetAltitudeMeters: START_ALTITUDE_M,
    }),
    ...(shared?.kind === 'view' && { aircraft: shared.frame.aircraft }),
    turnResponse: preferences.turnResponse.read(),
    autoLevel: preferences.autoLevel.read(),
    actionCamera: preferences.actionCamera.read(),
    reduceFlashes: preferences.reduceFlashes.read(),
  }));
  const [settings, updateSettings] = useState({ ...params });
  const [ready, setReady] = useState<FlightRuntime | null>(null);
  const handleRef = useRef<FlightRuntime | null>(null);
  const [telemetry, setTelemetry] = useState<FlightTelemetry | null>(null);
  const [quality, setQuality] = useState<QualityStatus>({
    mode: 'auto',
    level: 'high',
    measuredMs: null,
  });
  const [radio, setRadio] = useState<RadioStatus>({
    stationId: params.radioStation,
    state: 'off',
    volume: params.radioVolume,
  });
  const [nav, setNav] = useState<NavigationStatusEvent>(() =>
    initialLocation
      ? {
          activeLocationId: initialLocation.id,
          locationLabel: initialLocation.name,
          locationTag: initialLocation.subtitle,
          isNavigating: false,
        }
      : { ...resolveInitialLocationMeta(params.region), isNavigating: false },
  );
  const [toast, setToast] = useState<FlightNotice | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const notify = useCallback((value: FlightNotice) => {
    window.clearTimeout(timer.current);
    setToast(value);
    timer.current = window.setTimeout(() => setToast(null), 2100);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    return viewportControls.registerDirectorActions({
      setShot: (shotId: number) => handleRef.current?.setShot(shotId),
      setWeather: (weather: WeatherPreset) => handleRef.current?.setWeather(weather),
      setRegion: (region: RegionPreset) => handleRef.current?.setRegion(region),
      setTimeOfDay: (sunElevation: number, sunAzimuth?: number) =>
        handleRef.current?.setTimeOfDay(sunElevation, sunAzimuth),
      setCloudCoverage: (coverage: number) => handleRef.current?.setCloudCoverage(coverage),
      setAutopilot: (enabled: boolean) => handleRef.current?.setAutopilot(enabled),
      setFlaps: (flaps: number) => handleRef.current?.setFlaps(flaps),
      setCockpitLook: (yawDeg: number, pitchDeg: number) =>
        handleRef.current?.setCockpitLook(yawDeg, pitchDeg),
      setRadio: (stationId: RadioStationId) => handleRef.current?.setRadio(stationId),
      setRadioVolume: (volume: number) => handleRef.current?.setRadioVolume(volume),
      teleportToLocation: (loc: TeleportLocationInput) =>
        handleRef.current?.teleportToLocation(loc),
      setLayerVisible: (id: string, visible: boolean) =>
        viewportControls.setLayerVisible(id, visible),
      overfly: (id: string, lens?: 6 | 7) => {
        const site = findLandmarkById(id);
        if (!site) throw new Error('Unknown flyby destination: ' + id);
        if (handleRef.current) flyOver(handleRef.current, site, lens);
      },
      flyToRandomLandmark: () => handleRef.current?.flyToRandomLandmark(),
      setTargetAltitude: (meters: number) => handleRef.current?.setTargetAltitude(meters),
      triggerAircraftAction: () => handleRef.current?.triggerAircraftAction(),
      getAircraftAction: () => handleRef.current?.getAircraftAction(),
      setActionCamera: (enabled: boolean) => handleRef.current?.setActionCamera(enabled),
      getGearState: () => handleRef.current?.getGearState(),
      toggleGear: () => handleRef.current?.toggleGear(),
      getAltitudeState: () => handleRef.current?.getAltitudeState(),
      getTelemetry: () => handleRef.current?.getTelemetry(),
      setAircraft: (id: AircraftId) => handleRef.current?.setAircraft(id),
      setQuality: (mode: QualityMode) => handleRef.current?.setQuality(mode),
      getQuality: () => handleRef.current?.getQuality(),
      setReducedFlashes: (enabled: boolean) => handleRef.current?.setReducedFlashes(enabled),
      beginCaptureTake: (spanMeters: number) => handleRef.current?.beginCaptureTake(spanMeters),
      endCaptureTake: () => handleRef.current?.endCaptureTake(),
      prepareCaptureFrame: () => handleRef.current?.prepareCaptureFrame(),
      getMetrics: () => handleRef.current?.getMetrics(),
      startCourse: (course: TimedCourse) => handleRef.current?.startCourse(course),
      getActivity: () => handleRef.current?.getActivity(),
      endActivity: () => handleRef.current?.endActivity(),
      reset: () => handleRef.current?.reset(),
    });
  }, [viewportControls]);

  const setup = useCallback(
    async (ctx: ThreeWebGPUContext) => {
      const handle = await createFlight(
        ctx,
        params,
        viewportControls,
        {
          onParamsSync: () => updateSettings({ ...params }),
          onTelemetry: setTelemetry,
          onCockpitToast: notify,
          onNavigationState: setNav,
          // Start iPhone/iPad on the safest preset before the first live frame.
          initialQuality:
            launch?.quality ?? (isAppleMobileDevice() ? 'performance' : preferences.quality.read()),
          onQuality: setQuality,
          onRadioState: setRadio,
        },
        initialLocation
          ? {
              id: initialLocation.id,
              lat: initialLocation.lat,
              lon: initialLocation.lon,
              label: initialLocation.name,
              regionTag: initialLocation.subtitle,
              headingDeg: initialLocation.headingDeg,
              recommendedAltM: initialLocation.recommendedAltM,
            }
          : undefined,
      );
      if (!ctx.disposables.isDisposed) {
        if (shared === null) {
          notify({ type: 'flyby', reason: 'invalid' });
        } else if (
          shared?.kind === 'view' &&
          handle.getMetrics().aircraft !== shared.frame.aircraft
        ) {
          notify({ type: 'flyby', reason: 'failed' });
        } else if (shared) {
          try {
            await applyFlyby(handle, shared);
          } catch {
            if (!ctx.disposables.isDisposed) notify({ type: 'flyby', reason: 'failed' });
          }
        }
        if (ctx.disposables.isDisposed) return handle.controller;
        handleRef.current = handle;
        setReady(handle);
      }
      return handle.controller;
    },
    [viewportControls, params, notify, shared, initialLocation],
  );
  return (
    <>
      <ThreeWebGPUViewport
        setup={setup}
        // Alpha canvas: the Cloud Lab sky renders on a canvas behind this
        // one and shows through the transparent clear while active. With
        // Cloud Lab off, the opaque sky dome covers the frame as before.
        alpha
        cameraFov={48}
        cameraNear={0.15}
        cameraFar={360000}
        toneMappingExposure={1}
      />
      {ready && telemetry ? (
        <FlightHub
          handle={ready}
          params={settings}
          telemetry={telemetry}
          nav={nav}
          quality={quality}
          radio={radio}
          toast={toast}
          notify={notify}
        />
      ) : (
        <LoadingFlight />
      )}
    </>
  );
}
