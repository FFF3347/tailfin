import { useState } from 'react';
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
import { FLEET, type AircraftId } from '@/config/fleet.catalog';
import type { WeatherPreset } from '@/contracts';
import type { QualityMode } from '@/engine/core/flight-quality';
import { useUi } from '@/i18n/LanguageProvider';
import { FranceLaunchMap } from '../FranceLaunchMap';
import { WorldLaunchMap } from '../WorldLaunchMap';
import {
  AIRCRAFT_ORDER,
  MirageSilhouette,
  QUALITY_OPTIONS,
  WEATHER_OPTIONS,
  type DepartureState,
  type LaunchSelection,
} from './DepartureState';
import '../launch-screen.css';

export {
  AIRCRAFT_ORDER,
  MirageSilhouette,
  QUALITY_OPTIONS,
  useDepartureState,
  WEATHER_OPTIONS,
} from './DepartureState';
export type { DepartureState, LaunchSelection } from './DepartureState';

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

export function DeparturePanel({
  state,
  context,
  confirmLabel,
  onConfirm,
}: {
  readonly state: DepartureState;
  readonly context: 'preflight' | 'inflight';
  /** In flight the panel carries its own confirm; preflight uses the header. */
  readonly confirmLabel?: string;
  readonly onConfirm?: (selection: LaunchSelection) => void;
}) {
  const { t: translate } = useUi();
  const t = translate as unknown as (key: string, options?: { defaultValue: string }) => string;
  const { selected, setSelected, aircraft, setAircraft, weather, setWeather } = state;
  const { quality, setQuality, departure, setDeparture, airport } = state;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LaunchLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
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

  return (
    <div className="tf-launch-panel" data-context={context}>
      <section className="tf-launch-intro">
        <p className="tf-launch-eyebrow">
          {context === 'preflight'
            ? t('launch.eyebrow', { defaultValue: 'YOUR NEXT FLIGHT STARTS HERE' })
            : 'NOUVEAU DÉPART · FRANCE · OUTRE-MER'}
        </p>
        <h1>
          {context === 'preflight'
            ? t('launch.heading', { defaultValue: 'Choisissez votre point de départ.' })
            : 'Repartir d’ailleurs, sans quitter le menu.'}
        </h1>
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
              Sur iPhone, « Performance » est le réglage sûr. Toutes les sections de ce menu restent
              les mêmes en vol : atlas mondial, appareils et livrées, conditions, audio, graphismes
              et album.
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
                  defaultValue: 'Sélectionnez un point sur la carte ou recherchez une destination.',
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
                STABILITÉ EN MOBILITÉ V2 · nuages volumétriques PC anti-écran-noir + flamme réacteur
                + virages arcade + Mirage détaillé + vrais nuages · artefacts corrigés · tuiles
                stabilisées · saccades corrigées · pause sans repli · son arrêté hors page · PayPal
                Fred + auteur initial · budget
                mémoire réduit · Pau · cockpit Mirage — Altitude de départ :{' '}
                {START_ALTITUDE_M.toLocaleString('fr-FR')} m au-dessus du niveau de la mer, relevée
                automatiquement au-dessus du relief si nécessaire.
              </small>
            )}
            {confirmLabel && onConfirm && (
              <Button
                className="tf-launch-start"
                disabled={!selected}
                onClick={() => {
                  const selection = state.selection();
                  if (selection) onConfirm(selection);
                }}
              >
                {confirmLabel} <span>→</span>
              </Button>
            )}
          </div>
        </aside>
      </section>
    </div>
  );
}
