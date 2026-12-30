import { StrictMode, lazy, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { LoadingFlight } from '@/ui/FlightHub';
import { createLanguageSession } from '@/i18n/session';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { preferences } from '@/platform/storage/preferences';
import { LaunchScreen, type LaunchSelection } from '@/ui/LaunchScreen';
import { installAudioPriming } from '@/audio/audio-unlock';
import { appBaseUrl } from '@engine/core/asset-url';
import '@/app/base.css';

const FlightDeck = lazy(() => import('@/app/FlightDeck'));
// Keep static aircraft models and textures between visits on secure origins.
if ('serviceWorker' in navigator) {
  void navigator.serviceWorker
    .register(appBaseUrl() + 'sw.js', {
      scope: appBaseUrl(),
      updateViaCache: 'none',
    })
    .then((registration) => registration.update())
    .catch((error: unknown) => {
      // The simulator remains fully usable when offline storage is unavailable.
      console.info('[Tailfin] Persistent asset cache unavailable:', error);
    });
}

// Prime WebAudio on the first menu gesture so engine sound starts with
// the flight instead of at the first in-flight control touch (iOS rule).
installAudioPriming();

const root = document.getElementById('root');
if (!root) throw new Error('Missing Tailfin mount point');

function TailfinEntry() {
  const [launch, setLaunch] = useState<LaunchSelection | null>(null);
  const bypassLaunch =
    new URLSearchParams(location.search).has('clean') ||
    new URLSearchParams(location.search).get('hud') === '0';
  return (
    <App>
      {bypassLaunch || launch ? (
        <Suspense fallback={<LoadingFlight />}>
          <FlightDeck launch={launch ?? undefined} />
        </Suspense>
      ) : (
        <LaunchScreen onLaunch={setLaunch} />
      )}
    </App>
  );
}

const session = await createLanguageSession({
  saved: preferences.language.read(),
  languages: navigator.languages,
  save: preferences.language.write,
});
createRoot(root).render(
  <StrictMode>
    <LanguageProvider session={session}>
      <TailfinEntry />
    </LanguageProvider>
  </StrictMode>,
);
