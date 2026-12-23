import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { LoadingFlight } from '@/ui/FlightHub';
import { createLanguageSession } from '@/i18n/session';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { preferences } from '@/platform/storage/preferences';
import { useState } from 'react';
import { LaunchScreen } from '@/ui/LaunchScreen';
import type { LaunchLocation } from '@/navigation/france-launch';
import '@/app/base.css';

const FlightDeck = lazy(() => import('@/app/FlightDeck'));
// Keep static aircraft models and textures between visits on secure origins.
if ('serviceWorker' in navigator) {
  void navigator.serviceWorker
    .register(import.meta.env.BASE_URL + 'sw.js', {
      scope: import.meta.env.BASE_URL,
      updateViaCache: 'none',
    })
    .then((registration) => registration.update())
    .catch((error: unknown) => {
      // The simulator remains fully usable when offline storage is unavailable.
      console.info('[Tailfin] Persistent asset cache unavailable:', error);
    });
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing Tailfin mount point');

function TailfinEntry() {
  const [launchLocation, setLaunchLocation] = useState<LaunchLocation | null>(null);
  const bypassLaunch = new URLSearchParams(location.search).has('clean') ||
    new URLSearchParams(location.search).get('hud') === '0';
  return (
    <App>
      {bypassLaunch || launchLocation ? (
        <Suspense fallback={<LoadingFlight />}>
          <FlightDeck initialLocation={launchLocation ?? undefined} />
        </Suspense>
      ) : (
        <LaunchScreen onLaunch={setLaunchLocation} />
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
