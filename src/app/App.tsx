import { Component, useMemo, useState, type ReactNode } from 'react';
import { FlightContext } from '@engine/core/FlightContext';
import { ViewportControlStore } from '@engine/core/viewport-controls';
import { TelemetryStore } from '@engine/core/telemetry';
import { useUi } from '@/i18n/LanguageProvider';
import { useStageBridge } from './use-stage-bridge';
import { preferences } from '@/platform/storage/preferences';
import { appBaseUrl } from '@engine/core/asset-url';
import { isAppleMobileDevice } from '@engine/three/device-capabilities';

function Recovery({
  unsupported = false,
  error,
}: {
  unsupported?: boolean;
  error?: Error | undefined;
}) {
  const { t } = useUi();
  // Visible diagnostic: enough for the pilot to report the failure
  // precisely (device class, stage, saved quality) without devtools.
  const diagnostic = [
    error ? 'Erreur : ' + error.message : null,
    'Appareil : ' + (isAppleMobileDevice() ? 'iPhone/iPad (Apple mobile)' : 'autre'),
    'WebGPU : ' + ('gpu' in navigator ? 'présent' : 'absent'),
    'Qualité enregistrée : ' + preferences.quality.read(),
    'Navigateur : ' + navigator.userAgent.slice(0, 120),
  ].filter(Boolean);
  return (
    <main className="recovery">
      <img src={appBaseUrl() + 'tailfin.svg'} width={64} height={64} alt="Tailfin" />
      <h1>{unsupported ? t('app.unsupported') : t('app.interrupted')}</h1>
      <p>{unsupported ? t('app.requirements') : t('app.recover')}</p>
      <pre aria-label="Diagnostic">{diagnostic.join('\n')}</pre>
      <a href={location.href}>{t('app.reload')}</a>
      <a href={location.pathname}>Retour au menu de départ</a>
    </main>
  );
}

class FlightBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; error?: Error }
> {
  override state: { failed: boolean; error?: Error } = { failed: false };
  static getDerivedStateFromError(error: Error) {
    return { failed: true, error };
  }
  override render() {
    return this.state.failed ? <Recovery error={this.state.error} /> : this.props.children;
  }
}

const query = new URLSearchParams(location.search);
const cleanCaptureMode = query.get('clean') === '1' || query.get('hud') === '0';

export function App({ children }: { children: ReactNode }) {
  const [viewportControls] = useState(() => new ViewportControlStore());
  const [telemetry] = useState(() => new TelemetryStore());
  const [hudVisible, setHudVisible] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(false);
  const { isFullscreen, toggleFullscreen } = useStageBridge({
    viewportControls,
    telemetry,
    setControlsOpen,
    setHudVisible,
  });
  const runtime = useMemo(
    () => ({
      viewportControls,
      telemetry,
      chrome: {
        controlsOpen,
        hudVisible,
        cleanCaptureMode,
        isFullscreen,
        setControlsOpen,
        setHudVisible,
        toggleFullscreen,
      },
    }),
    [viewportControls, telemetry, controlsOpen, hudVisible, isFullscreen, toggleFullscreen],
  );

  if (!('gpu' in navigator)) return <Recovery unsupported />;
  return (
    <FlightContext.Provider value={runtime}>
      <FlightBoundary>{children}</FlightBoundary>
    </FlightContext.Provider>
  );
}
