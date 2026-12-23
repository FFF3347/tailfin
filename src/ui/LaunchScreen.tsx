import { useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Input } from '@ui-sdk/react/input';
import { parseCoordinates } from '@/navigation';
import {
  isFrenchCoordinate,
  isMetropolitanCoordinate,
  QUICK_PLACES,
  TERRITORIES,
  type LaunchLocation,
} from '@/navigation/france-launch';
import { useUi } from '@/i18n/LanguageProvider';
import { FranceLaunchMap } from './FranceLaunchMap';
import { WorldLaunchMap } from './WorldLaunchMap';
import { preferences } from '@/platform/storage/preferences';
import './launch-screen.css';

interface NominatimPlace {
  place_id?: number;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: {
    country?: string;
    state?: string;
    city?: string;
    town?: string;
    village?: string;
  };
}

interface LaunchScreenProps {
  onLaunch: (location: LaunchLocation) => void;
}

export function LaunchScreen({ onLaunch }: LaunchScreenProps) {
  const { t: translate } = useUi();
  const t = translate as unknown as (key: string, options?: { defaultValue: string }) => string;
  const [selected, setSelected] = useState<LaunchLocation | null>(() =>
    preferences.launchLocation.read(),
  );
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LaunchLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const selectedIsOverseas = selected !== null && !isMetropolitanCoordinate(selected.lat, selected.lon);

  async function searchPlaces() {
    const term = query.trim();
    if (!term) return;
    setError('');
    setResults([]);

    const coordinate = parseCoordinates(term);
    if (coordinate) {
      if (!isFrenchCoordinate(coordinate.lat, coordinate.lon)) {
        setError('Choisissez des coordonnées situées sur le territoire français.');
        return;
      }
      setResults([
        {
          id: 'gps-' + coordinate.lat.toFixed(5) + '-' + coordinate.lon.toFixed(5),
          name: coordinate.formatted,
          subtitle: 'Coordonnées GPS · France',
          lat: coordinate.lat,
          lon: coordinate.lon,
          headingDeg: 335,
          recommendedAltM: 6000,
        },
      ]);
      return;
    }

    setSearching(true);
    try {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.search = new URLSearchParams({
        format: 'jsonv2',
        addressdetails: '1',
        countrycodes: 'fr',
        limit: '8',
        q: term,
      }).toString();
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('search');
      const payload: unknown = await response.json();
      const places = Array.isArray(payload) ? (payload as NominatimPlace[]) : [];
      const mapped = places.flatMap((place, index) => {
        const lat = Number(place.lat);
        const lon = Number(place.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || !isFrenchCoordinate(lat, lon)) {
          return [];
        }
        const parts = (place.display_name ?? '')
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean);
        const name = place.name?.trim() || parts[0] || 'Emplacement sélectionné';
        const subtitle = [
          place.address?.city ||
            place.address?.town ||
            place.address?.village ||
            place.address?.state,
          place.address?.country || 'France',
        ]
          .filter(Boolean)
          .join(' · ');
        return [
          {
            id: 'fr-' + String(place.place_id ?? index),
            name,
            subtitle: subtitle || parts.slice(1, 3).join(', '),
            lat,
            lon,
            headingDeg: 335,
            recommendedAltM: 6000,
          },
        ];
      });
      setResults(mapped);
      if (!mapped.length) setError(t('atlas.none'));
    } catch {
      setError('Recherche indisponible. Vérifiez votre connexion puis réessayez.');
    } finally {
      setSearching(false);
    }
  }

  function confirm() {
    if (!selected) return;
    preferences.launchLocation.write(selected);
    onLaunch(selected);
  }

  return (
    <main className="tf-launch">
      <div className="tf-launch-shell">
        <header className="tf-launch-header">
          <img src={import.meta.env.BASE_URL + 'tailfin.svg'} alt="Tailfin" />
          <span>
            {t('launch.brand', { defaultValue: 'TAILFIN' })}{' '}
            <i>{t('launch.product', { defaultValue: 'FLIGHT SIMULATOR' })}</i>
          </span>
          <span className="tf-launch-region">
            {t('launch.region', { defaultValue: 'FRANCE · OUTRE-MER' })}
          </span>
        </header>

        <section className="tf-launch-intro">
          <p className="tf-launch-eyebrow">
            {t('launch.eyebrow', { defaultValue: 'YOUR NEXT FLIGHT STARTS HERE' })}
          </p>
          <h1>{t('launch.heading', { defaultValue: 'Choisissez votre point de départ.' })}</h1>
          <p>
            {t('launch.intro', {
              defaultValue:
                'De la pointe bretonne aux Alpes, de la Corse aux territoires ultramarins.',
            })}
          </p>
        </section>

        <section className="tf-launch-grid">
          <div className="tf-launch-map-panel">
            <div className="tf-launch-panel-heading">
              <div>
                <span>{t('launch.mapSection', { defaultValue: '01 / CARTE' })}</span>
                <strong>
                  {selectedIsOverseas
                    ? 'Carte du monde'
                    : t('launch.metropolitanFrance', { defaultValue: 'France métropolitaine' })}
                </strong>
              </div>
              <small>
                {selectedIsOverseas
                  ? 'Position réelle de la destination'
                  : t('launch.mapHint', { defaultValue: 'Cliquer sur la carte pour choisir' })}
              </small>
            </div>

            {selectedIsOverseas && selected ? (
              <WorldLaunchMap selected={selected} />
            ) : (
              <FranceLaunchMap selected={selected} onSelect={setSelected} />
            )}

            <div className="tf-launch-map-foot">
              <span>
                {selectedIsOverseas
                  ? '◉ Repère GPS exact'
                  : t('launch.freeSelection', { defaultValue: '◉ Sélection libre' })}
              </span>
              <span>
                {selectedIsOverseas
                  ? 'Vue mondiale · projection géographique'
                  : t('launch.overseasHint', { defaultValue: 'Corse et outre-mer ci-dessous' })}
              </span>
            </div>

            <div
              className="tf-launch-quick"
              aria-label={t('launch.quickDestinations', { defaultValue: 'Destinations rapides' })}
            >
              {QUICK_PLACES.map((place) => (
                <Button
                  key={place.id}
                  className={selected?.id === place.id ? 'is-selected' : ''}
                  onClick={() => setSelected(place)}
                >
                  {place.name}
                </Button>
              ))}
            </div>

            <div className="tf-launch-territories">
              {TERRITORIES.map((place) => (
                <Button
                  key={place.id}
                  className={selected?.id === place.id ? 'is-selected' : ''}
                  onClick={() => setSelected(place)}
                >
                  <span>{place.subtitle.split(' · ')[0]}</span>
                  <small>{place.name}</small>
                </Button>
              ))}
            </div>
          </div>

          <aside className="tf-launch-side">
            <div className="tf-launch-search">
              <div className="tf-launch-panel-heading">
                <div>
                  <span>{t('launch.searchSection', { defaultValue: '02 / RECHERCHE' })}</span>
                  <strong>{t('launch.specificPlace', { defaultValue: 'Un lieu précis ?' })}</strong>
                </div>
              </div>
              <div>
                <label htmlFor="tf-launch-search">
                  {t('launch.searchLabel', {
                    defaultValue: 'Ville, village, site ou coordonnées GPS',
                  })}
                </label>
                <div className="tf-launch-search-row">
                  <Input
                    id="tf-launch-search"
                    value={query}
                    onValueChange={setQuery}
                    placeholder={t('launch.searchPlaceholder', {
                      defaultValue: 'Ex. Pau, Mont Blanc, 43.29, -0.37',
                    })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void searchPlaces();
                      }
                    }}
                  />
                  <Button
                    disabled={searching || !query.trim()}
                    aria-label={t('atlas.submit')}
                    onClick={() => void searchPlaces()}
                  >
                    {searching ? '…' : '⌕'}
                  </Button>
                </div>
              </div>

              {error && <output className="tf-launch-error">{error}</output>}

              {results.length > 0 && (
                <div
                  className="tf-launch-results"
                  aria-label={t('launch.searchResults', { defaultValue: 'Résultats de recherche' })}
                >
                  {results.map((place) => (
                    <Button
                      key={place.id}
                      className={selected?.id === place.id ? 'is-selected' : ''}
                      onClick={() => setSelected(place)}
                    >
                      <span>
                        <strong>{place.name}</strong>
                        <small>{place.subtitle}</small>
                      </span>
                      <b>↗</b>
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="tf-launch-selected">
              <span>{t('launch.selectedSection', { defaultValue: '03 / POINT DE DÉPART' })}</span>
              {selected ? (
                <>
                  <strong>{selected.name}</strong>
                  <p>{selected.subtitle}</p>
                  <small>
                    {selected.lat.toFixed(5)}° · {selected.lon.toFixed(5)}°
                  </small>
                </>
              ) : (
                <p>
                  {t('launch.selectPrompt', {
                    defaultValue:
                      'Sélectionnez un point sur la carte ou recherchez une destination.',
                  })}
                </p>
              )}
              <Button className="tf-launch-start" disabled={!selected} onClick={confirm}>
                {t('atlas.fly')} <span>→</span>
              </Button>
            </div>
          </aside>
        </section>

        <footer className="tf-launch-footer">
          <span>
            {t('launch.footerBrand', { defaultValue: 'TAILFIN · WORLD FLIGHT SIMULATOR' })}
          </span>
          <span>
            {t('launch.osmCredit', {
              defaultValue: 'Recherche géographique © OpenStreetMap contributors',
            })}
          </span>
          <span className="tf-launch-fork-credit">
            {t('launch.forkCredit', {
              defaultValue: 'Fork personnalisé par FFF3347 · Projet original : Felix Yang',
            })}
          </span>
        </footer>
      </div>
    </main>
  );
}
