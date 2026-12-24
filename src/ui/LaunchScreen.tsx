import { useMemo, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Input } from '@ui-sdk/react/input';
import { parseCoordinates } from '@/navigation';
import {
  isFrenchCoordinate,
  isMetropolitanCoordinate,
  QUICK_PLACES,
  START_ALTITUDE_M,
  TERRITORIES,
  type LaunchLocation,
} from '@/navigation/france-launch';
import { bearingDegrees, nearestFranceAirport } from '@/navigation/france-airports';
import { FLEET, type AircraftId } from '@/config/fleet.catalog';
import type { WeatherPreset } from '@/contracts';
import type { QualityMode } from '@/engine/core/flight-quality';
import { isAppleMobileDevice } from '@engine/three/device-capabilities';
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

/** Everything chosen in the single start menu, handed to the simulator once. */
export interface LaunchSelection {
  readonly location: LaunchLocation;
  readonly aircraft: AircraftId;
  readonly weather: WeatherPreset;
  readonly quality: QualityMode;
}

interface LaunchScreenProps {
  onLaunch: (selection: LaunchSelection) => void;
}

const AIRCRAFT_ORDER: AircraftId[] = [
  'mirage-2000',
  ...(Object.keys(FLEET) as AircraftId[]).filter((id) => id !== 'mirage-2000'),
];

const WEATHER_OPTIONS: ReadonlyArray<readonly [WeatherPreset, string]> = [
  ['sky-clear', 'Ciel dégagé'],
  ['golden-cumulus', 'Cumulus dorés'],
  ['clear-alpine', 'Alpin dégagé'],
  ['overcast-rain', 'Couvert et pluie'],
  ['thunderstorm', 'Orage'],
  ['imc-storm', 'Tempête IMC'],
];

const QUALITY_OPTIONS: ReadonlyArray<readonly [QualityMode, string]> = [
  ['auto', 'Automatique'],
  ['performance', 'Performance (portable)'],
  ['balanced', 'Équilibrée'],
  ['high', 'Haute (PC)'],
  ['ultra', 'Ultra (PC)'],
];

/** Top-view Mirage 2000 silhouette, same proportions as the 3D model. */
function MirageSilhouette() {
  return (
    <svg viewBox="0 0 100 150" role="img" aria-label="Silhouette du Mirage 2000 vue de dessus">
      <path
        d="M50 4 L54 34 L57 52 L94 104 L94 116 L58 108 L57 132 L62 142 L55 140 L52 146 L48 146 L45 140 L38 142 L43 132 L42 108 L6 116 L6 104 L43 52 L46 34 Z"
        fill="#9fb8c8"
        stroke="#e9ae72"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <ellipse cx="50" cy="46" rx="4.5" ry="13" fill="#1d3348" />
      <path d="M50 4 L50 30" stroke="#e9ae72" strokeWidth="1.6" />
    </svg>
  );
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
  const [aircraft, setAircraft] = useState<AircraftId>('mirage-2000');
  const [weather, setWeather] = useState<WeatherPreset>('sky-clear');
  const [quality, setQuality] = useState<QualityMode>(() =>
    isAppleMobileDevice() ? 'performance' : preferences.quality.read(),
  );
  const [departure, setDeparture] = useState<'airport' | 'city'>('airport');
  const airport = useMemo(
    () => (selected ? nearestFranceAirport(selected.lat, selected.lon) : null),
    [selected],
  );
  const selectedIsOverseas =
    selected !== null && !isMetropolitanCoordinate(selected.lat, selected.lon);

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
          recommendedAltM: START_ALTITUDE_M,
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
            recommendedAltM: START_ALTITUDE_M,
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
    preferences.quality.write(quality);
    const location: LaunchLocation =
      departure === 'airport' && airport
        ? {
            id: 'airport-' + airport.code.toLowerCase(),
            name: airport.name,
            subtitle: 'Départ au-dessus de l’aéroport · ' + selected.name,
            lat: airport.lat,
            lon: airport.lon,
            headingDeg: Math.round(
              bearingDegrees(airport.lat, airport.lon, selected.lat, selected.lon),
            ),
            recommendedAltM: START_ALTITUDE_M,
          }
        : { ...selected, recommendedAltM: START_ALTITUDE_M };
    onLaunch({ location, aircraft, weather, quality });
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

            <div className="tf-launch-selected tf-launch-flight">
              <span>03 / AVION ET CONDITIONS</span>
              <div className="tf-launch-aircraft">
                {aircraft === 'mirage-2000' ? (
                  <MirageSilhouette />
                ) : (
                  <div className="tf-launch-aircraft-badge" aria-hidden="true">
                    {FLEET[aircraft].tag}
                  </div>
                )}
                <div>
                  <strong>
                    {FLEET[aircraft].manufacturer} {FLEET[aircraft].model}
                  </strong>
                  <p>
                    Envergure {FLEET[aircraft].span.toLocaleString('fr-FR')} m · départ à{' '}
                    {START_ALTITUDE_M.toLocaleString('fr-FR')} m
                  </p>
                </div>
              </div>
              <label>
                Avion
                <select
                  value={aircraft}
                  onChange={(event) => setAircraft(event.target.value as AircraftId)}
                >
                  {AIRCRAFT_ORDER.map((id) => (
                    <option key={id} value={id}>
                      {FLEET[id].manufacturer} {FLEET[id].model}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Météo et heure
                <select
                  value={weather}
                  onChange={(event) => setWeather(event.target.value as WeatherPreset)}
                >
                  {WEATHER_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Qualité graphique
                <select
                  value={quality}
                  onChange={(event) => setQuality(event.target.value as QualityMode)}
                >
                  {QUALITY_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                Sur iPhone, « Performance » est le réglage sûr. Les autres options du menu de vol
                (atlas mondial, livrées, audio, album) restent accessibles en vol via le bouton
                Menu.
              </small>
            </div>

            <div className="tf-launch-selected">
              <span>{t('launch.selectedSection', { defaultValue: '04 / POINT DE DÉPART' })}</span>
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
              {selected && airport && (
                <div className="tf-launch-departure" aria-label="Type de départ">
                  <Button
                    className={departure === 'airport' ? 'is-selected' : ''}
                    onClick={() => setDeparture('airport')}
                  >
                    <span>
                      Au-dessus de l’aéroport le plus proche
                      <small>
                        {airport.name} ({airport.code}) · à{' '}
                        {airport.distanceKm.toLocaleString('fr-FR', {
                          maximumFractionDigits: 0,
                        })}{' '}
                        km
                      </small>
                    </span>
                  </Button>
                  <Button
                    className={departure === 'city' ? 'is-selected' : ''}
                    onClick={() => setDeparture('city')}
                  >
                    <span>
                      Au-dessus de {selected.name}
                      <small>Départ direct au-dessus du lieu choisi</small>
                    </span>
                  </Button>
                </div>
              )}
              {selected && !airport && (
                <small>
                  Aucun aéroport avec service régulier à moins de 250 km : départ au-dessus du lieu
                  choisi.
                </small>
              )}
              {selected && (
                <small>
                  Altitude de départ : {START_ALTITUDE_M.toLocaleString('fr-FR')} m au-dessus du
                  niveau de la mer, relevée automatiquement au-dessus du relief si nécessaire.
                </small>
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
