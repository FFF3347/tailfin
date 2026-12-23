import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { LoadingFlight } from '@/ui/FlightHub';
import { createLanguageSession } from '@/i18n/session';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { preferences } from '@/platform/storage/preferences';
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
const query = new URLSearchParams(location.search);
const cleanCaptureMode = query.get('clean') === '1' || query.get('hud') === '0';
const sharedFlight = query.has('flight');

function TailfinEntry() {
  return (
    <App>
      <Suspense fallback={<LoadingFlight />}>
        <FlightDeck />
      </Suspense>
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
