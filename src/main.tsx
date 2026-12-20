import { StrictMode, lazy, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { LoadingFlight } from '@/ui/FlightHub';
import { LaunchScreen } from '@/ui/LaunchScreen';
import type { LaunchLocation } from '@/navigation/france-launch';
import { createLanguageSession } from '@/i18n/session';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { preferences } from '@/platform/storage/preferences';
import '@/app/base.css';

const FlightDeck = lazy(() => import('@/app/FlightDeck'));
const root = document.getElementById('root');
if (!root) throw new Error('Missing Tailfin mount point');
const query = new URLSearchParams(location.search);
const cleanCaptureMode = query.get('clean') === '1' || query.get('hud') === '0';
const sharedFlight = query.has('flight');
const publicPreview = import.meta.env['VITE_PUBLIC_PREVIEW'] === '1';

function TailfinEntry() {
  const [launchLocation, setLaunchLocation] = useState<LaunchLocation | null>(null);
  const shouldLaunch =
    !cleanCaptureMode && !sharedFlight && !publicPreview && launchLocation === null;
  return (
    <App>
      {shouldLaunch ? (
        <LaunchScreen onLaunch={setLaunchLocation} />
      ) : (
        <Suspense fallback={<LoadingFlight />}>
          <FlightDeck initialLocation={launchLocation ?? undefined} />
        </Suspense>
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
